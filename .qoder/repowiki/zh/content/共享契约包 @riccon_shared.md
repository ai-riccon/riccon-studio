# 共享契约包 @riccon/shared

<cite>
**本文引用的文件**   
- [package.json](file://packages/shared/package.json)
- [index.ts](file://packages/shared/src/index.ts)
- [engine.ts](file://packages/shared/src/engine.ts)
- [chat.ts](file://packages/shared/src/chat.ts)
- [chat-events.ts](file://packages/shared/src/chat-events.ts)
- [ipc-contract.ts](file://packages/shared/src/ipc-contract.ts)
- [ipc-contract.md](file://specs/001-desktop-shell/contracts/ipc-contract.md)
- [app.ts](file://apps/desktop/src/main/ipc/app.ts)
- [engine.ts](file://apps/desktop/src/main/ipc/engine.ts)
- [chat.ts](file://apps/desktop/src/main/ipc/chat.ts)
- [bridge.ts](file://apps/desktop/src/preload/bridge.ts)
- [chat.test.ts](file://packages/shared/src/__tests__/chat-types.test.ts)
- [chat-events.test.ts](file://packages/shared/src/__tests__/chat-events.test.ts)
- [errors.test.ts](file://packages/shared/src/__tests__/errors.test.ts)
- [ipc-contract.test.ts](file://packages/shared/src/__tests__/ipc-contract.test.ts)
</cite>

## 目录

1. [介绍](#介绍)
2. [项目结构](#项目结构)
3. [核心导出概览](#核心导出概览)
4. [架构总览](#架构总览)
5. [详细类型分析](#详细类型分析)
6. [IPC 通道与扩展规则](#ipc-通道与扩展规则)
7. [依赖关系分析](#依赖关系分析)
8. [性能与可靠性考虑](#性能与可靠性考虑)
9. [故障排查指南](#故障排查指南)
10. [结论](#结论)

## 介绍

`@riccon/shared` 是桌面应用的唯一共享契约层。它的职责不是实现业务逻辑，而是定义 main、preload 和 renderer 三方必须遵守的类型与纯函数契约。该包没有运行时依赖，入口声明 `main`、`types` 与 `exports.types` 都指向 `src/index.ts`，因此 TypeScript、测试以及打包器都可以直接消费源码级类型。

包的说明明确将其定位为“riccon-studio 共享契约类型与纯函数（零运行时依赖）”，并暴露应用名常量、引擎领域类型、聊天领域类型、聊天事件映射函数，以及 IPC 通道命名与载荷映射。由于主进程、预加载脚本与渲染进程运行在不同的 JavaScript 上下文中，这种单向的契约复用方式避免了重复手写字符串型通道名，同时让 IPC 输入输出在编译期被约束。

**章节来源**
- [package.json:1-19](file://packages/shared/package.json#L1-L19)
- [index.ts:1-9](file://packages/shared/src/index.ts#L1-L9)

## 项目结构

共享包的代码组织按“领域 + 跨进程契约”拆分：

| 文件 | 职责 |
|---|---|
| [index.ts](file://packages/shared/src/index.ts) | 聚合导出，包含 `APP_NAME` 常量及四个领域模块 |
| [engine.ts](file://packages/shared/src/engine.ts) | 错误模型、设置结构、引擎状态、更新与安装元数据 |
| [chat.ts](file://packages/shared/src/chat.ts) | 工作空间、会话、消息、权限、附件、连接状态与快照 |
| [chat-events.ts](file://packages/shared/src/chat-events.ts) | 将上游 opencode 原始事件规范化为 `ChatEvent` 的纯函数族 |
| [ipc-contract.ts](file://packages/shared/src/ipc-contract.ts) | `IpcInvokeMap`、事件映射、通道常量与集合判定函数 |

```mermaid
graph TB
  Shared["@riccon/shared"]
  Index["聚合导出 index.ts"]
  Engine["引擎与设置 engine.ts"]
  Chat["聊天域 chat.ts"]
  Events["聊天事件映射 chat-events.ts"]
  Ipc["IPC 契约 ipc-contract.ts"]

  Shared --> Index
  Index --> Engine
  Index --> Chat
  Index --> Events
  Index --> Ipc
  Ipc --> Engine
  Ipc --> Chat
  Events --> Chat
```

**图表来源**
- [index.ts:1-9](file://packages/shared/src/index.ts#L1-L9)
- [engine.ts:1-40](file://packages/shared/src/engine.ts#L1-L40)
- [chat.ts:1-30](file://packages/shared/src/chat.ts#L1-L30)
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)
- [ipc-contract.ts:1-45](file://packages/shared/src/ipc-contract.ts#L1-L45)

**章节来源**
- [index.ts:1-9](file://packages/shared/src/index.ts#L1-L9)
- [engine.ts:1-40](file://packages/shared/src/engine.ts#L1-L40)
- [chat.ts:1-30](file://packages/shared/src/chat.ts#L1-L30)
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)
- [ipc-contract.ts:1-45](file://packages/shared/src/ipc-contract.ts#L1-L45)

## 核心导出概览

共享包对外暴露的对象可分为五类：

| 导出类别 | 典型成员 | 作用 |
|---|---|---|
| 应用与工具常量 | `APP_NAME`、`APP_SETTINGS_SCHEMA_VERSION` | 作为多模块共识值 |
| 设置与视图 | `AppSettings`、`AppSettingsView`、`AppSettingsPatch`、`createDefaultAppSettings` | 配置持久化、脱敏视图与增量补丁 |
| 引擎状态 | `EngineRuntimeState`、`InstalledEngine`、`UpdateCheckResult`、`UpdateProgress` | 主进程向 UI 推送的运行时状态 |
| 统一错误 | `RError`、`RErrors` 中的错误码与作用建议 | 禁止裸异常穿越进程边界 |
| 聊天契约 | `SessionView`、`MessageView`、`PermissionRequestView`、`ChatSnapshotView` | 渲染进程的只读视图模型 |
| 事件规范化 | `toChatEvent`、`ChatEvent`、`ChatEventBatch` | 上游事件 → 规范事件 |
| IPC 契约 | `IpcInvokeMap`、`IpcEventMap`、`IPC_INVOKE_CHANNELS`、`IPC_EVENT_CHANNELS` | 通道名称与载荷的唯一事实源 |

渲染进程和主进程不应各自维护 IPC 通道名字符串；它们应从同一导入源取出映射类型或常量。新增或修改类型时，应同步检查测试文件和共享包版本，因为版本号是当前发布产物间契约稳定性的外部信号。

**章节来源**
- [index.ts:1-9](file://packages/shared/src/index.ts#L1-L9)
- [engine.ts:1-40](file://packages/shared/src/engine.ts#L1-L40)
- [engine.ts:200-279](file://packages/shared/src/engine.ts#L200-L279)
- [chat.ts:1-30](file://packages/shared/src/chat.ts#L1-L30)
- [chat.ts:200-328](file://packages/shared/src/chat.ts#L200-L328)
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)
- [ipc-contract.ts:1-60](file://packages/shared/src/ipc-contract.ts#L1-L60)

## 架构总览

`@riccon/shared` 位于调用方和具体实现之间。它不创建网络请求、不读取文件系统，也不持有 Electron 对象；它把三个关键边界收敛为可验证的 TypeScript 契约：

1. **设置模型与脱敏视图**。
2. **引擎运行状态与更新结果**。
3. **聊天事件与 IPC 载荷**。

```mermaid
graph TB
  Renderer["渲染进程<br/>renderer"]
  Preload["预加载桥接<br/>preload"]
  Main["主进程<br/>main"]
  Engine["上游引擎<br/>opencode 2.4.3"]
  Contract["@riccon/shared<br/>共享契约"]

  Renderer -->|"调用 IpcInvokeMap 中的通道"| Preload
  Preload -->|"转发至 ipcRenderer.invoke"| Main
  Main -->|"注册处理器并返回载荷"| Preload
  Preload -->|"返回 Promise"| Renderer
  Main -->|"订阅事件并发出"| Preload
  Preload -->|"event 转发到 renderer"| Renderer
  Main --> Engine
  Engine --> Main
  Contract --> Renderer
  Contract --> Preload
  Contract --> Main
```

上述流程体现共享包对三端的类型约束：

- 渲染进程用 `IpcInvokeMap` 的键确定可调用通道。
- 预加载桥接到 Electron IPC，但负载形状由 `IpcInvokeChannel` 限制。
- 主进程实现对应处理器，并依据映射返回期望响应。

**图表来源**
- [ipc-contract.ts:1-60](file://packages/shared/src/ipc-contract.ts#L1-L60)
- [ipc-contract.ts:200-237](file://packages/shared/src/ipc-contract.ts#L200-L237)
- [engine.ts:90-150](file://packages/shared/src/engine.ts#L90-L150)
- [chat.ts:200-328](file://packages/shared/src/chat.ts#L200-L328)

**章节来源**
- [ipc-contract.ts:1-60](file://packages/shared/src/ipc-contract.ts#L1-L60)
- [engine.ts:90-150](file://packages/shared/src/engine.ts#L90-L150)

## 详细类型分析

### 统一错误 RError

`RError` 是主进程与客户端之间的统一错误边界，取代在进程间抛出裸异常的写法。其字段含义如下：

| 字段 | 类型 | 含义 |
|---|---|---|
| `code` | `RErrorsCode` | 区分可诊断失败场景的枚举字符串 |
| `message` | `string` | 面向用户或开发者的中文可读信息 |
| `detail` | `string \| undefined` | 供日志与诊断使用，不应作为主界面展示文本 |
| `action` | `RErrorsAction \| undefined` | 建议用户执行的后续动作 |

可用的 `RErrorsCode` 包括引擎启动失败、引擎不可兼容、引擎缺失、外部服务端不可达、认证失败、检查和更新失败、设置无效、工作空间相关失败、聊天不可用、会话不存在、权限不存在、附件无效、输入无效等。`RErrorsAction` 提供重试、回滚、打开设置、打开日志等标准动作选项。

`isRErrors` 是一个类型守卫函数，用于判断任意未知值是否满足 `RErrors` 的最小结构：存在字符串类型的 `code` 和 `message`。这使校验后的错误处理分支可在渲染端进行安全分支判断。

**章节来源**
- [engine.ts:17-40](file://packages/shared/src/engine.ts#L17-L40)
- [engine.ts:268-279](file://packages/shared/src/engine.ts#L268-L279)
- [errors.test.ts](file://packages/shared/src/__tests__/errors.test.ts)

### 引擎运行时状态 EngineRuntimeState

`EngineRuntimeState` 是主进程向客户端推送的核心状态视图，用于描述本地引擎实例：

| 字段 | 类型 | 取值范围与语义 |
|---|---|---|
| `status` | `EngineRuntimeStatus` | `stopped`、`starting`、`ready`、`failed`，表示引擎生命周期 |
| `mode` | `EngineMode` | `bundled` 表示内置引擎，`external` 表示外部服务 |
| `url` | `string \| undefined` | 外部模式下的有效地址，仅在适用模式下有意义 |
| `version` | `string \| undefined` | 当前活动引擎版本 |
| `error` | `Pick<RErrors, 'code' \| 'message' \| 'action'>` | 仅携带诊断所需片段，避免泄漏不必要的实现细节 |
| `restarts` | `number` | 自契约开始观察以来的重启次数，可用于断线恢复或崩溃检测 |

该结构与 `AppSettings.engine.mode` 形成互补：设置决定“希望以哪种模式运行”，运行时状态反映“当前实际运行状态”。`status=starting` 到 `ready` 的变化通常伴随 `url`、`version` 填充；`status=failed` 时应优先显示 `error.message`，并可结合 `action` 引导用户执行后续操作。

**章节来源**
- [engine.ts:5-17](file://packages/shared/src/engine.ts#L5-L17)
- [engine.ts:110-135](file://packages/shared/src/engine.ts#L110-L135)

### AppSettings 与 AppSettingsView

`AppSettings` 是持久化的完整配置，`AppSettingsView` 是渲染进程使用的脱敏视图，二者通过字段差异表达安全边界：

| 完整字段路径 | 完整视图字段 | 安全或语义含义 |
|---|---|---|
| `schemaVersion` | `schemaVersion` | 设置迁移版本号 |
| `update.channel` | `update.channel` | 更新渠道：官方镜像或禁用 |
| `update.sourceUrl` | `update.sourceUrl` | 自定义更新源地址 |
| `update.autoCheck` | `update.autoCheck` | 是否自动检查更新 |
| `privacy.telemetryOptIn` | `privacy.telemetryOptIn` | 遥测可选同意项 |
| `privacy.crashReportingOptIn` | `privacy.crashReportingOptIn` | 崩溃上报可选同意项 |
| `engine.mode` | `engine.mode` | 允许渲染进程切换模式 |
| `engine.activeVersion` | `engine.activeVersion` | 主进程内部活动版本，应由 IPC 剥离后返回 |
| `engine.previousVersion` | `engine.previousVersion` | 更新回滚相关的历史版本，渲染端不应写入 |
| `externalServer.secretRef` | 被替换为 `hasSecret` | 永不出主进程明文 |

`externalServer` 的脱敏策略是契约的关键点。完整设置包含 `secretRef`，即来自安全存储加密后的引用值；脱敏视图将该字段删除，改为 `hasSecret: boolean`，让渲染端只能知道是否存在密钥，而不可逆向获取密文。

默认设置值由工厂函数生成，其中更新检查默认为开启，隐私采集默认为关闭，引擎模式默认为 `bundled`，外部服务用户名默认为 `opencode`。这些默认值应与设置初始化逻辑保持一致，并在配置迁移失败时作为基线。

`AppSettingsPatch` 进一步限定可提交的增量变更：`engine` 中只接受 `mode`、`activeVersion`、`previousVersion` 子集；`externalServer` 中不接受 `secretRef`，改用单独的 `secret` 参数提交明文，且该值单向从渲染侧传至主进程，主进程加密落地后不得再原样回传。

**章节来源**
- [engine.ts:42-110](file://packages/shared/src/engine.ts#L42-L110)
- [engine.ts:216-251](file://packages/shared/src/engine.ts#L216-L251)

### URL 与密码字段转换语义

`engine.ts` 提供了两处重要的 URL 校验语义：

1. **HTTPS 强制**：要求协议为 `https:`，主机名非空；解析失败视为无效。
2. **HTTP/HTTPS 宽松校验**：允许 `http:` 和 `https:`，但仍要求主机名非空。

前者适用于需要强安全的远程清单场景，后者适用于 `externalServer.url` 这类可能调用本地调试服务的场景。调用方不应自行拼接协议后再做简单前缀判断，而应使用对应函数完成规范化校验。

`ExternalServerInput` 与 `AppSettingsExternalServer` 构成输入、存储的两层视图：

| 字段 | 输入侧语义 | 存储侧语义 |
|---|---|---|
| `url` | 外部服务访问地址 | 持久化的服务端地址 |
| `authType` | 基础、Bearer 或自定义头部认证 | 认证方案 |
| `username` | 用户名 | 存储的用户名 |
| `headerName` | 自定义头部名 | 存储的头部名 |
| `secret` | 明文口令，仅渲染→主进程传输 | 不落盘明文，存储为 `secretRef` |

这一不对称设计保证了主进程成为安全配置的单一可信落盘点。

**章节来源**
- [engine.ts:152-171](file://packages/shared/src/engine.ts#L152-L171)
- [engine.ts:251-268](file://packages/shared/src/engine.ts#L251-L268)

### IPC 调用映射 IpcInvokeMap

`IpcInvokeMap` 是 IPC 通道的唯一事实源之一，每个键既是通道名，又是 `{ request; response }` 的载荷形状。示例包括：

| 通道 | 请求 | 响应 | 语义 |
|---|---|---|---|
| `settings:get` | 无 | `AppSettingsView` | 返回脱敏配置 |
| `settings:update` | `AppSettingsPatch` | `AppSettingsView` | 写入后返回最新可见配置 |
| `engine:getState` | 无 | `EngineRuntimeState` | 拉取引擎运行时快照 |
| `engine:setMode` | 模式与外部输入 | `EngineModeSwitchResult` | 切换模式并返回新状态 |
| `engine:testConnection` | 外部服务器输入 | `ConnectionTestResult` | 验证可达性 |
| `update:check` | 目标 | `UpdateCheckResult` | 查询可用更新 |
| `workspaces:getState` | 无 | `WorkspaceStateView` | 工作空间列表与活跃项 |
| `chat:listMessages` | 会话分页参数 | `MessagePageView` | 获取历史消息 |
| `chat:sendPrompt` | 消息、附件、投递策略 | `{ accepted }` | 投递成功不代表生成完成 |
| `chat:getConnection` | 无 | `ChatConnectionState` | 拉取聊天流连接状态 |

注意 `chat:sendPrompt` 的响应只表示本地已接受请求，最终状态应通过 `chat:events`、`chat:listMessages` 与 `chat:getConnection` 组合确认。这是避免渲染端误判任务完成的重要契约约定。

**章节来源**
- [ipc-contract.ts:20-170](file://packages/shared/src/ipc-contract.ts#L20-L170)

### 事件映射 IpcEventMap

事件型通道与调用型通道分离，有利于按不同优先级、批大小和重连策略处理：

| 事件通道 | 载荷类型 | 语义 |
|---|---|---|
| `engine:stateChanged` | `EngineRuntimeState` | 引擎生命周期变化 |
| `update:progress` | `UpdateProgress` | 下载、校验、安装进度 |
| `app:error` | `RErrors` | 主进程发生的错误事件 |
| `app:navigateSettings` | `{ tab }` | 从菜单等非页面入口导航至指定设置页签 |
| `chat:events` | `ChatEventBatch` | 归并后的引擎事件批次 |
| `chat:connection` | `ChatConnectionState` | 连接状态变化 |

`ChatEventBatch` 包含单调递增的 `seq` 和事件数组。文档注释指出序列单调递减或出现断档时，渲染侧应触发 `chat:refresh` 进行兜底同步。

**章节来源**
- [ipc-contract.ts:150-195](file://packages/shared/src/ipc-contract.ts#L150-L195)
- [chat.ts:300-328](file://packages/shared/src/chat.ts#L300-L328)

### 聊天事件 ChatEvent 类型族

`ChatEvent` 是一个联合类型，代表上游引擎事件的标准化结果。所有原始事件都会经过 `toChatEvent` 处理，只有合法且已知的条目才进入 IPC 层。

| 事件类型 | 关键字段 | 用途 |
|---|---|---|
| `text.delta` | `sessionID`、`messageID`、`ordinal`、`delta` | 增量拼接到当前消息文本 |
| `reasoning.delta` | `sessionID`、`messageID`、`ordinal`、`delta` | 推理区流式输出 |
| `tool` | `toolID`、`name`、`phase`、`input`、`output`、`error` | 工具卡片生命周期 |
| `step` | `sessionID`、`messageID`、`phase` | 步骤级阶段变化 |
| `session.created/renamed/archived/unarchived/deleted` | `sessionID`、`title`、`kind` | 会话元数据变更 |
| `session.status` | `status` | `idle`、`busy`、`retry` |
| `session.execution.*` | `outcome` | `succeeded`、`failed`、`interrupted` |
| `permission.asked/replied` | `request`、`requestID`、`decision` | 权限交互 |
| `message.updated` | `sessionID`、`messageID` | 通知消息已刷新 |

`toChatEvent` 的设计原则是“绝不抛错”。输入为空对象、非法 `type`、缺少 `sessionID`、缺少 `messageID` 等情况均返回 `null`，由 `main` 侧的 event-bridge 负责记录诊断日志。这样即使上游引擎产出损坏事件，也不会中断事件订阅循环。

**章节来源**
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)
- [chat-events.ts:135-200](file://packages/shared/src/chat-events.ts#L135-L200)
- [chat.ts:206-328](file://packages/shared/src/chat.ts#L206-L328)

### 聊天状态、消息与权限视图

`SessionView` 是引擎 `SessionInfo` 的展示快照，包含会话 id、项目 id、所属目录、标题、归档状态、创建与更新时间、运行状态，以及可选的代理、模型、重试信息。列表应按工作空间过滤并按时间倒序。

`MessageView` 将历史消息与流式归并结果统一为一份展示模型，`parts` 可包含文本、推理、工具卡片和文件附件。`pending` 标记表示本地乐观消息或尚未落盘的占位内容。

`MessagePageView` 包含消息项、游标和 `hasMore`，适合长列表上翻与搜索分页。`ChatSnapshotView` 是 `chat:refresh` 的收敛响应，包含工作空间路径、会话分页、活跃会话的消息与待处理权限计数，以及连接状态。

`PermissionRequestView` 与 `SavedPermissionView` 分别描述待审批权限和已保存规则，支持按项目作用域、操作和资源维度管理权限。

**章节来源**
- [chat.ts:40-200](file://packages/shared/src/chat.ts#L40-L200)
- [chat.ts:300-328](file://packages/shared/src/chat.ts#L300-L328)

### 更新、安装与兼容性类型

| 类型 | 关键字段 | 语义 |
|---|---|---|
| `UpdateTarget` | `app`、`engine` | 更新目标 |
| `UpdatePhase` | `checking`、`downloading`、`verifying`、`installing`、`done`、`failed` | 更新阶段 |
| `UpdateCheckResult` | `target`、`available`、`currentVersion`、`latestVersion` | 最新版本检查结果 |
| `UpdateInstallResult` | `accepted` | 安装申请受理结果 |
| `UpdateRollbackResult` | `ok`、`state` | 回滚后的引擎状态 |
| `UpdateManifestVersion` | `version`、`platform`、`url`、`sha256` | 远端清单单项 |
| `EngineInstallation` | `platform`、`installed`、`activeVersion` | 本机引擎安装集合 |

`UpdateManifest` 中的远端清单要求强制使用 HTTPS 和 SHA256，防止中间人篡改或下载到损坏文件。`EngineCompatResult` 则帮助主进程回答“当前引擎是否满足最低/最高版本约束”。

**章节来源**
- [engine.ts:5-17](file://packages/shared/src/engine.ts#L5-L17)
- [engine.ts:136-200](file://packages/shared/src/engine.ts#L136-L200)
- [engine.ts:200-216](file://packages/shared/src/engine.ts#L200-L216)

## IPC 通道与扩展规则

### 命名约定

通道采用 `领域:动作` 形式，例如：

- 设置：`settings:get`、`settings:update`、`privacy:setConsent`
- 引擎：`engine:getState`、`engine:setMode`、`engine:testConnection`
- 更新：`update:check`、`update:install`、`update:rollback`、`update:apply`
- 工作空间：`workspaces:*`
- 聊天：`chat:*`

`IPC_INVOKE_CHANNELS` 与 `IPC_EVENT_CHANNELS` 是按契约文档顺序列出的常量数组。新增通道时，必须在相应列表中登记，否则会在 TypeScript 层触发编译断言。

### 输入输出约束

- 调用型通道一律有 `{ request; response }` 形态。
- 若调用不需要参数，`request` 应为 `undefined`。
- 错误不走返回值，而应在主进程侧构造 `RErrors` 并通过 `app:error` 事件或对应调用的 `error` 字段表达。
- 敏感字段只能通过输入侧字段传入（如 `AppSettingsPatch.externalServer.secret`），不能通过响应视图泄露。
- 事件型通道只承载事件载荷，不等待 Promise。

### 单条通道扩展流程

1. 在 `IpcInvokeMap` 或 `IpcEventMap` 中添加类型映射。
2. 在 `IPC_INVOKE_CHANNELS` 或 `IPC_EVENT_CHANNELS` 中添加同名字符串常量。
3. 在 `main` 的 IPC 处理器中注册对应通道。
4. 在 `preload/bridge.ts` 中将调用与事件转发到共享契约。
5. 补充 `packages/shared` 下对应测试，确保通道常量与映射保持一致。
6. 如涉及公开行为变更，应考虑提升 `@riccon/shared` 的版本号。

```mermaid
flowchart TD
  Start["提出新增 IPC 通道需求"] --> AddMap["在 IpcInvokeMap 或 IpcEventMap 中添加载荷类型"]
  AddMap --> AddList["在常量数组中加入同名通道"]
  AddList --> CompileCheck{"TypeScript 断言通过？"}
  CompileCheck -->|否| FixMapping["修正映射或常量列表"]
  CompileCheck -->|是| ImplementMain["在主进程注册处理器"]
  ImplementMain --> ImplementPreload["在预加载桥接中转发"]
  ImplementPreload --> Test["补充 shared 包测试"]
  Test --> Review["审查字段脱敏与安全方向"]
  Review --> Version{"行为是否构成外部契约变更？"}
  Version -->|是| BumpVersion["提升 @riccon/shared 版本"]
  Version -->|否| Done["完成扩展"]
  BumpVersion --> Done
```

**图表来源**
- [ipc-contract.ts:170-237](file://packages/shared/src/ipc-contract.ts#L170-L237)
- [package.json:1-19](file://packages/shared/package.json#L1-L19)

**章节来源**
- [ipc-contract.ts:170-237](file://packages/shared/src/ipc-contract.ts#L170-L237)
- [ipc-contract.test.ts](file://packages/shared/src/__tests__/ipc-contract.test.ts)

## 依赖关系分析

共享包的依赖方向非常克制：

- `ipc-contract.ts` 从 `engine.ts` 和 `chat.ts` 引用类型。
- `chat-events.ts` 仅依赖 `chat.ts` 中的聊天域类型。
- `index.ts` 仅做聚合导出。
- 整个包没有引入 Node.js、Electron 或任何第三方运行时库。

```mermaid
graph LR
  Index["index.ts"]
  Ipc["ipc-contract.ts"]
  Events["chat-events.ts"]
  Engine["engine.ts"]
  Chat["chat.ts"]

  Index --> Engine
  Index --> Chat
  Index --> Events
  Index --> Ipc
  Ipc --> Engine
  Ipc --> Chat
  Events --> Chat
```

**图表来源**
- [index.ts:1-9](file://packages/shared/src/index.ts#L1-L9)
- [ipc-contract.ts:1-45](file://packages/shared/src/ipc-contract.ts#L1-L45)
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)

`ipc-contract.ts` 顶部注释还强调：通道常量和载荷映射是同一契约的两种视图，且存在编译期断言保证两者一致。这意味着新增类型或事件时，最容易被忽略的错误不是运行时错误，而是忘记在常量列表登记导致的编译失败。这也是“编译期断言 > 运行时防御”在本包中的明确选择。

**章节来源**
- [ipc-contract.ts:1-45](file://packages/shared/src/ipc-contract.ts#L1-L45)
- [ipc-contract.ts:200-237](file://packages/shared/src/ipc-contract.ts#L200-L237)

## 性能与可靠性考虑

共享契约本身不含运行时代码，但其类型设计直接影响运行时的可靠性和稳定性：

| 设计点 | 影响 |
|---|---|
| 批量事件 `EVENT_BATCH_INTERVAL_MS` 与 `EVENT_BATCH_MAX` | 控制约一帧窗口内最多 200 条事件，降低 IPC 压力 |
| `ChatEventBatch.seq` 单调递增 | 便于渲染端发现断档并进行一次 `chat:refresh` |
| `toChatEvent` 不抛异常 | 单个损坏事件不会终止事件订阅循环 |
| `AppSettingsView` 脱敏 | 避免每次拉取配置时把加密密文传给渲染进程 |
| `isHttpsUrl`、`isHttpUrl` | 早校验失败 URL，避免将非法地址送入引擎或服务端 |
| `UpdateManifest` 强制 `sha256` | 防止下载物被篡改或损坏 |

对于高频事件，推荐渲染端先做事件批处理和局部 diff，而不是每收到一条事件就触发全量刷新。只有在出现 `seq` 断档、连接状态变化或超时情况下，才回退到 `chat:refresh` 的全量快照。

**章节来源**
- [chat.ts:30-40](file://packages/shared/src/chat.ts#L30-L40)
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)
- [chat.ts:200-328](file://packages/shared/src/chat.ts#L200-L328)
- [engine.ts:251-268](file://packages/shared/src/engine.ts#L251-L268)

## 故障排查指南

### 找不到或无法识别 IPC 通道

如果渲染侧调用报错，首先确认：

1. 通道字面量是否来自 `IPC_INVOKE_CHANNELS` 所对应的 `IpcInvokeMap` 键。
2. 常量数组是否已包含该通道。
3. `main` 中是否注册了对应处理器。
4. `preload/bridge.ts` 是否正确转发调用与返回类型。

`AssertAllIpcInvokeChannelsListed` 与 `AssertAllIpcEventChannelsListed` 会把未列入常量的通道变成编译期错误，因此最常见的修复方式是补全常量列表。

**章节来源**
- [ipc-contract.ts:200-237](file://packages/shared/src/ipc-contract.ts#L200-L237)

### toChatEvent 返回 null 导致消息不更新

当事件没有 `data.sessionID`、没有 `assistantMessageID`，或字段类型不符合预期时，`toChatEvent` 会静默返回 `null`。此时渲染端看不到该事件是正常的契约行为，不应把它当成空数据渲染成界面元素。诊断重点应放在 upstream 原始事件中 `location`、`data`、`assistantMessageID` 的结构，而不是在渲染端猜测字段。

**章节来源**
- [chat-events.ts:1-30](file://packages/shared/src/chat-events.ts#L1-L30)
- [chat-events.ts:135-200](file://packages/shared/src/chat-events.ts#L135-L200)

### 引擎状态一直停留在 starting 或 failed

应依次检查：

- `status` 是否为 `failed`，并读取 `error.code` 与 `error.message`。
- `mode` 是否与 `AppSettings.engine.mode` 一致。
- 外部模式下 `url` 是否由 `isHttpUrl` 校验通过。
- `restarts` 是否快速增大，提示频繁重启。
- `engine:testConnection` 与 `engine:checkCompat` 是否返回成功。

**章节来源**
- [engine.ts:110-135](file://packages/shared/src/engine.ts#L110-L135)
- [engine.ts:152-171](file://packages/shared/src/engine.ts#L152-L171)
- [engine.ts:200-216](file://packages/shared/src/engine.ts#L200-L216)

### 配置中出现 secretRef 泄漏风险

如果渲染进程能读到 `secretRef`，说明脱敏视图未生效。应检查 IPC 响应对象是否仍直接透传 `AppSettings`，而应改为返回 `AppSettingsView.externalServer` 中的 `hasSecret`。`AppSettingsPatch` 中也应拒绝提交 `secretRef`，只接收单独的 `secret` 明文输入。

**章节来源**
- [engine.ts:42-110](file://packages/shared/src/engine.ts#L42-L110)
- [engine.ts:152-171](file://packages/shared/src/engine.ts#L152-L171)

**章节来源**
- [chat-events.test.ts](file://packages/shared/src/__tests__/chat-events.test.ts)
- [chat.test.ts](file://packages/shared/src/__tests__/chat-types.test.ts)
- [ipc-contract.test.ts](file://packages/shared/src/__tests__/ipc-contract.test.ts)

## 结论

`@riccon/shared` 用纯类型和纯函数构建了一个低耦合、高可靠性的进程边界契约。它把三类最容易破坏的行为收敛起来：

1. 错误不再逃逸为裸异常，而是统一为 `RErrors`。
2. 配置不再随意泄露密文，而是通过 `AppSettingsView` 与 `AppSettingsPatch` 表达清晰的安全读写面。
3. IPC 通道不再有散落的字符串名，而是由 `IpcInvokeMap`、`IpcEventMap` 与常量数组共同维护，并由编译期断言保护。

在使用本包时，renderer 和 main 都应视为同一套契约的共同作者：renderer 负责在界面上消费 `AppSettingsView`、`EngineRuntimeState`、`ChatSnapshotView` 和 `ChatEvent`；main 负责将内存态、磁盘配置和上游事件封装为这些契约要求的形态。任何改动都必须同步更新共享包测试，并在确实改变外部契约时提升 `@riccon/shared` 的版本，以保证桌面各模块之间的稳定性可追溯。