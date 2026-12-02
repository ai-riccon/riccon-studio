import type {
  ChatConnectionState,
  ChatEventBatch,
  ChatSnapshotView,
  PermissionRequestView,
  SessionView
} from '@riccon/shared'
import {
  applyChatEvents,
  createInitialChatState,
  hydrateSnapshot,
  recomputePermissionCounts,
  type ChatState
} from './apply'

/**
 * 002 renderer 收敛 store（T014）：
 * - 单一状态源（无框架依赖；React 组件经 useSyncExternalStore 订阅，见 useChatStore）
 * - seq 单调：断档 → onRefresh('seq-gap')（装配层调用 chat:refresh）
 * - execution.* 终态 → onRefresh('execution-terminal')
 * - 连接恢复双路径：reconnected=true → 'reconnected'；非 connected → connected 迁移
 *   （引擎重启路径）→ 'connection-restored'
 * - hydrate(snapshot) 收敛窗口/权限/连接并清除 refreshRequested
 */

export type RefreshReason =
  | 'seq-gap'
  | 'execution-terminal'
  | 'reconnected'
  | 'connection-restored'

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
  /** 工作空间待处理权限快照（T031：启动/重连/切空间拉取；跨会话角标与卡片来源）。 */
  hydrateWorkspacePermissions(directory: string, requests: PermissionRequestView[]): void
  /** 003：settings.models.defaultModel 的 renderer 镜像（启动/设置变更时同步）。 */
  setDefaultModel(model: { providerID: string; id: string } | null): void
  /** 003：models:invalidate 信号（目录变更，modelsStore/选择器据此刷新）。 */
  markModelsInvalidated(): void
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
      const previousStatus = state.connection.status
      const restored = previousStatus !== 'connected' && connection.status === 'connected'
      const needsRefresh = connection.reconnected === true || restored
      const next: ChatState = {
        ...state,
        connection,
        ...(needsRefresh ? { refreshRequested: true } : {})
      }
      setState(next)
      if (connection.reconnected === true) {
        options.onRefresh?.('reconnected')
      } else if (restored) {
        // 引擎 restart/failed → ready（新事件流）路径：连接迁移本身触发快照刷新
        options.onRefresh?.('connection-restored')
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

    hydrateWorkspacePermissions: (directory, requests) => {
      const preserved = state.pendingPermissions.filter((entry) => entry.directory !== directory)
      const pendingPermissions = [
        ...preserved,
        ...requests.map((request) => ({ request, directory }))
      ]
      const counts = recomputePermissionCounts(pendingPermissions)
      setState({
        ...state,
        pendingPermissions,
        permissionCountBySession: counts.bySession,
        permissionCountByWorkspace: counts.byWorkspace
      })
    },

    setDefaultModel: (model) => {
      setState({ ...state, defaultModel: model })
    },

    markModelsInvalidated: () => {
      setState({ ...state, modelsInvalidatedAt: state.modelsInvalidatedAt + 1 })
    },

    reset: () => {
      setState(createInitialChatState())
    }
  }
}
