import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import {
  MAX_SCRATCH_WORKSPACES,
  isRError,
  type RError,
  type ScratchWorkspaceRef,
  type SessionPageView,
  type SessionView
} from '@riccon/shared'

/**
 * 005 T010 临时会话聚合（FR-040(b)、data-model §2.1、research R3/R11）：
 * - 仅在 scratch 模式（active）下聚合；≤MAX_SCRATCH_WORKSPACES（20）目录并行 `chat.listSessions`
 * - 每个 scratch 目录仅取最新一条会话（updatedAt 最大；同值保留列表首条）
 * - 汇总按 updatedAt desc、同值按目录路径稳定排序
 * - 单条失败跳过并汇总（failedCount + 首个 RError）；全部失败 → status='error'
 * - 输入变化（目录集合/active）丢弃过期响应（generation）
 * 控制器与 React 解耦（createScratchSessionsController），供 node 环境单测；useScratchSessions 仅为订阅壳。
 */

export interface ScratchSessionsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  sessions: SessionView[]
  failedCount: number
  error: RError | null
}

export function createInitialScratchSessionsState(): ScratchSessionsState {
  return { status: 'idle', sessions: [], failedCount: 0, error: null }
}

export interface ScratchSessionsListApi {
  listSessions(input: {
    directory: string
    archived?: boolean
  }): Promise<SessionPageView | RError>
}

export interface LoadScratchSessionsInput {
  workspaces: readonly ScratchWorkspaceRef[]
  listSessions: ScratchSessionsListApi['listSessions']
  /** 005 T027：已归档视图（每目录仅取最新；归档语义由引擎过滤）。 */
  archived?: boolean
}

function normalizeFailure(error: unknown): RError {
  if (isRError(error)) {
    return error
  }
  return {
    code: 'INTERNAL',
    message: '加载临时会话失败',
    detail: error instanceof Error ? error.message : String(error)
  }
}

interface DirectoryResult {
  session: SessionView | null
  error: RError | null
}

/** 纯聚合（无 React）：≤20 并行、每目录取最新、updatedAt desc + 路径稳定排序。 */
export async function loadScratchSessions(
  input: LoadScratchSessionsInput
): Promise<ScratchSessionsState> {
  const workspaces = input.workspaces.slice(0, MAX_SCRATCH_WORKSPACES)
  if (workspaces.length === 0) {
    return { ...createInitialScratchSessionsState(), status: 'ready' }
  }

  const results = await Promise.all(
    workspaces.map(async (workspace): Promise<DirectoryResult> => {
      try {
        const page = await input.listSessions({
          directory: workspace.path,
          ...(input.archived === true ? { archived: true } : {})
        })
        if (isRError(page)) {
          return { session: null, error: page }
        }
        // 每目录仅取最新一条（data-model §2.1；多会话取最新）
        let latest: SessionView | null = null
        for (const item of page.items) {
          if (latest === null || item.updatedAt > latest.updatedAt) {
            latest = item
          }
        }
        return { session: latest, error: null }
      } catch (error) {
        return { session: null, error: normalizeFailure(error) }
      }
    })
  )

  const sessions: SessionView[] = []
  let failedCount = 0
  let firstError: RError | null = null
  for (const result of results) {
    if (result.error !== null) {
      failedCount += 1
      firstError ??= result.error
      continue
    }
    if (result.session !== null) {
      sessions.push(result.session)
    }
  }

  sessions.sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) {
      return b.updatedAt - a.updatedAt
    }
    // 同值按目录路径稳定排序（确定性）
    return a.directory < b.directory ? -1 : a.directory > b.directory ? 1 : 0
  })

  const status = failedCount > 0 && failedCount === workspaces.length ? 'error' : 'ready'
  return { status, sessions, failedCount, error: firstError }
}

export interface ScratchSessionsControllerOptions {
  listSessions: ScratchSessionsListApi['listSessions']
  /** 005 T027：已归档视图。 */
  archived?: boolean
}

export interface ScratchSessionsController {
  getState(): ScratchSessionsState
  subscribe(listener: () => void): () => void
  /** 设置输入（目录集合 + active）；active=false 时重置为 idle。 */
  setInput(workspaces: readonly ScratchWorkspaceRef[], active: boolean): void
}

export function createScratchSessionsController(
  options: ScratchSessionsControllerOptions
): ScratchSessionsController {
  let state = createInitialScratchSessionsState()
  const listeners = new Set<() => void>()
  let generation = 0
  let active = false
  let workspaces: readonly ScratchWorkspaceRef[] = []
  let lastKey: string | null = null

  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }
  const setState = (next: ScratchSessionsState): void => {
    state = next
    notify()
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    setInput(nextWorkspaces, nextActive) {
      const nextKey = nextWorkspaces
        .slice(0, MAX_SCRATCH_WORKSPACES)
        .map((workspace) => workspace.path)
        .join('|')
      const keyChanged = nextKey !== lastKey
      const activeChanged = nextActive !== active
      lastKey = nextKey
      workspaces = nextWorkspaces
      active = nextActive

      if (!nextActive) {
        if (state.status !== 'idle') {
          generation += 1
          setState(createInitialScratchSessionsState())
        }
        return
      }
      if (!keyChanged && !activeChanged) {
        return
      }
      generation += 1
      const runGeneration = generation
      const snapshot = workspaces
      setState({ ...state, status: 'loading', error: null })
      void (async () => {
        const result = await loadScratchSessions({
          workspaces: snapshot,
          listSessions: options.listSessions,
          ...(options.archived === true ? { archived: true } : {})
        })
        if (runGeneration !== generation) {
          return
        }
        setState(result)
      })()
    }
  }
}

function defaultListSessions(
  input: { directory: string }
): Promise<SessionPageView | RError> {
  // globalThis（= renderer window）访问 preload 桥；避免在 node 测试类型环境下依赖 DOM lib
  const bridge = (
    globalThis as unknown as {
      riccon?: { chat?: { listSessions?: ScratchSessionsListApi['listSessions'] } }
    }
  ).riccon
  if (bridge?.chat?.listSessions === undefined) {
    return Promise.resolve({
      code: 'CHAT_ENGINE_UNAVAILABLE',
      message: '聊天引擎不可用'
    } satisfies RError)
  }
  return bridge.chat.listSessions(input)
}

export interface UseScratchSessionsOptions {
  workspaces: readonly ScratchWorkspaceRef[]
  /** 仅在未选真实目录（含查看临时会话）时为 true。 */
  active: boolean
  /** 005 T027：已归档视图（列表仅包含 archived）。 */
  archived?: boolean
  /** 测试注入；缺省走 preload 桥。 */
  listSessions?: ScratchSessionsListApi['listSessions']
}

export function useScratchSessions(options: UseScratchSessionsOptions): ScratchSessionsState {
  const controller = useMemo(
    () =>
      createScratchSessionsController({
        listSessions: options.listSessions ?? defaultListSessions,
        ...(options.archived === true ? { archived: true } : {})
      }),
    [options.listSessions, options.archived]
  )
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  const pathsKey = options.workspaces
    .slice(0, MAX_SCRATCH_WORKSPACES)
    .map((workspace) => workspace.path)
    .join('|')
  const workspacesRef = useRef<readonly ScratchWorkspaceRef[]>(options.workspaces)
  workspacesRef.current = options.workspaces

  useEffect(() => {
    controller.setInput(workspacesRef.current, options.active)
  }, [controller, pathsKey, options.active])

  return state
}
