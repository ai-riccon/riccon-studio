# IPC 契约：renderer ↔ main（002 增量）

> 在 001 契约基础上增量扩展；所有通道必须同步 `packages/shared/src/ipc-contract.ts` 与契约测试（横切清单命中）。
> 安全边界：引擎 URL/口令/外部 server secret **永不出现在本契约载荷中**；renderer 不直接访问引擎 HTTP/SSE，全部经 main 进程 `@opencode/client`。

## 调用通道（invoke/handle）

### 工作空间

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `workspaces:getState` | — | `WorkspaceStateView` | 最近列表 + 活动空间 + 各空间选中会话 |
| `workspaces:openDialog` | — | `WorkspaceStateView \| null` | 原生目录选择；取消返回 null |
| `workspaces:add` | `{path: string}` | `WorkspaceStateView` | 校验目录并入列表/置顶/设为活动 |
| `workspaces:remove` | `{path: string}` | `WorkspaceStateView` | 移除最近项；移除活动项时清空活动状态 |
| `workspaces:setActive` | `{path: string}` | `WorkspaceStateView` | 切换活动工作空间 |
| `workspaces:setActiveSession` | `{workspacePath: string; sessionID: string \| null}` | `{ok: boolean}` | 持久化选中会话（UIState） |

### 会话与消息

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `chat:listSessions` | `{directory: string; search?: string; archived?: boolean; cursor?: string; limit?: number}` | `SessionPageView` | 引擎会话列表（directory 过滤 / search / archived / updatedAt desc） |
| `chat:createSession` | `{directory: string; title?: string}` | `SessionView` | 新建会话（可指定标题） |
| `chat:updateSession` | `{sessionID: string; title?: string; archived?: boolean}` | `SessionView` | 重命名 / 归档 / 取消归档 |
| `chat:deleteSession` | `{sessionID: string}` | `{ok: boolean}` | 删除（UI 二次确认在 renderer） |
| `chat:listMessages` | `{sessionID: string; cursor?: string; limit?: number}` | `MessagePageView` | 消息分页（首屏最新一页，cursor 向上加载更早） |
| `chat:sendPrompt` | `{sessionID: string; text: string; files?: AttachmentRef[]; delivery?: 'steer' \| 'queue'}` | `{accepted: boolean}` | 发送消息/附件；delivery 仅生成中使用 |
| `chat:interrupt` | `{sessionID: string}` | `{ok: boolean}` | 中断生成 |
| `chat:refresh` | `{directory: string; sessionID?: string}` | `ChatSnapshotView` | 快照刷新（重连/切回/生成收敛兜底） |

### 权限

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `chat:listPendingPermissions` | `{directory: string}` | `PermissionRequestView[]` | 当前空间待处理请求（角标/卡片） |
| `chat:replyPermission` | `{sessionID: string; requestID: string; decision: 'once' \| 'always' \| 'reject'; message?: string}` | `{ok: boolean}` | 三种决策送达引擎 |
| `chat:listSavedPermissions` | `{directory: string}` | `SavedPermissionView[]` | 已保存 always 规则（main 解析 projectID 作用域） |
| `chat:removeSavedPermission` | `{id: string}` | `{ok: boolean}` | 撤销已保存规则 |

跨工作空间角标：renderer 启动/重连时对最近工作空间分别调用 `chat:listPendingPermissions` 取初始计数；`chat:events` 的 `permission` 事件携带 `directory`，用于增量维护非当前空间角标。

### 附件与连接

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `chat:pickAttachments` | `{workspacePath: string}` | `AttachmentRef[]` | 原生多选文件；main 校验（存在/文件/工作空间内/数量/大小）；取消返回空数组 |
| `chat:getConnection` | — | `ChatConnectionState` | 当前事件流连接状态 |

## 事件通道（main → renderer，webContents.send）

