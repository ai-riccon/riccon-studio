import type {
  ChatConnectionState,
  ChatEventBatch,
  ChatSnapshotView,
  SessionView
} from '@riccon/shared'
import {
  applyChatEvents,
  createInitialChatState,
  hydrateSnapshot,
  type ChatState
} from './apply'

/**
 * 002 renderer 收敛 store（T014）：
 * - 单一状态源（无框架依赖；React 组件经 useSyncExternalStore 订阅，见 useChatStore）
 * - seq 单调：断档 → onRefresh('seq-gap')（装配层调用 chat:refresh）
 * - execution.* 终态 → onRefresh('execution-terminal')；connection.reconnected → onRefresh('reconnected')
 * - hydrate(snapshot) 收敛窗口/权限/连接并清除 refreshRequested
 */

export type RefreshReason = 'seq-gap' | 'execution-terminal' | 'reconnected'

export interface ChatStoreOptions {
  onRefresh?: (reason: RefreshReason) => void
  initialState?: ChatState
}

export interface ChatStore {
  getState(): ChatState
  subscribe(listener: (state: ChatState) => void): () => void
  applyBatch(batch: ChatEventBatch): void
  applyConnection(connection: ChatConnectionState): void
  hydrate(snapshot: ChatSnapshotView): void
  /** 会话列表快照替换（T016+：创建/删除后重载列表）。 */
  mergeSessions(workspacePath: string, sessions: SessionView[]): void
  reset(): void
}

function isTerminalOutcome(batch: ChatEventBatch): boolean {
  return batch.events.some(
    (event) =>
      event.type === 'session' && event.kind === 'execution' && event.outcome !== undefined
  )
}

export function createChatStore(options: ChatStoreOptions = {}): ChatStore {
  let state: ChatState = options.initialState ?? createInitialChatState()
  const listeners = new Set<(state: ChatState) => void>()

  function setState(next: ChatState): void {
    state = next
    for (const listener of [...listeners]) {
      listener(state)
    }
  }

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    applyBatch: (batch) => {
      const previous = state
      const gap = previous.lastSeq !== null && batch.seq !== previous.lastSeq + 1
      const terminal = isTerminalOutcome(batch)

      let next = applyChatEvents(previous, batch.events)
      next = {
        ...next,
        lastSeq: batch.seq,
        ...(gap || terminal ? { refreshRequested: true } : {})
      }
      setState(next)

      if (gap) {
        options.onRefresh?.('seq-gap')
      } else if (terminal) {
        options.onRefresh?.('execution-terminal')
      }
    },

    applyConnection: (connection) => {
      const next: ChatState = {
        ...state,
        connection,
        ...(connection.reconnected === true ? { refreshRequested: true } : {})
      }
      setState(next)
      if (connection.reconnected === true) {
        options.onRefresh?.('reconnected')
      }
    },

    hydrate: (snapshot) => {
      setState(hydrateSnapshot(state, snapshot))
    },

    mergeSessions: (workspacePath, sessions) => {
      setState({
        ...state,
        sessionsByWorkspace: { ...state.sessionsByWorkspace, [workspacePath]: sessions }
      })
    },

    reset: () => {
      setState(createInitialChatState())
    }
  }
}
