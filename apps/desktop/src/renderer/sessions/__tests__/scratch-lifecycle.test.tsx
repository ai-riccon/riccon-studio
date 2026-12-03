import { describe, expect, it, vi } from 'vitest'
import type {
  CreateScratchWorkspaceResult,
  RError,
  ScratchWorkspaceRef,
  SessionPageView,
  SessionView,
  WorkspaceStateView
} from '@riccon/shared'
import {
  removeWorkspace,
  resolveNewSessionDirectory,
  selectScratchWorkspace
} from '../session-actions'
import {
  buildScratchSwitcherItems,
  mergeScratchSessionSources,
  scratchDisplayTitle
} from '../scratch-mode'

/**
 * 005 T026/T028 scratch 生命周期（FR-040(c)(d)(g)）：
 * 展示名（标题→时间戳兜底，不含路径）；切换器条目；选中临时空间 → setActive+打开最新会话；
 * 移除当前临时空间 → activeCleared（App 回主页）；目录缺失/引擎失败以 RError 上抛。
 */

const SCRATCH_A: ScratchWorkspaceRef = {
  path: 'C:/Users/secret/scratch/2026-12-02/aaa',
  scratchId: '3f0c1e4a-0000-4000-8000-000000000001',
  createdAt: '2026-12-02T01:00:00.000Z',
  lastOpenedAt: '2026-12-02T02:00:00.000Z'
}

const SCRATCH_B: ScratchWorkspaceRef = {
  path: 'C:/Users/secret/scratch/2026-12-02/bbb',
  scratchId: '3f0c1e4a-0000-4000-8000-000000000002',
  createdAt: '2026-12-02T03:00:00.000Z',
  lastOpenedAt: '2026-12-02T03:00:00.000Z'
}

function session(directory: string, id: string, overrides: Partial<SessionView> = {}): SessionView {
  return {
    id,
    projectID: 'prj',
    directory,
    title: id,
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    status: 'idle',
    ...overrides
  }
}

function page(items: SessionView[]): SessionPageView {
  return { items, cursor: null }
}

const STATE: WorkspaceStateView = {
  workspaces: [{ path: 'D:/ws/alpha', name: 'alpha', lastOpenedAt: '2026-12-02T00:00:00.000Z' }],
  scratchWorkspaces: [SCRATCH_A, SCRATCH_B],
  activeWorkspacePath: SCRATCH_A.path,
  activeSessionByWorkspace: {}
}

interface FakeApiOptions {
  state?: WorkspaceStateView
  sessions?: SessionView[]
  listError?: RError
}

function makeApi(options: FakeApiOptions = {}) {
  const state = options.state ?? STATE
  const sessions = options.sessions ?? []
  const listSessions = vi.fn(async () => {
    if (options.listError !== undefined) {
      throw options.listError
    }
    return page(sessions)
  })
  const setActive = vi.fn(async (input: { path: string }) => ({
    ...state,
    activeWorkspacePath: input.path
  }))
  const remove = vi.fn(async (input: { path: string }) => ({
    ...state,
    scratchWorkspaces: state.scratchWorkspaces.filter((item) => item.path !== input.path),
    activeWorkspacePath:
      state.activeWorkspacePath === input.path ? null : state.activeWorkspacePath
  }))
  const setActiveSession = vi.fn(async () => ({ ok: true as const }))
  const api = {
    workspaces: {
      getState: vi.fn(async () => state),
      openDialog: vi.fn(async () => state),
      add: vi.fn(async () => state),
      remove,
      setActive,
      setActiveSession,
      createScratch: vi.fn()
    },
    chat: {
      listSessions,
      createSession: vi.fn(),
      updateSession: vi.fn(),
      deleteSession: vi.fn()
    }
  }
  return { api, listSessions, setActive, setActiveSession, remove }
}

