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

/**
 * 005：临时工作空间独立配额（FR-040(e)，ADR-010）。
 * 超限按 lastOpenedAt 淘汰最旧索引；不删除目录内容；不计入 MAX_WORKSPACES。
 */
export const MAX_SCRATCH_WORKSPACES = 20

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

/** OAuth 授权状态轮询起始间隔（按退避延长至 2000ms）。 */
export const OAUTH_POLL_INTERVAL_MS = 500

/** OAuth 向导本地兜底超时 5 分钟（引擎 expires 优先）。 */
export const OAUTH_ATTEMPT_MAX_MS = 300_000

/** USD 金额展示精度（小额成本，4 位小数）。 */
export const COST_DISPLAY_DECIMALS = 4

/** 模型列表一次拉取上限（本地引擎）。 */
export const MODEL_LIST_PAGE_SIZE = 500

/* ------------------------------------------------------------------ */
/* 工作空间与 UI 状态视图                                              */
/* ------------------------------------------------------------------ */

/**
 * 005：临时工作空间索引条目（data-model §2.1，ADR-010）。
 * path 必须 resolve 后位于 `<userData>/scratch` 下；scratchId 为 UUID（目录末段）；
 * 展示名不存于此结构（由会话标题派生，避免标题变更不同步）。
 */
export interface ScratchWorkspaceRef {
  /** 绝对路径；唯一；位于 `<userData>/scratch` 下。 */
  path: string
  /** UUID（main 生成）；唯一；目录末段。 */
  scratchId: string
  /** ISO 创建时间。 */
  createdAt: string
  /** ISO 最近激活/创建时间（排序与淘汰用）。 */
  lastOpenedAt: string
}

/** workspaces:getState / 变更类命令响应（005 起含 scratchWorkspaces，旧数据缺失按 []）。 */
export interface WorkspaceStateView {
  workspaces: WorkspaceRef[]
  /** 005：临时工作空间（≤MAX_SCRATCH_WORKSPACES，按 lastOpenedAt desc）。 */
  scratchWorkspaces: ScratchWorkspaceRef[]
  activeWorkspacePath: string | null
  activeSessionByWorkspace: Record<string, string | null>
}

/** 005：workspaces:createScratch 响应（contracts/ipc-contract.md §2）。 */
export interface CreateScratchWorkspaceResult {
  state: WorkspaceStateView
  workspace: ScratchWorkspaceRef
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
  /** 003：会话累计成本（USD，引擎 SessionInfo.cost 快照；用量卡快照校正）。 */
  cost?: number
  /** 003：会话累计 tokens（引擎 SessionInfo.tokens 快照；用量卡快照校正）。 */
  tokens?: TokenUsageView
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
  /** 消息级 USD 成本（003 用量：step 即时 + message.updated 快照收敛）。 */
  cost?: number
  /** 消息级 tokens 分项（003 用量）。 */
  tokens?: TokenUsageView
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
/* 模型目录、凭证与用量（003 data-model.md §实体与视图类型）           */
/* ------------------------------------------------------------------ */

/** Provider 四态（main 依 integration/activation 聚合推导）。 */
export type ProviderAuthStatus = 'no-auth' | 'connected' | 'needs-auth' | 'disabled'

/** 认证表单字段（引擎原值，key 表单渲染用）。 */
export interface FormFieldView {
  name: string
  type: string
  label?: string
  required?: boolean
  options?: string[]
}

export interface AuthMethodView {
  type: 'key' | 'oauth' | 'external' | 'command' | 'env'
  /** oauth/external 的 method id。 */
  methodID?: string
  label: string
  fields?: FormFieldView[]
}

/** 凭证脱敏视图（secret 永不出 main）。 */
export interface CredentialView {
  id: string
  integrationID: string
  label: string
  type: 'key' | 'oauth' | 'external'
  active: boolean
}

export interface ProviderView {
  id: string
  name: string
  activation: 'auto' | 'enabled' | 'disabled'
  status: ProviderAuthStatus
  /** 关联 integration（缺省 = 免认证）。 */
  integrationID?: string
  methods: AuthMethodView[]
  credentials: CredentialView[]
}

/** 价格档（USD / 1M tokens）。 */
export interface ModelCostView {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

export interface ModelView {
  /** 目录键（会话创建/切换传参）。 */
  id: string
  /** 底层模型名。 */
  modelID: string
  providerID: string
  providerName: string
  name: string
  tools: boolean
  inputModalities: string[]
  outputModalities: string[]
  contextLimit: number
  outputLimit: number
  cost: ModelCostView[]
  status: 'alpha' | 'beta' | 'deprecated' | 'active'
  /** 是否可选（模型自身 enabled ∧ provider 认证/启用态）。 */
  enabled: boolean
}

export interface AgentView {
  id: string
  name: string
  /** 引擎模式（UI 过滤 subagent）。 */
  mode: 'primary' | 'all' | 'subagent'
  hidden: boolean
}

/** OAuth attempt 视图（main 内存，不持久化；url 为第三方授权页地址）。 */
export interface OAuthAttemptView {
  attemptID: string
  integrationID: string
  url: string
  instructions: string
  /** auto = 打开浏览器后自动完成；code = 需粘贴授权码。 */
  mode: 'auto' | 'code'
  /** 过期时间（引擎返回，epoch ms）。 */
  expiresAt: number
}

export interface OAuthStatusView {
  status: 'pending' | 'complete' | 'failed' | 'expired'
}

export interface TokenUsageView {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

/** 新增凭证输入（oauth 走 oauth 通道）。 */
export type CreateCredentialInput =
  | { providerID: string; type: 'key'; key: string; label?: string; activate?: boolean }
  | { providerID: string; type: 'external'; methodID: string; label?: string; activate?: boolean }

export interface ChatSwitchModelInput {
  sessionID: string
  model: { providerID: string; id: string }
}

export interface ChatSwitchAgentInput {
  sessionID: string
  agent: string
}

export interface OAuthConnectInput {
  providerID: string
  methodID: string
  label?: string
}

export interface OAuthStatusInput {
  attemptID: string
}

export interface OAuthCompleteInput {
  attemptID: string
  /** code 模式授权码。 */
  code?: string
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
  /** session.step.ended 即时 USD 成本（003）。 */
  cost?: number
  /** session.step.ended 即时 tokens 分项（003）。 */
  tokens?: TokenUsageView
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
  // 003：session.model.selected / session.agent.selected
  | 'model'
  | 'agent'

export interface SessionEvent {
  type: 'session'
  sessionID: string
  kind: SessionEventKind
  title?: string
  status?: SessionRunStatus
  outcome?: MessageOutcome
  error?: string
  /** kind='model' 时的切换目标（引擎持久状态）。 */
  model?: { providerID: string; id: string }
  /** kind='agent' 时的切换目标。 */
  agent?: string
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

/** session.usage.updated → chat:events（会话累计用量，003）。 */
export interface UsageEvent {
  type: 'usage'
  sessionID: string
  /** 会话累计成本（USD）。 */
  cost: number
  /** 会话累计 tokens 分项。 */
  tokens: TokenUsageView
}

export type ChatEvent =
  | TextDeltaEvent
  | ReasoningDeltaEvent
  | ToolEvent
  | StepEvent
  | SessionEvent
  | PermissionEvent
  | MessageUpdatedEvent
  | UsageEvent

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
