import { describe, expect, it, vi } from 'vitest'
import type {
  RError,
  ScratchWorkspaceRef,
  SessionPageView,
  SessionView
} from '@riccon/shared'
import { MAX_SCRATCH_WORKSPACES } from '@riccon/shared'
import {
  createInitialScratchSessionsState,
  createScratchSessionsController,
  loadScratchSessions,
  type ScratchSessionsListApi
} from '../useScratchSessions'

/**
 * 005 T010 临时会话聚合（FR-040(b)、data-model §2.1、research R3/R11）：
 * ≤20 并行、每目录取最新、updatedAt desc + 路径稳定排序、单条失败跳过/汇总、
 * 加载/错误/重置与过期响应丢弃。控制器与 React 解耦（node 环境测试；hook 仅为订阅壳）。
 */

function scratch(path: string, index = 0): ScratchWorkspaceRef {
  return {
    path,
    scratchId: `3f0c1e4a-0000-4000-8000-${String(index).padStart(12, '0')}`,
    createdAt: '2026-12-02T00:00:00.000Z',
    lastOpenedAt: '2026-12-02T00:00:00.000Z'
  }
}

function session(directory: string, id: string, updatedAt: number): SessionView {
  return {
    id,
    projectID: 'prj',
    directory,
    title: id,
    archived: false,
    createdAt: 1,
    updatedAt,
    status: 'idle'
  }
}

function page(items: SessionView[]): SessionPageView {
  return { items, cursor: null }
}

