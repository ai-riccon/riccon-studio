/**
 * 002 聊天领域类型与常量（唯一来源：specs/002-workspace-chat-core/data-model.md、
 * contracts/ipc-contract.md）。
 *
 * 本包为纯类型与纯函数，零运行时依赖，可被 main / preload / renderer 三方共享。
 * 实体来自 opencode 引擎（2.4.3）的展示快照；客户端不复制引擎数据。
 */

import type { RErrorAction, WorkspaceRef } from './engine'

/* ------------------------------------------------------------------ */
/* 常量（data-model.md §常量）                                          */
/* ------------------------------------------------------------------ */

/** 最近工作空间上限（FR-005）。 */
export const MAX_WORKSPACES = 10

/** 单条消息附件数量上限（G1 决议）。 */
export const MAX_ATTACHMENTS = 10

/**
 * 单文件大小上限（data-model §AttachmentRef：十进制 20,000,000 B，
 * 严格小于引擎 20MiB=20,971,520 B/项上限）。
 */
export const MAX_ATTACHMENT_BYTES = 20_000_000

/** 会话列表首屏/搜索分页基准。 */
export const SESSION_PAGE_SIZE = 50

/** 消息首屏/上翻页基准。 */
export const MESSAGE_PAGE_SIZE = 50

/** 事件批处理窗口（约一帧）。 */
export const EVENT_BATCH_INTERVAL_MS = 16

/** 单批事件上限，防 IPC 过载。 */
export const EVENT_BATCH_MAX = 200

/* ------------------------------------------------------------------ */
/* 工作空间与 UI 状态视图                                              */
/* ------------------------------------------------------------------ */

/** workspaces:getState / 变更类命令响应。 */
export interface WorkspaceStateView {
  workspaces: WorkspaceRef[]
  activeWorkspacePath: string | null
  activeSessionByWorkspace: Record<string, string | null>
}

/* ------------------------------------------------------------------ */
/* 会话与消息                                                          */
/* ------------------------------------------------------------------ */

export type SessionRunStatus = 'idle' | 'busy' | 'retry'

export interface SessionRetryInfo {
  attempt: number
  message: string
}

/** 引擎 SessionInfo 的展示快照（列表按 directory 过滤、updatedAt desc）。 */
export interface SessionView {
  id: string
  /** 引擎项目 id（权限规则作用域）。 */
  projectID: string
  /** 会话所属工作空间目录。 */
  directory: string
  title: string
  /** time.archived !== undefined。 */
  archived: boolean
  createdAt: number
  updatedAt: number
  status: SessionRunStatus
  retry?: SessionRetryInfo
  /** 引擎字段；002 不展示/不切换（003 范围）。 */
  agent?: string
  model?: { providerID: string; id: string }
}

export interface SessionPageView {
  items: SessionView[]
  cursor: string | null
}

export type MessageRole = 'user' | 'assistant' | 'system'
export type MessageOutcome = 'succeeded' | 'failed' | 'interrupted'
export type ToolPartStatus = 'streaming' | 'running' | 'completed' | 'error'

export interface TextPart {
  type: 'text'
  /** Markdown 渲染（禁 raw HTML）。 */
  text: string
}

export interface ReasoningPart {
  type: 'reasoning'
  text: string
  completed?: boolean
}

/** 可折叠工具卡片。 */
export interface ToolPart {
  type: 'tool'
  id: string
  name: string
  status: ToolPartStatus
  input?: unknown
  output?: string
  error?: string
  startedAt?: number
  completedAt?: number
}

/** 用户消息附件引用。 */
export interface FilePart {
  type: 'file'
  uri: string
  name?: string
  size?: number
  mime?: string
}

export type MessagePart = TextPart | ReasoningPart | ToolPart | FilePart

/** 历史消息 + 流式归并后的展示模型。 */
export interface MessageView {
  id: string
  role: MessageRole
  createdAt: number
  parts: MessagePart[]
  outcome?: MessageOutcome
  /** 本地乐观用户消息/流式占位（未落盘确认）。 */
  pending?: boolean
}

export interface MessagePageView {
  items: MessageView[]
  cursor: string | null
  hasMore: boolean
}

