# Data Model: 工作空间与会话聊天核心（002）

> 会话/消息/权限数据由 opencode 引擎托管（架构事实源 §数据模型）；客户端只持久化「最近工作空间 + UI 选中状态」，不建本地会话库。
> 全部跨进程类型落 `packages/shared/src/chat.ts`（纯类型/纯函数，零运行时依赖）。

## 实体

### WorkspaceRef（userData/workspaces.json，001 已建立存储）

| 字段 | 类型 | 说明 |
|---|---|---|
| path | string | 工作空间绝对目录路径（去重键） |
| name | string | 展示名（目录 basename） |
| lastOpenedAt | ISO string | 最近打开时间；列表按此降序，≤10 条 |

校验规则：必须是存在、可读的目录（main 进程 `fs.stat` + 访问探测）；不存在的目录不入列表并返回 `WORKSPACE_INVALID`。同一路径去重（刷新 lastOpenedAt 并置顶）；超过 10 条淘汰最久未打开项。

### UIState（userData/ui-state.json，002 新增，原子写）

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| schemaVersion | number | 1 | 结构版本 |
| activeWorkspacePath | string \| null | null | 上次活动工作空间（G1 决议） |
| activeSessionByWorkspace | Record<string, string \| null> | {} | 每个工作空间上次选中的会话 id（G1 决议） |

恢复规则：启动时读取 `activeWorkspacePath` → 若目录仍可用则设为当前空间；再读取该空间 `activeSessionByWorkspace[path]` → 调引擎校验会话仍存在且未归档；不存在则回退该空间最近更新会话，仍无则空态。任何校验失败不得阻塞启动。

### SessionView（引擎侧 SessionInfo 的展示快照）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | string | SessionID |
| projectID | string | 引擎项目 id（权限规则作用域） |
| directory | string | 会话所属工作空间目录（列表过滤键） |
| title | string | 标题（空标题由 UI 显示「未命名会话」） |
| archived | boolean | 归档状态（`time.archived !== undefined`） |
| createdAt | number | 毫秒时间戳 |
| updatedAt | number | 毫秒时间戳（排序键） |
| status | `idle` \| `busy` \| `retry` | 运行状态（session.status / execution 事件与快照；2.4.3 实测无 session.idle；快照不含 retry 详情，重连后以实时 status 修正） |
| retry | `{attempt, message}`? | status=retry 时的重试信息 |
| agent | string? | 引擎字段，002 不展示/不切换（003 范围） |
| model | `{providerID, id}`? | 同上 |

校验规则：列表按 `directory` 过滤；`archived` 由筛选器决定（默认 false）；搜索走引擎 `search`（按标题）；排序 `order=desc`（updatedAt）。

### MessageView（历史消息 + 流式归并后的展示模型）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | string | 消息 id（引擎） |
| role | `user` \| `assistant` \| `system` | 展示角色（synthetic/系统类消息归一为 system 样式） |
| createdAt | number | 毫秒时间戳 |
| parts | MessagePart[] | 有序内容分部分 |
| outcome | `succeeded` \| `failed` \| `interrupted`? | assistant/idle 消息的结束态 |
| pending | boolean? | 本地乐观用户消息/流式占位（未落盘确认） |

MessagePart 联合：

| 类型 | 字段 | 说明 |
|---|---|---|
| text | `{type:'text'; text:string}` | Markdown 渲染（禁 raw HTML） |
| reasoning | `{type:'reasoning'; text:string; completed?:boolean}` | 可折叠推理块 |
| tool | `{type:'tool'; id:string; name:string; status:'streaming'\|'running'\|'completed'\|'error'; input?:Json; output?:string; error?:string; startedAt?:number; completedAt?:number}` | 可折叠工具卡片 |
| file | `{type:'file'; uri:string; name?:string; size?:number; mime?:string}` | 用户消息附件引用 |