| 事件 | 载荷 | 触发 |
|---|---|---|
| `chat:events` | `{seq: number; events: ChatEvent[]}` | 引擎事件批处理（16ms/200 条上限，顺序保持，seq 单调） |
| `chat:connection` | `ChatConnectionState` | 连接状态变化（connecting/connected/reconnecting/failed/disconnected） |

事件契约：
- renderer 收到 `seq` 不连续时立即调用 `chat:refresh` 补齐（防御性，不依赖正常路径丢事件）。
- `reconnected=true` 的 connected 必须触发 `chat:refresh`（G1 决议：当前会话消息 + 列表 + 待处理权限 + 运行状态）。
- 生成终态以 `session.execution.succeeded/failed/interrupted` 为准（2.4.3 实测 `session.idle` 不触发）；终态必须触发消息/会话快照收敛。
- 已知但不消费的事件静默忽略；未知引擎事件类型或非法载荷不进入 `chat:events`；main 写诊断日志（FR-032）。

## 类型（`packages/shared/src/chat.ts`）

```ts
interface WorkspaceStateView {
  workspaces: WorkspaceRef[]
  activeWorkspacePath: string | null
  activeSessionByWorkspace: Record<string, string | null>
}

interface SessionPageView { items: SessionView[]; cursor: string | null }
interface MessagePageView { items: MessageView[]; cursor: string | null; hasMore: boolean }

interface ChatSnapshotView {
  workspacePath: string
  sessions: SessionPageView
  activeSession: {
    session: SessionView
    messages: MessagePageView
    pendingPermissions: PermissionRequestView[]
  } | null
  pendingPermissionCounts: Record<string, number>
  connection: ChatConnectionState
}

interface AttachmentRef { path: string; name: string; size: number }

type ChatEvent =
  | { type: 'text.delta'; sessionID: string; messageID: string; ordinal: number; delta: string }
  | { type: 'reasoning.delta'; sessionID: string; messageID: string; ordinal: number; delta: string }
  | { type: 'tool'; sessionID: string; messageID: string; toolID: string; name: string;
      phase: 'called' | 'progress' | 'success' | 'failed'; input?: unknown; output?: string; error?: string }
  | { type: 'step'; sessionID: string; messageID: string; phase: 'started' | 'streamed' | 'ended' | 'failed' }
  | { type: 'session'; sessionID: string; kind: 'created' | 'renamed' | 'archived' | 'unarchived' | 'deleted' | 'status' | 'execution' | 'idle';
      title?: string; status?: SessionView['status']; outcome?: 'succeeded' | 'failed' | 'interrupted'; error?: string }
  | { type: 'permission'; sessionID: string; directory?: string; kind: 'asked' | 'replied'; request?: PermissionRequestView;
      requestID?: string; decision?: 'once' | 'always' | 'reject' }
  | { type: 'message.updated'; sessionID: string; messageID: string }
```

## 错误契约（扩展 RErrorCode）

| 新增码 | 触发 | action 建议 |
|---|---|---|
| `WORKSPACE_INVALID` | 目录不存在/不可读/非目录 | `openSettings`（或 null） |
| `WORKSPACE_NOT_FOUND` | 操作的目标工作空间不在列表 | — |
| `CHAT_ENGINE_UNAVAILABLE` | 引擎未 ready / 连接不可用 | `retry` / `openSettings` |
| `CHAT_SESSION_NOT_FOUND` | 会话已被删除/不存在（含并发删除） | — |
| `CHAT_PERMISSION_NOT_FOUND` | 权限请求已被处理/不存在 | — |
| `ATTACHMENT_INVALID` | 超数量/大小、越界路径、不可读/非文件 | — |
| `CHAT_INVALID_INPUT` | 参数校验失败（标题/decision 枚举等） | — |

约束：
- 所有 handler 抛错统一 `normalizeError` → `RError`；禁止裸异常穿进程边界。
- 附件 `path` 仅在 renderer↔main 内存传输；不得写入日志/事件。
- IPC 通道白名单 + preload 类型化桥；renderer 不暴露 `ipcRenderer`。