/* ------------------------------------------------------------------ */
/* 权限                                                                */
/* ------------------------------------------------------------------ */

export type PermissionDecision = 'once' | 'always' | 'reject'

export interface PermissionRequestSource {
  type: 'tool'
  messageID: string
  id: string
}

export interface PermissionRequestView {
  id: string
  sessionID: string
  /** 操作类型（如 shell/edit）。 */
  action: string
  resources: string[]
  message?: string
  source?: PermissionRequestSource
  createdAt: number
}

export interface SavedPermissionView {
  id: string
  /** 规则作用域（引擎项目）。 */
  projectID: string
  action: string
  resource: string
  createdAt: number
  updatedAt: number
}

/* ------------------------------------------------------------------ */
/* 附件                                                                */
/* ------------------------------------------------------------------ */

/** 待发送附件（path 仅内存传输，不落盘/不入日志）。 */
export interface AttachmentRef {
  path: string
  name: string
  size: number
}

/* ------------------------------------------------------------------ */
/* 连接状态                                                            */
/* ------------------------------------------------------------------ */

export type ChatConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'

export interface ChatConnectionError {
  code: string
  message: string
  action?: RErrorAction
}

/** 主进程内存态，IPC 推送（chat:getConnection / chat:connection）。 */
export interface ChatConnectionState {
  status: ChatConnectionStatus
  /** 重连尝试次数。 */
  attempt?: number
  /** 本次 connected 是否为断线恢复（触发快照刷新）。 */
  reconnected?: boolean
  error?: ChatConnectionError
}

/* ------------------------------------------------------------------ */
/* 规范化事件（唯一渲染输入，data-model.md §ChatEvent）                */
/* ------------------------------------------------------------------ */

export interface TextDeltaEvent {
  type: 'text.delta'
  sessionID: string
  messageID: string
  ordinal: number
  delta: string
}

export interface ReasoningDeltaEvent {
  type: 'reasoning.delta'
  sessionID: string
  messageID: string
  ordinal: number
  delta: string
}

export type ToolEventPhase = 'called' | 'progress' | 'success' | 'failed'

export interface ToolEvent {
  type: 'tool'
  sessionID: string
  messageID: string
  toolID: string
  name: string
  phase: ToolEventPhase
  input?: unknown
  output?: string
  error?: string
}

export type StepEventPhase = 'started' | 'streamed' | 'ended' | 'failed'

export interface StepEvent {
  type: 'step'
  sessionID: string
  messageID: string
  phase: StepEventPhase
}

export type SessionEventKind =
  | 'created'
  | 'renamed'
  | 'archived'
  | 'unarchived'
  | 'deleted'
  | 'status'
  | 'execution'
  | 'idle'

export interface SessionEvent {
  type: 'session'
  sessionID: string
  kind: SessionEventKind
  title?: string
  status?: SessionRunStatus
  outcome?: MessageOutcome
  error?: string
}

export interface PermissionEvent {
  type: 'permission'
  sessionID: string
  /** 事件 location.directory（跨工作空间角标）。 */
  directory?: string
  kind: 'asked' | 'replied'
  request?: PermissionRequestView
  requestID?: string
  decision?: PermissionDecision
}

export interface MessageUpdatedEvent {
  type: 'message.updated'
  sessionID: string
  messageID: string
}

export type ChatEvent =
  | TextDeltaEvent
  | ReasoningDeltaEvent
  | ToolEvent
  | StepEvent
  | SessionEvent
  | PermissionEvent
  | MessageUpdatedEvent

export type ChatEventType = ChatEvent['type']

/** chat:events 事件通道载荷（seq 单调，断档触发 chat:refresh）。 */
export interface ChatEventBatch {
  seq: number
  events: ChatEvent[]
}

/* ------------------------------------------------------------------ */
/* 快照                                                                */
/* ------------------------------------------------------------------ */

/** chat:refresh 响应（重连/切回/生成收敛兜底）。 */
export interface ChatSnapshotView {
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

/** 发送投递方式（仅生成中使用）。 */
export type DeliveryMode = 'steer' | 'queue'
