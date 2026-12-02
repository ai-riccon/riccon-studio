## 概述

本仓库**没有统一的日志框架（无 winston/pino/bunyan/log4js 等）**。主进程内的调试输出直接使用 Node.js 内置的 `console.warn` / `console.error`，而唯一被工程化封装的日志能力是位于 `apps/desktop/src/main/settings/privacy.ts` 中的崩溃/诊断日志写入与滚动清理；此外 `event-bridge.ts` 定义了一个可注入的诊断日志接口用于记录未被消费的聊天事件。

## 关键文件

- `apps/desktop/src/main/settings/privacy.ts` — 崩溃日志目录、写入、滚动策略的核心实现（`CRASH_LOG_LIMITS`、`writeCrashLog`、`rotateCrashLogs`）
- `apps/desktop/src/main/index.ts` — 主进程入口，安装 `uncaughtException` / `unhandledRejection` 钩子并调用 `writeCrashLog`
- `apps/desktop/src/main/chat/event-bridge.ts` — 定义 `ChatEventLogEntry` / `ChatEventLogger` 接口及 `writeLog`，将未消费事件写诊断日志
- `apps/desktop/src/main/engine/lifecycle.ts` — 使用 `console.warn('[engine] ...')` 输出引擎加载失败、启动失败等警告
- `apps/desktop/src/main/ipc/update.ts`、`apps/desktop/src/main/updater/engine-update.ts` — 使用 `console.error` / `console.warn` 输出更新相关错误
- `scripts/fetch-engine.mjs`、`scripts/pack-smoke.mjs` — CLI 脚本中用 `console.error` 输出失败信息

## 架构与设计要点

### 1) 崩溃/诊断日志（工程化部分）

`privacy.ts` 暴露的结构化 API：

- `crashLogsDir(userDataDir)` → `<userData>/logs`
- `writeCrashLog(userDataDir, content, { name?, now?, limits? })` → 写出 ISO 时间戳前缀的文件名（如 `2025-01-01T00:00:00.000Z-main-uncaught.log`），随后执行滚动
- `rotateCrashLogs(...)` → 先按保留期删过期文件，再从最旧起按总量上限删除，返回 `{ removed, keptBytes }`
- `evaluatePrivacyPolicy(settings)` 与 `canCollectTelemetry` / `canCollectCrashReports` — 同意门控（`telemetryOptIn` / `crashReportingOptIn`），`crashUploadEnabled` 恒为 `false`（默认不上传）

滚动约束常量 `CRASH_LOG_LIMITS`：`maxTotalBytes = 100 * 1024 * 1024`（100MB）、`maxAgeDays = 7`。

在主进程中通过 `installCrashLogHandlers(userDataDir)` 注册：

```text
process.on('uncaughtException', ...) → writeCrashLog(userDataDir, `${timestamp} uncaughtException\nstack`, { name: 'main-uncaught' })
process.on('unhandledRejection', ...) → writeCrashLog(userDataDir, `${timestamp} unhandledRejection\ndetail`, { name: 'main-unhandled' })
```

注意：这两个钩子内部对 `writeCrashLog` 和后续 `.catch(() => undefined)` 都做了 fail-silent 处理，以避免二次异常影响应用退出。

### 2) 聊天事件诊断日志

`event-bridge.ts` 导出 `ChatEventLogEntry` 与 `ChatEventLogger` 两个纯接口：

- `ChatEventLogEntry` 字段：`type: string`、`reason: 'unknown-event' | 'invalid-payload' | 'invalid-envelope'`、可选 `sessionID`、可选 `at`
- `ChatEventLogger`：`log(entry)` → `void | Promise<void>`（异步友好）

当收到未知事件类型或已知但载荷非法时，`EngineEventBridge.writeLog` 通过 `this.options.logger` 发出；若 logger 未注入则静默跳过，且日志写入失败绝不中断事件订阅循环。

### 3) 直接 console 输出

除上述两条路径外，模块内其他警告信息直接使用 `console.warn` / `console.error`，例如 `[engine] SDK 模块加载失败:`、`[engine] 引擎定位失败:`、`[engine] 启动失败:`、`[ipc] update.*` 以及 CLI 脚本中的 `[fetch-engine]`、`[pack-smoke]` 前缀。这些输出随 Electron 主进程 stdout/stderr 流向，**没有统一级别、结构化字段或 sink 路由**。

## 约定与约束

以下均为代码实际体现的约定/事实（非设计目标断言）：

1. **崩溃日志位置固定**：`userData/logs/`（见 `privacy.ts` 的 `crashLogsDir`）。
2. **文件名格式**：ISO 时间戳替换冒号/点 + `-` + 安全后缀（`name` 经 `/[^A-Za-z0-9._-]/g` 净化）+ `.log`（见 `privacy.ts` 的 `logFileName`）。
3. **滚动顺序**：`rotateCrashLogs` 先按 mtime 移除超过 `maxAgeDays` 的文件，再排序从最旧到最新，逐个累积 `keptBytes`，超出 `maxTotalBytes` 后追加删除（见 `privacy.ts`）。
4. **默认上限**：`CRASH_LOG_LIMITS` 常量定义为 `maxTotalBytes: 100 * 1024 * 1024`、`maxAgeDays: 7`（`privacy.ts`）。
5. **上传始终关闭**：`evaluatePrivacyPolicy` 中 `crashUploadEnabled` 硬编码为 `false`（`privacy.ts`）。
6. **未消费事件日志字段**：必须包含 `type` 与 `reason`，可选携带上游剥离出的 `sessionID`（见 `event-bridge.ts` 的 `readEnvelope` / `writeLog`）。
7. **日志不可失败原则**：`writeLog` 以 try/catch + `.catch(() => undefined)` 包裹，确保日志失败不影响事件订阅循环（`event-bridge.ts`）。
8. **崩溃钩子不可失败原则**：`uncaughtException` / `unhandledRejection` 处理器内部对 `writeCrashLog` 的结果 `.catch(() => undefined)`（`index.ts`）。
9. **日志不含凭证**：`event-bridge.ts` 注释声明“日志绝不含 headers/secret”；实际实现只记录事件类型、原因与剥离后的 `sessionID`（见 `readEnvelope`）。
10. **测试可注入**：`ChatEventBridgeOptions.logger` 为可选注入字段（`event-bridge.ts`）；`writeCrashLog` 支持 `limits` 与 `now` 覆盖，便于测试（参见 `settings/__tests__/privacy.test.ts` 中对 `writeCrashLog` 的用例）。

### 尚未实现的观察

- 仓库**不存在**全局 Logger 类、日志等级配置文件、sink 注册表或集中式初始化逻辑。`event-bridge.ts` 的 `logger` 选项目前是 `undefined`（未在 `createChatEventBridge` 调用处提供），因此 `writeLog` 分支会静默丢弃所有诊断事件——即该接口目前只是预留扩展点，未实际产出日志文件。
- 生产构建未对控制台输出做重定向/脱敏，`console.warn`/`console.error` 走宿主进程标准流。