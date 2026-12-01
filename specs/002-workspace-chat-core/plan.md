# Implementation Plan: 工作空间与会话聊天核心（Workspace & Chat Core）

**Branch**: `002-workspace-chat-core` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-workspace-chat-core/spec.md`（含 Clarifications 5 条）

## Summary

交付 P1 M1 核心闭环：工作空间（打开/最近/切换/会话分组）+ 会话生命周期（新建/搜索/重命名/归档/删除）+ 消息历史与流式渲染（text/reasoning/tool/step、工具卡片、中断）+ Composer（文本/附件/steer/queue）+ 权限审批（卡片/三种决策/已保存规则）+ SSE 断线重连与快照刷新兜底。

技术路径：**main 进程持有 `@opencode/client`（SDK 2.4.3）与 SSE 订阅**，renderer 只经类型化 IPC 收发命令与批处理事件（引擎 URL/口令不出 main，CSP 保持 `connect-src 'self'`）。事件在 main 经 `packages/shared` 纯函数规范化并 16ms 批处理；renderer 以单一 Zustand store 收敛事件 → UI，生成结束/断线恢复/切回会话均以引擎快照兜底。消息历史用「SDK cursor 分页 + 虚拟滚动」；权限规则直接使用引擎 `permission.request.list` / `permission.saved.*`。E2E 用真实引擎 + 本地 mock OpenAI 兼容 provider（opencode.json 自定义 provider）驱动流式与工具/权限场景。

## Technical Context

**Language/Version**: TypeScript 5.9（strict）/ Node 22+（Electron 45 内置）/ React 19.3

**Primary Dependencies**: Electron 45、@opencode/client 2.4.3（ESM-only，main 动态 import）、React 19 + Ant Design 5（zh_CN）+ Zustand、Vite 6；新增 `@tanstack/react-virtual@3.14.31`、`react-markdown@10.1.0` + `remark-gfm@4.0.1`（不启用 raw HTML / 语法高亮器，research R4/R5）；测试 Vitest + Testing Library + Playwright 1.65

**Storage**: `userData/workspaces.json`（最近工作空间，001 已有）；`userData/ui-state.json`（活动空间/各空间选中会话，002 新增）；`userData/logs/chat-events.log`（未知事件诊断，限频滚动）；会话/消息/权限由 opencode 引擎托管，客户端不建库

**Testing**: L0 tsc+eslint；L1 Vitest（shared 映射、store reducer、组件、main 纯逻辑）；L2 集成（IPC 契约、ChatGateway fake SDK/HTTP、真实引擎桥接）；L5 Playwright（真实 Electron + 真实 2.4.3 引擎 + mock provider）

**Target Platform**: Windows 10/11 x64 交付基线；不写死平台路径（NFR-006）

**Project Type**: desktop-app（monorepo：apps/desktop + packages/shared）

**Performance Goals**: 流式首个增量 ≤1s（SC-005；测量点=sendPrompt 返回到首个 text.delta 渲染帧）；事件→UI ≤500ms（NFR-001；测量点=main 收到事件到 renderer 应用状态）；1000 条消息会话打开 ≤2s 且输入不阻塞（SC-013）；权限卡片 ≤1s（SC-014）；断线状态 ≤1s 可见、恢复后 ≤10s 快照补齐（SC-009）

**Constraints**: renderer sandbox/contextIsolation/CSP 不变（NFR-002）；SSE 无重放/无自动重连（reference-opencode）→ 连接状态机 + 快照兜底；事件批处理防 IPC 过载；附件单条 ≤10 个、单文件 ≤20MB、必须工作空间内（G1 + 引擎 20MiB/项）；未知事件安全忽略（FR-032）；简体中文文案集中管理（NFR-008）

**Scale/Scope**: 单用户单窗口；≤10 工作空间；单空间数百会话；单会话 1000+ 消息；同时仅一个会话生成（引擎侧可并发，UI 支持后台会话状态）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 核对结论 | 证据/实现方式 |
|---|---|---|
| I. 证据驱动验收 | PASS | 批次报告 + lead L2 重跑 + converge L3/E2E 证据（.sdd/state、acceptance/） |
| II. 单一事实源 | PASS | spec 引用 .sdd FR-005~013/018/030~032、SC；plan/data-model 只派生不另立口径；G1 编号冲突已回写 .sdd |
| III. 评审门与独立审计 | PASS | 本计划提交门②；converge/验收由 spec-auditor 独立执行 |
| IV. 分层测试与闭包 | PASS | 批次 L1 + L2 闭包；终局 L3 + E2E 一次；新增 IPC/事件映射命中横切清单 → 闭包加宽 + converge 必查 |
| V. 真实环境验收 | PASS | E2E 真实 Electron + 真实 2.4.3 引擎；模型经本地 mock provider（被测对象仍为真实引擎） |
| VI. 代码质量与反脆弱 | PASS | TS strict、eslint；事件/分页断言行为不锁内部；1000 条性能用动态测量 |
| VII. UX 与性能基线 | PASS | 三态（loading/empty/error）+ 操作反馈；SC-005/009/013/014 纳入 E2E 测量与截图 |
| VIII. 简单性（YAGNI） | PASS | 单窗口；不建本地会话库；非当前会话不主动补齐增量；归档用列表筛选而非新页面 |
| IX. 上游绑定与薄业务层 | PASS | 不 fork opencode；会话/消息/权限全部经 SDK；客户端仅做传输、状态归并与 UI |
| 项目特有条款（安全/边界） | PASS | 引擎凭证留 main；IPC 白名单；附件工作空间边界校验；P1 无服务端 |

**结论：无违规，Complexity Tracking 为空。**

## 架构设计（Phase 1 结论）

### main 进程

- `main/chat/gateway.ts`：`OpenCode.make({ baseUrl, headers })` 封装——会话 CRUD、消息分页、prompt（files/delivery）、interrupt、权限（pending/reply/saved）、project 解析；输入校验 + `RError` 规范化；SDK 模块动态 import（沿用 001 externalize 约束）。
- `main/chat/connection.ts`：由 `EngineModeController` 状态 + `SettingsStore` 解析连接（bundled 用 lifecycle endpoint + `Service.headers`；external 用持久化凭证构建 headers）；仅在 ready 时建立 client。
- `main/chat/event-bridge.ts`：订阅 `event.subscribe()` 异步迭代；连接状态机（connecting/connected/reconnecting/failed）；**SSE 断线且引擎仍 ready 时仅重建事件流（退避 1/2/5/10s 封顶、持续重试）；引擎 restart/failed 时停订阅，待 ready 后重建连接**；事件经 shared 映射（已知未消费静默忽略；未知类型/非法载荷写 `userData/logs/chat-events.log`：同类型每分钟 1 条、文件 ≤1MB 滚动；映射异常不得中断订阅循环）→ 16ms/200 条批处理 → `chat:events`；重连成功推送 `reconnected=true`。生成终态以 `session.execution.succeeded/failed/interrupted` 为准（2.4.3 实测 `session.idle` 不触发）。
- `main/workspace/service.ts`：`workspaces.json` 列表（≤10 去重）+ `ui-state.json`（活动空间/各空间选中会话）；目录校验（存在/可读/目录）；移除活动空间清空状态。
- `main/chat/attachments.ts`：原生多选 + `fs.stat` + realpath 工作空间前缀校验 + 数量/大小上限 → `AttachmentRef[]`；发送时转 `file://` URI。
- `main/ipc/chat.ts` / `main/ipc/workspace.ts`：新增通道注册（白名单 + 契约测试）。
- `main/engine/lifecycle.ts`：新增只读 `getEndpoint()`（含 auth），供 gateway 构建 headers；不改生命周期语义。