流式归并规则：`session.text.delta` / `session.reasoning.delta` 以 `(sessionID, assistantMessageID, ordinal)` 为幂等键；仅接受 `ordinal > lastOrdinal` 的增量，重复/乱序丢弃并记诊断。工具事件按 `(messageID, toolID)` 更新状态机 `streaming → running → completed|error`；2.4.3 的 tool 事件不含工具名，UI 先显示「工具」占位并在 `message.updated`/终态快照补齐名称（FR-010 最终必须显示名称）。**生成终态以 `session.execution.succeeded/failed/interrupted` 为准**（2.4.3 实测 `session.idle` 不触发）；终态后以 `session.message.get`/最新一页消息快照收敛（FR-009），禁止重复追加。`session.status` 用于 busy/retry 展示；`session.idle` 若出现仅作兼容兜底。

运行态转换：
```text
idle --execution.started / status.busy--> busy
busy --execution.succeeded|failed|interrupted--> idle（记录 outcome/error）
busy --status.retry--> retry --execution.started--> busy
busy --用户 interrupt--> 等待 execution.interrupted --> idle
```

### SessionMessagesWindow（renderer 内存态）

| 字段 | 类型 | 说明 |
|---|---|---|
| items | MessageView[] | 已加载消息（时间升序展示） |
| oldestCursor | string \| null | 向上加载更早消息的游标（`message.list` 返回 cursor.previous/next 经实测确定） |
| hasMore | boolean | 是否还有更早消息 |
| lastStreamOrdinal | Record<string, number> | messageID → 已消费最大 ordinal |

分页规则：首屏 `order=desc, limit=50`（最新 50 条）反转展示；向上滚动用游标加载更早一页（50 条）。**2.4.3 实测：`cursor` 不能与 `order` 同传；首屏传 desc，后续仅传 cursor；`cursor.next` 指向更早一页（已用真实引擎验证）**。切换会话重建窗口；1000+ 条时 DOM 仅渲染可视区（虚拟滚动）。

### PermissionRequestView（待处理权限请求）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | string | PermissionID |
| sessionID | string | 所属会话 |
| action | string | 操作类型（如 shell/edit） |
| resources | string[] | 资源清单 |
| message | string? | 说明 |
| source | `{type:'tool'; messageID; id}`? | 来源工具调用 |
| createdAt | number | 事件时间；引擎快照 `permission.request.list` 不含时间 → 快照映射为 0，UI 不展示 0（实时事件仍带 created） |

聚合规则：待处理请求按 `location={directory}` 经 `permission.request.list` 获取；列表角标按 sessionID 计数；选中会话后按到达顺序展示卡片；`permission.replied` 或本地回复成功后移除。跨工作空间：事件载荷携带 `location.directory`，renderer 按工作空间累计角标；启动/重连时对最近工作空间（≤10）分别查询一次待处理数（`chat:listPendingPermissions`），事件增量更新。

### SavedPermissionView（已保存的 always 规则）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | string | PermissionSavedID |
| projectID | string | 规则作用域（引擎项目） |
| action | string | 操作类型 |
| resource | string | 资源模式 |
| createdAt / updatedAt | number | 毫秒时间戳 |

作用域规则：设置页「权限规则」按当前工作空间解析 projectID（`project.list` 的 canonical 目录匹配）后 `permission.saved.list({projectID})` 展示；撤销调用 `permission.saved.remove({id})`，立即生效（再次触发同类操作重新询问）。

### AttachmentRef（待发送附件）

| 字段 | 类型 | 说明 |
|---|---|---|
| path | string | 工作空间内绝对文件路径（不落盘持久化） |
| name | string | 文件名 |
| size | number | 字节数（main 校验） |

校验规则（G1 决议 + 引擎事实）：单条消息 ≤10 个；单文件 ≤20MB（十进制 20,000,000 B，小于引擎 20MiB=20,971,520 B/项上限）；必须是工作空间目录内的普通文件（realpath 前缀校验）；发送时转 `file://` URI。超限/越界/不存在 → `ATTACHMENT_INVALID`。

### ChatConnectionState（主进程内存态，IPC 推送）

