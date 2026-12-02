import {
  isRError,
  type CreateScratchWorkspaceResult,
  type CreateSessionResult,
  type RError,
  type SessionPageView,
  type SessionView,
  type WorkspaceStateView
} from '@riccon/shared'

/**
 * US1 会话/工作空间动作层（T018）：纯编排（注入 preload API 子集），便于单测。
 * - 重启恢复：activeWorkspacePath → 列表 → activeSessionByWorkspace 校验/回退并持久化
 * - 归档当前会话 → 选中回退到最近未归档会话（否则 null）
 * - 新建/重命名（trim + 非空校验）/归档/取消归档/删除（二次确认在 UI）
 * - 工作空间打开校验（add/openDialog 的 WORKSPACE_INVALID 由 main 返回）
 */

export interface WorkspaceSessionApi {
  workspaces: {
    getState(): Promise<WorkspaceStateView | RError>
    openDialog(): Promise<WorkspaceStateView | null | RError>
    add(input: { path: string }): Promise<WorkspaceStateView | RError>
    remove(input: { path: string }): Promise<WorkspaceStateView | RError>
    setActive(input: { path: string }): Promise<WorkspaceStateView | RError>
    setActiveSession(input: {
      workspacePath: string
      sessionID: string | null
    }): Promise<{ ok: boolean } | RError>
    /** 005：创建临时工作空间（主页无目录发送）。 */
    createScratch(): Promise<CreateScratchWorkspaceResult | RError>
  }
  chat: {
    listSessions(input: {
      directory: string
      search?: string
      archived?: boolean
    }): Promise<SessionPageView | RError>
    createSession(input: {
      directory: string
      title?: string
      /** 003：无会话临时选择（仅本次创建，不写回默认设置）。 */
      model?: { providerID: string; id: string }
    }): Promise<CreateSessionResult | RError>
    updateSession(input: {
      sessionID: string
      title?: string
      archived?: boolean
    }): Promise<SessionView | RError>
    deleteSession(input: { sessionID: string }): Promise<{ ok: boolean } | RError>
  }
}

export interface WorkspaceLoadResult {
  state: WorkspaceStateView
  sessions: SessionView[]
  activeSessionID: string | null
}

export interface RemoveWorkspaceResult {
  state: WorkspaceStateView
  activeCleared: boolean
}

export interface SessionSelectionResult {
  sessions: SessionView[]
  activeSessionID: string | null
}

function unwrap<T>(value: T | RError): T {
  if (isRError(value)) {
    throw value
  }
  return value
}

