import type {
  ChatConnectionState,
  ChatEvent,
  ChatSnapshotView,
  MessagePart,
  MessageView,
  PermissionRequestView,
  SessionView,
  StepEventPhase,
  TokenUsageView,
  ToolPart,
  WorkspaceRef
} from '@riccon/shared'

/**
 * 002 renderer 事件归并（data-model.md §SessionMessagesWindow / §ChatEvent，T014）：
 * - 纯函数（不依赖 React）；store.ts 负责通知与 seq/刷新编排
 * - text/reasoning 按 per-message ordinal 幂等（重复/乱序丢弃）
 * - tool 状态机：called→streaming、progress→running、success→completed、failed→error
 * - session 生命周期/运行态；execution.* 终态 → idle + 清 overlays + 标记待刷新
 * - permission 事件维护待处理列表与会话/工作空间计数（跨空间角标）
 */

export interface SessionMessagesWindow {
  items: MessageView[]
  oldestCursor: string | null
  hasMore: boolean
  lastStreamOrdinal: Record<string, number>
}

export interface StreamingOverlay {
  sessionID: string
  messageID: string
  text: string
  reasoning: string
  toolParts: ToolPart[]
  lastTextOrdinal: number
  lastReasoningOrdinal: number
  /** 最近一次 step 事件阶段（T051：FR-009 step 状态可见；快照水合后清空）。 */
  stepPhase: StepEventPhase | null
  /** 003：消息级累计成本（step.ended 即时，message.updated 快照校正）。 */
  cost?: number
  /** 003：消息级累计 tokens（多 step 累加）。 */
  tokens?: TokenUsageView
}

/** 003：会话累计用量（session.usage.updated 事件覆盖；快照兜底见 T029）。 */
export interface SessionUsageState {
  cost: number
  tokens: TokenUsageView
}

export interface PermissionEntry {
  request: PermissionRequestView
  /** 来自 permission 事件 location.directory（用于跨工作空间角标）。 */
  directory?: string
}

export interface ChatState {
  workspaces: WorkspaceRef[]
  activeWorkspacePath: string | null
  sessionsByWorkspace: Record<string, SessionView[]>
  activeSessionByWorkspace: Record<string, string | null>
  windows: Record<string, SessionMessagesWindow>
  streaming: Record<string, StreamingOverlay>
  pendingPermissions: PermissionEntry[]
  permissionCountBySession: Record<string, number>
  permissionCountByWorkspace: Record<string, number>
  connection: ChatConnectionState
  lastSeq: number | null
  refreshRequested: boolean
  /** 003：客户端默认模型（settings.models.defaultModel 的 renderer 镜像）。 */
  defaultModel: { providerID: string; id: string } | null
  /** 003：会话累计用量（usage 事件覆盖）。 */
  sessionUsage: Record<string, SessionUsageState>
  /** 003：目录失效信号（models:invalidate 每次递增，供 modelsStore/选择器订阅）。 */
  modelsInvalidatedAt: number
}

export function createInitialChatState(): ChatState {
  return {
    workspaces: [],
    activeWorkspacePath: null,
    sessionsByWorkspace: {},
    activeSessionByWorkspace: {},
    windows: {},
    streaming: {},
    pendingPermissions: [],
    permissionCountBySession: {},
    permissionCountByWorkspace: {},
    connection: { status: 'disconnected' },
    lastSeq: null,
    refreshRequested: false,
    defaultModel: null,
    sessionUsage: {},
    modelsInvalidatedAt: 0
  }
}

function emptyWindow(): SessionMessagesWindow {
  return { items: [], oldestCursor: null, hasMore: false, lastStreamOrdinal: {} }
}

function createOverlay(sessionID: string, messageID: string): StreamingOverlay {
  return {
    sessionID,
    messageID,
    text: '',
    reasoning: '',
    toolParts: [],
    lastTextOrdinal: 0,
    lastReasoningOrdinal: 0,
    stepPhase: null
  }
}