### renderer

- `renderer/events/store.ts`：Zustand 单 store（workspaces/active/sessions/messages windows/streaming overlay/permissions/connection）；`applyChatEvent` 幂等 reducer；`refreshSnapshot`；seq 断档触发刷新；`session.execution.*` 终态收敛流式占位并触发单条/最新页快照。
- `renderer/sessions/`：WorkspaceSwitcher（各空间待处理权限角标）、SessionSidebar（搜索/归档筛选/会话角标）、SessionItem、ChatPane、MessageList（虚拟滚动 + 上翻加载 + 滚动锚点）、MessageItem（Markdown/推理折叠/工具卡片/附件）、Composer（Enter/Shift+Enter、附件、生成中默认 queue/可切 steer、中断）、ConnectionBanner、空态/错误态。
- `renderer/permissions/`：PermissionCard（once/always/reject）、会话角标、SavedPermissionsPanel（设置页签：查看/撤销）。
- `renderer/i18n/zh-CN.ts`：002 新增文案集中目录（NFR-008）。
- `renderer/app-shell/App.tsx`：接入两栏布局与工作空间入口，替换 001 空态占位。

### packages/shared

- `chat.ts`：实体/事件/连接/附件类型 + 常量 + 纯函数（`toChatEvent`、`applyDelta` 幂等键辅助、`isKnownEventType`、`parseAttachment`）；类型仅引用 SDK 类型（type-only，零运行时依赖）。
- `ipc-contract.ts`：新增调用/事件通道与类型断言（沿用 001 编译期完整性断言）。
- `engine.ts`：扩展 `RErrorCode`；`WorkspaceRef` 保持兼容。

### 测试与证据

