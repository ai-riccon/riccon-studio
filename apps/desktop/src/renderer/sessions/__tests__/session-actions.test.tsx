import { describe, expect, it, vi } from 'vitest'
import type { RError, SessionView, WorkspaceStateView } from '@riccon/shared'
import {
  createSession,
  deleteSessionFlow,
  filterSessions,
  groupSessions,
  listSessionsFiltered,
  loadWorkspaceSelection,
  openWorkspace,
  removeWorkspace,
  renameSession,
  resolveFallbackSessionID,
  restoreWorkspace,
  selectSession,
  selectWorkspace,
  setSessionArchived,
  addWorkspace
} from '../session-actions'

/**
 * T018 会话生命周期编排（US1）：恢复/回退、新建/重命名/归档/删除、工作空间校验。
 * 注入 fake preload API；RError 语义与持久化调用均有断言。
 */

function session(overrides: Partial<SessionView> = {}): SessionView {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    directory: 'D:/ws/a',
    title: '会话',
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    status: 'idle',
    ...overrides
  }
}

const STATE: WorkspaceStateView = {
  workspaces: [
    { path: 'D:/ws/a', name: 'a', lastOpenedAt: '2026-12-02T00:00:02.000Z' },
    { path: 'D:/ws/b', name: 'b', lastOpenedAt: '2026-12-02T00:00:01.000Z' }
  ],
  // 005：scratch 聚合属后续批次；既有用例保持空列表
  scratchWorkspaces: [],
  activeWorkspacePath: 'D:/ws/a',
  activeSessionByWorkspace: { 'D:/ws/a': 'ses_1', 'D:/ws/b': null }
}

const SESSIONS: SessionView[] = [
  session({ id: 'ses_1', title: 'Alpha 会话', updatedAt: 10 }),
  session({ id: 'ses_2', title: 'Beta 计划', updatedAt: 20 }),
  session({ id: 'ses_3', title: '旧归档', updatedAt: 5, archived: true }),
  session({ id: 'ses_4', title: '运行中', updatedAt: 30, status: 'busy' })
]

function makeApi(options: { state?: WorkspaceStateView; sessionsByDirectory?: (directory: string) => SessionView[] } = {}) {
  const state = options.state ?? STATE
  const listByDirectory = options.sessionsByDirectory ?? (() => SESSIONS)
  const api = {
    workspaces: {
      getState: vi.fn(async (): Promise<WorkspaceStateView | RError> => state),
      openDialog: vi.fn(async (): Promise<WorkspaceStateView | null | RError> => state),
      add: vi.fn(async (): Promise<WorkspaceStateView | RError> => state),
      remove: vi.fn(async (input: { path: string }): Promise<WorkspaceStateView | RError> => ({
        ...state,
        workspaces: state.workspaces.filter((workspace) => workspace.path !== input.path),
        activeWorkspacePath:
          state.activeWorkspacePath === input.path ? null : state.activeWorkspacePath
      })),
      setActive: vi.fn(async (input: { path: string }): Promise<WorkspaceStateView | RError> => ({
        ...state,
        activeWorkspacePath: input.path
      })),
      setActiveSession: vi.fn(async () => ({ ok: true })),
      createScratch: vi.fn(async () => ({
        state,
        workspace: {
          path: 'D:/userdata/scratch/2026-12-02/3f0c1e4a-0000-4000-8000-000000000001',
          scratchId: '3f0c1e4a-0000-4000-8000-000000000001',
          createdAt: '2026-12-02T00:00:00.000Z',
          lastOpenedAt: '2026-12-02T00:00:00.000Z'
        }
      }))
    },
    chat: {
      listSessions: vi.fn(
        async (input: { directory: string; search?: string; archived?: boolean }) => ({
          items: listByDirectory(input.directory).filter((item) =>
            input.archived === true ? item.archived : !item.archived
          ),
          cursor: null
        })
      ),
      createSession: vi.fn(
        async (input: { directory: string; title?: string }): Promise<SessionView | RError> =>
          session({
            id: 'ses_new',
            title: input.title ?? '',
            directory: input.directory,
            updatedAt: 99
          })
      ),
      updateSession: vi.fn(async (input: { sessionID: string; title?: string; archived?: boolean }) =>
        session({
          id: input.sessionID,
          title: input.title ?? '会话',
          ...(input.archived !== undefined ? { archived: input.archived } : {})
        })
      ),
      deleteSession: vi.fn(
        async (): Promise<{ ok: boolean } | RError> => ({ ok: true })
      )
    }
  }
  return api
}

