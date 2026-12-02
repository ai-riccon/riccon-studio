# IPC 通信层与通道设计

<cite>
**本文档引用的文件**   
- [ipc-contract.ts](file://packages/shared/src/ipc-contract.ts)
- [bridge.ts](file://apps/desktop/src/preload/bridge.ts)
- [preload/index.ts](file://apps/desktop/src/preload/index.ts)
- [registry.ts](file://apps/desktop/src/main/ipc/registry.ts)
- [app.ts](file://apps/desktop/src/main/ipc/app.ts)
- [chat.ts](file://apps/desktop/src/main/ipc/chat.ts)
- [engine.ts](file://apps/desktop/src/main/ipc/engine.ts)
- [workspace.ts](file://apps/desktop/src/main/ipc/workspace.ts)
- [update.ts](file://apps/desktop/src/main/ipc/update.ts)
- [main/index.ts](file://apps/desktop/src/main/index.ts)
- [useEngine.ts](file://apps/desktop/src/renderer/app-shell/useEngine.ts)
- [ipc-contract.test.ts](file://apps/desktop/tests/integration/ipc-contract.test.ts)
- [mock-update-server.ts](file://apps/desktop/e2e/fixtures/mock-update-server.ts)
</cite>

## 目录

1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能与调试建议](#性能与调试建议)
8. [故障排查](#故障排查)
9. [结论](#结论)
10. [附录：新增通道流程与测试方式](#附录新增通道流程与测试方式)

## 引言

本仓库的桌面应用采用主进程、预加载和渲染器三层结构，并通过 Electron IPC 进行跨进程通信。IPC 层的唯一事实来源是共享包中的契约定义：它既约束主进程注册的请求通道、事件通道与类型，也约束预加载桥暴露给渲染器的方法签名。

IPC 层遵循以下安全与设计原则：

- 所有调用必须通过共享契约中登记的通道，不得在预加载层或主进程侧新增白名单外的通道。
- 异常不会以裸错误形式跨越进程边界；主进程将任意错误统一转换为 `RError`，渲染器使用相同类型接收成功结果或规范化错误。
- 预加载层仅暴露 `window.riccon` 白名单对象，不向渲染器直接导出 `ipcRenderer`。
- 通道清单使用编译期与运行期双重断言，保证契约、注册表和分发逻辑保持同步。
- 引擎更新等长时间操作使用异步安装加进度事件模式，避免阻塞 RPC 响应。
- 工作区、会话、权限、更新、引擎状态等能力按主题分组注册，便于独立测试和替换实现。

本文将逐组说明 `app`、`chat`、`engine`、`workspace`、`update` 通道，解释参数、返回值、错误约定、双向通信模型以及常见问题处理方式。

## 项目结构

IPC 相关文件可分为三个层次：

| 层次 | 主要职责 | 关键文件 |
|---|---|---|
| 共享契约 | 定义通道名、调用映射、事件映射和运行时白名单检查 | [ipc-contract.ts](file://packages/shared/src/ipc-contract.ts) |
| 预加载桥 | 将调用和事件订阅封装为 `window.riccon` 白名单方法 | [bridge.ts](file://apps/desktop/src/preload/bridge.ts)、[preload/index.ts](file://apps/desktop/src/preload/index.ts) |
| 主进程注册表 | 集中挂载所有 IPC 传输，把未注册通道、未知通道和异常统一转换为结构化错误 | [registry.ts](file://apps/desktop/src/main/ipc/registry.ts) |
| 业务通道组 | app、engine、workspace、chat、update 五个分组的处理器 | [app.ts](file://apps/desktop/src/main/ipc/app.ts)、[engine.ts](file://apps/desktop/src/main/ipc/engine.ts)、[workspace.ts](file://apps/desktop/src/main/ipc/workspace.ts)、[chat.ts](file://apps/desktop/src/main/ipc/chat.ts)、[update.ts](file://apps/desktop/src/main/ipc/update.ts) |
| 主进程装配 | 构建服务实例、注入依赖、注册全部通道并广播事件 | [main/index.ts](file://apps/desktop/src/main/index.ts) |
| 渲染器消费方 | 读取初始状态、订阅事件、调用引擎与聊天通道 | [useEngine.ts](file://apps/desktop/src/renderer/app-shell/useEngine.ts) |
| 集成测试 | 验证契约清单、注册分发、通道映射和序列化行为 | [ipc-contract.test.ts](file://apps/desktop/tests/integration/ipc-contract.test.ts) |

```mermaid
graph TB
    Contract["共享契约<br/>ipc-contract.ts"]
    Bridge["预加载桥<br/>bridge.ts"]
    Preload["预加载入口<br/>preload/index.ts"]
    Registry["IPC 注册中心<br/>registry.ts"]
    Handlers["业务通道处理器<br/>app / engine / workspace / chat / update"]
    MainIndex["主进程装配<br/>main/index.ts"]
    Renderer["渲染器消费者<br/>useEngine.ts"]

    Contract --> Bridge
    Contract --> Registry
    Preload --> Bridge
    Bridge --> MainIndex
    MainIndex --> Registry
    Registry --> Handlers
    MainIndex --> Registry
    Renderer --> Bridge
```

**图示来源**   
- [ipc-contract.ts:1-237](file://packages/shared/src/ipc-contract.ts#L1-L237)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [main/index.ts:1-200](file://apps/desktop/src/main/index.ts#L1-L200)
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)

**章节来源**   
- [ipc-contract.ts:1-237](file://packages/shared/src/ipc-contract.ts#L1-L237)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [main/index.ts:1-200](file://apps/desktop/src/main/index.ts#L1-L200)

## 核心组件

### 共享契约

`IpcInvokeMap` 是唯一事实来源，它将字符串通道名与请求、响应类型绑定。它被用于：

- 生成 `IpcInvokeChannel` 联合类型。
- 构造运行时白名单集合 `IPC_INVOKE_CHANNELS`。
- 让 `IpcRegistry` 只挂载契约中声明的通道。
- 通过 `AssertAllIpcInvokeChannelsListed` 校验没有未在常量列表声明的调用通道。

`IpcEventMap` 负责事件通道的类型声明。事件与调用是两个独立的命名空间：渲染器不能把事件通道当成 invoke channel 调用，集成测试会校验这一点。

```mermaid
classDiagram
    class IpcInvokeMap {
        +settings_get
        +settings_update
        +privacy_setConsent
        +engine_getState
        +engine_restart
        +engine_setMode
        +engine_testConnection
        +engine_checkCompat
        +update_check
        +update_install
        +update_rollback
        +update_apply
        +app_getInfo
        +app_openLogs
        +workspaces_list
        +workspaces_getState
        +workspaces_openDialog
        +workspaces_add
        +workspaces_remove
        +workspaces_setActive
        +workspaces_setActiveSession
        +chat_listSessions
        +chat_createSession
        +chat_updateSession
        +chat_deleteSession
        +chat_listMessages
        +chat_sendPrompt
        +chat_interrupt
        +chat_refresh
        +chat_listPendingPermissions
        +chat_replyPermission
        +chat_listSavedPermissions
        +chat_removeSavedPermission
        +chat_pickAttachments
        +chat_getConnection
    }

    class IpcEventMap {
        +engine_stateChanged
        +update_progress
        +app_error
        +app_navigateSettings
        +chat_events
        +chat_connection
    }

    class IpcRegistry {
        +register(channel, handler)
        +install()
        +dispatch(channel, payload, event)
        +normalizeError(error)
    }

    class RicconBridge {
        +settings
        +privacy
        +engine
        +update
        +app
        +workspaces
        +chat
        +onEngineStateChanged
        +onUpdateProgress
        +onAppError
        +onNavigateSettings
        +onChatEvents
        +onChatConnection
    }

    IpcRegistry --> IpcInvokeMap : "白名单限制"
    IpcRegistry --> IpcEventMap : "事件广播"
    RicconBridge --> IpcInvokeMap : "类型引用"
```

**图示来源**   
- [ipc-contract.ts:1-237](file://packages/shared/src/ipc-contract.ts#L1-L237)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)

### 预加载桥

预加载桥是渲染器和 Electron IPC 之间的受控边界。它的核心规则如下：

- 不接受任意 `channel` 字符串，只接受由 `IpcInvokeChannel` 推断的类型安全通道。
- 每个上层方法只是对 `call` 函数的薄封装，因此新增方法不会引入新的隐式通道。
- 所有调用返回 `IpcReply<T>`，即正常响应或 `RError`。
- 所有事件监听器只允许 `IpcEventChannel`，避免调用方误用事件通道。
- preload 模块本身不直接 import Electron；`preload/index.ts` 将 `ipcRenderer.invoke` 和 `ipcRenderer.on` 注入为 `invoke` 与 `subscribe`，使 bridge 可以在纯 Node 测试中使用 fake transport。

```mermaid
flowchart TD
    RenderCall["渲染器调用 window.riccon.*"] --> Bridge["createRicconBridge 封装 call"]
    Bridge --> Invoke["invoke(channel, payload)"]
    Invoke --> Transport["ipcRenderer.invoke"]
    Transport --> Main["主进程 IpcRegistry.dispatch"]
    Main --> Handler["业务 handler"]
    Handler --> Reply{"正常结果还是异常？"}
    Reply -->|"正常"| Success["Promise 解析为 T"]
    Reply -->|"异常"| Normalize["normalizeError"]
    Normalize --> Error["Promise 解析为 RError"]
    Broadcast["主进程广播事件"] --> On["ipcRenderer.on"]
    On --> Listener["渲染器 on* 监听器"]
```

**图示来源**   
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)
- [preload/index.ts:1-24](file://apps/desktop/src/preload/index.ts#L1-L24)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)

### 注册中心与分发器

`IpcRegistry` 是 IPC 的门面。它的工作包括：

1. `register` 只允许登记白名单通道；重复注册或传入非函数 handler 直接抛出。
2. `install` 对所有 `IPC_INVOKE_CHANNELS` 挂载一次传输。若同一 `IpcRegistry` 被重复安装，会抛出错误。
3. `dispatch` 首先判断通道是否属于白名单；若不是则返回“未知的 IPC 通道”；若白名单中存在但未注册 handler，则返回“IPC 通道未注册”。
4. `normalizeError` 会把原始错误统一为 `RError`，且已经为 `RError` 的对象原样透传。
5. `registeredChannels` 暴露已注册句柄的键集，方便测试断言。

这个设计保证了渲染器永远不会收到裸 `Error` 对象；跨进程边界的错误始终是结构化对象。

```mermaid
flowchart TD
    Start(["进入 dispatch"]) --> CheckWhite["通道是否在 IPC_INVOKE_CHANNELS 中？"]
    CheckWhite -->|"否"| Unknown["返回“未知的 IPC 通道” RError"]
    CheckWhite -->|"是"| FindHandler["查找已注册 handler"]
    FindHandler --> HasHandler{"存在 handler？"}
    HasHandler -->|"否"| NotRegistered["返回“IPC 通道未注册” RError"]
    HasHandler -->|"是"| RunHandler["执行 handler"]
    RunHandler --> Throw{"handler 抛出异常？"}
    Throw -->|"是"| Normalized["normalizeError 转为 RError"]
    Throw -->|"否"| ReturnResult["返回正常结果"]
    Unknown --> End(["结束"])
    NotRegistered --> End
    Normalized --> End
    ReturnResult --> End
```

**图示来源**   
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [ipc-contract.ts:201-237](file://packages/shared/src/ipc-contract.ts#L201-L237)

**章节来源**   
- [ipc-contract.ts:1-237](file://packages/shared/src/ipc-contract.ts#L1-L237)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)
- [preload/index.ts:1-24](file://apps/desktop/src/preload/index.ts#L1-L24)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)

## 架构总览

下图展示了一次完整的单向 RPC 和一对双向回调流程：渲染器发起引擎重启，主进程返回新状态并通过事件推送后续变化；更新检查则是长轮询式异步流程。

```mermaid
sequenceDiagram
    participant R as "渲染器 useEngine"
    participant B as "预加载 riccon 桥"
    participant S as "Electron ipcMain"
    participant G as "IpcRegistry"
    participant E as "EngineModeController"
    participant L as "引擎生命周期"

    R->>B: "engine.restart()"
    B->>S: "ipcRenderer.invoke('engine:restart')"
    S->>G: "dispatch('engine:restart')"
    G->>E: "restart()"
    E->>L: "restart()"
    L-->>E: "EngineRuntimeState"
    E-->>G: "EngineRuntimeState"
    G-->>B: "EngineRuntimeState"
    B-->>R: "EngineRuntimeState"

    Note over G, E: "状态变更后广播事件"
    E-->>G: "订阅事件"
    G-->>R: "engine:stateChanged"
```

**图示来源**   
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [engine.ts:1-200](file://apps/desktop/src/main/ipc/engine.ts#L1-L200)

## 详细组件分析

### app：应用信息与安全诊断

`app` 分组提供面向 About 页、设置入口和诊断日志的基础能力。

| 通道 | 参数 | 返回值 | 行为说明 |
|---|---|---|---|
| `app:getInfo` | 无 | `AppInfo` | 向渲染器提供应用版本、平台、架构、引擎就绪信息等。 |
| `app:openLogs` | 无 | `{ ok: boolean }` | 打开用户数据下的日志目录；失败时由 `IpcRegistry` 归一化为 `RError`。 |

`registerAppIpc` 依赖 `getAppInfo` 和 `openLogs`。这种依赖注入方式使单元测试无需启动 Electron 即可验证错误归一化行为。

```mermaid
flowchart TD
    GetInfo["渲染器 app:getInfo"] --> AppIpc["registerAppIpc"]
    AppIpc --> DepsGetInfo["依赖 getAppInfo"]
    DepsGetInfo --> Info["AppInfo"]
    OpenLogs["渲染器 app:openLogs"] --> AppIpcOpen["openLogs handler"]
    AppIpcOpen --> DepsOpenLogs["依赖 openLogs"]
    DepsOpenLogs --> Ok["{ ok: true }"]
    DepsOpenLogs -. 抛错 .-> Normalized["IpcRegistry.normalizeError"]
```

**图示来源**   
- [app.ts:1-23](file://apps/desktop/src/main/ipc/app.ts#L1-L23)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)

**章节来源**   
- [app.ts:1-23](file://apps/desktop/src/main/ipc/app.ts#L1-L23)

### engine：生命周期、模式控制器与状态广播

`engine` 分组承担三类职责：

1. 基础状态读取与重启：`engine:getState`、`engine:restart`。
2. 引擎模式切换：`engine:setMode`、`engine:testConnection`、`engine:checkCompat`。
3. 状态事件广播：`engine:stateChanged`。

`registerEngineIpc` 接收一个 `EngineStateSource` 和一个广播函数。它注册两个查询通道，并把 `source.subscribe` 的结果广播到 `engine:stateChanged`。这体现了“命令读/写”和“状态广播”的职责分离。

`EngineModeController` 实现了 `bundled` 与 `external` 两种模式的状态机。关键行为包括：

- 构造函数监听底层生命周期事件，仅在 `bundled` 模式下转发到底层订阅者。
- `initialize` 从设置恢复当前模式；若为 `external`，不拉起内置引擎。
- `getState` 在外部模式下返回缓存的外部状态或默认停止状态。
- `setMode` 对外部模式先做互斥锁、连接测试、持久化和状态变更；对内置模式写入配置并尝试启动。
- 模式切换失败时保持当前模式，并通过 `error` 字段返回 `RError`。
- 外部模式重连路径由 `retestExternal` 处理，失败后给出可操作提示。
- 当引擎更新进行中时，切换到外部模式会被拒绝，防止更新期间出现不一致的运行状态。

`update:install` 和 `setMode` 共同依赖更新互斥锁，这是避免安装过程中切换 external 模式的核心保护。

```mermaid
stateDiagram-v2
    [*] --> 已初始化
    已初始化 --> 内置模式 : "initialize 读取 settings"
    已初始化 --> 外部模式 : "external 且有设置"
    内置模式 --> 外部模式 : "setMode 外部模式"
    外部模式 --> 内置模式 : "setMode bundled"
    内置模式 --> 内置模式 : "restart 重启内置引擎"
    外部模式 --> 外部模式 : "restart 重新测试外部连接"
    外部模式 --> 停止 : "外部 server 不可达"
    内置模式 --> 停止 : "内置引擎未就绪"
```

**图示来源**   
- [engine.ts:1-200](file://apps/desktop/src/main/ipc/engine.ts#L1-L200)

**章节来源**   
- [engine.ts:1-200](file://apps/desktop/src/main/ipc/engine.ts#L1-L200)

### workspace：工作空间与会话列表

`workspace` 分组负责最近工作空间列表、活动工作空间以及各工作空间下的激活会话。

| 通道 | 参数 | 返回值 | 行为说明 |
|---|---|---|---|
| `workspaces:list` | 无 | `WorkspaceRef[]` | 最近工作空间引用列表。 |
| `workspaces:getState` | 无 | `WorkspaceStateView` | 快照式视图。 |
| `workspaces:openDialog` | 无 | `WorkspaceStateView \| null` | 调用原生目录选择对话框；取消或未选中返回 `null`。 |
| `workspaces:add` | `{ path }` | `WorkspaceStateView` | 添加工作空间，目录校验、去重、数量上限由服务内部处理。 |
| `workspaces:remove` | `{ path }` | `WorkspaceStateView` | 移除工作空间。 |
| `workspaces:setActive` | `{ path }` | `WorkspaceStateView` | 设置活动工作空间。 |
| `workspaces:setActiveSession` | `{ workspacePath, sessionID }` | `{ ok: boolean }` | 切换指定工作空间中的激活会话；支持 `null`。 |

`openDialog` 返回 `null` 表示用户取消，而不是抛出异常；其余失败一般由 `WorkspaceService` 转为 `RError`，再由 `IpcRegistry` 统一包装。

```mermaid
flowchart TD
    OpenDialog["渲染器 workspaces:openDialog"] --> Dialog["主进程 dialog.showOpenDialog"]
    Dialog --> Cancel{"用户取消？"}
    Cancel -->|"是"| Null["返回 null"]
    Cancel -->|"否"| Add["service.addWorkspace"]
    Add --> State["WorkspaceStateView"]
    List["渲染器 workspaces:list"] --> Service["service.getState"]
    SetActive["render setActive/setActiveSession"] --> Service
```

**图示来源**   
- [workspace.ts:1-51](file://apps/desktop/src/main/ipc/workspace.ts#L1-L51)

**章节来源**   
- [workspace.ts:1-51](file://apps/desktop/src/main/ipc/workspace.ts#L1-L51)

### chat：会话、消息、权限、附件与连接状态

`chat` 分组是目前通道数量最多的一组，涵盖会话管理、消息分页、权限审批、附件选择和连接状态查询。

#### 会话与消息

| 通道 | 参数 | 返回值 | 行为说明 |
|---|---|---|---|
| `chat:listSessions` | `{ directory, search?, archived?, cursor?, limit? }` | `SessionPageView` | 分页列出工作空间下的会话。 |
| `chat:createSession` | `{ directory, title? }` | `SessionView` | 创建会话。 |
| `chat:updateSession` | `{ sessionID, title?, archived? }` | `SessionView` | 修改标题或归档状态。 |
| `chat:deleteSession` | `{ sessionID }` | `{ ok: boolean }` | 删除会话。 |
| `chat:listMessages` | `{ sessionID, cursor?, limit? }` | `MessagePageView` | 分页获取消息。 |
| `chat:sendPrompt` | `{ sessionID, text, files?, delivery? }` | `{ accepted: boolean }` | 提交 Prompt，返回是否已排队接受。 |
| `chat:interrupt` | `{ sessionID }` | `{ ok: boolean }` | 中断正在生成的会话。 |
| `chat:refresh` | `{ directory, sessionID? }` | `ChatSnapshotView` | 组合会话列表、当前会话消息、待处理权限计数和连接状态。 |

#### 权限

| 通道 | 参数 | 返回值 | 行为说明 |
|---|---|---|---|
| `chat:listPendingPermissions` | `{ directory }` | `PermissionRequestView[]` | 列出待审批权限。 |
| `chat:replyPermission` | `{ sessionID, requestID, decision, message? }` | `{ ok: boolean }` | 批准或拒绝某条权限请求。 |
| `chat:listSavedPermissions` | `{ directory }` | `SavedPermissionView[]` | 列出已保存权限。 |
| `chat:removeSavedPermission` | `{ id }` | `{ ok: boolean }` | 删除已保存权限。 |

#### 附件与连接

| 通道 | 参数 | 返回值 | 行为说明 |
|---|---|---|---|
| `chat:pickAttachments` | `{ workspacePath }` | `AttachmentRef[]` | 由主进程调用原生文件选择器。 |
| `chat:getConnection` | 无 | `ChatConnectionState` | 暴露事件桥的连接状态；连接凭证不出主进程。 |

`chat:refresh` 是这一组中最复杂的组合逻辑。它同时请求会话列表与权限摘要，可选地查找当前会话及其消息，并在会话并发删除的情况下忽略特定“未找到”错误。`requireDirectory` 和 `invalidInput` 对输入进行严格校验，空目录或非法输入会抛出结构化 `CHAT_INVALID_INPUT` 错误。

```mermaid
flowchart TD
    Refresh["chat:refresh"] --> Dir["校验 directory"]
    Dir --> Query["并行查询会话列表与权限摘要"]
    Query --> ActiveCheck{"提供 sessionID？"}
    ActiveCheck -->|"否"| Snapshot["组装 ChatSnapshotView"]
    ActiveCheck -->|"是"| FindSession["在列表中查找会话"]
    FindSession --> Found{"找到？"}
    Found -->|"是"| LoadMessages["读取消息与过滤待处理权限"]
    Found -->|"否"| Fallback["按 id 回退获取"]
    Fallback --> StillFound{"回退成功？"}
    StillFound -->|"是"| LoadMessages
    StillFound -->|"否"| Clear["清除 activeSession"]
    LoadMessages --> Snapshot
    Clear --> Snapshot
    Snapshot --> Connection["附加 chat:getConnection"]
```

**图示来源**   
- [chat.ts:1-130](file://apps/desktop/src/main/ipc/chat.ts#L1-L130)

**章节来源**   
- [chat.ts:1-130](file://apps/desktop/src/main/ipc/chat.ts#L1-L130)

### update：应用更新与引擎更新

`update` 分组同时负责客户端自身更新和引擎版本更新。尽管规范名称仍为“应用与引擎更新”，实际代码中 `target` 值限定为 `'app'` 和 `'engine'`。

| 通道 | 参数 | 返回值 | 行为说明 |
|---|---|---|---|
| `update:check` | `{ target }` | `UpdateCheckResult` | 检查客户端或引擎是否有可用更新。 |
| `update:install` | `{ target, version }` | `UpdateInstallResult` | 接受后会异步执行安装，并通过 `update:progress` 推送阶段变化。 |
| `update:rollback` | 无 | `UpdateRollbackResult` | 切换到 N-1 版本；成功后重启引擎。 |
| `update:apply` | 无 | `{ ok: boolean }` | 用户确认安装已下载的客户端更新。 |

#### 更新检查

对于 `update:check`：

- `target = 'app'` 时，优先调用注入的 `checkAppUpdate`；若尚未开放则返回不可用提示。
- `target = 'engine'` 时，先检测 external 模式，不联网直接返回不可用。
- manifest 解析支持 `disabled`、`mirror` 和 `official` 三种渠道。
- official 渠道依赖 `RICCON_UPDATE_URL` 环境变量，要求 HTTPS 或 localhost。
- 最终返回 `available`、`currentVersion`、`latestVersion`、`compatible` 及警告文本。

#### 更新安装

`update:install` 对 `target = 'app'` 和 `target = 'engine'` 有不同分支：

- 外部模式下引擎更新和回滚均被禁用。
- 引擎安装使用进程内互斥锁，防止并发更新。
- 下载进度经 `update:progress` 推送，但 `phase = 'done'` 会被拦截，直到引擎重启完成后再广播真实成功。
- 引擎重启失败会返回带重试动作的失败进度事件。
- 安装过程中的异常会被记录为诊断日志，且不泄露敏感字段。

#### 更新回滚

`update:rollback` 先加锁，再执行回滚；若回滚后的引擎重启失败，会抛出结构化错误，最后释放锁。

```mermaid
sequenceDiagram
    participant Renderer as "渲染器 update 页面"
    participant Bridge as "riccon bridge"
    participant Registry as "IpcRegistry"
    participant Update as "registerUpdateIpc"
    participant Manifest as "manifest fetch"
    participant Install as "install engine update"
    participant Engine as "重启引擎"

    Renderer->>Bridge: "update.check({ target })"
    Bridge->>Registry: "update:check"
    Registry->>Update: "checkEngineUpdate"
    Update->>Manifest: "fetchUpdateManifest"
    Manifest-->>Update: "manifest"
    Update-->>Renderer: "UpdateCheckResult"

    Renderer->>Bridge: "update.install({ target, version })"
    Bridge->>Registry: "update:install"
    Registry->>Update: "install 分支处理"
    Update->>Install: "异步安装并开始进度事件"
    Install-->>Renderer: "update:progress(下载、校验...)"
    Install-->>Engine: "done 触发重启"
    Engine-->>Renderer: "update:progress(done)"
```

**图示来源**   
- [update.ts:201-390](file://apps/desktop/src/main/ipc/update.ts#L201-L390)
- [ipc-contract.ts:1-200](file://packages/shared/src/ipc-contract.ts#L1-L200)

**章节来源**   
- [update.ts:1-390](file://apps/desktop/src/main/ipc/update.ts#L1-L390)
- [ipc-contract.ts:1-200](file://packages/shared/src/ipc-contract.ts#L1-L200)

## 依赖关系分析

IPC 层依赖方向非常明确：渲染器依赖预加载桥，预加载桥依赖共享契约，主进程处理器依赖 `IpcRegistry`，而注册中心依赖共享契约的白名单。

```mermaid
graph LR
    Shared["@riccon/shared 契约"]
    Registry["主进程 IpcRegistry"]
    App["app 处理器"]
    Engine["engine 处理器"]
    Workspace["workspace 处理器"]
    Chat["chat 处理器"]
    Update["update 处理器"]
    Bridge["preload bridge"]
    Main["main/index"]

    Shared --> Registry
    Shared --> Bridge
    Registry --> App
    Registry --> Engine
    Registry --> Workspace
    Registry --> Chat
    Registry --> Update
    Bridge --> Main
    Main --> Registry
```

**图示来源**   
- [ipc-contract.ts:1-237](file://packages/shared/src/ipc-contract.ts#L1-L237)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)
- [main/index.ts:1-200](file://apps/desktop/src/main/index.ts#L1-L200)

关键依赖特征如下：

| 依赖 | 耦合方式 | 影响 |
|---|---|---|
| 共享契约 → 主进程 | 编译期类型与 `isIpcInvokeChannel`、`isIpcEventChannel` | 新增通道若不登记，会在注册分发层报类型或运行时错误。 |
| 主进程注册表 → 业务处理器 | 依赖注入的 `IpcTransport` | 可在纯 Node 环境测试，无需 Electron。 |
| 预加载桥 → Electron | 仅位于 `preload/index.ts` | bridge 本体不 import Electron，测试可注入 fake。 |
| 更新系统 → 互斥锁 | 共享 `sharedEngineUpdateLock` | 阻止安装过程中切换到外部模式。 |
| 渲染器 → 预加载桥 | 仅限 `window.riccon` | 禁止渲染器直接调用 `ipcRenderer`。 |

## 性能与调试建议

### 通道性能特征

| 通道类别 | 延迟特征 | 建议 |
|---|---|---|
| 轻量查询 | `app:getInfo`、`app:openLogs`、`chat:getConnection` | 可作为初始状态快速读取；失败需降级 UI。 |
| 工作区状态 | `workspaces:getState`、`listSessions` | 适合缓存，结合增量事件减少频繁轮询。 |
| 会话消息 | `chat:listMessages`、`chat:listSessions` | 使用分页 `cursor`、`limit`，避免一次性拉取大图。 |
| 长任务 | `update:install`、`update:rollback`、`engine:setMode` | 不要等待 RPC resolve 作为进度来源；应订阅 `update:progress`。 |
| 流式事件 | `chat:events`、`engine:stateChanged` | 批量合并；前端应按 `seq` 单调递增顺序应用。 |

### 调试建议

1. **先看 `RError.code`**：`INTERNAL` 通常来自 `IpcRegistry.normalizeError`，表示 handler 抛出了未被显式处理的异常。
2. **区分“未注册”和“参数无效”**：
   - `unknown channel`：可能使用了事件通道而非调用通道，或在测试中未调用 `install()`。
   - `IPC 通道未注册`：白名单存在，但对应 `registerXxxIpc` 未注册 handler。
   - `CHAT_INVALID_INPUT`：来自 chat 分组的前置参数校验。
   - `SETTINGS_INVALID`、`UPDATE_INSTALL_FAILED`、`ENGINE_START_FAILED` 表示业务层明确的失败语义。
3. **打印通道名与负载**：在 `IpcRegistry.dispatch` 或测试 transport 中打印 `channel` 与 JSON 序列化的 `payload`，可快速判断是否路由正确。
4. **关注事件与调用的命名混淆**：`chat:events` 和 `engine:stateChanged` 只能通过 `on*` 订阅，不能作为 invoke channel 调用。
5. **生产环境注意 CSP 与窗口销毁**：`main/index.ts` 中的全局广播会跳过已销毁窗口，渲染器关闭后应避免继续持有监听器。
6. **更新流程要覆盖 done 节点**：测试 mock 更新服务器时，既要校验 `update:progress`，也要验证引擎重启阶段的 `done` 事件。

**章节来源**   
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [chat.ts:1-130](file://apps/desktop/src/main/ipc/chat.ts#L1-L130)
- [update.ts:201-390](file://apps/desktop/src/main/ipc/update.ts#L201-L390)
- [main/index.ts:1-200](file://apps/desktop/src/main/index.ts#L1-L200)

## 故障排查

### 找不到 handler

常见原因：

- 忘记调用对应 `registerXxxIpc`。
- 只在开发入口注册了通道，而集成测试使用的 `IpcRegistry` 实例未注册。
- `install()` 未被调用，导致 `transport.handle` 从未被调用，RPC 可能表现为 reject 或未到达 handler。

`IpcRegistry.dispatch` 对白名单之外和未注册通道都返回 `RError`，其中未注册通道的 `detail` 包含通道名，非常适合快速定位。

### 类型不匹配

类型不匹配不会在运行时变成 `RError`；它主要表现为用户界面无法拿到预期字段，或 TypeScript 报错。排查步骤：

1. 先确认 `IpcInvokeMap[C]['response']` 是否与 bridge 接口一致。
2. 确认 bridge 方法是否真正调用目标通道名。
3. 使用集成测试中的录制方式断言实际 invoked channel 列表。
4. 如果响应缺少字段，优先检查主进程 handler 返回对象是否完全符合契约，而不是假设 preload 做了自动转换。

### 渲染器未就绪

`useEngine` 在组件挂载时先订阅 `engine:stateChanged`，再请求初始快照。它使用 `activeRef` 防止卸载后更新状态，并在初始请求 reject 时写入错误码。

常见问题：

- 渲染器在预加载资源未完成时提前调用 `window.riccon`。
- 窗口已销毁但仍收到广播事件。
- 主进程生命周期尚未初始化，例如引擎生命周期还未创建。
- 测试中使用 mock `window.riccon`，但未模拟订阅回调，导致 loading 状态不释放。

最佳做法是确保渲染器只在 `ready-to-show` 之后的路由中访问 `window.riccon`，并在组件卸载时调用返回的注销函数。

### update 相关典型失败

| 场景 | 期望行为 | 排查重点 |
|---|---|---|
| external 模式下调用 `update:install` | 立即返回 `accepted: false` 并携带失败进度 | 检查 `settings.engine.mode`。 |
| `channel = disabled` | 返回不可用并附带提示 | 检查设置中的更新渠道。 |
| official 渠道未配置 | 返回 URL 为空，附带可读提示 | 检查 `RICCON_UPDATE_URL`。 |
| 安装已完成但引擎重启失败 | 广播 `failed` 而非静默 `done` | 检查重启逻辑和 `restartEngine` 返回状态。 |
| 更新过程中切换 external 模式 | 被拒绝 | 检查互斥锁是否仍在 busy。 |

**章节来源**   
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [update.ts:201-390](file://apps/desktop/src/main/ipc/update.ts#L201-L390)
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)
- [ipc-contract.test.ts:1-200](file://apps/desktop/tests/integration/ipc-contract.test.ts#L1-L200)

## 结论

该项目的 IPC 通信层围绕共享契约建立了一条清晰的边界：

- 契约层既是类型来源，也是白名单来源。
- 预加载桥只暴露 `window.riccon`，禁止直接暴露 IPC 原始 API。
- 主进程注册中心统一管理通道挂载、未知通道和异常归一化。
- 业务分组处理器通过依赖注入解耦 Electron、文件系统、设置存储和引擎生命周期。
- 引擎更新、引擎模式、会话刷新等复杂场景使用“异步任务 + 事件”的模式，避免阻塞式 RPC。

要扩展这条链路，最安全的做法始终是先在共享契约中补充类型与通道，然后注册主进程 handler，最后在预加载桥增加类型安全方法。任何绕过契约的行为都会破坏编译期检查，从而降低端到端的安全性。

## 附录：新增通道流程与测试方式

### 新增调用通道的标准步骤

1. **定义契约类型**  
   在 `IpcInvokeMap` 中添加通道名、`request` 和 `response` 类型。类型应尽量精确，避免使用过于宽松的 `any`。

2. **确认通道加入常量清单**  
   如果新通道属于调用通道，需要加入 `IPC_INVOKE_CHANNELS`。否则 `AssertAllIpcInvokeChannelsListed` 类型断言会在编译时报错。

3. **在主进程中注册 handler**  
   在对应分组文件中调用 `registry.register(channel, handler)`。如果是全新分组，应在主进程装配处调用对应的 `registerXxxIpc`。

4. **在预加载桥暴露方法**  
   在 `bridge.ts` 中添加方法，复用 `call(channel, payload)`，并确保其 `input` 类型由 `BridgeRequest<C>` 推导。

5. **编写类型对齐测试**  
   至少覆盖：
   - 调用通道列表完整。
   - 事件通道不会被误作调用通道。
   - 异常被归一化为 `RError`。
   - 预加载桥不泄露敏感字段。

6. **必要时添加集成测试或 E2E**  
   引擎更新可使用 mock 更新服务器生成 zip fixture 和 manifest；其他通道可通过录制 `IpcTransport` 验证调用链。

### 类型对齐规则

| 规则 | 说明 |
|---|---|
| 通道名一致性 | 常量、`IpcInvokeMap`、bridge 方法、主进程 `register` 必须完全一致。 |
| 请求响应对称 | bridge 的 input 类型和 response Promise 类型必须引用同一契约字段。 |
| 不允许额外公开方法 | `Rpcbridge` 接口扩展时应新增方法，而不应绕过 `call`。 |
| 事件命名与调用命名分离 | 事件通道不应出现在 invoke 列表中。 |
| 运行时白名单 | `isIpcInvokeChannel` 决定分发是否能继续执行。 |
| 编译期校验 | `AssertAllIpcInvokeChannelsListed` 和 `AssertAllIpcEventChannelsListed` 应在新增通道后仍然通过。 |

### 双向通信模式

| 模式 | 方向 | 典型用法 | 注意事项 |
|---|---|---|---|
| 调用式 | 渲染器 → 主进程 | `engine:getState`、`chat:listMessages` | 返回 `Promise<T \| RError>`。 |
| 事件式 | 主进程 → 渲染器 | `engine:stateChanged`、`update:progress`、`chat:events`、`chat:connection`、`app:error`、`app:navigateSettings` | 通过 `on*` 订阅；卸载时必须注销。 |
| 长任务式 | 渲染器发起 → 事件推进 | `update:install`、`update:rollback` | 响应只表示接受；结果看进度事件。 |
| 连接状态式 | 事件驱动 + 可选查询 | `chat:events`、`chat:getConnection` | 事件流掉线时可触发 `chat:refresh`。 |

### Mock IPC 的方式

推荐按分层注入测试替身：

| 层次 | Mock 目标 | 目的 |
|---|---|---|
| 主进程 | `IpcTransport`、`IpcRegistry`、业务依赖 | 不需要 Electron，可直接测试注册和分发。 |
| 预加载 | `invoke`、`subscribe` | 记录通道名和参数，校验桥不泄漏通道。 |
| 渲染器 | `window.riccon` | 控制订阅回调、loading 和错误状态。 |
| 更新 | mock-manifest、zip fixture、mock HTTP 服务器 | 验证 check、install、rollback、progress 全链路。 |

集成测试示例展示了三种常用技巧：

1. 用自定义 `IpcTransport` 记录 `install()` 挂载的全部通道。
2. 用 fake `IpcInvoke` 和 `IpcSubscribe` 验证 bridge 调用了所有契约方法。
3. 用真实文件系统与 fake safe storage 验证 setting 视图中不包含 `secretRef` 或明文密钥。

```mermaid
sequenceDiagram
    participant Test as "集成测试"
    participant Transport as "fake IpcTransport"
    participant Registry as "IpcRegistry"
    participant Bridge as "fake bridge invoke"
    participant Channels as "registerXxxIpc"

    Test->>Registry: "new IpcRegistry(fake transport)"
    Test->>Registry: "install()"
    Registry->>Transport: "handle(IPC_INVOKE_CHANNELS)"
    Test->>Bridge: "调用所有 bridge 方法"
    Bridge->>Transport: "invoke(channel, payload)"
    Registry->>Channels: "dispatch 到具体 handler"
    Channels-->>Test: "期望 RError 或契约返回值"
```

**图示来源**   
- [ipc-contract.test.ts:1-200](file://apps/desktop/tests/integration/ipc-contract.test.ts#L1-L200)
- [mock-update-server.ts:1-158](file://apps/desktop/e2e/fixtures/mock-update-server.ts#L1-L158)
- [registry.ts:1-113](file://apps/desktop/src/main/ipc/registry.ts#L1-L113)
- [bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)