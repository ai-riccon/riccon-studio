import { useEffect, useMemo, useSyncExternalStore } from 'react'
import {
  MESSAGE_PAGE_SIZE,
  isRError,
  type MessagePageView,
  type MessageView,
  type RError
} from '@riccon/shared'

/**
 * US2 消息窗口（T021）：分页加载与锚点保持。
 * - 首屏最新一页（desc）→ 反转升序展示（data-model §SessionMessagesWindow.items）
 * - 向上加载更早一页：cursor 来自上一页响应（引擎 cursor 已编码 desc/next 方向）
 * - 去重（按 id）并保持升序；refreshLatest 合并最新一页（生成收敛/用户消息回显）
 * 控制器为纯逻辑（单测）；useMessageWindow 提供 React 绑定（useSyncExternalStore）。
 */

export interface MessagePageLoader {
  (input: { sessionID: string; cursor?: string; limit?: number }): Promise<MessagePageView | RError>
}

export interface MessageWindowState {
  sessionID: string | null
  items: MessageView[]
  oldestCursor: string | null
  hasMore: boolean
  loading: boolean
  loadingOlder: boolean
  error: RError | null
}

export interface MessageWindowController {
  getState(): MessageWindowState
  subscribe(listener: (state: MessageWindowState) => void): () => void
  reset(sessionID: string | null): void
  loadInitial(): Promise<void>
  loadOlder(): Promise<void>
  refreshLatest(): Promise<void>
}

function emptyState(sessionID: string | null): MessageWindowState {
  return {
    sessionID,
    items: [],
    oldestCursor: null,
    hasMore: false,
    loading: false,
    loadingOlder: false,
    error: null
  }
}

function sortAscending(items: readonly MessageView[]): MessageView[] {
  return [...items].sort((a, b) => a.createdAt - b.createdAt)
}

/** 去重（后出现者覆盖前出现者内容，但保持升序）。 */
export function mergeMessages(
  base: readonly MessageView[],
  added: readonly MessageView[]
): MessageView[] {
  const map = new Map<string, MessageView>()
  for (const message of base) {
    map.set(message.id, message)
  }
  for (const message of added) {
    const existing = map.get(message.id)
    map.set(message.id, existing === undefined ? message : { ...existing, ...message })
  }
  return sortAscending([...map.values()])
}

/** 流式覆盖消息仅在没有同 id 历史消息时追加（快照优先）。 */
export function mergeWithOverlays(
  history: readonly MessageView[],
  overlays: readonly MessageView[]
): MessageView[] {
  const ids = new Set(history.map((message) => message.id))
  const extra = overlays.filter((message) => !ids.has(message.id))
  return extra.length === 0 ? [...history] : [...history, ...extra]
}

export function createMessageWindowController(options: {
  loadPage: MessagePageLoader
  pageSize?: number
}): MessageWindowController {
  const pageSize = options.pageSize ?? MESSAGE_PAGE_SIZE
  let state = emptyState(null)
  let generation = 0
  const listeners = new Set<(state: MessageWindowState) => void>()

  function setState(patch: Partial<MessageWindowState>): void {
    state = { ...state, ...patch }
    for (const listener of [...listeners]) {
      listener(state)
    }
  }

  async function fetchPage(
    sessionID: string,
    cursor?: string
  ): Promise<MessagePageView> {
    const result = await options.loadPage({
      sessionID,
      limit: pageSize,
      ...(cursor !== undefined ? { cursor } : {})
    })
    if (isRError(result)) {
      throw result
    }
    return result
  }

  function toError(caught: unknown): RError {
    return isRError(caught)
      ? caught
      : { code: 'INTERNAL', message: '加载消息失败', detail: String(caught) }
  }

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    reset: (sessionID) => {
      generation += 1
      state = emptyState(sessionID)
      for (const listener of [...listeners]) {
        listener(state)
      }
    },

    loadInitial: async () => {
      const sessionID = state.sessionID
      if (sessionID === null) {
        return
      }
      const token = generation
      setState({ loading: true, error: null })
      try {
        const page = await fetchPage(sessionID)
        if (token !== generation) {
          return
        }
        setState({
          items: sortAscending(page.items),
          oldestCursor: page.cursor,
          hasMore: page.hasMore,
          loading: false
        })
      } catch (caught) {
        if (token === generation) {
          setState({ loading: false, error: toError(caught) })
        }
      }
    },

    loadOlder: async () => {
      const { sessionID, oldestCursor, hasMore, loading, loadingOlder } = state
      if (sessionID === null || oldestCursor === null || !hasMore || loading || loadingOlder) {
        return
      }
      const token = generation
      setState({ loadingOlder: true, error: null })
      try {
        const page = await fetchPage(sessionID, oldestCursor)
        if (token !== generation) {
          return
        }
        setState({
          items: mergeMessages(page.items, state.items),
          oldestCursor: page.cursor,
          hasMore: page.hasMore,
          loadingOlder: false
        })
      } catch (caught) {
        if (token === generation) {
          setState({ loadingOlder: false, error: toError(caught) })
        }
      }
    },

    refreshLatest: async () => {
      const sessionID = state.sessionID
      if (sessionID === null) {
        return
      }
      const token = generation
      try {
        const page = await fetchPage(sessionID)
        if (token !== generation) {
          return
        }
        // 最新一页覆盖同 id 旧内容（工具终态/文本收敛优先）
        const merged = mergeMessages(state.items, page.items)
        setState({
          items: merged,
          ...(state.items.length === 0
            ? { oldestCursor: page.cursor, hasMore: page.hasMore }
            : {}),
          error: null
        })
      } catch (caught) {
        if (token === generation) {
          setState({ error: toError(caught) })
        }
      }
    }
  }
}

export interface UseMessageWindowOptions {
  sessionID: string | null
  loadPage: MessagePageLoader
  pageSize?: number
  /** 外部刷新令牌（发送成功/生成终态快照后 +1 → 合并最新一页） */
  refreshToken?: number
}

export function useMessageWindow(
  options: UseMessageWindowOptions
): MessageWindowState & { loadOlder: () => void; reload: () => void } {
  const controller = useMemo(
    () =>
      createMessageWindowController({
        loadPage: options.loadPage,
        ...(options.pageSize !== undefined ? { pageSize: options.pageSize } : {})
      }),
    // 仅按依赖重建（loadPage 引用由调用方缓存）
    [options.loadPage, options.pageSize]
  )

  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState
  )

  useEffect(() => {
    controller.reset(options.sessionID)
    if (options.sessionID !== null) {
      void controller.loadInitial()
    }
  }, [controller, options.sessionID])

  useEffect(() => {
    if ((options.refreshToken ?? 0) > 0) {
      void controller.refreshLatest()
    }
  }, [controller, options.refreshToken])

  return {
    ...state,
    loadOlder: () => {
      void controller.loadOlder()
    },
    reload: () => {
      void controller.loadInitial()
    }
  }
}
