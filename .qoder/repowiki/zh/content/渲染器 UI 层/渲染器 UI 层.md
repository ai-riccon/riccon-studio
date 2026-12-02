# 渲染器 UI 层

<cite>
**本文引用的文件**   
- [App.tsx](file://apps/desktop/src/renderer/App.tsx)
- [AppShell.tsx](file://apps/desktop/src/renderer/app-shell/AppShell.tsx)
- [useEngine.ts](file://apps/desktop/src/renderer/app-shell/useEngine.ts)
- [ContextPanel.tsx](file://apps/desktop/src/renderer/context-panel/ContextPanel.tsx)
- [SessionSidebar.tsx](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx)
- [SessionItem.tsx](file://apps/desktop/src/renderer/sessions/SessionItem.tsx)
- [Composer.tsx](file://apps/desktop/src/renderer/sessions/Composer.tsx)
- [MessageList.tsx](file://apps/desktop/src/renderer/sessions/MessageList.tsx)
- [MessageItem.tsx](file://apps/desktop/src/renderer/sessions/MessageItem.tsx)
- [AttachmentPicker.tsx](file://apps/desktop/src/renderer/sessions/AttachmentPicker.tsx)
- [PermissionBadge.tsx](file://apps/desktop/src/renderer/permissions/PermissionBadge.tsx)
- [PermissionCard.tsx](file://apps/desktop/src/renderer/permissions/PermissionCard.tsx)
- [SettingsDrawer.tsx](file://apps/desktop/src/renderer/settings/SettingsDrawer.tsx)
- [AboutSection.tsx](file://apps/desktop/src/renderer/settings/AboutSection.tsx)
- [EngineSection.tsx](file://apps/desktop/src/renderer/settings/EngineSection.tsx)
- [PrivacySection.tsx](file://apps/desktop/src/renderer/settings/PrivacySection.tsx)
- [UpdateSection.tsx](file://apps/desktop/src/renderer/settings/UpdateSection.tsx)
- [store.ts](file://apps/desktop/src/renderer/events/store.ts)
</cite>

## 目录
1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件与装配关系](#核心组件与装配关系)
4. [架构总览](#架构总览)
5. [组件导览](#组件导览)
6. [数据流与事件模型](#数据流与事件模型)
7. [IPC 桥与主进程调用边界](#ipc-桥与主进程调用边界)
8. [响应式布局注意事项](#响应式布局注意事项)
9. [可访问性要点](#可访问性要点)
10. [故障排查指南](#故障排查指南)
11. [结论](#结论)

## 引言
本文件系统梳理渲染器层的 UI 装配方式，重点说明 `App.tsx`、`AppShell.tsx` 三栏骨架，以及会话侧栏、消息列表、组合器、上下文面板和设置抽屉的职责。渲染器不直接读写 Node 模块，所有主进程交互都通过 `window.riccon` IPC 桥；聊天数据则来自 React store 并通过 `useEngine`、事件选择器和 `overlayToMessage` 消费。

## 项目结构
渲染器以 `App` 作为状态装配中心，按职责分目录组织：
- `app-shell/`：三栏工作台骨架、引擎状态订阅、默认视图展示。
- `sessions/`：会话列表、搜索、消息列表、消息行、消息输入与附件选择、工具部件展示。
- `context-panel/`：右侧上下文区域占位与少量实际信息聚合（会话概览、待处理权限、工具活动、附件）。
- `permissions/`：权限角标和权限卡片。
- `settings/`：设置抽屉及关于、引擎、隐私、更新等页面片段。
- `events/`：聊天事件 store、应用逻辑、选择器。

```mermaid
graph TB
  A["App.tsx<br/>装配工作空间、会话、权限、聊天事件"] --> B["AppShell.tsx<br/>三栏布局"]
  A --> C["SessionSidebar.tsx / SessionItem.tsx<br/>会话分组、搜索、归档"]
  A --> D["ChatPane 使用 Composer.tsx<br/>消息发送与模式切换"]
  A --> E["MessageList.tsx / MessageItem.tsx<br/>分页与虚拟滚动"]
  A --> F["ContextPanel.tsx<br/>会话/权限/工具/附件摘要"]
  A --> G["SettingsDrawer.tsx"]
  G --> H["EngineSection/AboutSection/PrivacySection/UpdateSection"]
  I["events/store.ts<br/>聊天事件收敛"] --> J["selectors / overlayToMessage"]
  K["app-shell/useEngine.ts<br/>engine IPC 订阅"] --> A
```

**图示来源**
- [App.tsx:28-88](file://apps/desktop/src/renderer/App.tsx#L28-L88)
- [AppShell.tsx:13-60](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L13-L60)
- [store.ts:12-46](file://apps/desktop/src/renderer/events/store.ts#L12-L46)
- [useEngine.ts:1-21](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L21)

**章节来源**
- [App.tsx:1-88](file://apps/desktop/src/renderer/App.tsx#L1-L88)
- [AppShell.tsx:1-60](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L60)

## 核心组件与装配关系
`App` 是渲染器的中枢控制器：
- 通过 `window.riccon as WorkspaceSessionApi` 调用工作空间和会话 API。
- 初始化 `createChatStore`，并把刷新回调暴露给 store；再通过 `useSyncExternalStore` 把 store 状态注入到组件树。
- 使用 `useEngine` 订阅引擎启动、错误和重启状态。
- 在启动时恢复最近工作空间和活跃会话，加载会话列表、权限快照和连接状态。
- 管理搜索、归档筛选、设置抽屉打开状态、聊天刷新令牌和组合器附件列表。
- 将工作区路径、会话集合、权限计数、聊天消息和操作函数向下传递。

```mermaid
sequenceDiagram
  participant App as "App"
  participant Store as "events/store.ts"
  participant Engine as "useEngine.ts"
  participant Shell as "AppShell"
  participant Sidebar as "SessionSidebar"
  participant Chat as "ChatPane / Composer"
  participant List as "MessageList"

  App->>Store: createChatStore(onRefresh)
  App->>App: restoreWorkspace(api)
  App->>Store: mergeSessions(path, sessions)
  App->>Store: hydrateWorkspacePermissions()
  App->>Store: applyConnection()
  Engine-->>App: engine state + error + restart
  App->>Shell: sidebar + chat + context
  Sidebar->>App: onCreate / onSelectSession
  Chat->>App: onSend / onStop / onModeChange
  List->>App: onLoadOlder
  Store-->>App: store.subscribe(chatState)
```

**图示来源**
- [App.tsx:30-200](file://apps/desktop/src/renderer/App.tsx#L30-L200)
- [store.ts:48-146](file://apps/desktop/src/renderer/events/store.ts#L48-L146)
- [useEngine.ts:23-79](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L23-L79)

**章节来源**
- [App.tsx:1-200](file://apps/desktop/src/renderer/App.tsx#L1-L200)
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)

## 架构总览
整个渲染器分为三层：
- 装配层：`App` 负责跨组件的集中状态、初始化和 IPC 编排。
- 显示层：`AppShell`、`SessionSidebar`、`SessionItem`、`Composer`、`MessageList`、`MessageItem`、`ContextPanel`、`SettingsDrawer` 及其子段。
- 数据层：`events/store.ts` 收敛聊天事件、连接状态、会话和工作区权限；`useEngine` 订阅引擎生命周期；所有主进程能力均通过 `window.riccon` 暴露。

```mermaid
graph LR
  UI["渲染器 UI"] --> Store["chat store"]
  Store --> IPC["window.riccon IPC"]
  IPC --> Main["主进程服务"]
  Store --> Selectors["selectSessions / selectPendingPermissions / ..."]
  Selectors --> App["App.tsx"]
  App --> Shell["AppShell.tsx"]
  Shell --> Sess["会话侧栏 / 聊天画布 / 上下文面板"]
```

**图示来源**
- [App.tsx:28-120](file://apps/desktop/src/renderer/App.tsx#L28-L120)
- [store.ts:12-94](file://apps/desktop/src/renderer/events/store.ts#L12-L94)

## 组件导览

### App.tsx：整体装配
- 创建并持有聊天 store，使用 React 外部订阅接口同步状态。
- 用 `useEngine` 获取引擎状态、加载标志、错误信息和重启操作。
- 本地维护工作空间选择、会话搜索词、是否查看已归档、会话加载状态、错误提示、设置页签、聊天刷新令牌和组合器附件。
- 通过 `actions.restoreWorkspace`、`listSessionsFiltered`、`refreshWorkspacePermissions`、`connection.list` 等操作与主进程协作。
- 将 `api`、`chatState`、`engineState`、`workspacePath`、`setActiveSessionID`、`search`、`showArchived`、`setSearch`、`setShowArchived`、`composerAttachments`、`setComposerAttachments`、`handleChatError`、`onOpenSettings` 等传给子组件。
- `chatRefreshToken` 用于强制刷新：当消息落盘或执行终态触发 `chat:refresh` 后递增，促使当前聊天面板合并最新一页。

**章节来源**
- [App.tsx:12-88](file://apps/desktop/src/renderer/App.tsx#L12-L88)
- [App.tsx:89-200](file://apps/desktop/src/renderer/App.tsx#L89-L200)

### AppShell.tsx：左侧工作区与会话栏、中间聊天画布、右侧上下文面板
- 对外声明三类槽位：`sidebar`（工作空间与会话）、`chat`（对话画布）、`context`（上下文面板）。
- 提供响应式布局策略：
  - ≥1280：左侧栏和右侧面板常显。
  - 1024–1279：隐藏右侧上下文面板。
  - <1024：左侧栏可折叠，默认收起。
- 通过 `matchMedia` 监听视口变化；用户手动展开/收起的栏在当前会话内保留记忆，不因响应式断点覆盖。
- 引擎加载、失败、启动中等状态由顶部区域统一表达；空白场景使用空态或警告框。

```mermaid
flowchart TD
  Start["渲染 AppShell"] --> CheckWidth{"屏幕宽度"}
  CheckWidth -->|≥1280| ShowBoth["左右面板都展开"]
  CheckWidth -->|1024–1279| ShowLeft["仅左栏展开"]
  CheckWidth -->|<1024| HiddenLeft["左栏收起"]
  ShowBoth --> UserAction{"用户是否手动切换？"}
  ShowLeft --> UserAction
  HiddenLeft --> UserAction
  UserAction -->|否| ApplyLayout["按断点应用布局"]
  UserAction -->|是| PreserveManual["保留手动偏好"]
  ApplyLayout --> Render["渲染三栏骨架"]
  PreserveManual --> Render
```

**图示来源**
- [AppShell.tsx:22-48](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L22-L48)
- [AppShell.tsx:61-106](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L61-L106)
- [AppShell.tsx:116-180](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L116-L180)

**章节来源**
- [AppShell.tsx:1-180](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L1-L180)

### useEngine：引擎状态订阅
- 启动时立即请求一次 `engine.getState()`，并将初始结果写入状态。
- 订阅 `onEngineStateChanged`，每次收到引擎运行时状态时同时写 `error` 字段。
- 首次获取成功或出错后关闭 `loading`。
- `restart` 调用 `engine.restart()`，捕获错误并还原状态，最终清理加载状态。
- 组件卸载时停止事件订阅，避免重复写状态。

**章节来源**
- [useEngine.ts:1-80](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L1-L80)

### SessionSidebar：会话分组、搜索与归档
- 接收 `SessionView[]`、当前选中会话、搜索词、是否查看已归档、加载状态和禁用状态。
- 根据 `busy/retry` 分组为“运行中”，其余为“最近”；若启用了归档过滤器，则将“最近”组改为“已归档”。
- 通过 `SessionSearch` 支持搜索与归档开关；新建按钮触发创建。
- 对每项调用 `SessionItem`，传入选中、权限角标、重命名、归档/取消归档、删除回调。
- 无会话时展示不同的空文案：未归档为空、已归档为空、有搜索结果但为空。

关键 props：
- `sessions`、`activeSessionID`、`search`、`showArchived`、`loading`、`disabled`、`permissionCountBySession`。
- `onCreate`、`onSelectSession`、`onRename`、`onArchive`、`onDelete`、`onSearchChange`、`onToggleArchived`。

**章节来源**
- [SessionSidebar.tsx:1-110](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx#L1-L110)

### SessionItem：会话行与操作菜单
- 显示会话标题、状态标签（运行中、重试中、已归档）和待审批权限角标。
- 通过下拉菜单提供“重命名”“归档/取消归档”“删除”。
- 被选中时使用 `aria-current`，更多按钮带 `aria-label`；多选动作在 `App` 中确认。

关键 props：
- `session`、`active`、`permissionCount`、`disabled`。
- `onSelect`、`onRename`、``onArchive`、`onDelete`。

**章节来源**
- [SessionItem.tsx:1-92](file://apps/desktop/src/renderer/sessions/SessionItem.tsx#L1-L92)

### Composer：消息输入、模式切换与发送队列
- 控制自身草稿、发送中和 IME 组合态。
- `shouldSubmitOnKey` 允许 Enter 发送、Shift+Enter 换行，且不误触输入法组合完成。
- `computeComposerHeight` 限制自增高范围 44px–180px。
- 上传附件由 `AttachmentPicker` 管理；发送完成后清空草稿。
- 当生成进行中，可在“排队投递”与“插话投递”之间切换；发送区变为危险色的圆形停止按钮。
- 错误通过带 `role="alert"` 的区域展示。

关键 props：
- `busy`、`disabled`、`mode`、`onModeChange`、`attachments`、`picking`、`queued`、`error`。
- `onPickAttachments`、`onRemoveAttachment`、`onSend`、`onStop`。

```mermaid
flowchart TD
  Input["用户输入"] --> Draft["更新草稿文本"]
  Draft --> Height["自适应高度"]
  Input --> KeyDown{"按 Enter 且非 Shift、非 IME？"}
  KeyDown -->|是| Submit["提交消息"]
  KeyDown -->|否| Idle["等待继续输入"]
  Submit --> Busy["标记正在发送"]
  Busy --> SendPromise["调用 onSend(text)"]
  SendPromise --> Success{"返回成功？"}
  Success -->|是| Clear["清空草稿"]
  Success -->|否| KeepDraft["保留草稿"]
  Success --> Done["结束发送状态"]
```

**图示来源**
- [Composer.tsx:17-60](file://apps/desktop/src/renderer/sessions/Composer.tsx#L17-L60)
- [Composer.tsx:61-140](file://apps/desktop/src/renderer/sessions/Composer.tsx#L61-L140)
- [Composer.tsx:140-204](file://apps/desktop/src/renderer/sessions/Composer.tsx#L140-L204)

**章节来源**
- [Composer.tsx:1-204](file://apps/desktop/src/renderer/sessions/Composer.tsx#L1-L204)

### AttachmentPicker：附件 chips
- 通过原生对话框选择的文件由主进程校验（工作空间 realpath、普通文件、数量上限和大小上限），这里只负责点击选择和移除。
- 格式化文件大小单位 B/KB/MB。
- 当禁用或正在选择附件时，添加按钮不可用；每个附件 chip 附带名称、大小和移除按钮。

关键 props：
- `attachments`、`disabled`、`picking`、`onPick`、`onRemove`。

**章节来源**
- [AttachmentPicker.tsx:1-63](file://apps/desktop/src/renderer/sessions/AttachmentPicker.tsx#L1-L63)

### MessageList：消息分页与虚拟滚动
- 当 `virtualize=false` 或不在浏览器窗口环境中，回退为全量平铺列表，便于测试。
- 虚拟模式下使用 `@tanstack/react-virtual`，预估每行高 96px、过扫描 8。
- 最新消息反转后升序渲染；向上滚动超过阈值时加载更多更早页。
- 插入更早消息时通过滚动锚点补偿，防止用户可视区域跳动；贴底时自动跟随滚动。
- 显示“加载更早消息…”和加载中状态。

关键 props：
- `messages`、`hasMore`、`loading`、`loadingOlder`、`onLoadOlder`、`virtualize`。

```mermaid
flowchart TD
  Start["渲染 MessageList"] --> Mode{"启用虚拟滚动？"}
  Mode -->|否| Plain["平铺 MessageItem"]
  Mode -->|是| Virtual["计算可见项"]
  Virtual --> Scroll{"滚动接近顶部？"}
  Scroll -->|是且有更多| LoadOlder["onLoadOlder()"]
  Scroll -->|否| KeepAnchor["保持滚动锚点"]
  Plain --> End(["完成"])
  LoadOlder --> UpdateSize["更新虚拟总高度并锚定"]
  UpdateSize --> KeepAnchor
  KeepAnchor --> End
```

**图示来源**
- [MessageList.tsx:12-35](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L12-L35)
- [MessageList.tsx:44-124](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L44-L124)
- [MessageList.tsx:125-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L125-L176)

**章节来源**
- [MessageList.tsx:1-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L1-L176)

### MessageItem：消息行与内容分部
- assistant 使用扁平头像+名称布局，user 右对齐气泡，system 显示系统提示。
- 支持文本、推理、文件、工具四种内容类型；工具活动可折叠，显示运行中与已完成数量。
- system 内容超长或多行时折叠为摘要；时间通过 `formatMessageTime` 输出 HH:mm；无效时间留空。
- 无内容但带中断或失败的 system 消息以状态行呈现。

关键 props：
- `message`。

**章节来源**
- [MessageItem.tsx:1-241](file://apps/desktop/src/renderer/sessions/MessageItem.tsx#L1-L241)

### ContextPanel：右侧上下文区域
- 目前承担三部分实际展示：会话概览、待处理权限、工具活动和附件。
- 从消息中提取工具活动，限制最近若干项；统计工具总数。
- 会话状态包括空闲、运行中、重试中和已归档；附件按名称和大小展示。
- 后续批次扩展“源信息”“会话详情”等功能；当前未实现入口不展示。

关键 props：
- `session`、`messages`、`pendingPermissions`、`attachments`、`workspacePath`、`sessionCount`。

**章节来源**
- [ContextPanel.tsx:1-218](file://apps/desktop/src/renderer/context-panel/ContextPanel.tsx#L1-L218)

### PermissionBadge 与 PermissionCard
- `PermissionBadge`：待审批权限的小红点角标，仅当计数大于零时渲染，用于会话行和可能的其他位置。
- `PermissionCard`：单个权限请求卡片，展示 action、resources、可选 message，并提供“允许一次”“总是允许”“拒绝”三个决策按钮；决策期间防止重复提交。

关键 props：
- `PermissionBadgeProps`：`count`、`className`。
- `PermissionCardProps`：`request`、`deciding`、`disabled`、`onDecide`。

**章节来源**
- [PermissionBadge.tsx:1-19](file://apps/desktop/src/renderer/permissions/PermissionBadge.tsx#L1-L19)
- [PermissionCard.tsx:1-82](file://apps/desktop/src/renderer/permissions/PermissionCard.tsx#L1-L82)

### SettingsDrawer、AboutSection、EngineSection、PrivacySection、UpdateSection
- `SettingsDrawer`：统一的设置抽屉，包含“引擎”“更新”“隐私”“权限规则”“关于”五个标签页；权限规则页基于当前工作空间加载和撤销已保存权限。
- `AboutSection`：展示应用版本、平台、架构、引擎版本与地址，并提供打开日志目录的功能。
- `EngineSection`：内置引擎与外部 server 模式切换、连接测试、兼容检查、客户端更新（engine target）和更新进度。
- `PrivacySection`：遥测与崩溃上报两个开关，修改后调 `privacy.setConsent` 持久化。
- `UpdateSection`：管理 update channel、sourceUrl、autoCheck，支持检查更新、下载更新和安装已下载更新的二次流程。

关键 props（主要容器）：
- `SettingsDrawerProps`：`open`、`onClose`、`activeTab`、`onTabChange`、`workspacePath`。

这些设置区块内部直接通过 `window.riccon.app`、`engine`、`update`、`privacy`、`settings` 等通道与主进程交互。

**章节来源**
- [SettingsDrawer.tsx:1-141](file://apps/desktop/src/renderer/settings/SettingsDrawer.tsx#L1-L141)
- [AboutSection.tsx:1-86](file://apps/desktop/src/renderer/settings/AboutSection.tsx#L1-L86)
- [EngineSection.tsx:1-200](file://apps/desktop/src/renderer/settings/EngineSection.tsx#L1-L200)
- [PrivacySection.tsx:1-99](file://apps/desktop/src/renderer/settings/PrivacySection.tsx#L1-L99)
- [UpdateSection.tsx:1-260](file://apps/desktop/src/renderer/settings/UpdateSection.tsx#L1-L260)

## 数据流与事件模型
渲染器不直接存储消息增量到框架 Redux；`events/store.ts` 是一个小型 React Store：
- 初始化状态，注册监听器，提供 `subscribe` 回调。
- `applyBatch` 应用一批发聊天事件，发现序列号断档或执行终态时设置 `refreshRequested`，并通知装配层刷新。
- `applyConnection` 根据连接是否重连或恢复决定是否需要快照刷新。
- `hydrate` 接受完整聊天快照，合并窗口、权限和连接状态。
- `mergeSessions` 替换某工作区的会话列表。
- `hydrateWorkspacePermissions` 合并工作区待处理权限并重算每个会话的权限计数。

配合 `App`：
- `useSyncExternalStore` 订阅 store，使组件能直接读取 `chatState`。
- `overlayToMessage` 将流式消息视图转换为列表可渲染数据。
- `selectSessions`、`selectPendingPermissions`、`selectSessionMessages`、`selectSessionPermissionCount` 提供局部选择。

```mermaid
flowchart LR
  Bridge["window.riccon.onChatEvent"] --> Store["store.applyBatch(batch)"]
  Store --> Notify["notify listeners"]
  Notify --> Hook["useSyncExternalStore(store)"]
  Hook --> AppComp["App / ChatPane / MessageList"]
  Store --> Refresh["set refreshRequested"]
  Refresh --> AppComp["刷新当前页或合并最新一批"]
```

**图示来源**
- [store.ts:12-94](file://apps/desktop/src/renderer/events/store.ts#L12-L94)
- [App.tsx:30-50](file://apps/desktop/src/renderer/App.tsx#L30-L50)

**章节来源**
- [store.ts:1-146](file://apps/desktop/src/renderer/events/store.ts#L1-L146)
- [App.tsx:28-140](file://apps/desktop/src/renderer/App.tsx#L28-L140)

## IPC 桥与主进程调用边界
所有渲染器代码通过以下统一入口调用主进程，而非直接引入 Node 模块：
- `window.riccon.chat.*`：聊天、连接、权限、会话、工作区相关。
- `window.riccon.engine.*`：引擎状态、重启、模式、兼容性、连接测试。
- `window.riccon.app.*`：应用信息、日志目录。
- `window.riccon.settings.*`：读取与更新设置。
- `window.riccon.update.*`：检查、下载、安装和应用客户端更新。
- `window.riccon.privacy.*`：写入隐私同意项。
- `window.riccon.on*`：引擎状态变更、更新进度等事件订阅。

规范要点：
- 组件不要 import Node fs/path/os 等模块进行工作区或文件系统访问。
- 主进程会验证目录、文件大小、数量和权限；渲染器只负责展示和用户输入。
- 所有异步结果可能返回 `RError`，需要判断后再写入 UI；异常应被捕获并转为友好提示。
- 引擎事件订阅必须解绑，防止组件卸载后继续更新状态。

**章节来源**
- [useEngine.ts:23-79](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L23-L79)
- [SettingsDrawer.tsx:43-116](file://apps/desktop/src/renderer/settings/SettingsDrawer.tsx#L43-L116)
- [PrivacySection.tsx:26-76](file://apps/desktop/src/renderer/settings/PrivacySection.tsx#L26-L76)
- [UpdateSection.tsx:76-200](file://apps/desktop/src/renderer/settings/UpdateSection.tsx#L76-L200)

## 响应式布局注意事项
- ≥1280：三栏常驻，适合桌面编辑器形态。
- 1024–1279：右侧上下文面板折叠，保留工作区/会话和对话区域。
- <1024：左侧栏默认收起，主要通过顶部菜单或导航展开；此时更强调中央聊天画布。
- 用户手动切换左栏或右栏后，当前会话内的偏好优先于断点自动值；注意该偏好不会跨重启持久化。
- 测试时可绕过 `matchMedia`，或通过测试适配器模拟窗口尺寸。

**章节来源**
- [AppShell.tsx:48-116](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L48-L116)
- [AppShell.tsx:116-180](file://apps/desktop/src/renderer/app-shell/AppShell.tsx#L116-L180)

## 可访问性要点
- 会话列表使用 `section aria-label="会话列表"` 和 `role="list"`，项使用 `<li>`，选中项使用 `aria-current`。
- 新建会话、发送、停止、权限决策和附件移除都有明确的 `aria-label`。
- 组合器错误使用 `role="alert"` 向辅助技术报告错误。
- 消息中的工具活动区域使用 `<details><summary>`，箭头图标标注 `aria-hidden=true`。
- 时间输出使用 `<time>`，并以 ISO 字符串填充 `dateTime`。
- 设置中的开关使用语义化 Switch 组件和描述性 label。

**章节来源**
- [SessionSidebar.tsx:44-109](file://apps/desktop/src/renderer/sessions/SessionSidebar.tsx#L44-L109)
- [SessionItem.tsx:38-91](file://apps/desktop/src/renderer/sessions/SessionItem.tsx#L38-L91)
- [Composer.tsx:130-204](file://apps/desktop/src/renderer/sessions/Composer.tsx#L130-L204)
- [MessageItem.tsx:16-35](file://apps/desktop/src/renderer/sessions/MessageItem.tsx#L16-L35)
- [PermissionCard.tsx:25-81](file://apps/desktop/src/renderer/permissions/PermissionCard.tsx#L25-L81)
- [PrivacySection.tsx:58-99](file://apps/desktop/src/renderer/settings/PrivacySection.tsx#L58-L99)

## 故障排查指南
常见问题和对应代码位置：
- 引擎首次显示“无法获取引擎状态”：检查 `useEngine` 初始请求和异常分支。  
  参考：[useEngine.ts:47-60](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L47-L60)
- 设置面板权限规则加载失败或显示错误：权限规则加载会在 workspace 为空时直接清列表，IPC 异常会被转为 RError。  
  参考：[SettingsDrawer.tsx:52-101](file://apps/desktop/src/renderer/settings/SettingsDrawer.tsx#L52-L101)
- 设置抽屉撤销权限规则后未刷新：需确认 `removeRule` 成功后调用 `loadSaved()`。  
  参考：[SettingsDrawer.tsx:102-141](file://apps/desktop/src/renderer/settings/SettingsDrawer.tsx#L102-L141)
- 聊天页长时间停留在连接中：`App` 启动时会主动查询当前连接状态并写入 store；若仍卡住，关注 `connection-restored` 刷新。  
  参考：[App.tsx:170-200](file://apps/desktop/src/renderer/App.tsx#L170-L200)
- 消息列表加载更早消息时无反应：检查 `MessageList` 是否在 scrollTop 小于阈值、还有更多、没有加载中或加载更早中时调用 `onLoadOlder`。  
  参考：[MessageList.tsx:88-124](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L88-L124)
- 虚拟滚动导致锚点跳动：确认更早消息 prepend 后调整了 scrollTop，并使用总高度做差异补偿。  
  参考：[MessageList.tsx:57-87](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L57-L87)
- 组合器误发或无法换行：检查 `shouldSubmitOnKey`、IME 组合标记和 disabled/sending/draft 状态。  
  参考：[Composer.tsx:24-44](file://apps/desktop/src/renderer/sessions/Composer.tsx#L24-L44)
- 权限角标不显示：确认 `hydrationWorkspacePermissions` 是否正确重算 `permissionCountBySession`。  
  参考：[store.ts:112-146](file://apps/desktop/src/renderer/events/store.ts#L112-L146)

**章节来源**
- [useEngine.ts:40-79](file://apps/desktop/src/renderer/app-shell/useEngine.ts#L40-L79)
- [SettingsDrawer.tsx:43-141](file://apps/desktop/src/renderer/settings/SettingsDrawer.tsx#L43-L141)
- [MessageList.tsx:44-176](file://apps/desktop/src/renderer/sessions/MessageList.tsx#L44-L176)
- [Composer.tsx:24-204](file://apps/desktop/src/renderer/sessions/Composer.tsx#L24-L204)
- [store.ts:95-146](file://apps/desktop/src/renderer/events/store.ts#L95-L146)

## 结论
渲染器 UI 以 `App.tsx` 为中心，将工作空间、会话、聊天事件、权限和引擎状态装配在一起；`AppShell.tsx` 提供稳定三栏骨架；各会话和消息组件只做展示与用户交互；数据和业务编排集中在 `events/store.ts` 与 `App` 中。所有 IPC 调用严格经由 `window.riccon`，确保渲染器不包含敏感系统访问逻辑。通过合理的分组、搜索、归档、分页和虚拟滚动，系统可在较大会话和数据集下保持可读性与性能；通过语义化标签和可访问属性，交互也更易于无障碍使用。