function reerror(code: RError['code']): RError {
  return { code, message: `error:${code}` }
}

describe('filters and fallback', () => {
  it('filters by archived/view/search and sorts by updatedAt desc', () => {
    expect(filterSessions(SESSIONS, '', false).map((item) => item.id)).toEqual([
      'ses_4',
      'ses_2',
      'ses_1'
    ])
    expect(filterSessions(SESSIONS, 'alpha', false).map((item) => item.id)).toEqual(['ses_1'])
    expect(filterSessions(SESSIONS, '未命名', false)).toEqual([])
    expect(
      filterSessions([session({ id: 'x', title: '' })], '未命名', false).map((item) => item.id)
    ).toEqual(['x'])
    expect(filterSessions(SESSIONS, '', true).map((item) => item.id)).toEqual(['ses_3'])
  })

  it('groups running vs recent sessions', () => {
    const groups = groupSessions(filterSessions(SESSIONS, '', false))
    expect(groups.map((group) => group.title)).toEqual(['运行中', '最近'])
    expect(groups[0]?.items.map((item) => item.id)).toEqual(['ses_4'])
    expect(groups[1]?.items.map((item) => item.id)).toEqual(['ses_2', 'ses_1'])
  })

  it('resolves the preferred session, falls back to most recent non-archived, else null', () => {
    expect(resolveFallbackSessionID(SESSIONS, 'ses_1')).toBe('ses_1')
    expect(resolveFallbackSessionID(SESSIONS, 'ses_3')).toBe('ses_4')
    expect(resolveFallbackSessionID(SESSIONS, 'missing')).toBe('ses_4')
    expect(resolveFallbackSessionID([session({ archived: true })], 'ses_1')).toBeNull()
    expect(resolveFallbackSessionID([], null)).toBeNull()
  })
})