function sortByUpdatedAt(sessions: readonly SessionView[]): SessionView[] {
  return [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
}

/** 展示名（空标题 → 未命名会话）。 */
export function sessionTitle(session: SessionView): string {
  return session.title.length > 0 ? session.title : '未命名会话'
}

/** 客户端展示过滤（已归档/搜索）；引擎查询为主，此函数供本地兜底与测试。 */
export function filterSessions(
  sessions: readonly SessionView[],
  query: string,
  showArchived: boolean
): SessionView[] {
  const needle = query.trim().toLowerCase()
  return sortByUpdatedAt(
    sessions
      .filter((session) => (showArchived ? session.archived : !session.archived))
      .filter(
        (session) =>
          needle.length === 0 || sessionTitle(session).toLowerCase().includes(needle)
      )
  )
}

/** 分组（运行中 / 最近）；组内按 updatedAt desc。 */
export function groupSessions(
  sessions: readonly SessionView[]
): Array<{ title: '运行中' | '最近'; items: SessionView[] }> {
  const sorted = sortByUpdatedAt(sessions)
  const running = sorted.filter(
    (session) => session.status === 'busy' || session.status === 'retry'
  )
  const recent = sorted.filter(
    (session) => session.status !== 'busy' && session.status !== 'retry'
  )
  return [
    { title: '运行中' as const, items: running },
    { title: '最近' as const, items: recent }
  ].filter((group) => group.items.length > 0)
}

/** 选中回退：preferred 可用则保留；否则最近未归档会话；仍无 → null。 */
export function resolveFallbackSessionID(
  sessions: readonly SessionView[],
  preferredID: string | null
): string | null {
  if (preferredID !== null) {
    const preferred = sessions.find(
      (session) => session.id === preferredID && !session.archived
    )
    if (preferred !== undefined) {
      return preferred.id
    }
  }
  const fallback = sortByUpdatedAt(sessions).find((session) => !session.archived)
  return fallback?.id ?? null
}

async function persistActiveSession(
  api: WorkspaceSessionApi,
  workspacePath: string,
  sessionID: string | null
): Promise<void> {
  const result = await api.workspaces.setActiveSession({ workspacePath, sessionID })
  unwrap(result)
}

/** 以引擎搜索/归档参数查询会话（title 搜索走引擎）。 */
export async function listSessionsFiltered(
  api: WorkspaceSessionApi,
  directory: string,
  options: { search?: string; archived?: boolean } = {}
): Promise<SessionView[]> {
  const search = options.search?.trim()
  const page = unwrap(
    await api.chat.listSessions({
      directory,
      ...(search !== undefined && search.length > 0 ? { search } : {}),
      ...(options.archived === true ? { archived: true } : {})
    })
  )
  return sortByUpdatedAt(page.items)
}

/** 列表 + 选中恢复（校验会话存在且未归档；失败回退最近未归档；持久化选择）。 */
export async function loadWorkspaceSelection(
  api: WorkspaceSessionApi,
  workspacePath: string,
  preferredID: string | null
): Promise<SessionSelectionResult> {
  const sessions = await listSessionsFiltered(api, workspacePath)
  const activeSessionID = resolveFallbackSessionID(sessions, preferredID)
  if (activeSessionID !== preferredID) {
    await persistActiveSession(api, workspacePath, activeSessionID)
  }
  return { sessions, activeSessionID }
}

/**
 * 启动恢复（005 FR-039(c) 替代 002 重启行为）：
 * 恢复活动工作空间与会话列表，但**不自动选中/打开**上次会话（activeSessionID 恒 null）。
 * 失败返回空列表与错误（不阻塞启动）。
 */
export async function restoreWorkspace(
  api: WorkspaceSessionApi
): Promise<WorkspaceLoadResult & { error?: RError }> {
  const state = unwrap(await api.workspaces.getState())
  const workspacePath = state.activeWorkspacePath
  if (workspacePath === null) {
    return { state, sessions: [], activeSessionID: null }
  }
  try {
    const sessions = await listSessionsFiltered(api, workspacePath)
    return { state, sessions, activeSessionID: null }
  } catch (error) {
    if (isRError(error)) {
      return { state, sessions: [], activeSessionID: null, error }
    }
    throw error
  }
}

/** 打开原生目录对话框 → 校验/入列表（取消返回 null）。 */
export async function openWorkspace(
  api: WorkspaceSessionApi
): Promise<WorkspaceLoadResult | null> {
  const result = await api.workspaces.openDialog()
  if (result === null) {
    return null
  }
  const state = unwrap(result)
  const workspacePath = state.activeWorkspacePath
  if (workspacePath === null) {
    return null
  }
  const selection = await loadWorkspaceSelection(
    api,
    workspacePath,
    state.activeSessionByWorkspace[workspacePath] ?? null
  )
  return { state, ...selection }
}

/** 直接按路径添加（E2E 注入/受控入口）；错误（WORKSPACE_INVALID）原样抛出。 */
export async function addWorkspace(
  api: WorkspaceSessionApi,
  path: string
): Promise<WorkspaceLoadResult> {
  const state = unwrap(await api.workspaces.add({ path }))
  const workspacePath = state.activeWorkspacePath
  if (workspacePath === null) {
    return { state, sessions: [], activeSessionID: null }
  }
  const selection = await loadWorkspaceSelection(
    api,
    workspacePath,
    state.activeSessionByWorkspace[workspacePath] ?? null
  )
  return { state, ...selection }
}

/** 切换活动工作空间（选中会话按 UIState 恢复）。 */
export async function selectWorkspace(
  api: WorkspaceSessionApi,
  current: WorkspaceStateView,
  workspacePath: string
): Promise<WorkspaceLoadResult> {
  const state = unwrap(await api.workspaces.setActive({ path: workspacePath }))
  const selection = await loadWorkspaceSelection(
    api,
    workspacePath,
    state.activeSessionByWorkspace[workspacePath] ?? current.activeSessionByWorkspace[workspacePath] ?? null
  )
  return { state, ...selection }
}

/**
 * 005 T026/T028：选择临时工作空间 → setActive + 打开其（唯一）最新会话；无会话则回主页。
 * 目录缺失/引擎不可用时 listSessions 抛 RError（调用方提示并回主页）。
 */
export async function selectScratchWorkspace(
  api: WorkspaceSessionApi,
  workspacePath: string
): Promise<WorkspaceLoadResult> {
  const state = unwrap(await api.workspaces.setActive({ path: workspacePath }))
  const sessions = await listSessionsFiltered(api, workspacePath)
  const target = sessions.find((session) => !session.archived) ?? null
  if (target !== null) {
    await persistActiveSession(api, workspacePath, target.id)
  }
  return { state, sessions, activeSessionID: target?.id ?? null }
}

/** 移除最近项；移除活动空间时清空选中。 */
export async function removeWorkspace(
  api: WorkspaceSessionApi,
  path: string
): Promise<RemoveWorkspaceResult> {
  const before = unwrap(await api.workspaces.getState())
  const state = unwrap(await api.workspaces.remove({ path }))
  return { state, activeCleared: before.activeWorkspacePath === path }
}

/** 持久化当前选中会话。 */
export async function selectSession(
  api: WorkspaceSessionApi,
  workspacePath: string,
  sessionID: string | null
): Promise<void> {
  await persistActiveSession(api, workspacePath, sessionID)
}

/**
 * 005 T045：新建会话的目标目录（FR-040(a)「scratchId 与 sessionId 一一映射」）。
 * - 真实活动目录：原地新建（002 语义不变）；
 * - scratch/未选真实目录：先创建**全新**临时空间，再在新目录建会话（不得复用当前 scratch 目录）；
 * 返回最新 WorkspaceStateView 供 App 更新切换器/聚合；真实目录返回 null。
 */
export async function resolveNewSessionDirectory(
  api: WorkspaceSessionApi,
  input: { activeWorkspacePath: string | null; realWorkspacePaths: readonly string[] }
): Promise<{ directory: string; state: WorkspaceStateView | null }> {
  const active = input.activeWorkspacePath
  if (active !== null && input.realWorkspacePaths.includes(active)) {
    return { directory: active, state: null }
  }
  const created = unwrap(await api.workspaces.createScratch())
  return { directory: created.workspace.path, state: created.state }
}

/** 新建会话（可留空标题由引擎自动命名）→ 选中并持久化。 */
export async function createSession(
  api: WorkspaceSessionApi,
  input: {
    directory: string
    title: string
    /** 003：无会话临时选择（仅本次创建，不写回默认设置）；缺省由 main 注入默认模型。 */
    model?: { providerID: string; id: string }
  }
): Promise<CreateSessionResult> {
  const title = input.title.trim()
  const session = unwrap(
    await api.chat.createSession({
      directory: input.directory,
      ...(title.length > 0 ? { title } : {}),
      ...(input.model !== undefined ? { model: input.model } : {})
    })
  )
  await persistActiveSession(api, input.directory, session.id)
  return session
}

/** 重命名（非空校验 → CHAT_INVALID_INPUT）。 */
export async function renameSession(
  api: WorkspaceSessionApi,
  sessionID: string,
  title: string
): Promise<SessionView> {
  const trimmed = title.trim()
  if (trimmed.length === 0) {
    throw { code: 'CHAT_INVALID_INPUT', message: '会话标题不能为空' } satisfies RError
  }
  return unwrap(await api.chat.updateSession({ sessionID, title: trimmed }))
}

/** 归档/取消归档；归档当前选中会话 → 回退到最近未归档。 */
export async function setSessionArchived(
  api: WorkspaceSessionApi,
  input: {
    directory: string
    session: SessionView
    archived: boolean
    currentSessionID: string | null
  }
): Promise<SessionSelectionResult> {
  unwrap(await api.chat.updateSession({ sessionID: input.session.id, archived: input.archived }))
  const preferred =
    input.archived && input.session.id === input.currentSessionID
      ? null
      : input.currentSessionID
  return await loadWorkspaceSelection(api, input.directory, preferred)
}

/** 删除会话（UI 二次确认后调用）；删除当前选中 → 回退。 */
export async function deleteSessionFlow(
  api: WorkspaceSessionApi,
  input: { directory: string; session: SessionView; currentSessionID: string | null }
): Promise<SessionSelectionResult> {
  unwrap(await api.chat.deleteSession({ sessionID: input.session.id }))
  const preferred = input.session.id === input.currentSessionID ? null : input.currentSessionID
  return await loadWorkspaceSelection(api, input.directory, preferred)
}
