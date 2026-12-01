# IPC 契约：renderer ↔ main（001）

> renderer 仅通过 preload 暴露的 `window.riccon` 类型化 API 通信；所有通道在 main/ipc 注册白名单，未注册通道一律拒绝（NFR-002）。类型定义落 `packages/shared/src/ipc-contract.ts`，main/preload/renderer 三方共享。

## 调用通道（invoke/handle）

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `settings:get` | — | `AppSettingsView` | 返回脱敏设置（secret 仅返回 `hasSecret: boolean`） |
| `settings:update` | `AppSettingsPatch` | `AppSettingsView` | 白名单字段合并；敏感字段经 safeStorage 加密存储 |
| `privacy:setConsent` | `{telemetry?: boolean; crashReporting?: boolean}` | `AppSettingsView` | 更新同意状态 |
| `engine:getState` | — | `EngineRuntimeState` | 当前运行态（快照） |
| `engine:restart` | — | `EngineRuntimeState` | 手动重试/重启 |
| `engine:setMode` | `{mode: 'bundled'\|'external'; external?: ExternalServerInput}` | `{ok: boolean; state: EngineRuntimeState; error?: RError}` | 切换模式（先停旧后启新） |
| `engine:testConnection` | `ExternalServerInput` | `{ok: boolean; version?: string; error?: RError}` | 连通性测试（不改变当前模式） |
| `engine:checkCompat` | `{version?: string}` | `{compatible: boolean; current: string; min?: string; max?: string}` | 版本谓词校验 |
| `update:check` | `{target: 'app'\|'engine'}` | `UpdateCheckResult` | 拉取清单并比对（强制 HTTPS） |
| `update:install` | `{target: 'app'\|'engine'; version: string}` | `{accepted: boolean}` | 异步执行，进度经事件推送 |
| `update:rollback` | — | `{ok: boolean; state: EngineRuntimeState}` | 引擎回滚到 N-1 |
| `app:getInfo` | — | `{appVersion: string; platform: string; arch: string; engine?: {version: string; url: string}}` | 关于页信息 |
| `app:openLogs` | — | `{ok: boolean}` | 打开日志目录（T032/B8 新增，shared 与契约测试同步） |
| `update:apply` | — | `{ok: boolean}` | 已下载客户端更新的重启安装（quitAndInstall，用户显式确认；T039/B10 新增） |

事件通道（R2 同步）：

| 事件 | 载荷 | 触发 |
|---|---|---|
| `app:navigateSettings` | `{tab: 'engine'\|'update'\|'privacy'\|'about'}` | 应用菜单「关于」等导航至设置页签（T036/B9 新增） |
| `workspaces:list` | — | `WorkspaceRef[]` | 002 特性预留（本特性返回空/既有数据） |

## 事件通道（main → renderer，webContents.send）

| 事件 | 载荷 | 触发 |
|---|---|---|
| `engine:stateChanged` | `EngineRuntimeState` | 任一状态转换（starting/ready/failed/stopped） |
| `update:progress` | `{target: 'app'\|'engine'; phase: 'checking'\|'downloading'\|'verifying'\|'installing'\|'done'\|'failed'; percent?: number; error?: RError}` | 更新流程阶段 |
| `app:error` | `RError` | 全局错误（未归属具体调用的失败） |

## 错误契约

```ts
type RError = {
  code: 'ENGINE_START_FAILED' | 'ENGINE_INCOMPATIBLE' | 'ENGINE_MISSING' |
        'EXTERNAL_UNREACHABLE' | 'EXTERNAL_AUTH_FAILED' | 'UPDATE_CHECK_FAILED' |
        'UPDATE_DOWNLOAD_FAILED' | 'UPDATE_HASH_MISMATCH' | 'UPDATE_INSTALL_FAILED' |
        'SETTINGS_INVALID' | 'INTERNAL';
  message: string;        // 用户可读中文
  detail?: string;        // 诊断信息（日志可见，非主界面）
  action?: 'retry' | 'rollback' | 'openSettings' | 'openLogs';  // 建议下一步（FR-021）
}
```

## 补充类型（B2 落地口径，2026-12-01，以 `packages/shared/src/engine.ts` 为准）

- `UpdateCheckResult`: `{ target: 'app'|'engine'; available: boolean; currentVersion: string|null; latestVersion: string|null; compatible?: boolean; min?: string; max?: string; notes?: string }`
- `ExternalServerInput`: `{ url: string; authType: 'basic'|'bearer'|'header'; username?: string; headerName?: string; secret: string }` — `secret` 为 renderer→main 单向传输，永不回传（`AppSettingsView` 仅返回 `hasSecret`）
- `EngineCompatResult`: `{ compatible: boolean; current: string; min?: string; max?: string }`
- `EngineModeSwitchResult`: `{ ok: boolean; state: EngineRuntimeState; error?: RError }`
- `ConnectionTestResult`: `{ ok: boolean; version?: string; error?: RError }`
- 未注册/未知通道统一以 `INTERNAL` + 用户可读中文 message 返回（detail 不含内部栈）

## 约束

- 通道命名 `<域>:<动作>`；新增通道必须同步 shared 类型 + IPC 契约测试（横切清单命中）。
- `secretRef` 明文仅存在于 main 进程内存与 safeStorage API 调用；preload/renderer 不可见。
- 所有响应错误规范化为 `RError`（禁止裸异常穿进程边界）。