describe('workspace restore and switching', () => {
  it('restores the active workspace and session list without auto-opening a session (005 FR-039(c))', async () => {
    const api = makeApi()
    const result = await restoreWorkspace(api)
    expect(result.state.activeWorkspacePath).toBe('D:/ws/a')
    expect(api.chat.listSessions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    // 005：启动回主页/空态，不自动打开上次会话；列表仍恢复
    expect(result.activeSessionID).toBeNull()
    expect(result.sessions.map((item) => item.id)).toEqual(['ses_4', 'ses_2', 'ses_1'])
    expect(api.workspaces.setActiveSession).not.toHaveBeenCalled()
  })

  it('does not restore or persist the last selected session on startup (Q11-B)', async () => {
    const api = makeApi({
      state: {
        ...STATE,
        activeSessionByWorkspace: { 'D:/ws/a': 'ses_3', 'D:/ws/b': null }
      }
    })
    const result = await restoreWorkspace(api)
    expect(result.activeSessionID).toBeNull()
    expect(api.workspaces.setActiveSession).not.toHaveBeenCalled()
  })

  it('does not block startup when listing sessions fails', async () => {
    const api = makeApi()
    api.chat.listSessions.mockRejectedValueOnce(reerror('CHAT_ENGINE_UNAVAILABLE'))
    const result = await restoreWorkspace(api)
    expect(result.sessions).toEqual([])
    expect(result.activeSessionID).toBeNull()
    expect(result.error?.code).toBe('CHAT_ENGINE_UNAVAILABLE')
  })

  it('returns empty state when no active workspace', async () => {
    const api = makeApi({
      state: { ...STATE, activeWorkspacePath: null, activeSessionByWorkspace: {} }
    })
    const result = await restoreWorkspace(api)
    expect(result).toEqual({
      state: { ...STATE, activeWorkspacePath: null, activeSessionByWorkspace: {} },
      sessions: [],
      activeSessionID: null
    })
    expect(api.chat.listSessions).not.toHaveBeenCalled()
  })

  it('opens a workspace dialog (cancel → null; success → loads selection)', async () => {
    const api = makeApi()
    await expect(openWorkspace(api)).resolves.toMatchObject({ activeSessionID: 'ses_1' })

    api.workspaces.openDialog.mockResolvedValueOnce(null)
    await expect(openWorkspace(api)).resolves.toBeNull()

    api.workspaces.openDialog.mockResolvedValueOnce(reerror('WORKSPACE_INVALID'))
    await expect(openWorkspace(api)).rejects.toMatchObject({ code: 'WORKSPACE_INVALID' })
  })

  it('rejects invalid directories when adding directly', async () => {
    const api = makeApi()
    api.workspaces.add.mockResolvedValueOnce(reerror('WORKSPACE_INVALID'))
    await expect(addWorkspace(api, 'D:/missing')).rejects.toMatchObject({
      code: 'WORKSPACE_INVALID'
    })
  })

  it('switches workspace and restores its persisted selection', async () => {
    const api = makeApi({
      sessionsByDirectory: (directory) =>
        directory === 'D:/ws/b' ? [session({ id: 'ses_b', title: 'B 会话', directory })] : SESSIONS
    })
    const result = await selectWorkspace(api, STATE, 'D:/ws/b')
    expect(api.workspaces.setActive).toHaveBeenCalledWith({ path: 'D:/ws/b' })
    expect(result.activeSessionID).toBe('ses_b')
    expect(api.workspaces.setActiveSession).toHaveBeenCalledWith({
      workspacePath: 'D:/ws/b',
      sessionID: 'ses_b'
    })
  })

  it('reports whether removing a workspace cleared the active workspace', async () => {
    const api = makeApi()
    await expect(removeWorkspace(api, 'D:/ws/b')).resolves.toMatchObject({
      activeCleared: false
    })
    await expect(removeWorkspace(api, 'D:/ws/a')).resolves.toMatchObject({
      activeCleared: true
    })
  })

  it('persists the selected session', async () => {
    const api = makeApi()
    await selectSession(api, 'D:/ws/a', 'ses_2')
    expect(api.workspaces.setActiveSession).toHaveBeenCalledWith({
      workspacePath: 'D:/ws/a',
      sessionID: 'ses_2'
    })
  })

  it('queries sessions with engine search/archived filters', async () => {
    const api = makeApi()
    await listSessionsFiltered(api, 'D:/ws/a', { search: ' Alpha ', archived: true })
    expect(api.chat.listSessions).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      search: 'Alpha',
      archived: true
    })
  })
})

