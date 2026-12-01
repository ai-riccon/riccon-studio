# Research: 工作空间与会话聊天核心（002）

> Phase 0 输出：解决 Technical Context 的未知项。证据来源：本地 SDK 类型/源码实读、官方文档核查、子代理实验（2026-12-02）。

## R1 · 引擎连接归属：main 进程 SDK 网关

**Decision**: `@opencode/client` 只运行在 main 进程；renderer 通过类型化 IPC 调用命令、接收批处理事件，不接触引擎 URL/口令，不新增 renderer 网络权限。

**Rationale**:
- 001 架构约束「renderer 不得直接触达 Node/引擎」与 NFR-002（contextIsolation/sandbox/CSP `connect-src 'self'`）。
- SDK 为 ESM-only、依赖 Node 能力；main 已具备 externalize + 动态 import 的集成方式（001 research R2）。
- 引擎 Basic 口令来自 service.json 或 safeStorage，只能留在 main；直接暴露给 renderer 违反秘密管理。
- 会话/消息/权限均为请求-响应或事件流，可由 main 统一做输入校验、错误规范化与快照合并。

**Alternatives considered**:
- renderer 直连引擎 HTTP/SSE：需要把 URL/口令暴露给 renderer、放宽 CSP、处理 CORS；安全与架构双重冲突。
- main 起本地 HTTP 代理：多一跳与额外端口生命周期，收益不足（YAGNI）。

## R2 · 事件传输：共享映射 + 16ms 批处理 + 连接状态机

**Decision**:
- main 订阅 `client.event.subscribe()`（异步迭代，全部事件类型），逐条经 `packages/shared` 纯函数映射为 `ChatEvent`；未知类型写 `userData/logs/chat-events.log`（限频）并丢弃。
- 映射后事件进入批次队列，每 16ms 或满 200 条通过 `chat:events {seq, events[]}` 发送；顺序保持，seq 单调。
- 连接状态机：`disconnected → connecting → connected → reconnecting → connected(reconnected=true)`；断线指数退避（1s/2s/5s/10s 上限），引擎 failed 时进入 `failed` 并暴露可操作错误。
- 重连成功与引擎重启后，renderer 调用 `chat:refresh` 拉取「列表 + 当前会话消息 + 待处理权限 + 运行状态」。

**Rationale**:
- SDK 事实：SSE `/api/event` 无重放/无自动重连（reference-opencode）→ 必须由客户端重连 + 快照兜底。
- 文本增量事件频率高，逐条 IPC 开销大且触发频繁渲染；16ms 批处理与一帧对齐，200 条上限防止长任务阻塞。
- 未知事件在上游演进中常见；在 main 丢弃并记录可保证渲染不受影响（FR-032），且诊断日志有落盘证据。

**Alternatives considered**:
- renderer 解析原始事件：会把 SDK 事件形状与上游细节泄漏到渲染层，且无法在 main 统一记录未知事件。
- 每事件一次 IPC：实现简单但高频流式下 IPC/React 调度压力大，难以满足 NFR-001。

## R3 · 会话/消息分页：SDK cursor 优先

**Decision**: 会话列表 `session.list({directory, search, archived, order:'desc', limit:50, cursor})`；消息首屏 `message.list({sessionID, order:'desc', limit:50})` 反转展示，向上滚动用返回 cursor 加载更早一页。

**Rationale**:
- SDK 类型事实：`SessionListInput` 支持 `search/archived/directory/cursor/limit`；`MessageListInput` 支持 `limit/order/cursor`；响应包含 `cursor.previous/next`。
- 首屏只加载最新一页可保证 1000+ 条会话打开时间与 DOM 规模；历史经游标按需加载。
- 搜索/归档过滤下沉引擎，避免客户端全量拉取后过滤。
- **B5 真实引擎实测**：`message.list` 的 `cursor` 不能与 `order` 同传（报错 "Cursor cannot be combined with order"）；首屏传 `order:'desc'`，后续仅传 `cursor`；`cursor.next` 实测指向更早一页。

**Alternatives considered**:
- 一次性加载全部消息：1000+ 条渲染与内存不可控，违反 SC-013。
- 客户端过滤搜索：需要先加载全部会话，且与 FR-026 后续服务端搜索增强冲突。

## R4 · 虚拟滚动库选型

**Decision**: 采用 `@tanstack/react-virtual@3.14.31`（依赖 `@tanstack/virtual-core@3.19.16`）实现消息虚拟滚动，精确锁版本；**不**直接依赖 `rc-virtual-list`。

