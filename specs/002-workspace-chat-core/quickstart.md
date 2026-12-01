# Quickstart Validation: 工作空间与会话聊天核心（002）

> 本文件是验证/运行指南，不含实现代码。命令在仓库根 `D:\Development\riccon-studio` 执行（Windows Git Bash / PowerShell 均可）。

## 前置条件

1. Node ≥22.12、npm 11；已执行 `npm install`。
2. 引擎二进制已注入：`apps/desktop/resources/engine/win32-x64/opencode.exe`（v2.4.3）。缺失时执行 `npm run fetch:engine`（沿用 001 通道）。
3. 不污染本机既有 opencode：所有集成/E2E 使用临时 `XDG_STATE_HOME` + 随机端口（`RICCON_ENGINE_PORT`）+ 临时 `--user-data-dir`。
4. 模型：E2E 用本地 mock OpenAI 兼容 provider（见下），不需要真实 API Key。

## 启动与静态检查

```bash
npm run typecheck
npm run lint
npm run test:unit -w @riccon/desktop
npm run test:integration -w @riccon/desktop
```

开发态运行：

```bash
npm run dev -w @riccon/desktop
```

## E2E mock provider 配置（真实引擎 + 本地假模型）

E2E fixture 在临时工作空间写入 `opencode.json`，把模型指向本地 mock server（SSE）：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "model": "riccon-mock/echo",
  "providers": {
    "riccon-mock": {
      "name": "Riccon Mock",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "http://127.0.0.1:<MOCK_PORT>/v1" },
      "models": {
        "echo": { "name": "Echo", "limit": { "context": 128000, "output": 4096 } }
      }
    }
  },
  "permissions": [{ "action": "shell", "resource": "*", "effect": "ask" }]
}
```

mock server 需实现 `POST /v1/chat/completions`（`stream:true`，SSE `data:` 增量 + 末块 `usage` + `[DONE]`），按用例脚本返回纯文本或 tool_calls。引擎启动后 provider 注册约 1s 预热；002 E2E 以引擎就绪（`.ric-status` 含“引擎就绪”）为门槛，首个 prompt 直接由 mock provider 响应（fixture 另提供 `waitForProviderReady` 供需要显式探测 `provider.list` 的场景）。生成终态断言用 `session.execution.succeeded/failed/interrupted`（2.4.3 实测 `session.idle` 不触发）。E2E 命令：

```bash
# 全量（含 001/002；auditor 终局）
npm run test:e2e -w @riccon/desktop

# 002 chat 子集（us1–us7 + us6-long；串行）
cd apps/desktop && npx playwright test --config e2e/playwright.config.ts \
  "us1-workspace-sessions|us2-chat-streaming|us3-composer|us4-permissions|us5-connection|us6-long-session|us7-ui-ux"
```

> 状态 locator 约定：E2E 等待引擎状态统一用顶栏 `.ric-status`（勿用 `getByRole('status')`，ConnectionBanner 也是 `role=status`）。

### L4 构建与 Electron 启动探针

```bash
npm run build -w @riccon/desktop
```

构建后以隔离环境启动构建产物（临时 `--user-data-dir` + `XDG_STATE_HOME` + 随机 `RICCON_ENGINE_PORT`），用 Playwright `_electron.launch` 断言首窗加载且顶栏 `.ric-status` 含“引擎就绪”，随后关闭应用并终止临时 XDG 注册的引擎（禁止触碰用户既有 opencode）。该探针为批次临时执行（002 B11 命令/输出见批次报告与 `acceptance/quickstart-evidence.md`）。

## 手工验收场景（对应 spec 用户故事）

### US1 工作空间与会话

1. 首次启动 → 点击「打开工作空间」选择临时目录 → 目录出现在最近列表并成为当前空间。
2. 打开第二个目录 → 两个空间切换 → 会话列表按空间隔离；重启应用 → 恢复上次空间与选中会话。
3. 新建会话（可命名）→ 置顶选中；搜索标题过滤；重命名即时更新；归档后从主列表消失，经「已归档」筛选可见并可恢复；删除需二次确认。
4. 打开不存在/无权限目录 → 明确提示且不加入最近列表；最近列表第 11 项淘汰最旧。

### US2 对话与流式

1. 发送消息 → 用户消息立即上屏，assistant 文本流式增量；生成结束收敛为完整消息。
2. mock 返回 tool_call → 工具卡片 input→running→success/failed 流转，可折叠；失败含错误摘要。
3. 生成中点击「中断」→ 3s 内收敛为中断态，会话可继续。
4. 打开 1000 条消息的会话（`e2e/fixtures/seed-session.ts` 经 `experimental.session.import` 预置；失败回退 synthetic 并记录）→ 2s 内可滚动浏览，输入框不阻塞；向上滚动加载更早消息（E2E：`us6-long-session`）。
5. 生成中切走会话再切回 → 以快照补齐，无重复/丢失。

### US3 Composer

1. Enter 发送、Shift+Enter 换行；输入法组合态不误发。
2. 选择工作空间内 1–10 个文件（单文件 ≤20MB）→ 随消息送达并在消息中显示；超限/越界文件被拦截并提示。
3. 生成中：默认「排队」在当轮结束递送；切「插话」即时并入当前生成。

### US4 权限审批

1. mock 触发 shell 工具 → 审批卡片 ≤1s 出现（操作/资源/说明），其他会话不串台；未选中会话列表有角标。
2. once / always / reject 三种决策分别验证：卡片消失、Agent 按决策继续/终止。
3. 选择 always → 设置页「权限规则」可见该规则；撤销后再触发重新询问。

### US5 连接韧性

1. 运行中杀引擎（仅本测试临时 XDG 注册的进程）→ 状态指示 ≤1s 变为重连中/失败，不显示在线。
2. 引擎恢复/点击重试 → 自动重连，10s 内会话列表、当前消息、待处理权限与运行状态与引擎一致，无重复消息。
3. 引擎不可用时操作会话 → 可操作错误（重试/设置），无白屏或静默失败。

### 边界与容错

- 未知事件类型/非法载荷：shared 映射返回 null、不进入 `chat:events`；main 写 `userData/logs/chat-events.log`（限频滚动）。由 L1 `packages/shared` 映射测试与 `event-bridge` 日志测试覆盖，E2E 不注入。
- 附件超数量/大小/越界路径 → 发送前拦截并提示。
- 删除引擎端已不存在的会话 → 刷新列表并提示已不存在。

## 证据与清理

- E2E 截图/验收矩阵落 `.sdd/features/002-workspace-chat-core/acceptance/`（入库，禁止 gitignore）。
- 测试结束确认：无本仓库引擎进程残留、临时 userData/XDG 目录已删除、用户既有 opencode 进程数不变（基线 6）。
- 日志：`<userData>/logs/chat-events.log`（未知事件）；`<userData>/logs/`（崩溃日志沿用 001）。
