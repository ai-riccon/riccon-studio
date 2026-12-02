# API 与契约参考

<cite>
**本文引用的文件**   
- [packages/shared/src/ipc-contract.ts](file://packages/shared/src/ippc-contract.ts)
- [packages/shared/src/engine.ts](file://packages/shared/src/engine.ts)
- [packages/shared/src/chat.ts](file://packages/shared/src/chat.ts)
- [packages/shared/src/chat-events.ts](file://packages/shared/src/chat-events.ts)
- [apps/desktop/src/preload/bridge.ts](file://apps/desktop/src/preload/bridge.ts)
- [apps/desktop/src/preload/index.ts](file://apps/desktop/src/preload/index.ts)
- [apps/desktop/src/preload/global.d.ts](file://apps/desktop/src/preload/global.d.ts)
- [apps/desktop/src/main/ipc/app.ts](file://apps/desktop/src/main/ipc/app.ts)
- [apps/desktop/src/main/ipc/chat.ts](file://apps/desktop/src/main/ipc/chat.ts)
- [apps/desktop/src/main/ipc/engine.ts](file://apps/desktop/src/main/ipc/engine.ts)
- [apps/desktop/src/main/ipc/update.ts](file://apps/desktop/src/main/ipc/update.ts)
- [apps/desktop/src/main/ipc/workspace.ts](file://apps/desktop/src/main/ipc/workspace.ts)
- [apps/desktop/src/main/workspace/service.ts](file://apps/desktop/src/main/workspace/service.ts)
- [specs/001-desktop-shell/contracts/ipc-contract.md](file://specs/001-desktop-shell/contracts/ipc-contract.md)
</cite>

## 目录
1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细接口说明](#详细接口说明)
6. [依赖关系分析](#依赖关系分析)
7. [性能与并发约束](#性能与并发约束)
8. [版本兼容与调试](#版本兼容与调试)
9. [故障排查指南](#故障排查指南)
10. [结论](#结论)

## 引言
本文是 Riccon Studio 公开通信接口的集中参考，面向在渲染进程或外部插件中调用桌面端能力的开发者。它覆盖两部分内容：

1. `preload` 暴露的 `window.riccon`（即 `RicconBridge`）Typed Bridge 方法。
2. main 进程的 IPC channel 契约，包括请求、响应、事件订阅、错误码和异步语义。

唯一事实源是 `packages/shared/src/ipc-contract.ts`；若 main 或 preload 的实现与其不一致，文档会明确指出并给出修复建议。对于不在该契约中的实现细节（如日志文件路径、引擎二进制路径），本参考只描述其对外可见行为，不会泄露内部实现机密。

本参考不复制具体代码片段；所有实现定位通过文件路径与行号标注。

## 项目结构
桌面应用分为三层职责：

- **packages/shared**：纯类型和纯函数契约包，被 preload、main、renderer 共同消费，确保三方对通道名、载荷和错误码理解一致。
- **apps/desktop/src/preload**：将 Electron `ipcRenderer` 封装为类型安全的 `window.riccon`，禁止直接向渲染进程暴露原始 IPC。
- **apps/desktop/src/main/ipc**：按业务域注册 IPC handler；最终由 `IpcRegistry` 进行白名单校验、统一转发和错误归一化。

```mermaid
graph TB
  Renderer["渲染进程<br/>业务逻辑"] --> Preload["Preload 桥接层<br/>window.riccon"]
  Preload --> IpcRenderer["Electron ipcRenderer"]
  IpcRenderer --> MainIndex["主进程入口<br/>main/index.ts"]
  MainIndex --> Registry["IPC 注册中心"]
  Registry --> AppIpc["app:*"]
  Registry --> ChatIpc["chat:*"]
  Registry --> EngineIpc["engine:*"]
  Registry --> UpdateIpc["update:*"]
  Registry --> WorkspaceIpc["workspaces:*"]
  ChatIpc --> Gateway["聊天网关"]
  ChatIpc --> Permissions["权限服务"]
  ChatIpc --> Attachments["附件服务"]
  EngineIpc --> Lifecycle["引擎生命周期"]
  EngineIpc --> ModeController["模式控制器"]
  UpdateIpc --> Updater["更新管理器"]
  WorkspaceIpc --> WorkspaceService["工作空间服务"]
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:10-193](file://apps/desktop/src/preload/bridge.ts#L10-L193)
- [apps/desktop/src/preload/index.ts:8-24](file://apps/desktop/src/preload/index.ts#L8-L24)
- [apps/desktop/src/main/ipc/chat.ts:19-130](file://apps/desktop/src/main/ipc/chat.ts#L19-L130)
- [apps/desktop/src/main/ipc/engine.ts:17-76](file://apps/desktop/src/main/ipc/engine.ts#L17-L76)
- [apps/desktop/src/main/ipc/update.ts:201-390](file://apps/desktop/src/main/ipc/update.ts#L201-L390)
- [apps/desktop/src/main/ipc/workspace.ts:26-51](file://apps/desktop/src/main/ipc/workspace.ts#L26-L51)

**小节来源**
- [apps/desktop/src/preload/index.ts:8-24](file://apps/desktop/src/preload/index.ts#L8-L24)
- [apps/desktop/src/main/index.ts:24-46](file://apps/desktop/src/main/index.ts#L24-L46)

## 核心组件
### `window.riccon` 与 `RicconBridge`
`window.riccon` 是渲染进程访问桌面能力的唯一入口，对象结构如下：

| 命名空间 | 暴露的方法组 | 作用 |
|---|---|---|
| `settings` | `get()`、`update(patch)` | 读取/更新应用设置；返回脱敏视图。 |
| `privacy` | `setConsent(consent)` | 设置遥测、崩溃上报同意状态。 |
| `engine` | `getState()`、`restart()`、`setMode(input)`、`testConnection(input)`、`checkCompat(input)` | 查询和切换引擎模式、测试外部 server。 |
| `update` | `check(input)`、`install(input)`、`rollback()`、`apply()` | 检查安装客户端/引擎更新。 |
| `app` | `getInfo()`、`openLogs()` | 获取应用信息；打开本地日志目录。 |
| `workspaces` | `list()`、`getState()`、`openDialog()`、`add()`、`remove()`、`setActive()`、`setActiveSession()` | 管理最近工作空间和当前活跃会话。 |
| `chat` | `listSessions()`、`createSession()`、`updateSession()`、`deleteSession()`、`listMessages()`、`sendPrompt()`、`interrupt()`、`refresh()`、权限相关方法、`pickAttachments()`、`getConnection()` | 002 特性下的会话、消息、权限、附件和连接查询。 |
| 事件订阅 | `onEngineStateChanged`、`onUpdateProgress`、`onAppError`、`onNavigateSettings`、`onChatEvents`、`onChatConnection` | 订阅主进程推送到渲染进程的事件。 |

调用方法返回值统一包装为 `IpcReply<T>`，即成功值 `T` 或规范化 `RError`。preload 不捕获或改写 main 返回的错误对象，因此上层必须检测返回值是否为 `RError`，不能依赖 try/catch 捕获业务失败。

```mermaid
sequenceDiagram
  participant Renderer as "渲染进程"
  participant Bridge as "RicconBridge"
  participant Ipc as "ipcRenderer.invoke"
  participant Main as "主进程 RPC 处理器"

  Renderer->>Bridge: "调用 workspace.chat.refresh()"
  Bridge->>Ipc: "invoke('chat:refresh', payload)"
  Ipc-->>Main: "转发通道与载荷"
  Main-->>Bridge: "Promise.resolve(response | RError)"
  Bridge-->>Renderer: "返回 response 或 RError"
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:80-193](file://apps/desktop/src/preload/bridge.ts#L80-L193)
- [apps/desktop/src/preload/index.ts:10-23](file://apps/desktop/src/preload/index.ts#L10-L23)

**小节来源**
- [apps/desktop/src/preload/bridge.ts:27-193](file://apps/desktop/src/preload/bridge.ts#L27-L193)
- [apps/desktop/src/preload/global.d.ts:1-13](file://apps/desktop/src/preload/global.d.ts#L1-L13)

## 架构总览
整个 IPC 通信遵循以下设计：

1. **单事实源**：`ipc-contract.ts` 同时定义 `IpcInvokeMap`、`IpcEventMap` 和常量列表 `IPC_INVOKE_CHANNELS`。preload 与 main 都依赖此文件，而不是各自维护通道名。
2. **预加载白名单**：preload 通过 `contextBridge.exposeInMainWorld('riccon', bridge)` 只暴露 `RicconBridge`；renderer 看不到 `ipcRenderer`。
3. **main 注册式路由**：每个域通过 `registerXxxIpc(registry, deps)` 注入 handler，并由 `IpcRegistry.register(channel, handler)` 集中管理。
4. **错误归一化**：共享层定义 `RError` 和 `isRError` 判定工具；异常不应跨越进程边界，应由 main 转成 `RError`。

```mermaid
classDiagram
  class IpcInvokeChannel { "IPC 调用通道枚举键" }
  class IpcEventChannel { "IPC 事件通道枚举键" }
  class IpcInvokeMap { "通道 -> { request; response }" }
  class IpcEventMap { "通道 -> 载荷类型" }
  class RicconBridge { "window.riccon 公开接口" }
  class EngineRuntimeState { "引擎运行快照" }
  class ChatSnapshotView { "聊天快照" }
  class WorkspaceStateView { "工作空间快照" }
  class RError { "标准化错误" }

  IpcInvokeMap --> IpcInvokeChannel
  IpcEventMap --> IpcEventChannel
  RicconBridge --> IpcInvokeChannel : "映射到"
  EngineRuntimeState --> RError : "error 字段复用"
  ChatSnapshotView --> RError : "间接包含错误语义"
  WorkspaceStateView --> WorkspaceRef : "引用最近工作空间"
```

**图示来源**
- [packages/shared/src/ipc-contract.ts:24-200](file://packages/shared/src/ipc-contract.ts#L24-L200)
- [apps/desktop/src/preload/bridge.ts:55-177](file://apps/desktop/src/preload/bridge.ts#L55-L177)
- [packages/shared/src/engine.ts:13-69](file://packages/shared/src/engine.ts#L13-L69)
- [packages/shared/src/chat.ts:40-169](file://packages/shared/src/chat.ts#L40-L169)

**小节来源**
- [packages/shared/src/ipc-contract.ts:1-200](file://packages/shared/src/ipc-contract.ts#L1-L200)
- [apps/desktop/src/preload/bridge.ts:10-60](file://apps/desktop/src/preload/bridge.ts#L10-L60)

## 详细接口说明

### 调用结果模型 `IpcReply<T>`
渲染进程对所有 `window.riccon.*` 调用都应处理两种结果：

| 情形 | 表现形式 | 处理方式 |
|---|---|---|
| 正常成功 | 目标类型值 `T` | 直接读取。 |
| 业务失败 | `RError` | 读取 `code`、`message`、可选 `action`，不做裸异常冒泡。 |

```mermaid
flowchart TD
  Call["调用 window.riccon.*"] --> Await["等待 Promise 解析"]
  Await --> Success{"返回值是否 RError？"}
  Success -->|"否"| UseData["使用业务数据"]
  Success -->|"是"| HandleError["显示 message 并按 action 决定下一步"]
  UseData --> End(["结束"])
  HandleError --> End
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:35-46](file://apps/desktop/src/preload/bridge.ts#L35-L46)

**小节来源**
- [apps/desktop/src/preload/bridge.ts:35-46](file://apps/desktop/src/preload/bridge.ts#L35-L46)

### Settings 与 Privacy
#### `settings:get`
- 用途：读取脱敏后的配置视图。
- 入参：无。
- 返回值：`AppSettingsView` 或 `RError`。
- 语义：安全字段（如外部 server secret）不会暴露明文，仅暴露 `hasSecret` 布尔值。
- 示例调用：调用后检查是否为 `RError`，再读取 `schemaVersion`、`engine.mode`、`update.channel` 等视图字段。
- 约束：设置是持久化资源；频繁读写应合并批处理。

#### `settings:update`
- 用途：以白名单字段合并方式更新设置。
- 入参：`AppSettingsPatch`；支持 `update`、`privacy`、`engine`、`externalServer` 子集合。
- 返回值：新的 `AppSettingsView` 或 `RError`。
- 敏感字段：`externalServer.secret` 可传入一次性的明文 secret，但主进程加密存储后不回传。
- 约束：renderer 不得假设 `activeVersion` 或 `previousVersion` 始终可见；它们仅供 main 内部持久化使用。

#### `privacy:setConsent`
- 用途：更新遥测与崩溃上报同意项。
- 入参：`{ telemetry?: boolean; crashReporting?: boolean }`。
- 返回值：`AppSettingsView` 或 `RError`。

```mermaid
sequenceDiagram
  participant UI as "设置界面"
  participant Bridge as "RicconBridge.settings.update"
  participant Ipc as "ipcRenderer.invoke"
  participant Main as "SettingsStore / safeStorage"

  UI->>Bridge: "update(patch)"
  Bridge->>Ipc: "'settings:update'"
  Ipc-->>Main: "白名单过滤 + 加密保存"
  Main-->>Bridge: "AppSettingsView 或 RError"
  Bridge-->>UI: "刷新设置面板"
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:97-108](file://apps/desktop/src/preload/bridge.ts#L97-L108)
- [packages/shared/src/engine.ts:83-127](file://packages/shared/src/engine.ts#L83-L127)

**小节来源**
- [packages/shared/src/ipc-contract.ts:24-46](file://packages/shared/src/ipc-contract.ts#L24-L46)
- [packages/shared/src/engine.ts:63-127](file://packages/shared/src/engine.ts#L63-L127)

### Engine 领域
#### `engine:getState`
- 用途：读取引擎当前运行快照，包含状态、模式、URL、版本、重启次数及可能错误。
- 入参：无。
- 返回值：`EngineRuntimeState` 或 `RError`。
- 推荐用法：用于首次渲染、模式切换后刷新 UI 和日志按钮展示。

#### `engine:restart`
- 用途：触发引擎重启；bundled 模式会重启内置引擎，external 模式会重新探测外部 server。
- 入参：无。
- 返回值：`EngineRuntimeState` 或 `RError`。
- 约束：不要频繁重复调用，应在用户显式重试时触发。

#### `engine:setMode`
- 用途：在 bundled 与 external 之间切换模式。
- 入参：
  - `mode`: `'bundled'` 或 `'external'`
  - `external`：当 mode 为 `'external'` 时的服务器输入，必须包含 `url`、`authType`、`secret` 等。
- 返回值：`EngineModeSwitchResult` 或 `RError`。
- 关键约束：
  - external 模式下，若无 `external` 配置，返回失败并建议跳转设置页。
  - 引擎更新进行中时不允许切换到 external，会返回 `UPDATE_INSTALL_FAILED` 类错误。
  - 模式切换成功时，主进程会广播 `engine:stateChanged` 事件。

```mermaid
flowchart TD
  Start["engine:setMode(mode)"] --> CheckExternal{"是否 external？"}
  CheckExternal -->|"是"| ValidateInput{"是否提供完整 external 配置？"}
  ValidateInput -->|"否"| ReturnInvalid["返回 SETTINGS_INVALID 或 UPDATE_INSTALL_FAILED"]
  ValidateInput -->|"是"| SwitchExternal["测试连通 → 停止内置 → 持久化 → 更新状态"]
  CheckExternal -->|"否"| SwitchBundled["持久化 → 启动内置引擎"]
  SwitchExternal --> ResultExt{"外部 server 就绪？"}
  ResultExt -->|"是"| ReturnSuccessExt["返回 ok=true 和 ready 状态"]
  ResultExt -->|"否"| ReturnErrorExt["返回 ok=false 和 error"]
  SwitchBundled --> ResultBundled{"引擎启动就绪？"}
  ResultBundled -->|"是"| ReturnSuccessBundled["返回 ok=true 和 ready 状态"]
  ResultBundled -->|"否"| ReturnErrorBundled["返回 ENGINE_START_FAILED"]
```

**图示来源**
- [apps/desktop/src/main/ipc/engine.ts:118-200](file://apps/desktop/src/main/ipc/engine.ts#L118-L200)
- [apps/desktop/src/main/ipc/update.ts:24-46](file://apps/desktop/src/main/ipc/update.ts#L24-L46)

#### `engine:testConnection`
- 用途：测试外部 server 连通性，不影响当前活动模式。
- 入参：`ExternalServerInput`。
- 返回值：`ConnectionTestResult` 或 `RError`。
- 适用场景：用户在切换模式前预览连接质量。

#### `engine:checkCompat`
- 用途：判断指定引擎版本是否与当前环境兼容。
- 入参：`{ version?: string }`。
- 返回值：`EngineCompatResult` 或 `RError`。

**小节来源**
- [packages/shared/src/ipc-contract.ts:40-59](file://packages/shared/src/ipc-contract.ts#L40-L59)
- [packages/shared/src/engine.ts:133-168](file://packages/shared/src/engine.ts#L133-L168)
- [apps/desktop/src/main/ipc/engine.ts:38-117](file://apps/desktop/src/main/ipc/engine.ts#L38-L117)

### Update 领域
#### `update:check`
- 入参：`{ target: 'app' | 'engine' }`。
- 返回值：`UpdateCheckResult` 或 `RError`。
- 注意：external 模式下引擎更新检查不可用；客户端自身更新可能在后续版本提供，当前可能返回未实现的提示。
- 推荐用法：初始化页面拉取一次，用户点击“检查更新”时再次触发。

#### `update:install`
- 入参：`{ target: 'app' | 'engine'; version: string }`。
- 返回值：`{ accepted: boolean }` 或 `RError`。
- 重要语义：
  - 该方法立即返回，真正更新在后台执行。
  - 进度通过 `update:progress` 事件推送。
  - engine 模式为 external 时被拒绝。
  - update 通道为 `disabled` 或被禁用时被拒绝。
  - 更新成功后会尝试自动重启引擎；若重启失败，最后一条进度事件标记 `failed` 并提供诊断消息。
- 并发约束：安装/回滚期间持有进程内锁，防止与模式切换互相影响。

#### `update:rollback`
- 用途：将引擎回滚到 N-1 版本。
- 入参：无。
- 返回值：`UpdateRollbackResult` 或 `RError`。
- 约束：
  - external 模式下禁止回滚。
  - 回滚完成后会自动重启引擎；若重启失败则抛错并带 `UPDATE_INSTALL_FAILED` 语义。
  - 返回值的 `ok` 表示回滚步骤本身；`state` 反映当前引擎状态。

#### `update:apply`
- 用途：用户确认已下载的客户端更新，应用将重启安装。
- 入参：无。
- 返回值：`{ ok: boolean }` 或 `RError`。
- 注意：仅适用于客户端自身更新流程，不适用于引擎更新。

```mermaid
sequenceDiagram
  participant UI as "更新界面"
  participant Bridge as "RicconBridge.update.install"
  participant Ipc as "ipcRenderer.invoke"
  participant Main as "EngineUpdater"
  participant Renderer as "订阅方"

  UI->>Bridge: "install({ target: 'engine'; version })"
  Bridge->>Ipc: "'update:install'"
  Ipc-->>Renderer: "update:progress { checking/downloading/verifying/installing }"
  Ipc-->>Renderer: "update:progress { done | failed }"
  Ipc-->>Bridge: "{ accepted: true } 或 RError"
  Bridge-->>UI: "根据 accepted 和事件驱动更新 UI"
```

**图示来源**
- [apps/desktop/src/main/ipc/update.ts:204-338](file://apps/desktop/src/main/ipc/update.ts#L204-L338)

**小节来源**
- [packages/shared/src/ipc-contract.ts:55-66](file://packages/shared/src/ipc-contract.ts#L55-L66)
- [apps/desktop/src/main/ipc/update.ts:204-390](file://apps/desktop/src/main/ipc/update.ts#L204-L390)

### App 诊断接口
#### `app:getInfo`
- 用途：供 About 页面展示应用版本、平台、架构和引擎信息。
- 入参：无。
- 返回值：`AppInfo` 或 `RError`。

#### `app:openLogs`
- 用途：打开 userData/logs 目录。
- 入参：无。
- 返回值：`{ ok: boolean }` 或 `RError`。
- 建议组合：当发生未知错误且 `action` 为 `openLogs` 时展示“查看日志”按钮。

**小节来源**
- [packages/shared/src/ipc-contract.ts:66-70](file://packages/shared/src/ipc-contract.ts#L66-L70)
- [apps/desktop/src/main/ipc/app.ts:12-23](file://apps/desktop/src/main/ipc/app.ts#L12-L23)

### Workspaces 工作空间接口
#### `workspaces:list`
- 用途：返回最近工作空间列表。
- 返回值：`WorkspaceRef[]` 或 `RError`。
- 上限：最多保留 `MAX_WORKSPACES`（当前默认 10）。

#### `workspaces:getState`
- 用途：一次性读取工作空间列表、活跃工作空间目录、以及各工作空间的活跃 session。
- 返回值：`WorkspaceStateView` 或 `RError`。

#### `workspaces:openDialog`
- 用途：弹出原生目录选择对话框。
- 入参：无。
- 返回值：
  - 选择有效目录：新增/置顶工作空间并返回新 `WorkspaceStateView`。
  - 取消选择：返回 `null`。
- 约定：渲染进程必须区分成功视图与 `null`。

#### `workspaces:add`、`workspaces:remove`、`workspaces:setActive`
- 入参：均为 `{ path: string }`。
- 返回值：`WorkspaceStateView` 或 `RError`。
- 约束：
  - 目录不存在、不是目录或不可读：返回 `WORKSPACE_INVALID`。
  - 目标路径不在最近列表中：返回 `WORKSPACE_NOT_FOUND`。

#### `workspaces:setActiveSession`
- 用途：设置某个工作空间下当前活跃会话。
- 入参：`{ workspacePath: string; sessionID: string | null }`。
- 返回值：`{ ok: boolean }` 或 `RError`。
- 注意：`sessionID` 可为空，表示清除该工作空间的活跃会话选择。

```mermaid
flowchart TD
  OpenDialog["workspaces:openDialog"] --> Choose{"用户是否选择目录？"}
  Choose -->|"否"| NullResponse["返回 null"]
  Choose -->|"是"| Add["校验并添加工作空间"]
  Add --> Valid{"目录合法？"}
  Valid -->|"否"| WorkspaceInvalid["返回 WORKSPACE_INVALID"]
  Valid -->|"是"| StateView["返回 WorkspaceStateView"]
```

**图示来源**
- [apps/desktop/src/main/ipc/workspace.ts:29-51](file://apps/desktop/src/main/ipc/workspace.ts#L29-L51)
- [apps/desktop/src/main/workspace/service.ts:114-157](file://apps/desktop/src/main/workspace/service.ts#L114-L157)

**小节来源**
- [packages/shared/src/ipc-contract.ts:72-90](file://packages/shared/src/ipc-contract.ts#L72-L90)
- [apps/desktop/src/main/ipc/workspace.ts:26-51](file://apps/desktop/src/main/ipc/workspace.ts#L26-L51)
- [apps/desktop/src/main/workspace/service.ts:18-51](file://apps/desktop/src/main/workspace/service.ts#L18-L51)

### Chat 会话与消息接口
Chat 接口数量较多，建议按操作阶段拆分使用。

| 分类 | 接口 | 用途 | 入参要点 | 返回值 |
|---|---|---|---|---|
| 会话列表 | `chat:listSessions` | 分页列出会话 | `directory` 必填；可选 `search`、`archived`、`cursor`、`limit` | `SessionPageView` 或 `RError` |
| 会话操作 | `chat:createSession` | 创建会话 | `directory`、可选 `title` | `SessionView` 或 `RError` |
| 会话操作 | `chat:updateSession` | 修改标题/归档状态 | `sessionID`、可选 `title`、`archived` | `SessionView` 或 `RError` |
| 会话删除 | `chat:deleteSession` | 删除会话 | `sessionID` | `{ ok: boolean }` 或 `RError` |
| 消息分页 | `chat:listMessages` | 分页加载消息 | `sessionID`、可选 `cursor`、`limit` | `MessagePageView` 或 `RError` |
| 发送消息 | `chat:sendPrompt` | 向会话发送文本或附件 | `sessionID`、`text`、可选 `files`、`delivery` | `{ accepted: boolean }` 或 `RError` |
| 中断 | `chat:interrupt` | 中断当前执行 | `sessionID` | `{ ok: boolean }` 或 `RError` |
| 刷新 | `chat:refresh` | 组合获取会话、消息、待处理权限和连接状态 | `directory`，可选 `sessionID` | `ChatSnapshotView` 或 `RError` |
| 权限 | `chat:listPendingPermissions` | 查询待审批权限 | `directory` | `PermissionRequestView[]` 或 `RError` |
| 权限决策 | `chat:replyPermission` | 授予或拒绝权限 | `sessionID`、`requestID`、`decision`、可选 `message` | `{ ok: boolean }` 或 `RError` |
| 已存权限 | `chat:listSavedPermissions` | 查询已保存权限规则 | `directory` | `SavedPermissionView[]` 或 `RError` |
| 删除已存权限 | `chat:removeSavedPermission` | 删除一条已存权限规则 | `id` | `{ ok: boolean }` 或 `RError` |
| 附件选择 | `chat:pickAttachments` | 打开附件选择对话框 | `workspacePath` | `AttachmentRef[]` 或 `RError` |
| 连接状态 | `chat:getConnection` | 获取连接观察状态 | 无 | `ChatConnectionState` 或 `RError` |

重点说明：

- `chat:listSessions`、`chat:listMessages`、`chat:refresh` 是主要的数据入口。列表通常分页返回 `cursor`，前端需在下一页携带同一 cursor。
- `chat:sendPrompt` 并不承诺立刻生成消息；它返回 `accepted` 表示消息进入队列或被接受，实际结果由事件流补全。
- `chat:refresh` 会并行获取会话列表和权限摘要，并在附加 `sessionID` 时额外拉取该会话的消息和活跃会话详情。如果会话在并发过程中被删除，它会静默视为没有激活会话，而不是把业务错误抛给渲染进程。
- `chat:pickAttachments` 要求非空 `workspacePath`，否则会被归一化为非法输入错误。
- `chat:getConnection` 只暴露连接观察状态，不包含认证凭据。

```mermaid
sequenceDiagram
  participant SessionList as "会话列表界面"
  participant ChatBridge as "RicconBridge.chat.refresh"
  participant Ipc as "ipcRenderer.invoke"
  participant Gateway as "ChatGateway"
  participant PermissionSvc as "PermissionService"

  SessionList->>ChatBridge: "refresh({ directory })"
  ChatBridge->>Ipc: "'chat:refresh'"
  Ipc-->>Gateway: "listSessions(directory)"
  Ipc-->>PermissionSvc: "summarize(directory)"
  alt 指定了 sessionID
    Ipc-->>Gateway: "listMessages(sessionID)"
  end
  Ipc-->>ChatBridge: "ChatSnapshotView"
  ChatBridge-->>SessionList: "刷新会话与消息 UI"
```

**图示来源**
- [apps/desktop/src/main/ipc/chat.ts:47-88](file://apps/desktop/src/main/ipc/chat.ts#L47-L88)

**小节来源**
- [packages/shared/src/ipc-contract.ts:90-135](file://packages/shared/src/ipc-contract.ts#L90-L135)
- [apps/desktop/src/main/ipc/chat.ts:19-130](file://apps/desktop/src/main/ipc/chat.ts#L19-L130)

### 事件订阅
所有事件订阅均从 `window.riccon` 暴露，不使用原生的 `ipcRenderer.on`。每种订阅返回一个注销函数。

| 订阅方法 | 事件通道 | 载荷 | 典型使用 |
|---|---|---|---|
| `onEngineStateChanged(listener)` | `engine:stateChanged` | `EngineRuntimeState` | 渲染引擎面板状态栏、错误徽章。 |
| `onUpdateProgress(listener)` | `update:progress` | `UpdateProgress` | 显示安装进度条和阶段性消息。 |
| `onAppError(listener)` | `app:error` | `RError` | 全局错误兜底通知。 |
| `onNavigateSettings(listener)` | `app:navigateSettings` | `{ tab: SettingsTab }` | 菜单或命令跳转到引擎、更新、隐私或关于页。 |
| `onChatEvents(listener)` | `chat:events` | `ChatEventBatch` | 增量更新消息、工具调用、会话运行状态。 |
| `onChatConnection(listener)` | `chat:connection` | `ChatConnectionState` | 显示连接状态横幅。 |

事件批量语义：

- `chat:events` 使用 `ChatEventBatch`，包含单调递增的 `seq` 和 `events` 数组。
- 批大小受限制，单次最多 200 条，时间窗口约 16ms。
- 断档（seq 不连续）时，main 侧会主动触发 `chat:refresh` 来恢复一致性。
- 订阅回调应幂等并避免重型计算，因为事件可能在高频更新中出现。

```mermaid
sequenceDiagram
  participant Main as "主进程事件桥"
  participant Broadcast as "electron webContents.send"
  participant Renderer as "渲染进程"
  participant Bridge as "RicconBridge 订阅者"

  Main->>Broadcast: "send('chat:events', batch)"
  Broadcast-->>Renderer: "传递批事件"
  Renderer->>Bridge: "onChatEvents(batch)"
  Bridge-->>Renderer: "逐条应用到 UI 状态"
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:179-193](file://apps/desktop/src/preload/bridge.ts#L179-L193)
- [packages/shared/src/ipc-contract.ts:172-187](file://packages/shared/src/ipc-contract.ts#L172-L187)

**小节来源**
- [packages/shared/src/ipc-contract.ts:169-200](file://packages/shared/src/ipc-contract.ts#L169-L200)
- [apps/desktop/src/preload/bridge.ts:179-193](file://apps/desktop/src/preload/bridge.ts#L179-L193)

### 标准错误码
`RError.code` 是跨进程统一的可编程错误标识，允许 UI 根据策略行动：

| 错误码 | 含义 | 常见来源 | 建议动作 |
|---|---|---|---|
| `ENGINE_START_FAILED` | 引擎无法启动或重启失败 | bundled 模式启动、更新后重启 | retry 或 openLogs |
| `ENGINE_INCOMPATIBLE` | 引擎版本与客户端不兼容 | 版本兼容性检查 | openSettings |
| `ENGINE_MISSING` | 找不到必需引擎 | 未安装或安装损坏 | reinstall/openLogs |
| `EXTERNAL_UNREACHABLE` | 外部 server 不可达或未配置 | external 模式 | openSettings |
| `EXTERNAL_AUTH_FAILED` | 外部 server 认证失败 | external auth 配置错误 | openSettings |
| `UPDATE_CHECK_FAILED` / `UPDATE_DOWNLOAD_FAILED` / `UPDATE_HASH_MISMATCH` | 更新元数据拉取、下载或哈希校验失败 | update:check / update:install | retry |
| `UPDATE_INSTALL_FAILED` | 更新安装、回滚或安装后重启失败 | update:install / update:rollback | retry |
| `SETTINGS_INVALID` | 设置缺少必填字段或非法 | settings、external server、manifestUrl | openSettings |
| `INTERNAL` | 未注册通道或内部错误 | 通道白名单或意外异常 | openLogs |
| `WORKSPACE_INVALID` | 工作空间目录无效 | workspaces:add/setActive/remove | 清理/重新选择 |
| `WORKSPACE_NOT_FOUND` | 路径不在最近列表中 | workspaces 操作 | 先 openDialog 或 add |
| `CHAT_ENGINE_UNAVAILABLE` | 聊天所需引擎不可用 | chat 会话/消息操作 | 检查 engine 状态 |
| `CHAT_SESSION_NOT_FOUND` | 会话不存在或已被删除 | 会话列表/消息/刷新 | 重建列表 |
| `CHAT_PERMISSION_NOT_FOUND` | 权限规则不存在 | 删除已存权限 | 刷新权限列表 |
| `ATTACHMENT_INVALID` | 附件引用无效 | pickAttachments/发送流程 | 清空附件列表 |
| `CHAT_INVALID_INPUT` | 参数校验失败 | chat IPC 输入校验 | 提示输入格式错误 |

```mermaid
flowchart TD
  ErrorValue{"收到 RError"} --> Code{"code 是什么？"}
  Code -->|"SETTINGS_INVALID / EXTERNAL_UNREACHABLE / EXTERNAL_AUTH_FAILED"| ShowSettings["提示打开设置页"]
  Code -->|"UPDATE_* / ENGINE_*"| RetryOrLogs["retry 或 openLogs"]
  Code -->|"WORKSPACE_*"| FixWorkspace["修复/重新选择工作空间"]
  Code -->|"CHAT_*"| FixSession["检查会话或权限上下文"]
  Code -->|"INTERNAL"| OpenLogs["记录日志并上报问题"]
```

**图示来源**
- [packages/shared/src/engine.ts:13-33](file://packages/shared/src/engine.ts#L13-L33)

**小节来源**
- [packages/shared/src/engine.ts:13-33](file://packages/shared/src/engine.ts#L13-L33)
- [specs/001-desktop-shell/contracts/ipc-contract.md:49-66](file://specs/001-desktop-shell/contracts/ipc-contract.md#L49-L66)

## 依赖关系分析
main 侧 IPC 模块呈现明显的领域分层：

- `ipc/app.ts`：最小诊断能力。
- `ipc/engine.ts`：封装引擎状态与模式控制，并负责 `engine:stateChanged` 广播。
- `ipc/update.ts`：封装客户端与引擎更新流程，并持有 `sharedEngineUpdateLock`。
- `ipc/workspace.ts`：薄壳，委派给 `workspace/service.ts`。
- `ipc/chat.ts`：组合 `ChatGateway`、`PermissionService`、`AttachmentService` 和 `eventBridge.getState()`。

```mermaid
graph LR
  MainIndex["main/index.ts"] --> AppIpc["ipc/app.ts"]
  MainIndex --> EngineIpc["ipc/engine.ts"]
  MainIndex --> UpdateIpc["ipc/update.ts"]
  MainIndex --> WorkspaceIpc["ipc/workspace.ts"]
  MainIndex --> ChatIpc["ipc/chat.ts"]
  WorkspaceIpc --> WorkspaceService["workspace/service.ts"]
  ChatIpc --> ChatGateway["gateway 抽象"]
  ChatIpc --> Permissions["permission 服务"]
  ChatIpc --> Attachments["attachment 服务"]
  EngineIpc --> Lifecycle["engine lifecycle 抽象"]
  UpdateIpc --> EngineLifecycle["更新相关状态与重启"]
```

**图示来源**
- [apps/desktop/src/main/index.ts:24-62](file://apps/desktop/src/main/index.ts#L24-L62)
- [apps/desktop/src/main/ipc/chat.ts:19-37](file://apps/desktop/src/main/ipc/chat.ts#L19-L37)
- [apps/desktop/src/main/ipc/engine.ts:63-117](file://apps/desktop/src/main/ipc/engine.ts#L63-L117)
- [apps/desktop/src/main/ipc/update.ts:26-46](file://apps/desktop/src/main/ipc/update.ts#L26-L46)
- [apps/desktop/src/main/ipc/workspace.ts:17-24](file://apps/desktop/src/main/ipc/workspace.ts#L17-L24)

**小节来源**
- [apps/desktop/src/main/ipc/chat.ts:19-130](file://apps/desktop/src/main/ipc/chat.ts#L19-L130)
- [apps/desktop/src/main/ipc/engine.ts:17-200](file://apps/desktop/src/main/ipc/engine.ts#L17-L200)
- [apps/desktop/src/main/ipc/update.ts:201-390](file://apps/desktop/src/main/ipc/update.ts#L201-L390)
- [apps/desktop/src/main/ipc/workspace.ts:26-51](file://apps/desktop/src/main/ipc/workspace.ts#L26-L51)

## 性能与并发约束
### 聊天事件批处理
- 最大批量大小：200 条事件。
- 批间隔：约 16ms，接近一个帧周期。
- `ChatEventBatch.seq` 单调递增；断档时应触发 `chat:refresh`。
- 渲染进程订阅回调应保持轻量，不要阻塞事件分发；复杂排序/去重建议走 state store。

### 更新流程互斥
- `update:install` 与 `update:rollback` 使用 `EngineUpdateLock` 保持互斥。
- 更新进行时，`engine:setMode` 会拒绝切换到 external，避免与引擎安装过程竞争。
- `update:install` 的 `done` 阶段延迟到引擎重启成功后才广播，以便 UI 知道最终结果。

### 设置写入
- 设置与 UI 状态使用原子写，减少损坏风险；读取失败时使用默认值并保证应用启动不被阻塞。

### 工作空间限流
- 最近工作空间上限为 `MAX_WORKSPACES = 10`。
- 多次添加会去重并按 `lastOpenedAt` 置顶。

### IPC 调用频率建议
- 避免每帧轮询 `engine:getState`；优先订阅 `engine:stateChanged`。
- 避免频繁触发 `engine:restart` 或 `update:install`。
- `chat:refresh` 适合初次加载和用户主动刷新；不应与高频流式事件重复渲染同一段消息。
- `chat:listSessions` 和 `chat:listMessages` 应配合 cursor 分页，不应无限制增大 limit。

[本节为通用性能建议，不直接分析具体文件]

## 版本兼容与调试
### 版本兼容
- `update:check` 会根据设置中的 update channel、远程清单平台和版本比较判断可用更新。
- `engine:checkCompat` 提供最小/最大兼容范围谓词，便于上游引擎迁移。
- 客户端更新与引擎更新的契约共存：`target='app'` 走客户端更新路径，`target='engine'` 走引擎更新路径。
- shared 包中仍存在部分旧常量引用和缺失导出；这不属于渲染进程直接可调用的公开 API，但可能影响构建期检查。

**潜在实现不一致**
- `ipc-contract.ts` 声明 `IPC_INVOKE_CHANNELS` 常量，但未在当前文件中重新导出 `isIpcEventChannel` 和 `isIpcInvokeChannel`；而契约测试导入它们，并引入不存在的 `IPC_EVENT_CHANNELS`。
- 这可能引发测试或共享包的编译期报错。建议使用以下修复方案之一：
  1. 在 `packages/shared/src/ipc-contract.ts` 中补齐 `IPC_EVENT_CHANNELS` 和两个守卫函数。
  2. 将守卫函数移至独立的契约校验模块，并在 shared 包入口导出。
  3. 同步测试用例，使其只依赖实际导出的成员。

此外，`ipc-contract.ts` 末尾的常量数组截断处未显示闭合语句，应确认其语法与 `IPC_INVOKE_CHANNELS` 常量完整闭合，避免运行时 `ReferenceError`。

**小节来源**
- [packages/shared/src/ipc-contract.ts:179-200](file://packages/shared/src/ipc-contract.ts#L179-L200)
- [packages/shared/src/__tests__/ipc-contract.test.ts:1-46](file://packages/shared/src/__tests__/ipc-contract.test.ts#L1-L46)

### 调试工具
推荐按问题域选择工具：

| 场景 | 工具 | 操作建议 |
|---|---|---|
| 渲染进程状态与通信 | Electron DevTools（Renderer） | 检查 Vue/React Tree、Console、Network；验证 `window.riccon` 是否存在。 |
| 主进程日志 | 主进程控制台与 userData/logs | 生产环境中，崩溃/未处理拒绝会落盘；开发时可通过 DevTools 主进程面板观察。 |
| 引擎更新流程 | `update:progress` 事件 | 监听 phase：checking → downloading → verifying → installing → done/failed。 |
| 引擎运行态 | `engine:stateChanged` 事件 | 订阅而非轮询，避免 CPU 浪费。 |
| 聊天流 | `chat:events` | 检查 `seq` 连续性；若断档，确认是否触发了 `chat:refresh`。 |
| 日志目录 | `app:openLogs()` | 快速定位 `userData/logs` 下的崩溃和错误文件。 |

Electron 开发环境下，`ELECTRON_RENDERER_URL` 可用于热重载；生产模式会加载打包后的 `../renderer/index.html`。渲染窗口的 Context Isolation、Sandbox 和 Node Integration 均被正确关闭，防止 renderer 直接访问 Node API。

**小节来源**
- [apps/desktop/src/main/index.ts:48-100](file://apps/desktop/src/main/index.ts#L48-L100)
- [apps/desktop/src/main/index.ts:117-162](file://apps/desktop/src/main/index.ts#L117-L162)

## 故障排查指南

### `window.riccon` 为 undefined
- 可能原因：preload 脚本未加载、`contextIsolation` 配置异常、或打包后 preload 路径不对。
- 检查点：
  - 渲染进程是否在 contextIsolated 环境运行。
  - BrowserWindow 配置中 preload 是否指向 `../preload/index.js`。
  - `preload/index.ts` 是否调用了 `contextBridge.exposeInMainWorld('riccon', bridge)`。

### 调用返回 `RError`
- 第一步：读取 `code` 判断领域。
- 第二步：读取 `message` 作为用户提示文案。
- 第三步：依据 `action`：
  - `openSettings`：引导用户填写外部 server 或更新设置。
  - `openLogs`：打开日志目录。
  - `retry`：可启用防抖的重试按钮。
  - `rollback`：通常与更新失败恢复组合使用。

### `chat:sendPrompt` 已接受但未出现消息
- 正常情况：`sendPrompt` 只返回 `accepted`，消息内容由事件流补充。
- 排查顺序：
  1. 确认 `onChatEvents` 存在订阅。
  2. 检查 `chat:events.batch.seq` 是否递增。
  3. 检查 `chat:connection` 是否处于 connected/reconnecting。
  4. 必要时调用 `chat:refresh` 重建快照。

### `workspaces:openDialog` 返回 null
- null 仅表示用户取消或没有选择目录，不一定是错误。
- 正确做法：分支处理成功视图与 null；不要在 null 上访问 `workspaces`。

### 更新后立即失去引擎
- `update:install` 成功后会尝试重启引擎；若重启失败，`update:progress` 最后一条事件类型为 `failed`。
- 建议处理：
  - 提供“手动重试启动”入口。
  - 调用 `engine:restart`。
  - 打开日志查看启动失败详情。

### Chat refresh 丢失激活会话
- `chat:refresh` 在并发场景中容忍会话被删：如果会话在抓取期间消失，它会当作没有激活会话。
- 这不是 bug，而是对并发删除的保护。UI 应重新拉取列表并清空当前选中会话。

**小节来源**
- [apps/desktop/src/main/ipc/chat.ts:56-88](file://apps/desktop/src/main/ipc/chat.ts#L56-L88)
- [apps/desktop/src/main/ipc/update.ts:261-338](file://apps/desktop/src/main/ipc/update.ts#L261-L338)
- [apps/desktop/src/preload/bridge.ts:35-46](file://apps/desktop/src/preload/bridge.ts#L35-L46)

## 结论
Riccon Studio 的公开通信 API 以 `packages/shared/src/ipc-contract.ts` 为中心，通过 `preload/RicconBridge` 限定渲染进程只能调用白名单方法，并通过 main IPC 模块落地具体业务。核心原则是：

- 所有调用返回 Promise；失败以 `RError` 形式到达渲染进程，不以裸异常穿越进程边界。
- 长周期任务（更新、引擎启动、聊天流）依赖事件推送；短查询使用 invoke。
- 工作空间、会话、消息、权限、附件和连接均按 `chat:*` 与 `workspaces:*` 域名组织。
- 扩展时必须在 shared 中增加 `IpcInvokeMap` 条目、channel 列表和测试断言，否则现有契约测试会暴露不兼容。

如需进一步定位某个方法的具体实现，可先按上述分类找到对应 main IPC 模块，再结合 shared 类型定义核对请求与响应契约。