**Rationale（npm registry / 仓库实读，2026-12-02）**:
- peerDependencies 明确含 React `^19.0.0`；headless、无必需 CSS；官方 `examples/react/chat` 覆盖「最新消息起始 + 向上加载保持可见消息稳定 + 仅贴底时跟随追加 + 流式末行增长贴底」。
- 可用 `anchorTo:'end'`、`followOnAppend`、`scrollEndThreshold`、`measureElement`、`getItemKey`、`scrollToEnd/isAtEnd`，适配动态高度聊天流；2026-11 仍在发版（周下载约 4270 万）。
- `rc-virtual-list@3.19.2` 是 rc-select/rc-table/rc-tree 的传递依赖（antd 5.29.3 未直接依赖），非 antd 公开 API；未加 scope 的旧包 2025-09 后停更（继任包 `@rc-component/virtual-list` 1.6.0），且缺内置 prepend 锚点/流式跟随，需手写 scrollTop 补偿。直接依赖会锁在停更旧线并可能随 antd 升级产生双副本。

**Alternatives considered**: `rc-virtual-list`（零新增依赖但耦合内部实现）；全量渲染（不满足 SC-013）。

**使用注意**: 精确锁 3.14.31（`anchorTo/followOnAppend` 为新近能力）；L1 覆盖 prepend 不跳动、贴底跟随、离底不抢滚动；仅 renderer 使用（Vite 打包），main 不 require。

## R5 · Markdown 渲染

**Decision**: assistant 文本使用 `react-markdown@10.1.0` + `remark-gfm@4.0.1`；**不引入 `rehype-raw`**（保持 safe-by-default，HTML 转义/忽略）；代码块以 AntD token 样式化 `pre/code`，**本特性不引入语法高亮器**（`rehype-highlight` 约 171.2kB min+gzip 且需额外 hljs 主题 CSS，YAGNI，UX 评审要求时再评估）。

**Rationale（npm registry / README，2026-12-02）**:
- react-markdown README 明确 safe by default（无 `dangerouslySetInnerHTML`）、默认 URL 安全转换；输出 React 元素，可用 `components` 映射 AntD token 做主题适配。
- remark-gfm 覆盖 GFM 表格/任务列表/删除线；二者均 React 19 兼容（react-markdown peer `react>=18`）。
- `marked`+`DOMPurify` 体积更小但需 `dangerouslySetInnerHTML` + 每轮 sanitize，与「禁止 raw HTML」硬约束冲突，主题适配差；不采用。
- 链接外跳沿用 001 `setWindowOpenHandler`（系统浏览器打开，应用内导航拒绝）。

**Alternatives considered**: `marked`+`DOMPurify`；`rehype-highlight`（体积/主题成本）；纯文本（体验不足）。

## R6 · E2E 真实引擎 + 本地 mock provider（spike 已验证）

**Decision**: E2E 在临时工作空间写 `opencode.json`，通过 `providers` 自定义 OpenAI 兼容 provider 指向本地 mock SSE server；模型脚本化返回纯文本或 tool_calls；`permissions` 强制 shell 工具询问。被测对象仍是真实 opencode 2.4.3 引擎。

**Spike 结论（2026-12-02，真实二进制 + SDK 2.4.3 实跑）**: **可行**。最小配置（字段全部生效）：

```json
{
  "providers": {
    "acme": {
      "name": "Acme",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "http://127.0.0.1:<mockPort>/v1" },
      "models": { "echo": {} }
    }
  },
  "model": "acme/echo",
  "permissions": [{ "action": "shell", "resource": "*", "effect": "ask" }]
}
```

- 无需 apiKey；无需声明 capabilities/tools——引擎默认注入 12 个工具（含 `shell`；注意不是 `bash`）。`effect:"ask"` 稳定触发 `permission.asked`（action=shell，resources=[命令]），`permission.reply` 三种 decision 均生效。
- mock 必需：`POST /v1/chat/completions` + `text/event-stream`；chunk 含 `id/object/choices[].delta/finish_reason`，末块附 `usage`（引擎发 `stream_options.include_usage=true`），以 `data: [DONE]` 结束；工具流用 `delta.tool_calls` + `finish_reason:"tool_calls"`。`/v1/models` 非必需。
- **关键事实**：2.4.3 实测 `session.idle` **从不触发**（多次 +25s 观察）；生成完成判据必须用 `session.execution.succeeded/failed/interrupted`。订阅首帧固定 `server.connected`。
- provider 注册异步：引擎启动后首次 `provider.list` 可能为空，约 1s 预热；E2E 需轮询就绪后再建会话/发送。
- 项目配置按 `location.directory` 解析（与引擎 cwd 无关）；必须传临时 workspace 路径。
- `service.json` 仅由 `opencode serve --service` 生成（含 url/pid/password）；前台 serve 口令在 stdout。本项目经 `Service.ensure`（--service）不受影响。
- 不要用 `debug config` 验证（会走默认 28894 托管服务）；用 serve + API。