function upsertOverlay(
  state: ChatState,
  sessionID: string,
  messageID: string,
  update: (overlay: StreamingOverlay) => StreamingOverlay
): ChatState {
  const current = state.streaming[messageID] ?? createOverlay(sessionID, messageID)
  return {
    ...state,
    streaming: { ...state.streaming, [messageID]: update(current) }
  }
}

function updateSession(
  state: ChatState,
  sessionID: string,
  update: (session: SessionView) => SessionView
): ChatState {
  let found = false
  const sessionsByWorkspace: Record<string, SessionView[]> = {}
  for (const [workspacePath, sessions] of Object.entries(state.sessionsByWorkspace)) {
    sessionsByWorkspace[workspacePath] = sessions.map((session) => {
      if (session.id !== sessionID) {
        return session
      }
      found = true
      return update(session)
    })
  }
  return found ? { ...state, sessionsByWorkspace } : state
}

function removeSession(state: ChatState, sessionID: string): ChatState {
  const sessionsByWorkspace: Record<string, SessionView[]> = {}
  for (const [workspacePath, sessions] of Object.entries(state.sessionsByWorkspace)) {
    sessionsByWorkspace[workspacePath] = sessions.filter((session) => session.id !== sessionID)
  }
  const activeSessionByWorkspace = { ...state.activeSessionByWorkspace }
  for (const [workspacePath, activeSessionID] of Object.entries(activeSessionByWorkspace)) {
    if (activeSessionID === sessionID) {
      activeSessionByWorkspace[workspacePath] = null
    }
  }
  const windows = { ...state.windows }
  delete windows[sessionID]
  const sessionUsage = { ...state.sessionUsage }
  delete sessionUsage[sessionID]
  const streamingEntries = Object.entries(state.streaming).filter(
    ([, overlay]) => overlay.sessionID !== sessionID
  )
  return {
    ...state,
    sessionsByWorkspace,
    activeSessionByWorkspace,
    windows,
    sessionUsage,
    streaming: Object.fromEntries(streamingEntries)
  }
}

function clearSessionOverlays(state: ChatState, sessionID: string): ChatState {
  const streamingEntries = Object.entries(state.streaming).filter(
    ([, overlay]) => overlay.sessionID !== sessionID
  )
  return streamingEntries.length === Object.keys(state.streaming).length
    ? state
    : { ...state, streaming: Object.fromEntries(streamingEntries) }
}

export function recomputePermissionCounts(entries: PermissionEntry[]): {
  bySession: Record<string, number>
  byWorkspace: Record<string, number>
} {
  const bySession: Record<string, number> = {}
  const byWorkspace: Record<string, number> = {}
  for (const entry of entries) {
    const sessionID = entry.request.sessionID
    bySession[sessionID] = (bySession[sessionID] ?? 0) + 1
    if (entry.directory !== undefined) {
      byWorkspace[entry.directory] = (byWorkspace[entry.directory] ?? 0) + 1
    }
  }
  return { bySession, byWorkspace }
}

function applyTextDelta(
  state: ChatState,
  event: Extract<ChatEvent, { type: 'text.delta' | 'reasoning.delta' }>
): ChatState {
  const window = state.windows[event.sessionID] ?? emptyWindow()
  const overlay = state.streaming[event.messageID] ?? createOverlay(event.sessionID, event.messageID)
  const isText = event.type === 'text.delta'
  const lastOrdinal = isText ? overlay.lastTextOrdinal : overlay.lastReasoningOrdinal
  if (event.ordinal <= lastOrdinal) {
    return state
  }
  const nextOverlay: StreamingOverlay = {
    ...overlay,
    sessionID: event.sessionID,
    ...(isText
      ? { text: overlay.text + event.delta, lastTextOrdinal: event.ordinal }
      : { reasoning: overlay.reasoning + event.delta, lastReasoningOrdinal: event.ordinal })
  }
  const nextWindow: SessionMessagesWindow = {
    ...window,
    lastStreamOrdinal: {
      ...window.lastStreamOrdinal,
      [event.messageID]: Math.max(window.lastStreamOrdinal[event.messageID] ?? 0, event.ordinal)
    }
  }
  return {
    ...state,
    windows: { ...state.windows, [event.sessionID]: nextWindow },
    streaming: { ...state.streaming, [event.messageID]: nextOverlay }
  }
}