describe('session lifecycle actions', () => {
  it('creates sessions with trimmed title and persists selection', async () => {
    const api = makeApi()
    const created = await createSession(api, { directory: 'D:/ws/a', title: '  新会话  ' })
    expect(api.chat.createSession).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      title: '新会话'
    })
    expect(created.id).toBe('ses_new')
    expect(api.workspaces.setActiveSession).toHaveBeenCalledWith({
      workspacePath: 'D:/ws/a',
      sessionID: 'ses_new'
    })
  })

  it('passes an explicit temporary model through create (仅本次创建参数)', async () => {
    const api = makeApi()
    const model = { providerID: 'openai', id: 'gpt-4o-mini' }
    await createSession(api, { directory: 'D:/ws/a', title: '临时', model })
    expect(api.chat.createSession).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      title: '临时',
      model
    })
  })

  it('omits empty titles on create and propagates engine errors', async () => {
    const api = makeApi()
    await createSession(api, { directory: 'D:/ws/a', title: '   ' })
    expect(api.chat.createSession).toHaveBeenCalledWith({ directory: 'D:/ws/a' })

    api.chat.createSession.mockResolvedValueOnce(reerror('CHAT_INVALID_INPUT'))
    await expect(createSession(api, { directory: 'D:/ws/a', title: 'x' })).rejects.toMatchObject({
      code: 'CHAT_INVALID_INPUT'
    })
  })

  it('renames sessions with validation and trimming', async () => {
    const api = makeApi()
    const renamed = await renameSession(api, 'ses_1', '  改名  ')
    expect(api.chat.updateSession).toHaveBeenCalledWith({ sessionID: 'ses_1', title: '改名' })
    expect(renamed.title).toBe('改名')

    await expect(renameSession(api, 'ses_1', '   ')).rejects.toMatchObject({
      code: 'CHAT_INVALID_INPUT'
    })
    expect(api.chat.updateSession).toHaveBeenCalledTimes(1)
  })

  it('archives the selected session and falls back to the most recent remaining', async () => {
    const api = makeApi()
    const result = await setSessionArchived(api, {
      directory: 'D:/ws/a',
      session: SESSIONS[1]!,
      archived: true,
      currentSessionID: 'ses_2'
    })
    expect(api.chat.updateSession).toHaveBeenCalledWith({
      sessionID: 'ses_2',
      archived: true
    })
    expect(result.activeSessionID).toBe('ses_4')
    expect(api.workspaces.setActiveSession).toHaveBeenCalledWith({
      workspacePath: 'D:/ws/a',
      sessionID: 'ses_4'
    })
  })

  it('keeps the selection when archiving another session', async () => {
    const api = makeApi()
    const result = await setSessionArchived(api, {
      directory: 'D:/ws/a',
      session: SESSIONS[0]!,
      archived: true,
      currentSessionID: 'ses_2'
    })
    expect(result.activeSessionID).toBe('ses_2')
    expect(api.workspaces.setActiveSession).not.toHaveBeenCalled()
  })

  it('deletes the selected session and falls back', async () => {
    const api = makeApi()
    const result = await deleteSessionFlow(api, {
      directory: 'D:/ws/a',
      session: SESSIONS[1]!,
      currentSessionID: 'ses_2'
    })
    expect(api.chat.deleteSession).toHaveBeenCalledWith({ sessionID: 'ses_2' })
    expect(result.activeSessionID).toBe('ses_4')
    expect(api.workspaces.setActiveSession).toHaveBeenCalledWith({
      workspacePath: 'D:/ws/a',
      sessionID: 'ses_4'
    })
  })

  it('keeps the selection when deleting another session', async () => {
    const api = makeApi()
    const result = await deleteSessionFlow(api, {
      directory: 'D:/ws/a',
      session: SESSIONS[0]!,
      currentSessionID: 'ses_2'
    })
    expect(result.activeSessionID).toBe('ses_2')
    expect(api.workspaces.setActiveSession).not.toHaveBeenCalled()
  })

  it('propagates CHAT_SESSION_NOT_FOUND so App can refresh the list (T052)', async () => {
    const api = makeApi()
    api.chat.deleteSession.mockResolvedValueOnce(reerror('CHAT_SESSION_NOT_FOUND'))

    await expect(
      deleteSessionFlow(api, {
        directory: 'D:/ws/a',
        session: SESSIONS[1]!,
        currentSessionID: 'ses_2'
      })
    ).rejects.toMatchObject({ code: 'CHAT_SESSION_NOT_FOUND' })
  })

  it('falls back when the preferred session is already missing from the engine list (T052)', async () => {
    const api = makeApi({
      sessionsByDirectory: () => SESSIONS.filter((item) => item.id !== 'ses_2')
    })
    const result = await loadWorkspaceSelection(api, 'D:/ws/a', 'ses_2')

    expect(api.chat.listSessions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(result.sessions.map((item) => item.id)).toEqual(['ses_4', 'ses_1'])
    expect(result.activeSessionID).toBe('ses_4')
    expect(api.workspaces.setActiveSession).toHaveBeenCalledWith({
      workspacePath: 'D:/ws/a',
      sessionID: 'ses_4'
    })
  })

  it('loadWorkspaceSelection returns sessions even when preferred is null', async () => {
    const api = makeApi()
    const result = await loadWorkspaceSelection(api, 'D:/ws/a', null)
    expect(result.activeSessionID).toBe('ses_4')
    expect(result.sessions.map((item) => item.id)).toEqual(['ses_4', 'ses_2', 'ses_1'])
  })
})