function error(code: RError['code']): RError {
  return { code, message: `error:${code}` }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('loadScratchSessions', () => {
  it('returns a ready empty state without calls when there are no scratch workspaces', async () => {
    const listSessions = vi.fn(async () => page([]))
    const state = await loadScratchSessions({ workspaces: [], listSessions })
    expect(state).toEqual({ ...createInitialScratchSessionsState(), status: 'ready' })
    expect(listSessions).not.toHaveBeenCalled()
  })

  it('passes archived=true to listSessions for the archived view (T027)', async () => {
    const listSessions = vi.fn(
      async (_input: { directory: string; archived?: boolean }) => page([])
    )
    await loadScratchSessions({
      workspaces: [scratch('D:/scratch/a', 1)],
      listSessions,
      archived: true
    })
    expect(listSessions).toHaveBeenCalledWith({ directory: 'D:/scratch/a', archived: true })
  })

  it('caps the fan-out at MAX_SCRATCH_WORKSPACES (20)', async () => {    const workspaces = Array.from({ length: MAX_SCRATCH_WORKSPACES + 5 }, (_, index) =>
      scratch(`D:/scratch/w${String(index).padStart(2, '0')}`, index)
    )
    const listSessions = vi.fn(async (_input: { directory: string }) => page([]))
    await loadScratchSessions({ workspaces, listSessions })

    expect(listSessions).toHaveBeenCalledTimes(MAX_SCRATCH_WORKSPACES)
    const calledPaths = listSessions.mock.calls.map(
      ([input]) => (input as { directory: string }).directory
    )
    expect(calledPaths).not.toContain(workspaces[MAX_SCRATCH_WORKSPACES]?.path)
    expect(new Set(calledPaths).size).toBe(MAX_SCRATCH_WORKSPACES)
  })

  it('starts all directory requests in parallel before any resolves', async () => {
    const workspaces = [scratch('D:/scratch/a', 1), scratch('D:/scratch/b', 2)]
    const pending = new Map<string, ReturnType<typeof deferred<SessionPageView | RError>>>()
    const listSessions = vi.fn((input: { directory: string }) => {
      const item = deferred<SessionPageView | RError>()
      pending.set(input.directory, item)
      return item.promise
    })

    const loading = loadScratchSessions({ workspaces, listSessions })
    // Promise.all 映射阶段已发起全部调用（并行，而非串行等待）
    expect(listSessions).toHaveBeenCalledTimes(2)
    expect(pending.size).toBe(2)

    pending.get('D:/scratch/a')?.resolve(page([session('D:/scratch/a', 'a1', 1)]))
    pending.get('D:/scratch/b')?.resolve(page([session('D:/scratch/b', 'b1', 2)]))
    const state = await loading
    expect(state.status).toBe('ready')
    expect(state.sessions.map((item) => item.id)).toEqual(['b1', 'a1'])
  })

  it('picks the latest session per directory and sorts updatedAt desc with path tiebreak', async () => {
    const workspaces = [
      scratch('D:/scratch/a', 1),
      scratch('D:/scratch/b', 2),
      scratch('D:/scratch/c', 3)
    ]
    const listSessions = vi.fn(async (input: { directory: string }) => {
      switch (input.directory) {
        case 'D:/scratch/a':
          return page([session(input.directory, 'a-old', 10), session(input.directory, 'a-new', 20)])
        case 'D:/scratch/b':
          return page([session(input.directory, 'b-new', 20)])
        default:
          return page([session(input.directory, 'c-new', 15)])
      }
    })

    const state = await loadScratchSessions({ workspaces, listSessions })
    // 每目录取最新；updatedAt 同值（a-new=20、b-new=20）按路径稳定排序 → a 先于 b
    expect(state.sessions.map((item) => item.id)).toEqual(['a-new', 'b-new', 'c-new'])
    expect(state.sessions.map((item) => item.directory)).toEqual([
      'D:/scratch/a',
      'D:/scratch/b',
      'D:/scratch/c'
    ])
    expect(state.failedCount).toBe(0)
    expect(state.error).toBeNull()
  })

  it('skips single failures, aggregates them and keeps successful sessions', async () => {
    const workspaces = [
      scratch('D:/scratch/a', 1),
      scratch('D:/scratch/b', 2),
      scratch('D:/scratch/c', 3)
    ]
    const listSessions = vi.fn(async (input: { directory: string }) => {
      if (input.directory === 'D:/scratch/a') {
        return page([session(input.directory, 'a1', 5)])
      }
      if (input.directory === 'D:/scratch/b') {
        return error('CHAT_ENGINE_UNAVAILABLE')
      }
      throw new Error('boom')
    })

    const state = await loadScratchSessions({ workspaces, listSessions })
    expect(state.status).toBe('ready')
    expect(state.sessions.map((item) => item.id)).toEqual(['a1'])
    expect(state.failedCount).toBe(2)
    // 首个失败按输入顺序汇总（b 的 RError 原样保留）
    expect(state.error?.code).toBe('CHAT_ENGINE_UNAVAILABLE')
  })

  it('reports status=error when every directory fails', async () => {
    const workspaces = [scratch('D:/scratch/a', 1), scratch('D:/scratch/b', 2)]
    const listSessions = vi.fn(async () => error('CHAT_ENGINE_UNAVAILABLE'))
    const state = await loadScratchSessions({ workspaces, listSessions })
    expect(state.status).toBe('error')
    expect(state.sessions).toEqual([])
    expect(state.failedCount).toBe(2)
    expect(state.error?.code).toBe('CHAT_ENGINE_UNAVAILABLE')
  })
})

describe('createScratchSessionsController', () => {
  it('stays idle and does not load while inactive', () => {
    const listSessions = vi.fn(async () => page([]))
    const controller = createScratchSessionsController({ listSessions })
    controller.setInput([scratch('D:/scratch/a', 1)], false)
    expect(controller.getState()).toEqual(createInitialScratchSessionsState())
    expect(listSessions).not.toHaveBeenCalled()
  })

  it('loads on activation and resets to idle when deactivated', async () => {
    const first = deferred<SessionPageView | RError>()
    const listSessions = vi.fn(async () => first.promise)
    const controller = createScratchSessionsController({ listSessions })
    controller.setInput([scratch('D:/scratch/a', 1)], true)
    expect(controller.getState().status).toBe('loading')

    first.resolve(page([session('D:/scratch/a', 'a1', 3)]))
    await flush()
    expect(controller.getState().status).toBe('ready')
    expect(controller.getState().sessions.map((item) => item.id)).toEqual(['a1'])

    controller.setInput([scratch('D:/scratch/a', 1)], false)
    expect(controller.getState()).toEqual(createInitialScratchSessionsState())
  })

  it('discards stale responses when the input changes', async () => {
    const pending = new Map<string, ReturnType<typeof deferred<SessionPageView | RError>>>()
    const listSessions = vi.fn((input: { directory: string }) => {
      const item = deferred<SessionPageView | RError>()
      pending.set(input.directory, item)
      return item.promise
    })
    const controller = createScratchSessionsController({ listSessions })

    controller.setInput([scratch('D:/scratch/a', 1)], true)
    controller.setInput([scratch('D:/scratch/b', 2)], true)
    expect(controller.getState().status).toBe('loading')

    // 先返回旧目录 → 丢弃；再返回新目录 → 生效
    pending.get('D:/scratch/a')?.resolve(page([session('D:/scratch/a', 'a1', 9)]))
    await flush()
    expect(controller.getState().status).toBe('loading')
    pending.get('D:/scratch/b')?.resolve(page([session('D:/scratch/b', 'b1', 1)]))
    await flush()
    expect(controller.getState().status).toBe('ready')
    expect(controller.getState().sessions.map((item) => item.id)).toEqual(['b1'])
  })

  it('deduplicates identical inputs without refetching', async () => {
    const listSessions = vi.fn(async (input: { directory: string }) =>
      page([session(input.directory, 'a1', 1)])
    )
    const controller = createScratchSessionsController({ listSessions })
    const workspaces = [scratch('D:/scratch/a', 1)]
    controller.setInput(workspaces, true)
    await flush()
    expect(listSessions).toHaveBeenCalledTimes(1)
    controller.setInput(workspaces, true)
    await flush()
    expect(listSessions).toHaveBeenCalledTimes(1)
    expect(controller.getState().status).toBe('ready')
  })
})

describe('useScratchSessions contract (types)', () => {
  it('exposes the load API shape used by the hook', () => {
    const api: ScratchSessionsListApi = {
      listSessions: async () => page([])
    }
    expect(typeof api.listSessions).toBe('function')
  })
})