**Alternatives considered**: 真实模型 API Key（成本/网络/不可重复）；mock 整个引擎（违反 V. 真实环境验收）。

**风险/回退**: 导入 1000 条消息（R10）仍待首批 spike；若导入不可用，回退 synthetic 批量追加。E2E fixture 必须等待 provider 预热，避免「No model is available」。

## R7 · 附件：file:// URI + 工作空间边界

**Decision**: main 原生多选 → `fs.stat` 校验（普通文件、≤20MB/个、≤10 个、realpath 位于工作空间内）→ 返回 `AttachmentRef[]`；发送时转绝对 `file://` URI（`pathToFileURL`），`session.prompt.files` 仅传 `{uri, name}`。

**Rationale**:
- 官方 Attachments 文档：V2 prompt 附件使用绝对 `file:` URL；引擎按 20MiB/项解码，桌面选择器总限额 20MiB；客户端可设更低限额。
- G1 决议：单条 ≤10 个、单文件 ≤20MB；不设类型白名单，引擎按内容识别，不支持类型会以说明替代。
- 工作空间边界校验防止任意本地文件被 Agent 读取（安全基线）。

**Alternatives considered**: data: URL 内联（体积/内存放大）；renderer 直接读文件（sandbox 不可行且越权）。

## R8 · 工作空间与 UI 状态持久化

**Decision**: 最近列表沿用 `workspaces.json`（001 `SettingsStore` 已实现 `recordWorkspace`，补充移除）；新增 `userData/ui-state.json` 保存 `activeWorkspacePath` 与 `activeSessionByWorkspace`；启动恢复时校验目录与会话存在性，失败回退最近会话/空态。

**Rationale**:
- G1 决议要求重启恢复上次活动空间与选中会话；独立 UI 状态文件避免改动 001 已落盘的数组格式（无迁移风险）。
- 会话数据以引擎为准，客户端只存引用 id/path。

**Alternatives considered**: 扩展 `workspaces.json` 为对象结构（需迁移 001 数据）；存 localStorage（renderer 沙箱/多窗口一致性差）。

## R9 · 权限规则作用域与撤销

**Decision**: 待处理请求用 `permission.request.list({location:{directory}})`；回复 `permission.reply({sessionID, requestID, decision, message?})`；已保存规则用 `project.list()` 将当前工作空间 canonical 路径映射 projectID → `permission.saved.list({projectID})`；撤销 `permission.saved.remove({id})`。

**Rationale**: SDK 2.4.3 类型确认上述 API 与字段；`PermissionSavedInfo` 含 projectID/action/resource/time；规则持久化在引擎侧，客户端仅查看/撤销，符合 spec Assumptions。

**Alternatives considered**: 客户端自存 always 规则（与引擎语义分叉、无法保证生效）；列出全部项目规则（跨工作空间混淆）。

## R10 · 1000 条消息 E2E 预置

**Decision**: 优先用 `experimental.session.import` 导入含 1000 条消息的会话（构造 `SessionMessageInfo` JSON）；若导入形状在 2.4.3 不可用，回退为 `session.synthetic` 批量追加（受控并发）或 L1 组件级 1000 条 + E2E 500 条并记录降级理由。

**Rationale**: 逐条 prompt 生成 1000 条需要真实模型轮次，耗时不可接受；导入是引擎提供的迁移能力，最接近真实数据。L1 已覆盖 1000 条虚拟化逻辑，E2E 需验证真实渲染性能。

**风险**: 导入消息 JSON 形状与内部版本耦合；由实现首批 spike 验证并记录（converge 必查）。

## R11 · 测试与故障注入

**Decision**:
- L1：shared 映射/reducer/组件/服务纯逻辑；L2：IPC 契约全集 + gateway fake HTTP/SSE + 真实引擎桥接冒烟；L5：US1–US5 + 边界 + 性能。
- 断线注入：杀掉本测试临时 XDG 注册的引擎进程（沿用 001 fixture 清理逻辑），验证状态指示与恢复；未知事件注入用测试钩子（仅在未打包 + 环境变量开启）。
- 附件选择在 E2E 用环境变量注入路径，绕过原生对话框（仅未打包），UI 流程仍真实。

**Rationale**: 符合 testing-standards §4 隔离与反脆弱；故障必须可控且不误杀用户进程。

## 子代理核查补充

- R4/R5 已完成：`@tanstack/react-virtual@3.14.31`、`react-markdown@10.1.0`、`remark-gfm@4.0.1`；均支持 React 19，版本证据见上。
- R6 已完成：真实引擎 2.4.3 + mock provider 流式/工具/权限链路实跑通过；`session.idle` 不触发，终态以 `session.execution.*` 为准（见 R6）。