function applyToolEvent(
  state: ChatState,
  event: Extract<ChatEvent, { type: 'tool' }>
): ChatState {
  return upsertOverlay(state, event.sessionID, event.messageID, (overlay) => {
    const index = overlay.toolParts.findIndex((part) => part.id === event.toolID)
    const previous = index >= 0 ? overlay.toolParts[index] : undefined
    const status: ToolPart['status'] =
      event.phase === 'called'
        ? 'streaming'
        : event.phase === 'progress'
          ? 'running'
          : event.phase === 'success'
            ? 'completed'
            : 'error'
    const next: ToolPart = {
      type: 'tool',
      id: event.toolID,
      name: event.name.length > 0 ? event.name : (previous?.name ?? ''),
      status,
      ...(event.input !== undefined
        ? { input: event.input }
        : previous?.input !== undefined
          ? { input: previous.input }
          : {}),
      ...(event.output !== undefined
        ? { output: event.output }
        : event.phase === 'failed'
          ? {}
          : previous?.output !== undefined
            ? { output: previous.output }
            : {}),
      ...(event.error !== undefined
        ? { error: event.error }
        : event.phase === 'success'
          ? {}
          : previous?.error !== undefined
            ? { error: previous.error }
            : {})
    }
    const toolParts = [...overlay.toolParts]
    if (index >= 0) {
      toolParts[index] = next
    } else {
      toolParts.push(next)
    }
    return { ...overlay, toolParts }
  })
}

function applyStepEvent(
  state: ChatState,
  event: Extract<ChatEvent, { type: 'step' }>
): ChatState {
  return upsertOverlay(state, event.sessionID, event.messageID, (overlay) => {
    // 003：step.ended 携带即时 cost/tokens；同一消息多 step 累加（message.updated 快照校正）
    const nextCost =
      event.cost === undefined ? overlay.cost : (overlay.cost ?? 0) + event.cost
    const nextTokens =
      event.tokens === undefined
        ? overlay.tokens
        : overlay.tokens === undefined
          ? event.tokens
          : {
              input: overlay.tokens.input + event.tokens.input,
              output: overlay.tokens.output + event.tokens.output,
              reasoning: overlay.tokens.reasoning + event.tokens.reasoning,
              cacheRead: overlay.tokens.cacheRead + event.tokens.cacheRead,
              cacheWrite: overlay.tokens.cacheWrite + event.tokens.cacheWrite
            }
    return {
      ...overlay,
      stepPhase: event.phase,
      ...(nextCost !== undefined ? { cost: nextCost } : {}),
      ...(nextTokens !== undefined ? { tokens: nextTokens } : {})
    }
  })
}

/** 003：session.usage.updated → 会话累计覆盖（不做本地累加）。 */
function applyUsageEvent(
  state: ChatState,
  event: Extract<ChatEvent, { type: 'usage' }>
): ChatState {
  return {
    ...state,
    sessionUsage: {
      ...state.sessionUsage,
      [event.sessionID]: { cost: event.cost, tokens: event.tokens }
    }
  }
}

