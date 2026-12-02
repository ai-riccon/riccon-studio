import {
  isRError,
  type AgentView,
  type ModelView,
  type ProviderView,
  type RError
} from '@riccon/shared'

/**
 * 003 renderer 模型目录缓存（plan §renderer/models/modelsStore.ts，T014）：
 * - providers/models/agents 三列表一次加载（并发），供设置页与 Composer 复用
 * - models:invalidate 轻量事件 → 标记 stale 并重拉（目录变更由 main 聚合）
 * - 加载/错误态：失败保留上次成功数据，error 暴露 RError（IPC 层已归一化）
 * - 无框架依赖；组件经 useSyncExternalStore 订阅（后续 US 批次接入）
 */

export type ModelsStoreStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface ModelsStoreState {
  status: ModelsStoreStatus
  providers: ProviderView[]
  models: ModelView[]
  agents: AgentView[]
  error: RError | null
  /** 上次成功加载时间（now 注入便于测试）；null = 从未成功。 */
  lastLoadedAt: number | null
  /** 目录已失效、等待重拉。 */
  stale: boolean
}

export interface ModelsStoreLoaders {
  loadProviders(): Promise<ProviderView[] | RError>
  loadModels(): Promise<ModelView[] | RError>
  loadAgents(): Promise<AgentView[] | RError>
}

export interface ModelsStoreOptions extends ModelsStoreLoaders {
  now?: () => number
  /** 订阅 models:invalidate（bridge.onModelsInvalidate）；返回取消函数。 */
  subscribeInvalidate?: (listener: () => void) => () => void
}

export interface ModelsStore {
  getState(): ModelsStoreState
  subscribe(listener: (state: ModelsStoreState) => void): () => void
  /** 强制重载（并发调用共享同一 in-flight）。 */
  load(): Promise<void>
  /** 首次使用加载；ready 且非 stale 时不重拉。 */
  ensureLoaded(): Promise<void>
  /** 目录失效：标记 stale；已加载过则自动重拉（in-flight 时排队一次）。 */
  invalidate(): void
  dispose(): void
}

function initialState(): ModelsStoreState {
  return {
    status: 'idle',
    providers: [],
    models: [],
    agents: [],
    error: null,
    lastLoadedAt: null,
    stale: false
  }
}

function internalError(message: string, error: unknown): RError {
  return {
    code: 'INTERNAL',
    message,
    detail: error instanceof Error ? error.message : String(error)
  }
}

export function createModelsStore(options: ModelsStoreOptions): ModelsStore {
  const now = options.now ?? Date.now
  let state = initialState()
  const listeners = new Set<(state: ModelsStoreState) => void>()
  let inFlight: Promise<void> | null = null
  let reloadQueued = false

  function setState(next: ModelsStoreState): void {
    state = next
    for (const listener of [...listeners]) {
      listener(state)
    }
  }

  async function safeLoad<T>(
    loader: () => Promise<T | RError>,
    message: string
  ): Promise<T | RError> {
    try {
      return await loader()
    } catch (error) {
      return isRError(error) ? error : internalError(message, error)
    }
  }

  async function runLoad(): Promise<void> {
    setState({ ...state, status: 'loading', error: null })
    const [providers, models, agents] = await Promise.all([
      safeLoad(() => options.loadProviders(), '加载 Provider 列表失败'),
      safeLoad(() => options.loadModels(), '加载模型列表失败'),
      safeLoad(() => options.loadAgents(), '加载 Agent 列表失败')
    ])
    const failed = [providers, models, agents].find((value) => isRError(value))
    if (failed !== undefined && isRError(failed)) {
      // 保留上次成功数据；错误态供 UI 重试
      setState({ ...state, status: 'error', error: failed })
      return
    }
    setState({
      status: 'ready',
      providers: providers as ProviderView[],
      models: models as ModelView[],
      agents: agents as AgentView[],
      error: null,
      lastLoadedAt: now(),
      stale: false
    })
  }

  function load(): Promise<void> {
    if (inFlight !== null) {
      return inFlight
    }
    inFlight = runLoad().finally(() => {
      inFlight = null
      if (reloadQueued) {
        reloadQueued = false
        void load()
      }
    })
    return inFlight
  }

  function invalidate(): void {
    setState({ ...state, stale: true })
    if (inFlight !== null) {
      reloadQueued = true
      return
    }
    if (state.lastLoadedAt === null) {
      return
    }
    void load()
  }

  const unsubscribeInvalidate =
    options.subscribeInvalidate !== undefined
      ? options.subscribeInvalidate(() => invalidate())
      : null

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    load,

    ensureLoaded: async () => {
      if (state.status === 'ready' && !state.stale) {
        return
      }
      await load()
    },

    invalidate,

    dispose: () => {
      unsubscribeInvalidate?.()
    }
  }
}