describe('scratch display title (T026/T028)', () => {
  it('uses the session title when present', () => {
    expect(scratchDisplayTitle('会议纪要整理', SCRATCH_A.lastOpenedAt)).toBe('会议纪要整理')
  })

  it('falls back to 临时工作空间 · MM-DD HH:mm without leaking the path', () => {
    const title = scratchDisplayTitle('', SCRATCH_A.lastOpenedAt)
    expect(title).toMatch(/^临时工作空间 · \d{2}-\d{2} \d{2}:\d{2}$/)
    expect(title).not.toContain('C:/')
    expect(title).not.toContain('scratch')
    expect(scratchDisplayTitle(null, SCRATCH_A.lastOpenedAt)).toMatch(/^临时工作空间 · /)
  })

  it('builds switcher items with latest session title per directory and no paths', () => {
    const items = buildScratchSwitcherItems(
      [SCRATCH_A, SCRATCH_B],
      [
        session(SCRATCH_A.path, 'old', { title: '旧标题', updatedAt: 1 }),
        session(SCRATCH_A.path, 'new', { title: '最新标题', updatedAt: 5 }),
        session(SCRATCH_B.path, 'empty', { title: '', updatedAt: 2 })
      ]
    )
    expect(items.map((item) => item.path)).toEqual([SCRATCH_A.path, SCRATCH_B.path])
    expect(items[0]?.title).toBe('最新标题')
    expect(items[1]?.title).toMatch(/^临时工作空间 · /)
    for (const item of items) {
      expect(item.title).not.toContain('C:/')
    }
  })

  it('T049: keeps engine titles when a real-workspace session is present in the source list', () => {
    const items = buildScratchSwitcherItems(
      [SCRATCH_A, SCRATCH_B],
      [
        session('D:/ws/alpha', 'real', { title: '真实目录会话', updatedAt: 9 }),
        session(SCRATCH_A.path, 'a', { title: '诊断临时甲', updatedAt: 5 }),
        session(SCRATCH_B.path, 'b', { title: '诊断临时乙', updatedAt: 6 })
      ]
    )
    expect(items.map((item) => item.title)).toEqual(['诊断临时甲', '诊断临时乙'])
  })

  it('T049: merges background aggregation with known scratch sessions (new/renamed)', () => {
    const merged = mergeScratchSessionSources({
      aggregated: [
        session(SCRATCH_A.path, 'a', { title: '旧标题', updatedAt: 1 }),
        session('D:/ws/alpha', 'real', { title: '真实目录会话', updatedAt: 9 })
      ],
      sessionsByWorkspace: {
        [SCRATCH_A.path]: [session(SCRATCH_A.path, 'a', { title: '重命名后', updatedAt: 3 })],
        [SCRATCH_B.path]: [session(SCRATCH_B.path, 'b', { title: '新建临时乙', updatedAt: 4 })],
        'D:/ws/alpha': [session('D:/ws/alpha', 'real', { title: '真实目录会话', updatedAt: 9 })]
      },
      workspaces: [SCRATCH_A, SCRATCH_B]
    })
    const items = buildScratchSwitcherItems([SCRATCH_A, SCRATCH_B], merged)
    expect(items.map((item) => item.title)).toEqual(['重命名后', '新建临时乙'])
  })
})

describe('selectScratchWorkspace (T026/T028)', () => {
  it('sets the scratch active and opens/persists its latest non-archived session', async () => {
    const { api, setActive, setActiveSession } = makeApi({
      sessions: [
        session(SCRATCH_A.path, 's_arch', { archived: true, updatedAt: 9 }),
        session(SCRATCH_A.path, 's_old', { updatedAt: 1 }),
        session(SCRATCH_A.path, 's_new', { updatedAt: 7 })
      ]
    })
    const result = await selectScratchWorkspace(
      api as unknown as Parameters<typeof selectScratchWorkspace>[0],
      SCRATCH_A.path
    )
    expect(setActive).toHaveBeenCalledWith({ path: SCRATCH_A.path })
    expect(result.state.activeWorkspacePath).toBe(SCRATCH_A.path)
    expect(result.activeSessionID).toBe('s_new')
    expect(setActiveSession).toHaveBeenCalledWith({
      workspacePath: SCRATCH_A.path,
      sessionID: 's_new'
    })
  })

  it('returns home (null selection) when the scratch directory has no sessions', async () => {
    const { api, setActiveSession } = makeApi({ sessions: [] })
    const result = await selectScratchWorkspace(
      api as unknown as Parameters<typeof selectScratchWorkspace>[0],
      SCRATCH_A.path
    )
    expect(result.activeSessionID).toBeNull()
    expect(result.sessions).toEqual([])
    expect(setActiveSession).not.toHaveBeenCalled()
  })

  it('propagates missing-directory/engine failures as RError (UI skips + hints)', async () => {
    const failure: RError = { code: 'WORKSPACE_NOT_FOUND', message: '目录不存在' }
    const { api } = makeApi({ listError: failure })
    await expect(
      selectScratchWorkspace(
        api as unknown as Parameters<typeof selectScratchWorkspace>[0],
        SCRATCH_A.path
      )
    ).rejects.toEqual(failure)
  })
})