export function applyChatEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case 'text.delta':
    case 'reasoning.delta':
      return applyTextDelta(state, event)

    case 'tool':
      return applyToolEvent(state, event)

    case 'step':
      // T051：step 事件驱动消息内可见的步骤状态（快照水合后覆盖清除）
      return applyStepEvent(state, event)

    case 'usage':
      // 003：会话累计用量事件（覆盖式，非本地累加）
      return applyUsageEvent(state, event)

    case 'message.updated': {
      // 消息已落盘：保留流式覆盖直到 chat:refresh 快照水合（避免内容闪空）；
      // 标记 refreshRequested 由装配层触发刷新 → hydrate 用完整 parts/工具名替换覆盖。
      if (state.streaming[event.messageID] === undefined && state.refreshRequested) {
        return state
      }
      return { ...state, refreshRequested: true }
    }

    case 'session': {
      switch (event.kind) {
        case 'created':
          // 无法从事件重建完整 SessionView；标记刷新由列表快照补齐
          return state.refreshRequested ? state : { ...state, refreshRequested: true }
        case 'renamed':
          return event.title === undefined
            ? state
            : updateSession(state, event.sessionID, (session) => ({
                ...session,
                title: event.title as string
              }))
        case 'archived':
          return updateSession(state, event.sessionID, (session) =>
            session.archived ? session : { ...session, archived: true }
          )
        case 'unarchived':
          return updateSession(state, event.sessionID, (session) =>
            session.archived ? { ...session, archived: false } : session
          )
        case 'deleted':
          return removeSession(state, event.sessionID)
        case 'status':
          return event.status === undefined
            ? state
            : updateSession(state, event.sessionID, (session) => ({
                ...session,
                status: event.status as SessionView['status']
              }))
        case 'idle':
          return updateSession(state, event.sessionID, (session) =>
            session.status === 'idle' ? session : { ...session, status: 'idle' }
          )
        case 'model': {
          // 003：session.model.selected → 会话当前模型（事件载荷优先，快照兜底）
          const model = event.model
          return model === undefined
            ? state
            : updateSession(state, event.sessionID, (session) => ({ ...session, model }))
        }
        case 'agent': {
          const agent = event.agent
          return agent === undefined
            ? state
            : updateSession(state, event.sessionID, (session) => ({ ...session, agent }))
        }
        case 'execution': {
          if (event.outcome === undefined) {
            return updateSession(state, event.sessionID, (session) =>
              session.status === 'busy' ? session : { ...session, status: 'busy' }
            )
          }
          const busyOrIdle = updateSession(state, event.sessionID, (session) =>
            session.status === 'idle' ? session : { ...session, status: 'idle' }
          )
          return {
            ...clearSessionOverlays(busyOrIdle, event.sessionID),
            refreshRequested: true
          }
        }
        default:
          return state
      }
    }

    case 'permission': {
      if (event.kind === 'asked') {
        if (event.request === undefined) {
          return state
        }
        const entry: PermissionEntry = {
          request: event.request,
          ...(event.directory !== undefined ? { directory: event.directory } : {})
        }
        const pendingPermissions = [
          ...state.pendingPermissions.filter(
            (existing) => existing.request.id !== event.request?.id
          ),
          entry
        ]
        const counts = recomputePermissionCounts(pendingPermissions)
        return {
          ...state,
          pendingPermissions,
          permissionCountBySession: counts.bySession,
          permissionCountByWorkspace: counts.byWorkspace
        }
      }
      if (event.requestID === undefined) {
        return state
      }
      const pendingPermissions = state.pendingPermissions.filter(
        (entry) => entry.request.id !== event.requestID
      )
      if (pendingPermissions.length === state.pendingPermissions.length) {
        return state
      }
      const counts = recomputePermissionCounts(pendingPermissions)
      return {
        ...state,
        pendingPermissions,
        permissionCountBySession: counts.bySession,
        permissionCountByWorkspace: counts.byWorkspace
      }
    }

    default:
      return state
  }
}

export function applyChatEvents(state: ChatState, events: readonly ChatEvent[]): ChatState {
  let next = state
  for (const event of events) {
    next = applyChatEvent(next, event)
  }
  return next
}

