# 渲染器 UI 层与事件驱动架构

<cite>
**本文引用的文件**   
- [App.tsx](file://apps/desktop/src/renderer/App.tsx)
- [AppShell.tsx](file://apps/desktop/src/renderer/app-shell/AppShell.tsx)
- [useEngine.ts](file://apps/desktop/src/renderer/app-shell/useEngine.ts)
- [store.ts](file://apps/desktop/src/renderer/events/store.ts)
- [apply.ts](file://apps/desktop/src/renderer/events/apply.ts)
- [selectors.ts](file://apps/desktop/src/renderer/events/selectors.ts)
- [SessionSidebar.tsx](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx)
- [MessageList.tsx](file://apps/desktop/src/renderer/sessions/MessageList.tsx)
- [MessageItem.tsx](file://apps/desktop/src/renderer/sessions/MessageItem.tsx)
- [Composer.tsx](file://apps/desktop/src/renderer/sessions/Composer.tsx)
- [AttachmentPicker.tsx](file://apps/desktop/src/renderer/sessions/AttachmentPicker.tsx)
</cite>

## 目录
1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件职责总览](#核心组件职责总览)
4. [系统架构总览](#系统架构总览)
5. [详细组件分析](#详细组件分析)
6. [事件驱动的数据流](#事件驱动的数据流)
7. [依赖关系分析](#依赖关系分析)
8. [性能与体验策略](#性能与体验策略)
9. [故障排查指南](#故障排查指南)
10. [结论](#结论)

## 引言
本仓库的渲染器是桌面端 Riccon Studio 的前端界面。它把主进程中的聊天引擎、会话列表、权限审批和连接状态，通过浏览器桥（`window.riccon`）暴露给 React 组件，并以一个全局 `ChatState` store 作为单一事实源。

本文重点说明以下问题：
- `App.tsx` 如何装配 Provider、路由式工作区/会话切换、设置抽屉和上下文面板；
- `AppShell.tsx` 如何实现侧边栏、聊天画布、右侧上下文三栏布局及其响应式行为；
- `useEngine.ts` 如何订阅引擎启动/重启/失败生命周期；
- `events/store.ts` 如何基于事件批处理维护会话、消息窗口、流式覆盖、待处理权限和连接状态；
- `actions.restoreWorkspace` 在 `App.tsx` 中如何驱动恢复流程；
- `apply.ts` 如何合并流式 partial message、执行终态刷新、水合快照；
- `selectors.ts` 如何选择会话、消息与权限视图；
- SessionSidebar、MessageList、MessageItem、Composer、AttachmentPicker 等核心交互组件的职责和边界；
- 从发送 prompt 到流式渲染、权限审批、最终消息刷新的完整时序。

该文档尽量避免直接粘贴源码，而是用源码行号引用路径，帮助读者定位实现。

## 项目结构
渲染器代码主要位于 `apps/desktop/src/renderer` 下，可以划分为五个层次：

| 层次 | 典型文件 | 责任 |
| --- | --- | --- |
| 装配层 | `App.tsx` | 订阅事件、发起 API、管理工作区和会话选择、注入侧边栏/聊天/上下文三个区域 |
| Shell 层 | `AppShell.tsx`、`useEngine.ts` | 三栏布局、引擎状态桥接、响应式折叠 |
| 事件层 | `events/store.ts`、`events/apply.ts`、`events/selectors.ts` | 不可变 ChatState、事件归并、序列断档检测、选择器 |
| 会话 UI 层 | `sessions/*` | 会话列表、消息列表、消息项、输入框、附件、空状态、连接横幅等 |
| 上下文 UI 层 | `context-panel/ContextPanel.tsx` | 聚合当前会话消息、等待权限、附件与工作空间统计 |

```mermaid
graph TB
    App["App.tsx<br/>装配层"] --> AppShell["AppShell.tsx<br/>三栏 Shell"]
    App --> Store["events/store.ts<br/>chat store"]
    Store --> Apply["events/apply.ts<br/>事件归并"]
    App --> Selectors["events/selectors.ts<br/>选择器"]
    AppShell --> Sidebar["sessions/SessionSidebar.tsx"]
    AppShell --> ChatPane["sessions/ChatPane.tsx"]
    ChatPane --> MessageList["sessions/MessageList.tsx"]
    MessageList --> MessageItem["sessions/MessageItem.tsx"]
    ChatPane --> Composer["sessions/Composer.tsx"]
    Composer --> AttachmentPicker["sessions/AttachmentPicker.tsx"]
    AppShell --> Context["context-panel/ContextPanel.tsx"]
```

图示映射了数据从事件到组件的双向流动：API 操作由 `App.tsx` 调用，事件进入 `events/store.ts`，组件经选择器读取状态。

**图示来源**
- [App.tsx:1-200](file://apps/desktop/src/renderer/App.tsx#L1-L200)
- [AppShell.tsx:1-200](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L200)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [apply.ts:1-200](file://apps/desktop/src/renderer/events/apply.ts#L1-L200)
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)
- [SessionSidebar.tsx:1-110](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx#L1-L110)
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)
- [MessageItem.tsx:1-200](file://apps/desktop/src/renderer/sessions/MessageItem.tsx#L1-L200)
- [Composer.tsx:1-200](file://apps/desktop/src/renderer/sessions/Composer.tsx#L1-L200)
- [AttachmentPicker.tsx:1-63](file://apps/desktop/src/renderer/sessions/AttachmentPicker.tsx#L1-L63)

**章节来源**
- [App.tsx:1-200](file://apps/desktop/src/renderer/App.tsx#L1-L200)
- [AppShell.tsx:1-200](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L200)

## 核心组件职责总览

| 组件或模块 | 角色 | 关键 props / 接口 | 对外事件或副作用 |
| --- | --- | --- | --- |
| `App.tsx` | 应用装配层 | 无公开 props，内部持有 store、engine、workspace、session 状态 | 调用主进程 API；更新 `refreshRequested`；打开设置抽屉；提交 prompt |
| `AppShell.tsx` | 三栏布局壳 | `engineState`、`engineLoading`、`engineError`、`restarting`、`onRestart`、`sidebar`、`chat`、`context` | 按视口响应式折叠左右面板；监听屏幕尺寸变化 |
| `useEngine.ts` | 引擎状态 hook | 返回 `{ state, loading, error, restarting, restart }` | 初始查询状态、订阅 `engine:stateChanged`、触发 restart |
| `store.ts` | 全局 chat store | `getState`、`subscribe`、`applyBatch`、`applyConnection`、`hydrate`、`mergeSessions`、`hydrateWorkspacePermissions` | 通知订阅者；可能发出 refresh reason |
| `apply.ts` | 纯函数事件处理器 | `applyChatEvents`、`hydrateSnapshot`、`overlayToMessage` | 构建 `ChatState`、流式 overlay、权限计数 |
| `selectors.ts` | ChatState 选择器 | `selectSessions`、`selectSessionMessages`、`selectPendingPermissions` 等 | 不修改状态，只根据 sessionID/workspacePath 切面读数据 |
| `SessionSidebar.tsx` | 会话分组列表 UI | `sessions`、`activeSessionID`、`search`、`showArchived`、`loading`、`disabled`、权限角标、各回调 | `onSearchChange`、`onToggleArchived`、`onCreate`、`onSelectSession`、`onRename`、`onArchive`、`onDelete` |
| `MessageList.tsx` | 可虚拟滚动的消息列表 UI | `messages`、`hasMore`、`loading`、`loadingOlder`、`onLoadOlder`、`virtualize` | 滚动到底部时跟随追加，距顶部阈值触发加载更早 |
| `MessageItem.tsx` | 单条消息渲染 | `message` | 展示用户、助手、系统三类消息，含时间、工具活动、推理、中断和失败状态 |
| `Composer.tsx` | 输入与投递 UI | `busy`、`mode`、`attachments`、`picking`、`queued`、`error`、`onSend`、`onStop` | Enter/Shift+Enter 提交、切换 queue/steer 模式、停止生成 |
| `AttachmentPicker.tsx` | 附件 chips UI | `attachments`、`disabled`、`picking`、`onPick`、`onRemove` | 打开原生选择器、添加/移除附件 chip |

这些组件大部分为受控或半受控 React 组件，UI 状态（如草稿、是否发送中）在本组件内维持，而业务状态（会话、消息、权限）来自 `store` 与外部装配层。

**章节来源**
- [App.tsx:201-672](file://apps/desktop/src/renderer/App.tsx#L201-L672)
- [AppShell.tsx:201-317](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L201-L317)
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)
- [SessionSidebar.tsx:1-110](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx#L1-L110)
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)
- [MessageItem.tsx:1-200](file://apps/desktop/src/renderer/sessions/MessageItem.tsx#L1-L200)
- [Composer.tsx:1-200](file://apps/desktop/src/renderer/sessions/Composer.tsx#L1-L200)
- [AttachmentPicker.tsx:1-63](file://apps/desktop/src/renderer/sessions/AttachmentPicker.tsx#L1-L63)

## 系统架构总览
渲染器的整体架构遵循“事件驱动 + 单向数据流”：

1. **主进程**提供 `window.riccon`，包含引擎生命周期、聊天事件、工作区与权限 API。
2. **装配层** `App.tsx` 初始化 `createChatStore`，订阅 `onChatEvents`、`onChatConnection`。
3. **事件层** `store.ts` 接收批事件，用 `apply.ts` 计算新 `ChatState`，记录 `lastSeq`、标记 `refreshRequested`。
4. **选择器** `selectors.ts` 将 `ChatState` 切割为每个组件所需的视图。
5. **UI 层** 组件渲染视图，并通过回调把用户操作回传到 `App.tsx`，再由 `App.tsx` 调用主进程或更新本地状态。

```mermaid
flowchart TD
    MainProcess["主进程 window.riccon"] --> ChatEvents["onChatEvents<br/>ChatEventBatch"]
    MainProcess --> Connection["onChatConnection<br/>ChatConnectionState"]
    ChatEvents --> Store["events/store.ts<br/>applyBatch"]
    Connection --> StoreApplyConn["applyConnection"]
    Store --> StoreApply["events/apply.ts<br/>applyChatEvents"]
    Store --> ReactSub["React 订阅者"]
    ReactSub --> Selectors["events/selectors.ts"]
    Selectors --> Components["UI 组件"]
    Components --> AppLayer["App.tsx 回调"]
    AppLayer --> MainProcess
```

**图示来源**
- [App.tsx:201-350](file://apps/desktop/src/renderer/App.tsx#L201-L350)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)

## 详细组件分析

### App.tsx：装配层
`App.tsx` 是整个渲染器的根组件。它没有暴露 props，而是在组件内部做以下几件事：

- 创建聊天 store，并把它交给 `useSyncExternalStore`，让 React 能安全地订阅全局状态；
- 通过 `useEngine` 获取引擎运行状态；
- 在挂载时调用 `actions.restoreWorkspace` 恢复上次工作区与选中会话；
- 主动读取一次连接状态，避免页面重载后一直显示“正在连接引擎…”；
- 订阅引擎事件，把批事件写入 store，并对 `message.updated` 做 120ms 防抖，再调用 `refresh()` 获取快照；
- 根据引擎就绪状态恢复会话选择、权限列表；
- 封装新建、重命名、归档、删除会话逻辑；
- 组装 `AppShell` 的三个区域：左侧 sidebar、中间 chat、右侧 context。

关键流程包括：

| 场景 | 实现要点 | 位置 |
| --- | --- | --- |
| 恢复工作区 | 调用 `actions.restoreWorkspace(api)`，设置 workspace/state/sessionId，并把 sessions 合并进 store | `App.tsx` 启动 `useEffect` |
| 事件订阅 | `onChatEvents` → `store.applyBatch`，`message.updated` 防抖后再 `refreshRef.current()` | `App.tsx` |
| 连接恢复 | `applyConnection` 判断 `reconnected` 或断连再连，触发对应 refresh reason | `store.ts`；`App.tsx` 在连接变为 connected 时补拉权限 |
| 权限决策 | `handleDecidePermission` 调用 `replyPermission`，成功后刷新权限列表和快照 | `App.tsx` |
| 渲染上下文面板 | 把 `selectSessionMessages`、`selectPendingPermissions`、活跃 overlay、附件传给 `ContextPanel` | `App.tsx` 底部返回树 |

`App.tsx` 明确说明了其设计目标：支持工作空间最近列表、会话分组搜索与归档筛选、恢复 active workspace 和 session、对话历史分页、虚拟滚动、流式覆盖和 execution 终态后的落盘刷新。

**章节来源**
- [App.tsx:1-200](file://apps/desktop/src/renderer/App.tsx#L1-L200)
- [App.tsx:201-672](file://apps/desktop/src/renderer/App.tsx#L201-L672)

### AppShell.tsx：三栏布局与引擎状态呈现
`AppShell.tsx` 是一个纯展示型 shell，它不接受业务细节，只负责：

- 根据 props 显示引擎状态文本；
- 处理顶部的品牌、引擎状态、设置按钮；
- 渲染左侧 `sidebar`、中间 `chat`、右侧 `context`；
- 支持三个响应式断点：
  - ≥1280px：左侧与右侧均展开；
  - 1024–1279px：仅右侧折叠；
  - <1024px：左侧和右侧默认折叠，但左侧可通过按钮手动切换。
- 对移动端使用 `matchMedia` 监听横纵屏变化，并在用户手动开关后保留当前会话内的记忆。

当引擎未就绪时，它会渲染加载中占位；引擎失败时，展示错误提示并重试；引擎就绪但无内容时，使用 `EmptyState` 提示选择会话。

响应式布局的核心规则定义在 `computeResponsiveLayout(width)`，初始状态通过 `initialPanelOpen(panel)` 在 SSR 不可用时退化为 `true`，避免服务端与客户端不一致。

```mermaid
classDiagram
    class AppShell {
        +props : "engineState, engineLoading, engineError, restarting"
        +sidebar : "ReactNode"
        +chat : "ReactNode"
        +context : "ReactNode"
        +describeEngine(state, loading)
        +computeResponsiveLayout(width)
    }
    class EngineTone {
        <<enumeration>>
        ready
        processing
        error
        default
    }
    class ResponsiveLayout {
        +sidebarOpen : boolean
        +contextOpen : boolean
    }
```

**图示来源**
- [AppShell.tsx:1-200](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L200)
- [AppShell.tsx:201-317](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L201-L317)

**章节来源**
- [AppShell.tsx:1-200](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L200)
- [AppShell.tsx:201-317](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L201-L317)

### useEngine.ts：引擎状态透传
`useEngine` 是一个 Hook，负责把 `window.riccon.engine` 暴露的生命周期能力包装成 React 可消费的 `{ state, loading, error, restarting, restart }`。

它的实现模式很清晰：

- 首次渲染时调用 `engine.getState()` 获取初始状态；
- 通过 `onEngineStateChanged` 订阅后续增量状态变更；
- 如果结果错误，使用 `isRError` 识别并转为前端错误对象；
- `restart` 调用主进程重启接口，并更新状态；
- 清理时取消订阅，避免内存泄漏和无效 setState。

对于上层组件来说，它只需要消费 `state.status` 是否等于 `ready`，不需要关心主进程桥细节。

**章节来源**
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)

### events/store.ts：全局聊天 store
`store.ts` 是唯一拥有可变 `ChatState` 的位置。它使用闭包保存状态和 listener set，并导出标准的 subscribe/getState 接口，以便 React 用 `useSyncExternalStore` 订阅。

核心职责：

| 方法 | 作用 | 副作用 |
| --- | --- | --- |
| `applyBatch(batch)` | 用 `applyChatEvents` 合并事件，更新 `lastSeq` | 若存在序列断档或 execution 终态，设 `refreshRequested=true`，并回调 `onRefresh` |
| `applyConnection(connection)` | 统一连接状态 | 若 `reconnected` 或从非 connected 回到 connected，设 `refreshRequested=true` 并分发不同 reason |
| `hydrate(snapshot)` | 合并工作区、会话、消息、权限和连接快照 | 清除 `refreshRequested` |
| `mergeSessions(workspacePath, sessions)` | 替换指定工作区的会话列表 | 不改变其它工作区 |
| `hydrateWorkspacePermissions(directory, requests)` | 替换某个目录的待处理权限，并重新计算跨会话与跨工作区计数 | 更新 `permissionCountBySession` 和 `permissionCountByWorkspace` |
| `reset()` | 恢复到初始空白状态 | 仅测试或极端情况使用 |

`store.ts` 的设计目标是：**事件驱动、单调 seq、断线可见、终态触发刷新**。它不关心 React、Ant Design 或组件，因此可在测试中独立验证。

**章节来源**
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)

### events/apply.ts：纯函数事件处理器
`apply.ts` 是事件层的核心，所有业务转换都在这里完成。它没有访问 DOM、网络或 React，因此纯函数性质很好测试。

#### ChatState 模型
`ChatState` 同时承载多种子域：

- 工作区与活跃工作区；
- 每个工作区下的 `SessionView[]`；
- 每个会话的消息窗口 `windows[sessionID]`；
- 流式覆盖 `streaming[messageID]`；
- 待处理权限 `pendingPermissions`；
- 会话级和工作区级权限计数；
- 连接状态；
- `lastSeq` 与 `refreshRequested` 同步信号。

#### 流式消息与去重
`text.delta` 和 `reasoning.delta` 使用 `ordinal` 控制顺序；如果收到比上次更小的 ordinal，则丢弃，从而支持乱序和重复事件。

`tool` 事件按照 `called → streaming → running → completed/error` 推进；每次 tool 事件都会更新 overlay 中的 `toolParts`。

#### 消息落盘与终态
当出现 `message.updated` 时，`apply.ts` 会标记 `refreshRequested=true`，表示“后端已落盘，应该用快照补齐完整 parts、工具名等”。

当出现 session.execution 且 outcome 非空时，属于生成终态：会话状态被置为 idle，清理该会话的流式 overlay，也标记需要刷新。

#### 快照水合
`hydrateSnapshot` 是最终一致性保障：它将当前工作区的会话、会话消息、活跃会话、权限计数和连接状态整体覆盖，并删除该会话对应的流式覆盖。这样即使流式过程有抖动，最终仍会与服务器一致。

```mermaid
flowchart TD
    Event["ChatEvent"] --> TypeSwitch{"事件类型"}
    TypeSwitch -->|"text/reasoning.delta"| TextDelta["按 ordinal 幂等拼接文本或推理"]
    TypeSwitch -->|"tool"| ToolEvent["更新工具卡片状态机"]
    TypeSwitch -->|"step"| StepEvent["更新步骤阶段 stepPhase"]
    TypeSwitch -->|"message.updated"| UpdatedMsg["标记需刷新<br/>保留 overlay 直到快照水合"]
    TypeSwitch -->|"session/idle"| Idle["会话状态→idle"]
    TypeSwitch -->|"session/execution & outcome"| Terminal["清理 overlay<br/>标记 refreshRequested"]
    TypeSwitch -->|"permission asked/removed"| Permission["更新 pendingPermissions<br/>重算会话/工作区计数"]
    TextDelta --> Next["生成新 ChatState"]
    ToolEvent --> Next
    StepEvent --> Next
    UpdatedMsg --> Next
    Idle --> Next
    Terminal --> Next
    Permission --> Next
```

**图示来源**
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)

**章节来源**
- [apply.ts:1-200](file://apps/desktop/src/renderer/events/apply.ts#L1-L200)
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)

### events/selectors.ts：会话与权限选择器
`selectors.ts` 是 UI 消费层的重要桥梁，它将全局 `ChatState` 转换为组件需要的局部视图。

| 选择器 | 输入 | 输出 | 用途 |
| --- | --- | --- | --- |
| `selectSessions` | `state`, `workspacePath` | `SessionView[]` | 渲染侧边栏会话列表 |
| `selectActiveSessionID` | `state`, `workspacePath` | `string \| null` | 决定哪个会话应高亮 |
| `selectWindow` | `state`, `sessionID` | `SessionMessagesWindow \| undefined` | 查看原始分页窗口 |
| `selectSessionMessages` | `state`, `sessionID` | `MessageView[]` | 消息列表：历史 + 未落盘 overlay |
| `selectPendingPermissions` | `state`, `sessionID` | `PermissionRequestView[]` | 渲染待审批权限卡片 |
| `selectWorkspacePermissionCount` | `state`, `workspacePath` | `number` | 侧边栏/工作区角标 |
| `selectSessionPermissionCount` | `state`, `sessionID` | `number` | 单个会话角标 |
| `selectConnection` | `state` | `ChatConnectionState` | 连接横幅与连接状态文案 |

特别注意 `selectSessionMessages`：它不仅返回 `windows[sessionID].items`，还把所有 sessionID 匹配的 `StreamingOverlay` 转换为待定 assistant 消息，并排除已经落在 `items` 中的同名消息。这就实现了流式消息与持久化消息的去重合并。

**章节来源**
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)

### SessionSidebar：会话侧栏
`SessionSidebar` 是纯展示组件，负责把 `SessionView[]` 分成“运行中”和“最近”，并根据 `showArchived` 切换分组标题。它承担以下职责：

- 显示搜索框和已归档筛选；
- 显示新增按钮；
- 渲染每组会话；
- 向 `SessionItem` 传递选中态、禁用态和权限角标；
- 触发新增、改名、归档、删除回调。

当没有会话、没有搜索结果或没有归档会话时，它显示 Ant Design 的 `Empty` 占位，并提供相应的中文描述。

**章节来源**
- [SessionSidebar.tsx:1-110](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx#L1-L110)

### MessageList：虚拟滚动消息列表
`MessageList` 是体验优化的关键组件。它有两个实现：

1. `PlainMessageList`：全量渲染，用于 SSR 不可用或测试环境；
2. `VirtualMessageList`：基于 `@tanstack/react-virtual` 的虚拟列表。

核心行为：

| 行为 | 条件 | 动作 |
| --- | --- | --- |
| 首次渲染贴底 | 靠近底部 && 有新消息 | 滚动到底部 |
| 加载更早消息 | 距顶部小于 120px && `hasMore` && 不在加载中 | 触发 `onLoadOlder` |
| 保持滚动锚点 | 检测到更早消息插入 && 原首条仍在列表 | 补偿 `scrollTop` |
| 流式追加 | 靠近底部 && 有新消息 | 自动跟随追加 |
| 非窗口环境 | 无 `window` 或显式 `virtualize=false` | 降级为普通列表 |

这保证了长会话不会阻塞渲染，同时不会干扰用户阅读。

**章节来源**
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)

### MessageItem：消息行与状态展示
`MessageItem` 根据 `role` 渲染三类消息：

| 角色 | 渲染方式 | 特殊状态 |
| --- | --- | --- |
| `system` | 扁平系统笔记，较长或多行时默认折叠 | 空 parts 时渲染“已中断”“生成失败”状态行 |
| `user` | 右对齐气泡风格 | 普通消息 |
| `assistant` | 头像 + 名称 + 文本、推理、工具、文件片段 | 工具活动可折叠，pending 时仍可展开 |

它还定义了 `formatMessageTime`，只在有效 `createdAt` 下显示 HH:mm 时间；流式消息的占位时间戳不会被错误格式化。

**章节来源**
- [MessageItem.tsx:1-200](file://apps/desktop/src/renderer/sessions/MessageItem.tsx#L1-L200)

### Composer：输入、投递模式与停止
`Composer` 负责用户输入和本地暂存状态，以及发送过程中的交互反馈：

- 自增高 textarea，高度范围 44–180px；
- Enter 发送，Shift+Enter 换行；
- 区分 IME 输入法组合态，防止误发；
- 支持附件 chips；
- 在 busy 状态下支持 queue（排队）和 steer（插话）两种投递模式；
- busy 时显示红色圆形停止按钮；
- 提交时调用父层传入的 `onSend`，成功清空草稿；
- 队列消息以 tag 形式列出，提升用户对多任务的理解。

**章节来源**
- [Composer.tsx:1-200](file://apps/desktop/src/renderer/sessions/Composer.tsx#L1-L200)

### AttachmentPicker：附件选择与删除
`AttachmentPicker` 只做一件事：把主进程的选择结果表现为一组附件 chip。

它负责：

- 调用 `onPick` 触发主进程文件选择；
- 显示文件名和格式化后的文件大小；
- 支持移除附件；
- 在正在选择文件或 disabled 状态下禁用添加按钮；
- 显示“选择中…”状态文案。

注意：实际文件校验、大小限制、路径规范化等逻辑在主进程处理，这个组件不承担业务约束。

**章节来源**
- [AttachmentPicker.tsx:1-63](file://apps/desktop/src/renderer/sessions/AttachmentPicker.tsx#L1-L63)

## 事件驱动的数据流

### 从发送 prompt 到流式渲染再到终态刷新
下图展示了一个典型端到端流程：用户点击发送、引擎开始流式生成、出现待处理权限、用户批准、最终消息刷新。

```mermaid
sequenceDiagram
    participant User as "用户"
    participant Composer as "Composer.tsx"
    participant App as "App.tsx"
    participant Bridge as "window.riccon"
    participant Store as "events/store.ts"
    participant Apply as "events/apply.ts"
    participant Selector as "events/selectors.ts"
    participant List as "MessageList.tsx"

    User->>Composer: "发送 prompt"
    Composer->>App: "onSend(text)"
    App->>Bridge: "提交会话/指令"
    Note over App,Bridge: "真实提示提交逻辑由上层 actions 驱动"
    Bridge-->>App: "onChatEvents(ChatEventBatch)"
    App->>Store: "applyBatch(batch)"
    Store->>Apply: "applyChatEvents(events)"
    Apply->>Apply: "合并 text/tool/step/permission"
    Apply-->>Store: "新 ChatState"
    Store-->>Selector: "selectSessionMessages()"
    Selector-->>List: "MessageView[]"
    List->>List: "虚拟滚动追加 overlay 消息"
    Bridge-->>App: "permission.asked"
    App->>App: "打开权限卡片"
    User->>App: "点击批准/拒绝"
    App->>Bridge: "replyPermission"
    App->>Bridge: "refresh()"
    Bridge-->>App: "snapshot"
    App->>Store: "hydrate(snapshot)"
    Store-->>Selector: "selectSessionMessages()"
    Selector-->>List: "历史 + overlay 完全合并"
```

**图示来源**
- [App.tsx:201-672](file://apps/desktop/src/renderer/App.tsx#L201-L672)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)

#### 关键时序节点说明

| 阶段 | 发生位置 | 行为 |
| --- | --- | --- |
| 用户发送 | `Composer.tsx` | 清理草稿前由父层处理发送和乐观状态 |
| 事件入库 | `App.tsx` → `store.applyBatch` | 批事件进入 store |
| 流式叠加 | `apply.ts` | 按 ordinal 拼接 text/reasoning，记录 tool 状态 |
| 权限到来 | `apply.ts` | 插入 `pendingPermissions`，重算会话和工作区计数 |
| 消息落盘 | `App.tsx` | `message.updated` 触发 120ms 防抖 refresh |
| 终端结束 | `store.ts`、`apply.ts` | execution outcome 清理 overlay，标记刷新 |
| 快照水合 | `App.tsx` → `hydrate` | 替换消息窗口、权限计数、连接状态 |
| 最终合并 | `selectors.selectSessionMessages` | 历史消息与 overlay 去重合并，稳定渲染 |

### 恢复工作区流程
`App.tsx` 启动时调用 `actions.restoreWorkspace(api)`，并根据结果：

- 设置 `workspaceState`；
- 设置 `activeSessionID`；
- 若非空工作区，调用 `store.mergeSessions(activeWorkspacePath, restored.sessions)`；
- 如果有恢复错误，则显示错误。

之后，当引擎就绪并找到工作区路径后，再通过 `actions.loadWorkspaceSelection` 恢复会话选择，确保重新启动后用户仍能回到之前的会话。

**章节来源**
- [App.tsx:1-200](file://apps/desktop/src/renderer/App.tsx#L1-L200)
- [App.tsx:201-672](file://apps/desktop/src/renderer/App.tsx#L201-L672)

## 依赖关系分析

```mermaid
graph LR
    Shared["@riccon/shared"] --> App["App.tsx"]
    Shared --> UseEngine["useEngine.ts"]
    Shared --> Apply["apply.ts"]
    Shared --> Selectors["selectors.ts"]

    Apply --> Store["store.ts"]
    Selectors --> Apply

    App --> Store
    App --> Selectors
    App --> AppShell["AppShell.tsx"]

    AppShell --> SessionSidebar["SessionSidebar.tsx"]
    AppShell --> MessageList["MessageList.tsx"]
    AppShell --> MessageItem["MessageItem.tsx"]
    AppShell --> Composer["Composer.tsx"]
    Composer --> AttachmentPicker["AttachmentPicker.tsx"]
```

**图示来源**
- [App.tsx:1-200](file://apps/desktop/src/renderer/App.tsx#L1-L200)
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)
- [apply.ts:1-200](file://apps/desktop/src/renderer/events/apply.ts#L1-L200)
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [AppShell.tsx:1-200](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L200)

### 耦合与解耦
- `store.ts` 与 `apply.ts` 只依赖 `@riccon/shared` 和纯数据结构，不依赖 React，便于单元测试。
- `selectors.ts` 也不修改状态，只提供稳定的视图切片；组件可以通过组合不同选择器复用相同状态。
- `App.tsx` 是耦合最重的文件：它既是装配层又是部分业务编排层。建议后续把更复杂的表单、确认弹窗、工作区选择流程继续下沉到独立 hooks 或服务对象，减少根组件复杂度。
- UI 组件之间大多是父子回调关系，很少直接共享彼此状态，符合 React 推荐模式。

### 潜在风险
- `App.tsx` 同时管理很多局部状态（workspaces、search、prompt、settings、composer attachments 等），长期演进容易形成隐式共享；
- 流式 overlay 和持久化 window 两条消息源可能在刷新时刻短暂不一致，但通过 `refreshRequested` 和 snapshot hydration 已经做了收敛；
- 权限计数由多个入口更新：`apply.ts`、`hydrateWorkspacePermissions`、`hydrateSnapshot`，新增权限来源时需要确保三者一致。

## 性能与体验策略

### 虚拟滚动
`MessageList` 通过 `@tanstack/react-virtual` 只渲染可视范围内的消息，预估每项 96px，overscan 为 8，键值为 `message.id`。这对长时间对话或大量 tool output 场景很关键。

### 消息去重
- text/reasoning delta 用 `ordinal` 去重，避免重复或乱序消息影响体验；
- `selectSessionMessages` 合并 history 和 overlay 时使用 message id 判断，已落盘消息不会被第二次追加；
- `overlayToMessage` 创建的流式消息 `createdAt=0`，避免时间干扰；最终通过快照水合替换。

### 断线与重连
`store.ts` 记录 `connection.status`；`AppShell` 在无引擎状态或失败时分别显示启动/重试提示；`App.tsx` 的 `ConnectionBanner` 会根据连接状态显示连接横幅。连接恢复路径包括：

- `reconnected=true`；
- 从非 connected 迁移到 connected，通常发生在引擎重启；
- renderer 初始化时主动读取一次连接状态，避免首次加载假连接。

### EmptyState 使用
空状态出现在多处：
- 侧边栏无会话/无搜索匹配/无归档会话；
- 无消息时消息列表；
- 三栏 layout 中侧边栏无工作区；
- Shell 引擎就绪但没有选中会话；
- 上下文中未来功能区块的占位。

EmptyState 提升了新手引导和空数据可读性，避免用户看到空白容器困惑。

### 流式体验优化
- text/reasoning 按到达顺序增量更新；
- tool activity 卡片默认根据 pending/status 打开；
- step phase 在 overlay 中体现“步骤开始/进行中/完成/失败”；
- `message.updated` 不立即替换 overlay，避免内容闪烁，等到快照水合后再完整替换；
- 虚拟列表中靠近底部时自动跟随追加。

**章节来源**
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)
- [selectors.ts:1-57](file://apps/desktop/src/renderer/events/selectors.ts#L1-L57)
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [AppShell.tsx:201-317](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L201-L317)
- [App.tsx:201-672](file://apps/desktop/src/renderer/App.tsx#L201-L672)

## 故障排查指南

| 现象 | 可能原因 | 排查位置 |
| --- | --- | --- |
| 流式文本重复 | event ordinal 异常或 apply 层逻辑缺失 | `apply.ts` 中 `applyTextDelta` 的 ordinal 比较 |
| 流式消息最终消失 | snapshot hydration 覆盖了尚未落盘的 overlay | `apply.ts` 的 `hydrateSnapshot` 和 `selectors.selectSessionMessages` |
| 消息列表在加载更早时跳动 | 虚拟滚动锚点未正确补偿 | `MessageList.tsx` 中 `totalSize - previousTotalRef.current` |
| 消息延迟刷新 | `message.updated` 防抖尚未触发 120ms | `App.tsx` 中 `refreshDebounceRef` |
| 权限角标数量不对 | `permission.asked`、`replyPermission`、`hydrateSnapshot` 三路计数不一致 | `apply.ts`、`store.ts`、`App.tsx` |
| 启动后一直显示“正在连接引擎” | 主进程桥已在连接但未推送新事件 | `App.tsx` 中 `getConnection()` 预读逻辑 |
| 会话切换后无权限卡片 | 切换时没有重新 hydrate 该目录权限 | `App.tsx` 中 `handleSelectSession` 后的 `refreshWorkspacePermissions` |
| 工具卡片未更新 | tool 事件 phase/name/input/output 未正确覆盖 | `apply.ts` 的 `applyToolEvent` |
| 引擎重启后权限丢失 | 快照覆盖时权限未按 workspace/session 正确保留 | `hydrateSnapshot` 和 `hydrateWorkspacePermissions` |

此外，错误上报主要集中在两个层面：

1. `App.tsx` 捕获 `handleChatError`，并用 antd `message.error` 显示用户友好的错误信息；
2. `useEngine.ts` 为引擎状态异常和重启异常填充标准化 `RError`，供 `AppShell` 展示。

**章节来源**
- [App.tsx:201-672](file://apps/desktop/src/renderer/App.tsx#L201-L672)
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)
- [apply.ts:201-489](file://apps/desktop/src/renderer/events/apply.ts#L201-L489)
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)

## 结论
渲染器 UI 层围绕“事件入 store、store 推 selector、selector 供组件”这一模型组织。`App.tsx` 负责把主进程的引擎、聊天、会话和权限能力装配为完整的桌面 UI；`AppShell.tsx` 负责三栏布局与响应式行为；`useEngine.ts` 抽象引擎生命周期；`events/*` 模块把复杂的状态机收敛为一组可测试的纯函数和单一 store。

这套架构的优势是：
- 流式渲染不阻塞持久化消息；
- 权限审批与会话状态分离但有统一的计数；
- 断线、重连、重启都有明确的 refresh path；
- 组件层相对干净，主要由 props 和回调驱动；
- 虚拟滚动和 EmptyState 提高了长会话与空数据的用户体验。

后续改进可以优先考虑：
- 进一步拆分 `App.tsx` 中的多段业务逻辑，形成独立的 hooks 或服务；
- 明确权限事件的契约，确保 `apply.ts`、`hydrateWorkspacePermissions`、`hydrateSnapshot` 三方始终一致；
- 增加对虚拟滚动长会话的自动化测试，覆盖 prepend、append、scroll anchor、快速切会话等边界。