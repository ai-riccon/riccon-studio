# ADR-003 · opencode 集成方式：SDK + 薄业务层，内置基线 + 升级

- **状态**：接受
- **日期**：2026-12-01
- **决策者**：用户（grilling Q5/Q9 确认；SDK 事实核查支撑）

## 背景

Agent 引擎强绑定 opencode。官方 `@opencode/client`（2.4.3）为 SDK 化封装；事实核查结论：`Service.ensure()` 仅 spawn PATH 上的 `opencode serve --service`（无二进制分发、无下载逻辑），支持任意 `baseUrl`/headers，事件为 SSE（无重放），模型/凭证为 server 端资源（credential API）。

## 决策

1. **接入方式**：`@opencode/client` SDK + opencode HTTP API 之上的薄业务层；不 fork、不魔改 opencode；业务逻辑不重复实现引擎能力。
2. **二进制分发**：客户端安装包内置 opencode 官方二进制（按平台），主进程注入 PATH 供 SDK spawn；版本以 SDK 兼容谓词校验。
3. **升级通道**：应用内检查/下载/替换/回滚（可配置源，支持内网镜像）；超出 SDK 兼容窗口时提示升级客户端；同时支持「外部 server 模式」连接任意 opencode server。
4. **服务模式**：复用 SDK 的服务注册/探活机制（service.json），多客户端实例共享同一本地 server。

## 后果

- 客户端与 opencode 版本存在兼容窗口约束（SDK 与 server 同协议发版），「无限自由升级」不可行，升级体验设计须诚实告知。
- SSE 无重放 → 客户端必须实现「事件 + 快照刷新」兜底（converge 必查项）。
- 事件类型随上游演进 → shared 映射表与测试需具备登记-更新纪律。