/** chat:refresh 快照水合（切回/重连/生成收敛兜底；清空该会话流式覆盖）。 */
export function hydrateSnapshot(state: ChatState, snapshot: ChatSnapshotView): ChatState {
  const workspacePath = snapshot.workspacePath
  const sessionsByWorkspace = {
    ...state.sessionsByWorkspace,
    [workspacePath]: snapshot.sessions.items
  }
  const windows = { ...state.windows }
  const streaming = { ...state.streaming }
  const activeSessionByWorkspace = { ...state.activeSessionByWorkspace }

  // 保留其他会话的待处理权限条目（跨会话角标/卡片），仅以快照替换当前会话条目
  let pendingPermissions: PermissionEntry[] = state.pendingPermissions
  if (snapshot.activeSession !== null) {
    const sessionID = snapshot.activeSession.session.id
    const previous = windows[sessionID]
    windows[sessionID] = {
      items: snapshot.activeSession.messages.items,
      oldestCursor: snapshot.activeSession.messages.cursor,
      hasMore: snapshot.activeSession.messages.hasMore,
      lastStreamOrdinal: previous?.lastStreamOrdinal ?? {}
    }
    for (const [messageID, overlay] of Object.entries(streaming)) {
      if (overlay.sessionID === sessionID) {
        delete streaming[messageID]
      }
    }
    activeSessionByWorkspace[workspacePath] = sessionID
    // 非首屏/归档的 activeSession 按 id 回退获取（server 侧 getSession）：补入列表，
    // 避免快照刷新后 UI 找不到当前会话（切走/重连场景）。
    const listed = sessionsByWorkspace[workspacePath] as typeof snapshot.sessions.items
    if (!listed.some((session) => session.id === sessionID)) {
      sessionsByWorkspace[workspacePath] = [...listed, snapshot.activeSession.session]
    }
    const preserved = state.pendingPermissions.filter(
      (entry) => entry.request.sessionID !== sessionID
    )
    pendingPermissions = [
      ...preserved,
      ...snapshot.activeSession.pendingPermissions.map((request) => ({
        request,
        directory: workspacePath
      }))
    ]
  }

  const sessionIDs = new Set(snapshot.sessions.items.map((session) => session.id))
  const workspacePermissionCount = Object.entries(snapshot.pendingPermissionCounts)
    .filter(([sessionID]) => sessionIDs.has(sessionID))
    .reduce((total, [, count]) => total + count, 0)

  return {
    ...state,
    activeWorkspacePath: workspacePath,
    sessionsByWorkspace,
    activeSessionByWorkspace,
    windows,
    streaming,
    pendingPermissions,
    permissionCountBySession: { ...state.permissionCountBySession, ...snapshot.pendingPermissionCounts },
    permissionCountByWorkspace: {
      ...state.permissionCountByWorkspace,
      [workspacePath]: workspacePermissionCount
    },
    connection: snapshot.connection,
    refreshRequested: false
  }
}

/** 流式覆盖消息的 renderer 本地扩展（step 不进入共享 MessageView 契约）。 */
export type StreamedMessageView = MessageView & { stepPhase?: StepEventPhase }

/** 流式覆盖 → 待定 assistant 消息（供 selectors 合并展示）。 */
export function overlayToMessage(overlay: StreamingOverlay): StreamedMessageView {
  const parts: MessagePart[] = []
  if (overlay.reasoning.length > 0) {
    parts.push({ type: 'reasoning', text: overlay.reasoning })
  }
  if (overlay.text.length > 0) {
    parts.push({ type: 'text', text: overlay.text })
  }
  parts.push(...overlay.toolParts)
  return {
    id: overlay.messageID,
    role: 'assistant',
    createdAt: 0,
    parts,
    pending: true,
    ...(overlay.stepPhase !== null ? { stepPhase: overlay.stepPhase } : {}),
    ...(overlay.cost !== undefined ? { cost: overlay.cost } : {}),
    ...(overlay.tokens !== undefined ? { tokens: overlay.tokens } : {})
  }
}