- L1：shared 映射（已知/未知事件、幂等 ordinal、tool 状态机）、store reducer、组件（列表/卡片/Composer/权限）、workspace/attachment 校验、gateway fake SDK。
- L2：IPC 契约全集（含新通道）、ChatGateway 对 fake HTTP/SSE、真实引擎桥接冒烟（隔离 XDG/端口）、重连状态机。
- L5：US1–US5 + 边界（无效目录/归档当前会话/1000 条/断线/未知事件/附件超限）；mock provider 脚本化 text/tool/permission（provider 启动预热约 1s 后再建会话；终态以 `session.execution.*` 断言）；截图入 `.sdd/features/002-workspace-chat-core/acceptance/`。
- L4：新增 UI 依赖（虚拟列表/Markdown）与 E2E fixture 变更命中「依赖清单/构建配置」横切项 → 批次内执行 build + 启动探针，converge 必查打包 smoke。
- `.sdd/testing-standards.md` 更新 L2 映射：`main/chat/**`、`renderer/events/**`、`preload`、`packages/shared/chat*`、E2E fixture 变更的闭包规则。

## Project Structure

### Documentation (this feature)

```text
specs/002-workspace-chat-core/
├── plan.md              # 本文件
├── research.md          # Phase 0：SDK 传输/事件批处理/虚拟列表/Markdown/E2E provider/附件
├── data-model.md        # Phase 1：实体、状态机、校验规则
├── contracts/
│   └── ipc-contract.md  # Phase 1：002 IPC 增量契约
├── quickstart.md        # Phase 1：可运行验证场景
├── checklists/          # G2 输出（下一步）
└── tasks.md             # /speckit-tasks 生成
```

### Source Code (repository root)

```text
apps/desktop/src/
├── main/
│   ├── chat/
│   │   ├── gateway.ts          # SDK 命令网关（会话/消息/权限/project）
│   │   ├── connection.ts       # bundled/external 连接解析（headers 仅 main）
│   │   ├── event-bridge.ts     # SSE 订阅/重连/批处理/未知事件日志
│   │   ├── attachments.ts      # 原生选择 + 工作空间/大小校验 + file URI
│   │   └── __tests__/
│   ├── workspace/
│   │   ├── service.ts          # workspaces.json + ui-state.json
│   │   └── __tests__/
│   ├── ipc/
│   │   ├── chat.ts             # chat:* 通道
│   │   ├── workspace.ts        # workspaces:* 通道
│   │   └── __tests__/
│   ├── engine/lifecycle.ts     # + getEndpoint()
│   └── index.ts                # 装配 ChatService/WorkspaceService
├── preload/
│   ├── bridge.ts               # + chat/workspaces 类型化 API
│   └── __tests__/
└── renderer/
    ├── events/
    │   ├── store.ts            # Zustand 单一收敛 store
    │   ├── apply.ts            # 事件归并（幂等）
    │   └── selectors.ts
    ├── sessions/
    │   ├── WorkspaceSwitcher.tsx
    │   ├── SessionSidebar.tsx / SessionItem.tsx / SessionSearch.tsx
    │   ├── ChatPane.tsx / MessageList.tsx / MessageItem.tsx
    │   ├── parts/ (TextPart / ReasoningPart / ToolCard / FilePart)
    │   ├── Composer.tsx / ConnectionBanner.tsx / EmptyState.tsx
    │   └── __tests__/
    ├── permissions/
    │   ├── PermissionCard.tsx / PermissionBadge.tsx / SavedPermissionsPanel.tsx
    │   └── __tests__/
    ├── settings/SettingsDrawer.tsx   # + 权限规则页签
    ├── i18n/zh-CN.ts
    └── styles.css                    # 两栏布局/消息流/卡片样式
packages/shared/src/
├── chat.ts               # 实体/事件/常量/映射纯函数
├── ipc-contract.ts       # 增量通道 + 编译期断言
├── engine.ts             # RErrorCode 扩展
└── index.ts
apps/desktop/e2e/
├── fixtures/
│   ├── app.ts            # + E2E 附件选择注入（仅未打包）
│   ├── mock-model-server.ts  # OpenAI 兼容 SSE + 脚本化 tool call
│   └── workspace.ts      # 临时工作空间 + opencode.json provider 配置
├── us1-workspace-sessions.spec.ts
├── us2-chat-streaming.spec.ts
├── us3-composer.spec.ts
├── us4-permissions.spec.ts
├── us5-connection.spec.ts
└── us6-long-session.spec.ts
```

**Structure Decision**: 沿用 001 monorepo 三段式（main/preload/renderer）与 `packages/shared`。本特性新增 `main/chat` 传输层与 `renderer/events` 收敛 store；renderer 不新增对 `@opencode/client` 的依赖，也不直接访问引擎。

## Complexity Tracking

无违规项，空。
