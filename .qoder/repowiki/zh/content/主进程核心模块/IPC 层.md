# IPC 层

<cite>
**本文引用的文件**
- [apps/desktop/src/main/ipc/registry.ts](file://apps/desktop/src/main/ipc/registry.ts)
- [packages/shared/src/ipc-contract.ts](file://packages/shared/src/ipc-contract.ts)
- [apps/desktop/src/preload/bridge.ts](file://apps/desktop/src/preload/bridge.ts)
- [apps/desktop/src/main/index.ts](file://apps/desktop/src/main/index.ts)
- [apps/desktop/src/main/ipc/app.ts](file://apps/desktop/src/main/ipc/app.ts)
- [apps/desktop/src/main/ipc/chat.ts](file://apps/desktop/src/main/ipc/chat.ts)
- [apps/desktop/src/main/ipc/engine.ts](file://apps/desktop/src/main/ipc/engine.ts)
- [apps/desktop/src/main/ipc/workspace.ts](file://apps/desktop/src/main/ipc/workspace.ts)
- [apps/desktop/src/main/ipc/update.ts](file://apps/desktop/src/main/ipc/update.ts)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件：注册框架](#核心组件注册框架)
4. [架构总览](#架构总览)
5. [六个 IPC 处理器详解](#六个-ipc-处理器详解)
6. [跨进程数据流与防御性校验](#跨进程数据流与防御性校验)
7. [依赖关系分析](#依赖关系分析)
8. [性能特征](#性能特征)
9. [排查指南](#排查指南)
10. [新增 IPC 端到端模板](#新增-ipc-端到端模板)
11. [结论](#结论)

## 简介
本仓库采用“契约优先”的 IPC 架构：调用通道、请求/响应类型和事件通道在 `@riccon/shared` 中声明，主进程通过 `IpcRegistry` 白名单安装 handler，preload 暴露类型化 bridge 供渲染进程使用。IPC 层负责安全地将渲染进程的函数式调用转换为 Electron 主进程的方法调用，并把异常统一封装为结构化 `RError`，禁止裸异常跨越进程边界。

文档聚焦 `IpcRegistry` 设计约束、六个主进程模块处理器 `registerAppIpc` / `registerChatIpc` / `registerEngineIpc` / `registerWorkspaceIpc` / `registerUpdateIpc`（第五个由更新模块导出），以及 preload bridge → main 的数据流。

## 项目结构
IPC 相关代码集中在以下位置：

```mermaid
graph TB
  subgraph "共享契约"
    Contract["packages/shared/src/ipc-contract.ts"]
  end

  subgraph "预加载桥"
    Bridge["apps/desktop/src/preload/bridge.ts"]
  end

  subgraph "主进程入口"
    Main["apps/desktop/src/main/index.ts"]
  end

  subgraph "IPC 基础设施"
    Registry["apps/desktop/src/main/ipc/registry.ts"]
  end

  subgraph "IPC 处理器"
    App["apps/desktop/src/main/ipc/app.ts"]
    Chat["apps/desktop/src/main/ipc/chat.ts"]
    Engine["apps/desktop/src/main/ipc/engine.ts"]
    Workspace["apps/desktop/src/main/ipc/workspace.ts"]
    Update["apps/desktop/src/main/ipc/update.ts"]
  end

  Bridge -->|"invoke(channel, payload)"| Main
  Main -->|"install() + registerXxxIpc"| Registry
  Registry -->|"dispatch(channel, payload)"| App
  Registry -->|"dispatch(channel, payload)"| Chat
  Registry -->|"dispatch(channel, payload)"| Engine
  Registry -->|"dispatch(channel, payload)"| Workspace
  Registry -->|"dispatch(channel, payload)"| Update
  Bridge -->|"subscribe(event)"| Main
```

**图示来源**
- [apps/desktop/src/main/index.ts:1-80](file://apps/desktop/src/main/index.ts#L1-L80)
- [apps/desktop/src/preload/bridge.ts:1-40](file://apps/desktop/src/preload/bridge.ts#L1-L40)
- [apps/desktop/src/main/ipc/registry.ts:1-30](file://apps/desktop/src/main/ipc/registry.ts#L1-L30)
- [packages/shared/src/ipc-contract.ts:1-40](file://packages/shared/src/ipc-contract.ts#L1-L40)

**章节来源**
- [apps/desktop/src/main/index.ts:1-80](file://apps/desktop/src/main/index.ts#L1-L80)
- [packages/shared/src/ipc-contract.ts:1-40](file://packages/shared/src/ipc-contract.ts#L1-L40)

## 核心组件：注册框架

### IpcRegistry 的职责与约束
`IpcRegistry` 是 IPC 层的安全网关。它有三个关键约束：

1. **白名单约束**：仅接受 `isIpcInvokeChannel` 确认为 `@riccon/shared` 登记的 `IpcInvokeChannel`；非白名单 channel 会被 `register()` 抛错，也会在 `dispatch()` 返回 code 为 `INTERNAL` 的 `RError`。
2. **批量挂载 transport**：`install()` 只遍历 `IPC_INVOKE_CHANNELS`，并为每个通道安装一次 `transport.handle`；重复安装会抛错。
3. **异常归一化**：handler 内抛出的任何异常都经过 `normalizeError`；已是 `RError` 的值原样返回，`Error` 被包装为 `INTERNAL`，其他类型被序列化到 `detail`，避免裸对象或原生错误逃逸。

`IpcTransport` 是一个仅含 `handle(channel, listener)` 接口的抽象，使 registry 可注入 Electron `ipcMain`，也可用纯 Node fake 驱动测试。

```mermaid
classDiagram
  class IpcTransport {
    +handle(channel: string, listener: function): void
  }

  class IpcRegistry {
    -handlers : Map<string, function>
    -installed : boolean
    +constructor(transport)
    +register(channel, handler): void
    +registeredChannels(): string[]
    +install(): void
    +dispatch(channel, payload, event): Promise<any>
  }

  class AppIpcHandler {
    +"app:getInfo" : () => AppInfo
    :"app:openLogs" : async () => {ok:boolean}
  }

  class ChatIpcHandler {
    +"chat:listSessions"(input)
    +"chat:createSession"(input)
    +"chat:updateSession"(input)
    +"chat:deleteSession"(input)
    +"chat:listMessages"(input)
    +"chat:sendPrompt"(input)
    +"chat:interrupt"(input)
    +"chat:refresh"(input)
    +"chat:pickAttachments"(input)
    +"chat:getConnection"()
  }

  class EngineStateSource {
    +getState() EngineRuntimeState
    +restart() EngineRuntimeState
    +subscribe(listener) dispose
  }

  IpcRegistry --> IpcTransport : "依赖"
  IpcRegistry ..> IpcInvokeChannel : "白名单校验"
  AppIpcHandler --> IpcRegistry : "register()"
  ChatIpcHandler --> IpcRegistry : "register()"
  EngineStateSource --> EngineIpcHandler : "source"
```

**图示来源**
- [apps/desktop/src/main/ipc/registry.ts:15-113](file://apps/desktop/src/main/ipc/registry.ts#L15-L113)
- [packages/shared/src/ipc-contract.ts:1-80](file://packages/shared/src/ipc-contract.ts#L1-L80)

### normalizeError 的设计细节
`normalizeError(error)` 的处理顺序如下：

```mermaid
flowchart TD
  Start(["接收 error"]) --> CheckRError{"是否已经是 RError？"}
  CheckRError -->|是| ReturnSame["直接返回 error"]
  CheckRError -->|否| CheckError{"是否为 Error 实例？"}
  CheckError -->|是| WrapError["code=INTERNAL<br/>message=内部错误，请重试<br/>detail=error.message"]
  CheckError -->|否| SafeStringify["safeStringify(error)"]
  SafeStringify --> WrapOther["code=INTERNAL<br/>message=内部错误，请重试<br/>detail=安全字符串"]
  ReturnSame --> End(["返回 RError"])
  WrapError --> End
  WrapOther --> End
```

**图示来源**
- [apps/desktop/src/main/ipc/registry.ts:23-39](file://apps/desktop/src/main/ipc/registry.ts#L23-L39)

**章节来源**
- [apps/desktop/src/main/ipc/registry.ts:15-113](file://apps/desktop/src/main/ipc/registry.ts#L15-L113)

## 架构总览

```mermaid
sequenceDiagram
  participant Renderer as "渲染进程 Store"
  participant Bridge as "preload/RicconBridge"
  participant Entry as "main/index bootstrap"
  participant Registry as "IpcRegistry"
  participant Handler as "对应 registerXxxIpc handler"
  participant Service as "业务依赖"
  participant Transport as "Electron ipcMain"

  Renderer->>Bridge: "调用方法，例如 workspaces.add(path)"
  Bridge->>Bridge: "构造 channel + payload"
  Bridge->>Entry: "invoke(channel, payload)"
  Entry->>Transport: "触发已注册的通道监听器"
  Transport->>Registry: "dispatch(channel, payload)"
  Registry->>Registry: "校验白名单并查找 handler"
  Registry->>Handler: "执行处理函数"
  Handler->>Service: "访问工作空间/引擎/聊天等业务状态"
  Service-->>Handler: "返回结果或抛出 RError"
  Handler-->>Registry: "返回值或异常"
  Registry->>Registry: "未捕获异常则 normalizeError"
  Registry-->>Renderer: "正常值 | RError"
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:90-193](file://apps/desktop/src/preload/bridge.ts#L90-L193)
- [apps/desktop/src/main/index.ts:55-120](file://apps/desktop/src/main/index.ts#L55-L120)
- [apps/desktop/src/main/ipc/registry.ts:70-113](file://apps/desktop/src/main/ipc/registry.ts#L70-L113)

## 六个 IPC 处理器详解

### 通用数据结构约定

| 含义 | 说明 |
| --- | --- |
| IpcInvokeChannel | `keyof IpcInvokeMap`，所有有效调用通道的唯一来源 |
| IpcInvokeMap | 每个键形如 `'module:name'`，包含 `request` 与 `response` 类型 |
| RError | 结构化错误：至少包含 `code`、`message`；可选 `detail`、`action` |
| IpcReply<T> | bridge 侧等价于 `T \| RError`，成功时不抛异常 |
| invalidInput(message) | chat 处理器使用的输入非法提示封装，默认 code 为 `CHAT_INVALID_INPUT` |
| requireDirectory(input) | 强制 input 为具有非空 `directory` 字符串的对象；失败抛 `invalidInput` |

**章节来源**
- [packages/shared/src/ipc-contract.ts:53-200](file://packages/shared/src/ipc-contract.ts#L53-L200)
- [apps/desktop/src/preload/bridge.ts:1-45](file://apps/desktop/src/preload/bridge.ts#L1-L45)
- [apps/desktop/src/main/ipc/chat.ts:21-35](file://apps/desktop/src/main/ipc/chat.ts#L21-L35)

---

### app 处理器：`registerAppIpc`

`registerAppIpc(registry, deps)` 注册两个应用级诊断通道：

| Channel | 请求参数 | 返回值约定 | 典型 RError | 校验规则 |
| --- | --- | --- | --- | --- |
| `app:getInfo` | 无 | `AppInfo` | 若依赖抛错，被 `IpcRegistry.normalizeError` 包裹为 `INTERNAL` | 无需入参 |
| `app:openLogs` | 无 | `{ ok: boolean }` | 打开日志目录失败时被包裹为 `INTERNAL` | 无需入参 |

- `deps.getAppInfo()` 用于 About 等页面显示版本、平台、架构与引擎就绪信息。
- `deps.openLogs()` 应由宿主确保 logs 目录存在，或在其实现中创建并抛出可读错误。

注意：该处理器本身不做复杂校验，依赖实现质量很重要。

**章节来源**
- [apps/desktop/src/main/ipc/app.ts:1-23](file://apps/desktop/src/main/ipc/app.ts#L1-L23)
- [apps/desktop/src/main/index.ts:55-120](file://apps/desktop/src/main/index.ts#L55-L120)

---

### chat 处理器：`registerChatIpc`

`registerChatIpc` 是 IPC 层最复杂的处理器之一。它把渲染进程对会话、消息、权限、附件和连接状态的调用委托给 `ChatGateway`、`AttachmentService`、`PermissionService` 和事件桥。

#### 会话与消息通道

| Channel | 请求参数 | 返回值约定 | RError code 示例 | 防御性校验 |
| --- | --- | --- | --- | --- |
| `chat:listSessions` | `{ directory, search?, archived?, cursor?, limit? }` | `SessionPageView` | `CHAT_SESSION_NOT_FOUND`、`CHAT_INVALID_INPUT` | 输入透传到 gateway；gateway 负责更精细校验 |
| `chat:createSession` | `{ directory, title? }` | `SessionView` | `CHAT_SESSION_NOT_FOUND`、`CHAT_INVALID_INPUT` | 同左 |
| `chat:updateSession` | `{ sessionID, title?, archived? }` | `SessionView` | 同左 | gateway 校验 |
| `chat:deleteSession` | `{ sessionID }` | `{ ok: boolean }` | `CHAT_SESSION_NOT_FOUND` | gateway 处理 |
| `chat:listMessages` | `{ sessionID, cursor?, limit? }` | `MessagePageView` | `CHAT_SESSION_NOT_FOUND` | gateway 处理 |
| `chat:sendPrompt` | `{ sessionID, text, files?, delivery? }` | `{ accepted: boolean }` | 发送失败可能返回业务 `RError` | gateway 校验 |
| `chat:interrupt` | `{ sessionID }` | `{ ok: boolean }` | 中断失败可能抛业务错误 | gateway 处理 |

#### 组合式刷新通道：`chat:refresh`

```mermaid
flowchart TD
  Input["收到 chat:refresh({ directory?, sessionID? })"] --> ValidDir{"directory 合法？"}
  ValidDir -->|否| InvalidDir["throw CHAT_INVALID_INPUT"]
  ValidDir -->|是| LoadSessions["并发获取 sessions + 权限摘要"]
  LoadSessions --> HasSession{"sessionID 是否提供且找到？"}
  HasSession -->|否| BuildEmpty["activeSession = null"]
  HasSession -->|是| TryGetSession["按 sessionID 获取会话"]
  TryGetSession --> NotFound{"CHAT_SESSION_NOT_FOUND？"}
  NotFound -->|是| BuildEmpty
  NotFound -->|否| LoadMessages["获取当前会话消息"]
  LoadMessages --> MsgNotFound{"CHAT_SESSION_NOT_FOUND？"}
  MsgNotFound -->|是| BuildEmpty
  MsgNotFound -->|否| SetActive["组装 activeSession 与 pendingPermissions"]
  BuildEmpty --> Snapshot["组装 ChatSnapshotView"]
  SetActive --> Snapshot
  Snapshot --> Done(["返回快照"])
```

**图示来源**
- [apps/desktop/src/main/ipc/chat.ts:46-110](file://apps/desktop/src/main/ipc/chat.ts#L46-L110)

`chat:refresh` 的特殊之处：

1. 通过 `requireDirectory` 校验 workspace path。
2. `sessionID` 是可选字段，但必须是字符串才进入活跃会话分支。
3. 先 `Promise.all` 拉取列表和权限摘要。
4. 如果按 ID 找不到活跃会话，先从 `sessions.items` 查找；若仍没有，尝试 `gateway.getSession(sessionID)` 作为归档回退。
5. 即使会话存在，获取消息也可能因为并发删除返回 `CHAT_SESSION_NOT_FOUND`，此时降级为无活跃会话，而不是向 renderer 暴露原始错误。
6. 最终快照包含 `workspacePath`、`sessions`、`activeSession`、`pendingPermissionCounts` 和 `connection` 状态。

#### 权限通道

| Channel | 请求参数 | 返回值约定 | RError code 示例 | 校验规则 |
| --- | --- | --- | --- | --- |
| `chat:listPendingPermissions` | `{ directory }` | `PermissionRequestView[]` | `CHAT_INVALID_INPUT` | `requireDirectory` |
| `chat:replyPermission` | `{ sessionID, requestID, decision, message? }` | `{ ok: boolean }` | 具体业务错误 | gateway 内校验 |
| `chat:listSavedPermissions` | `{ directory }` | `SavedPermissionView[]` | `CHAT_INVALID_INPUT` | `requireDirectory` |
| `chat:removeSavedPermission` | `{ id }` | `{ ok: boolean }` | 删除失败可能抛业务错误 | 透传 |

#### 附件与连接通道

| Channel | 请求参数 | 返回值约定 | RError code 示例 | 校验规则 |
| --- | --- | --- | --- | --- |
| `chat:pickAttachments` | `{ workspacePath }` | `AttachmentRef[]` | `CHAT_INVALID_INPUT` | 显式判断 input 非空对象、workspacePath 为非空字符串 |
| `chat:getConnection` | 无 | `ChatConnectionState` | 通常不涉及错误 | 直接从事件桥读取状态 |

#### 输入防御性校验工具

```mermaid
flowchart TD
  Start("requireDirectory(input)") --> IsObj{"typeof input === 'object' && input !== null"}
  IsObj -->|否| Throw1["throw invalidInput('参数必须为对象')"]
  IsObj -->|是| DirField["取出 input.directory"]
  DirField --> IsString{"typeof directory === 'string' && trim.length > 0"}
  IsString -->|否| Throw2["throw invalidInput('directory 必须为非空字符串')"]
  IsString -->|是| ReturnDir["返回 directory"]
```

**图示来源**
- [apps/desktop/src/main/ipc/chat.ts:21-35](file://apps/desktop/src/main/ipc/chat.ts#L21-L35)

**章节来源**
- [apps/desktop/src/main/ipc/chat.ts:1-130](file://apps/desktop/src/main/ipc/chat.ts#L1-L130)

---

### engine 处理器：`registerEngineIpc`

`registerEngineIpc(registry, source, broadcast)` 负责两件事：

1. 注册 `engine:getState` 与 `engine:restart`。
2. 订阅 `source.subscribe`，把每次状态变更广播为事件通道 `engine:stateChanged`。

这里的核心接口是 `EngineStateSource`：

| 成员 | 作用 |
| --- | --- |
| `getState()` | 返回当前 `EngineRuntimeState`，renderer 可用于初次显示 |
| `restart()` | 重启引擎并返回新状态 |
| `subscribe(listener)` | 订阅状态变化，返回取消订阅函数 |

`EngineModeController` 实现了 `EngineStateSource`，并在 bundled/external 两种模式下分别委派到内置生命周期或外部 server 状态。切换模式过程中，状态转换会通过 `broadcast('engine:stateChanged', state)` 通知所有窗口，从而让 UI 重新渲染。

| Channel | 请求参数 | 返回值约定 | RError code 示例 |
| --- | --- | --- | --- |
| `engine:getState` | 无 | `EngineRuntimeState` | 依赖逻辑抛出业务 `RError` |
| `engine:restart` | 无 | `EngineRuntimeState` | 启动失败可能返回 `ENGINE_START_FAILED` |

`engine:setMode`、`engine:testConnection`、`engine:checkCompat` 也属于 engine 模块，但由 `registerEngineModeIpc`（同一文件中）注册；它们受 `EngineModeController.setMode` 的业务规则保护，例如：

- 更新进行中时切换到 external 模式返回 `UPDATE_INSTALL_FAILED`。
- external 模式缺少配置返回 `SETTINGS_INVALID`。
- 内置引擎启动失败返回 `ENGINE_START_FAILED`。
- 外部 server 不可达返回 `EXTERNAL_UNREACHABLE`。

**章节来源**
- [apps/desktop/src/main/ipc/engine.ts:1-120](file://apps/desktop/src/main/ipc/engine.ts#L1-L120)
- [apps/desktop/src/main/ipc/engine.ts:120-281](file://apps/desktop/src/main/ipc/engine.ts#L120-L281)

---

### workspace 处理器：`registerWorkspaceIpc`

workspaces 处理器是对 `WorkspaceService` 的薄封装，职责是把 Electron `dialog` 选择结果和路径参数映射成 service 方法调用。

| Channel | 请求参数 | 返回值约定 | RError code 示例 | 主要行为 |
| --- | --- | --- | --- | --- |
| `workspaces:getState` | 无 | `WorkspaceStateView` | service 抛出业务错误 | 返回最近工作空间列表、活动工作空间和选中会话 |
| `workspaces:openDialog` | 无 | `WorkspaceStateView | null` | dialog/service 抛业务错误 | 打开系统目录选择对话框；取消返回 null |
| `workspaces:add` | `{ path: string }` | `WorkspaceStateView` | path 无效、重复、超限、未知项错误 | 添加到 workspace list |
| `workspaces:remove` | `{ path: string }` | `WorkspaceStateView` | 同上 | 从列表中移除 |
| `workspaces:setActive` | `{ path: string }` | `WorkspaceStateView` | 同上 | 设置活动工作空间 |
| `workspaces:setActiveSession` | `{ workspacePath, sessionID }` | `{ ok: boolean }` | 会话不存在或无效 | 设置指定工作空间中的活跃会话 |

`openDialog` 的行为很明确：

- 用户取消或没有选中文件时返回 `null`。
- 成功选中后调用 `service.addWorkspace(filePaths[0])`。
- 所有目录校验、去重、上限和未知工作空间语义都留在 `WorkspaceService` 内，IPC 层保持简洁。

```mermaid
sequenceDiagram
  participant Renderer as "渲染进程"
  participant Bridge as "RicconBridge.workspaces.openDialog"
  participant Registry as "IpcRegistry"
  participant Handler as "workspaces:openDialog handler"
  participant Dialog as "electron.dialog"
  participant Service as "WorkspaceService"

  Renderer->>Bridge: "openDialog()"
  Bridge->>Registry: "invoke('workspaces:openDialog')"
  Registry->>Handler: "调用处理器"
  Handler->>Dialog: "showOpenDialog(['openDirectory'])"
  Dialog-->>Handler: "{ canceled, filePaths }"
  alt "用户取消或未选中"
    Handler-->>Renderer: "null"
  else "选中目录"
    Handler->>Service: "addWorkspace(selected)"
    Service-->>Handler: "WorkspaceStateView"
    Handler-->>Renderer: "WorkspaceStateView"
  end
```

**图示来源**
- [apps/desktop/src/main/ipc/workspace.ts:1-51](file://apps/desktop/src/main/ipc/workspace.ts#L1-L51)

**章节来源**
- [apps/desktop/src/main/ipc/workspace.ts:1-51](file://apps/desktop/src/main/ipc/workspace.ts#L1-L51)

---

### update 处理器：`registerUpdateIpc`

更新模块暴露 `update:check` / `update:install` / `update:rollback` / `update:progress` 等能力。IPC 层通过 `registerUpdateIpc` 把这些能力挂载到 registry，并通过 `update:progress` 事件推送进度。

| Channel / Event | 方向 | 载荷 | 行为与约束 |
| --- | --- | --- | --- |
| `update:check` | renderer → main | `{ target: 'app' | 'engine' }` | 客户端更新或引擎清单检查；external 模式引擎更新直接返回不可用并带说明 |
| `update:install` | renderer → main | `{ target: 'app' | 'engine'; version }` | 异步安装；引擎更新期间阻塞 external 模式切换 |
| `update:rollback` | renderer → main | 无 | 切换 N-1 版本并返回引擎状态 |
| `update:progress` | main → renderer 事件 | `UpdateProgress` | 推送更新进度 |
| `update:apply` | renderer → main | 无 | 用户确认后执行客户端更新安装 |

#### 互斥锁与模式保护

更新模块维护一个进程内共享锁 `sharedEngineUpdateLock`，与 `EngineModeController.isEngineUpdateInProgress` 共用：

- 安装或回滚时标记 busy。
- busy 期间禁止切换 external 模式。
- 这避免了“外部 server 模式和正在安装的引擎更新”产生竞态。

#### 清单 URL 解析策略

```mermaid
flowchart TD
  Start["resolveManifestUrl(settings, env)"] --> Channel{"settings.update.channel"}
  Channel --> Disabled["disabled → url=null, note='更新已禁用'"]
  Channel --> Mirror["mirror → 校验 settings.update.sourceUrl"]
  Channel --> Official["official → 检查 RICCON_UPDATE_URL"]
  Mirror --> MirrorUrl["生成 manifest.json 基础 URL"]
  Official --> EnvCheck{"RICCON_UPDATE_URL 已配置且合法？"}
  EnvCheck --> EnvOk["生成 opencode/manifest.json 地址"]
  EnvCheck --> EnvFail["url=null, note='官方更新源未配置/非法']"
```

**图示来源**
- [apps/desktop/src/main/ipc/update.ts:98-160](file://apps/desktop/src/main/ipc/update.ts#L98-L160)

常见错误码示例：

| 场景 | RError code | 说明 |
| --- | --- | --- |
| 更新操作失败 | `UPDATE_INSTALL_FAILED` | 包括下载、验证、安装、回滚等失败的兜底错误 |
| mirror 通道缺少 URL | `SETTINGS_INVALID` | 要求管理员配置 `update.sourceUrl` |
| external 模式更新引擎 | 不是错误，而是检查返回不可用 + 说明 | 引擎更新仅在 bundled 模式下可用 |
| 官方更新源未配置 | 以 note 描述 | 不直接抛错，而是在 check 结果中告知管理员 |

**章节来源**
- [apps/desktop/src/main/ipc/update.ts:1-200](file://apps/desktop/src/main/ipc/update.ts#L1-L200)

## 跨进程数据流与防御性校验

### preload bridge → main 的数据流示意

preload bridge 是所有渲染进程 IPC 调用的统一出口。它不暴露 `ipcRenderer.invoke`，而是通过工厂注入的 `invoke` 和 `subscribe` 调用主进程：

```mermaid
flowchart TD
  R1["渲染进程 store<br/>调用 riccon.chat.sendPrompt(...)"] --> T1["Bridge.call(channel, payload)"]
  T1 --> R2["主进程 registry.dispatch(channel, payload)"]
  R2 --> R3{"channel 在白名单？"}
  R3 -->|否| E1["返回 INTERNAL：未知 IPC 通道"]
  R3 -->|是| R4{"是否存在 handler？"}
  R4 -->|否| E2["返回 INTERNAL：IPC 通道未注册"]
  R4 -->|是| R5{"try { await handler(payload, event) }"}
  R5 --> OK["返回正常 response"]
  R5 --> Err["捕获异常"]
  Err --> N1["normalizeError(error)"]
  N1 --> RE["返回 RError"]
```

**图示来源**
- [apps/desktop/src/preload/bridge.ts:90-150](file://apps/desktop/src/preload/bridge.ts#L90-L150)
- [apps/desktop/src/main/ipc/registry.ts:70-113](file://apps/desktop/src/main/ipc/registry.ts#L70-L113)

### 防御性校验矩阵

| 层 | 责任 | 示例 |
| --- | --- | --- |
| shared 契约层 | 定义 channel 常量、`IpcInvokeMap`、事件映射 | `chat:listSessions.request` 必须有 `directory` |
| bridge 层 | 暴露类型化的 `RicconBridge`，但不做额外运行时校验 | TypeScript 保证编译期类型安全 |
| registry 层 | 白名单校验、重复 handler 拒绝、handler 异常归一化 | `isIpcInvokeChannel`、`handlers.has(channel)`、`normalizeError` |
| handler 层 | 业务所需字段级校验 | `requireDirectory`、`invalidInput`、workspace/dialog 空输入判断 |
| service/gateway 层 | 真正的数据一致性、文件系统、网络、权限控制 | 工作空间去重、会话归档、权限决策 |

建议原则：**越靠近协议边界的参数越早校验**。对 renderer 可自由传入的字段，不要假设对方已经做过 TypeORM 或 JSON Schema 级别校验。

## 依赖关系分析

```mermaid
graph LR
  Shared["@riccon/shared<br/>ipc-contract.ts"] --> Registry["IpcRegistry"]
  Shared --> Bridge["RicconBridge"]

  Registry --> AppIpc["registerAppIpc"]
  Registry --> ChatIpc["registerChatIpc"]
  Registry --> EngineIpc["registerEngineIpc"]
  Registry --> WorkspaceIpc["registerWorkspaceIpc"]
  Registry --> UpdateIpc["registerUpdateIpc"]

  ChatIpc --> Gateway["ChatGateway"]
  ChatIpc --> Permission["PermissionService"]
  ChatIpc --> Attachments["AttachmentService"]
  ChatIpc --> EventBridge["EventBridge.getState()"]

  EngineIpc --> ModeCtrl["EngineModeController"]
  EngineIpc --> Broadcast["broadcast IpcEventChannel"]

  WorkspaceIpc --> WService["WorkspaceService"]
  WorkspaceIpc --> Dialog["electron dialog"]

  UpdateIpc --> Manifest["fetchUpdateManifest"]
  UpdateIpc --> EngineUpdate["installEngineUpdate / rollbackEngineUpdate"]
  UpdateIpc --> Lock["sharedEngineUpdateLock"]
```

**图示来源**
- [apps/desktop/src/main/ipc/chat.ts:1-20](file://apps/desktop/src/main/ipc/chat.ts#L1-L20)
- [apps/desktop/src/main/ipc/engine.ts:1-60](file://apps/desktop/src/main/ipc/engine.ts#L1-L60)
- [apps/desktop/src/main/ipc/workspace.ts:1-51](file://apps/desktop/src/main/ipc/workspace.ts#L1-L51)
- [apps/desktop/src/main/ipc/update.ts:1-60](file://apps/desktop/src/main/ipc/update.ts#L1-L60)
- [apps/desktop/src/main/ipc/app.ts:1-23](file://apps/desktop/src/main/ipc/app.ts#L1-L23)

## 性能特征

- 白名单扫描发生在 `install()` 阶段，时间复杂度为 O(C)，C 为 `IPC_INVOKE_CHANNELS` 数量，只在初始化时执行一次。
- `dispatch()` 是 O(1) map 查找。
- `chat:refresh` 使用 `Promise.all` 并发请求会话列表和权限摘要，减少往返延迟。
- `IpcRegistry` 支持测试注入，无 Electron 依赖，方便在无 GUI 环境跑单元测试。
- 长尾风险在于 handler 内部的业务层 IO（文件系统、远程 server、对话框）。IPC 层不应成为热路径瓶颈，应通过异步、批处理和合理超时控制体验。

## 排查指南

### 遇到 UNKNOWN 或 INTERNAL 错误

| 现象 | 可能原因 | 定位方法 |
| --- | --- | --- |
| 返回 `INTERNAL`，message 为“未知的 IPC 通道” | channel 不在 `IPC_INVOKE_CHANNELS` 中，或 preload 使用硬编码字符串 | 核对 `shared/ipc-contract.ts` 中常量清单 |
| 返回 `INTERNAL`，message 为“IPC 通道未注册” | 未在对应 `registerXxxIpc` 中 `registry.register` | 搜索目标 channel |
| 启动时报“IPC 通道重复注册” | 同一 channel 多次 `registry.register` | 检查多个 register 调用或模块重复导入 |
| 启动时报“拒绝注册非白名单 IPC 通道” | 传给 `register` 的 channel 不是联合类型成员 | 修复字符串字面量 |
| 运行时出现 `INTERNAL` 但 `detail` 很长 | handler 抛出了非 `Error` 对象 | 查看实际 handler 内部实现 |

### chat:refresh 中“会话丢失”

如果 refresh 期间会话被另一个线程删除，`chat:refresh` 会捕获 `CHAT_SESSION_NOT_FOUND` 并返回“无活跃会话”的快照，而不是把异常传给渲染端。若 UI 期望报错，应在此业务上下文增加更高语义的错误通道，而不应该破坏 “禁止裸异常逃逸” 的约束。

### update 无法安装包

1. 先检查 `update:check` 返回的 `available`、`compatible`、`notes`。
2. 如果是 external 模式，引擎更新被有意禁用。
3. 检查镜像频道是否缺少 `update.sourceUrl`。
4. 检查 official 频道是否注入 `RICCON_UPDATE_URL` 且为允许地址。
5. 检查 `update:install` 期间是否触发了 `UPDATE_INSTALL_FAILED`；查看是否有并发 external 模式切换。

**章节来源**
- [apps/desktop/src/main/ipc/registry.ts:70-113](file://apps/desktop/src/main/ipc/registry.ts#L70-L113)
- [apps/desktop/src/main/ipc/chat.ts:46-110](file://apps/desktop/src/main/ipc/chat.ts#L46-L110)
- [apps/desktop/src/main/ipc/update.ts:98-200](file://apps/desktop/src/main/ipc/update.ts#L98-L200)

## 新增 IPC 端到端模板

假设要为某个模块新增一个方法，请按以下步骤完成，避免跨进程裸异常逃逸。

### 步骤 1：在 shared 定义契约

在 `packages/shared/src/ipc-contract.ts` 中：

1. 将新的 channel 加入 `IpcInvokeMap`，明确 `request` 和 `response` 类型。
2. 将 new channel 字符串加入到 `IPC_INVOKE_CHANNELS`。
3. 新增必要的相关类型；如需事件，也在 `IpcEventMap` 中登记。

要点：

- `IpcInvokeChannel` 自动变成 `keyof IpcInvokeMap`，后续各层类型都能推导。
- `isIpcInvokeChannel(channel)` 依赖此数组和白名单机制。

**参考文件**
- [packages/shared/src/ipc-contract.ts:53-200](file://packages/shared/src/ipc-contract.ts#L53-L200)

### 步骤 2：在主进程注册处理器

新建或扩展对应 `registerXxxIpc(registry, deps)`：

```text
registry.register('<module>:<method>', async (payload) => {
  // 1. 防御性校验 payload
  if (!isValidInput(payload)) {
    throw invalidInput('...')  // 或使用自定义 RError
  }

  // 2. 调用底层 service / gateway / filesystem / network
  const result = await deps.backendMethod(payload)

  // 3. 返回纯 JSON 兼容值；不要返回 Electron 对象、Buffer、DOM 等
  return result
})
```

注意事项：

- 不要直接 `throw new Error('xxx')`；要么返回业务 `RError`，要么让外层 `IpcRegistry.dispatch` 包装为 `INTERNAL`。
- 如果业务层返回 `RError`，注册框架不会再次包装；这是允许的正常情况。
- 若调用链中某个依赖可能抛普通 `Error`，应在 handler 中捕获并转换为 `RError`。

### 步骤 3：在主进程入口安装

在 `main/index.ts` 或其他 bootstrap 流程中：

1. 构造依赖。
2. 调用 `registry.install()`。
3. 调用 `registerXxxIpc(registry, deps)`。

如果没有用到 Electron 真实 `ipcMain`，可以通过测试 inject `IpcTransport`。

**参考文件**
- [apps/desktop/src/main/index.ts:1-80](file://apps/desktop/src/main/index.ts#L1-L80)
- [apps/desktop/src/main/ipc/registry.ts:62-76](file://apps/desktop/src/main/ipc/registry.ts#L62-L76)

### 步骤 4：在 preload bridge 暴露

在 `apps/desktop/src/preload/bridge.ts`：

1. 在 `RicconBridge` 接口中添加方法。
2. 在 `createRicconBridge` 中映射到 `call(channel, payload)`。
3. 使用 `BridgeRequest<'channel'>` 和 `BridgeResponse<'channel'>` 获得类型推断。

**参考文件**
- [apps/desktop/src/preload/bridge.ts:46-193](file://apps/desktop/src/preload/bridge.ts#L46-L193)

### 步骤 5：在 renderer store 调用

在渲染进程 store 或 composables 中：

```text
const reply = await window.riccon.module.method(requestPayload)

if ('code' in reply) {
  // 处理 RError
} else {
  // 使用成功响应
}
```

不要假设调用永远 resolve 成功：bridge 返回值是 `Promise<IpcReply<T>>`，需要判断是否为 `RError`。

### 防止异常逃逸的检查清单

| 检查点 | 通过条件 |
| --- | --- |
| channel 是否在 `IPC_INVOKE_CHANNELS` | 是，且为 `IpcInvokeChannel` |
| 是否在对应 `registerXxxIpc` 中 `registry.register` | 是 |
| handler 参数是否做了必需字段校验 | 是，至少确认对象、必填字段、长度、格式 |
| 是否返回 JSON-serializable 值 | 是，不含 Electron `BrowserWindow`、`File`、`ArrayBuffer` 等 |
| 业务层抛错是否被转为 `RError` 或由 `normalizeError` 安全处理 | 是 |
| renderer 是否检查返回值中的 `code` 字段 | 是 |
| 是否需要事件通知 | 在 `IpcEventMap` 中登记并通过 `broadcast` 发送 |
| 是否与已有 channel 名称冲突 | 否，名称需符合模块前缀 |
| 是否考虑并发或状态不一致的降级 | 是，例如 `chat:refresh` 的会话不存在降级 |

**章节来源**
- [packages/shared/src/ipc-contract.ts:53-237](file://packages/shared/src/ipc-contract.ts#L53-L237)
- [apps/desktop/src/preload/bridge.ts:46-193](file://apps/desktop/src/preload/bridge.ts#L46-L193)
- [apps/desktop/src/main/ipc/registry.ts:62-113](file://apps/desktop/src/main/ipc/registry.ts#L62-L113)

## 结论

IPC 层的核心思想是用一份共享契约约束前后端交互，并用 `IpcRegistry` 提供强约束的安装期和运行期安全网：

- 白名单禁止随意开放任意 `ipcRenderer.invoke` 行为。
- `install()` 批量绑定通道，避免遗漏或重复注册。
- `dispatch()` 把任意 handler 异常收敛为 `RError`。
- 五个显式处理器分别覆盖 app 诊断、chat 会话与工作区、engine 生命周期及模式、workspace 管理、update 清单与安装。
- preload bridge 是唯一类型化出口，把渲染进程与实际 Electron API 隔离开。

当新增 IPC 方法时，最重要的不是多写几行函数，而是同步完善契约、注册、bridge 暴露、store 调用和错误处理四道防线，并确保任何运行时异常都会以结构化 `RError` 的形式回到渲染进程，而不是越过进程边界抛出裸异常。