describe('removeWorkspace — scratch active cleared (T028)', () => {
  it('reports activeCleared when removing the current scratch (App returns home)', async () => {
    const { api, remove } = makeApi()
    const result = await removeWorkspace(
      api as unknown as Parameters<typeof removeWorkspace>[0],
      SCRATCH_A.path
    )
    expect(remove).toHaveBeenCalledWith({ path: SCRATCH_A.path })
    expect(result.activeCleared).toBe(true)
    expect(result.state.activeWorkspacePath).toBeNull()
    expect(result.state.scratchWorkspaces.map((item) => item.path)).toEqual([SCRATCH_B.path])
  })

  it('does not clear the active workspace when removing another scratch entry', async () => {
    const { api } = makeApi()
    const result = await removeWorkspace(
      api as unknown as Parameters<typeof removeWorkspace>[0],
      SCRATCH_B.path
    )
    expect(result.activeCleared).toBe(false)
    expect(result.state.activeWorkspacePath).toBe(SCRATCH_A.path)
  })
})

describe('resolveNewSessionDirectory (T045)', () => {
  const NEW_SCRATCH: ScratchWorkspaceRef = {
    path: 'C:/Users/secret/scratch/2026-12-03/ccc',
    scratchId: '3f0c1e4a-0000-4000-8000-000000000003',
    createdAt: '2026-12-03T04:00:00.000Z',
    lastOpenedAt: '2026-12-03T04:00:00.000Z'
  }
  const NEW_STATE: WorkspaceStateView = {
    ...STATE,
    scratchWorkspaces: [NEW_SCRATCH, ...STATE.scratchWorkspaces],
    activeWorkspacePath: NEW_SCRATCH.path
  }

  function deps(createScratch: () => Promise<CreateScratchWorkspaceResult | RError>) {
    const { api } = makeApi()
    const spy = vi.fn(createScratch)
    ;(api.workspaces as { createScratch: unknown }).createScratch = spy
    return { api: api as unknown as Parameters<typeof resolveNewSessionDirectory>[0], spy }
  }

  it('reuses a real active workspace without creating a scratch', async () => {
    const { api, spy } = deps(async () => ({ state: NEW_STATE, workspace: NEW_SCRATCH }))
    const result = await resolveNewSessionDirectory(api, {
      activeWorkspacePath: 'D:/ws/alpha',
      realWorkspacePaths: ['D:/ws/alpha']
    })
    expect(spy).not.toHaveBeenCalled()
    expect(result.directory).toBe('D:/ws/alpha')
    expect(result.state).toBeNull()
  })

  it('creates a brand-new scratch directory when the active workspace is a scratch (one session per dir)', async () => {
    const { api, spy } = deps(async () => ({ state: NEW_STATE, workspace: NEW_SCRATCH }))
    const result = await resolveNewSessionDirectory(api, {
      activeWorkspacePath: SCRATCH_A.path,
      realWorkspacePaths: []
    })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(result.directory).toBe(NEW_SCRATCH.path)
    expect(result.directory).not.toBe(SCRATCH_A.path)
    expect(result.state).toEqual(NEW_STATE)
  })

  it('creates a scratch directory when no workspace is selected yet', async () => {
    const { api, spy } = deps(async () => ({ state: NEW_STATE, workspace: NEW_SCRATCH }))
    const result = await resolveNewSessionDirectory(api, {
      activeWorkspacePath: null,
      realWorkspacePaths: []
    })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(result.directory).toBe(NEW_SCRATCH.path)
  })

  it('propagates scratch creation failures before any session is created', async () => {
    const failure: RError = {
      code: 'WORKSPACE_SCRATCH_FAILED',
      message: '无法创建临时工作空间'
    }
    const { api } = deps(async () => failure)
    await expect(
      resolveNewSessionDirectory(api, {
        activeWorkspacePath: SCRATCH_A.path,
        realWorkspacePaths: []
      })
    ).rejects.toEqual(failure)
  })
})