| 字段 | 类型 | 说明 |
|---|---|---|
| status | `disconnected` \| `connecting` \| `connected` \| `reconnecting` \| `failed` | 事件流连接状态 |
| attempt | number? | 重连尝试次数 |
| reconnected | boolean? | 本次 connected 是否为断线恢复（触发快照刷新） |
| error | `{code, message, action?}`? | 失败原因（用户可读） |

状态机：
```text
引擎未就绪 → disconnected
引擎 ready → connecting → (首事件/onActivity) connected
connected --SSE 流断（引擎仍 ready）--> reconnecting（退避 1/2/5/10s 封顶，持续重试）
connected --引擎 restart/failed--> 停订阅；引擎 ready 后 connecting
reconnecting --成功--> connected(reconnected=true)
reconnecting --引擎 failed--> failed（UI 显示可操作错误，等待引擎恢复/用户重试）
failed --引擎恢复/手动重试--> connecting
```

### ChatEvent（main → renderer 规范化事件；唯一渲染输入）

| 类型 | 载荷要点 |
|---|---|
| `text.delta` | `{sessionID, messageID, ordinal, delta}` |
| `reasoning.delta` | `{sessionID, messageID, ordinal, delta}` |
| `tool` | `{sessionID, messageID, toolID, name:string, phase:'called'\|'progress'\|'success'\|'failed', input?, output?, error?}`（SDK 2.4.3 tool 事件不含工具名 → name 允许空串，UI 先显示占位，message.updated/终态快照补齐） |
| `step` | `{sessionID, messageID, phase:'started'\|'streamed'\|'ended'\|'failed', ...}` |
| `session` | `{sessionID, kind:'created'\|'renamed'\|'archived'\|'unarchived'\|'deleted'\|'status'\|'execution'\|'idle', title?, status?, outcome?, error?}`（`execution` 为生成终态判据；`idle` 仅兼容兜底） |
| `permission` | `{sessionID, directory?:string, kind:'asked'\|'replied', request?, requestID?, decision?}`（directory 来自事件 location，用于跨工作空间角标） |
| `message.updated` | `{sessionID, messageID}`（触发按 id 刷新单条快照） |

事件映射规则：已知但不消费的事件（如 `server.connected`、`models-dev.refreshed`）静默忽略；**未知类型或字段缺失/类型不符的非法载荷**写 `userData/logs/chat-events.log`（含类型、时间、sessionID；同类型每分钟最多 1 条、文件 ≤1MB 滚动），不进入 IPC、不影响渲染（FR-032）。映射函数必须对原始事件做防御性校验，任何异常不得抛出到订阅循环。

### 常量（`packages/shared/src/chat.ts`）

| 常量 | 值 | 依据 |
|---|---|---|
| MAX_WORKSPACES | 10 | FR-005 |
| MAX_ATTACHMENTS | 10 | G1 决议 |
| MAX_ATTACHMENT_BYTES | 20,000,000（十进制 20MB；< 引擎 20MiB/项上限） | G1 决议 + 引擎 20MiB/项 |
| SESSION_PAGE_SIZE | 50 | 首屏/搜索分页基准（plan 可调） |
| MESSAGE_PAGE_SIZE | 50 | 首屏/上翻页基准（plan 可调） |
| EVENT_BATCH_INTERVAL_MS | 16 | 事件批处理窗口（约一帧） |
| EVENT_BATCH_MAX | 200 | 单批上限，防 IPC 过载 |

## 关系

- WorkspaceRef 1—N SessionView（按 directory 过滤；引擎托管）
- SessionView 1—N MessageView（引擎托管，客户端窗口化加载）
- SessionView 1—N PermissionRequestView（待处理）
- Project 1—N SavedPermissionView（引擎项目作用域）
- UIState 引用 WorkspaceRef/SessionView（仅 id/path，不复制引擎数据）

## 持久化与迁移

- `workspaces.json` 沿用 001 数组格式（无迁移）；`ui-state.json` 为 002 新文件，缺失/损坏时回退默认值（启动不阻塞）。
- 会话/消息/权限不落客户端磁盘；客户端重启后以引擎快照为准（可能缺失断线期间增量，不重复）。
