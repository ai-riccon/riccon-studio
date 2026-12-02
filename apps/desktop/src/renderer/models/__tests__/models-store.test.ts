import { describe, expect, it, vi } from 'vitest'
import type { AgentView, ModelView, ProviderView, RError } from '@riccon/shared'
import { createModelsStore } from '../modelsStore'

/**
 * 003 T014：renderer 模型目录缓存
 * - 三列表并发加载 / ensureLoaded 去重 / load 强制刷新
 * - RError / 异常 → error 态（保留上次数据，可重试）
 * - invalidate 触发重拉；subscribeInvalidate 接线与 dispose 取消
 */

function provider(id: string): ProviderView {
  return {
    id,
    name: id,
    activation: 'auto',
    status: 'no-auth',
    methods: [],
    credentials: []
  }
}

function model(id: string): ModelView {
  return {
    id,
    modelID: id,
    providerID: 'p',
    providerName: 'P',
    name: id,
    tools: true,
    inputModalities: ['text'],
    outputModalities: ['text'],
    contextLimit: 1000,
    outputLimit: 100,
    cost: [],
    status: 'active',
    enabled: true
  }
}

function agent(id: string): AgentView {
  return { id, name: id, mode: 'primary', hidden: false }
}

function makeStore(overrides: {
  providers?: ProviderView[]
  models?: ModelView[]
  agents?: AgentView[]
  now?: () => number
  subscribeInvalidate?: (listener: () => void) => () => void
}) {
  const loadProviders = vi.fn(
    async (): Promise<ProviderView[] | RError> => overrides.providers ?? [provider('p')]
  )
  const loadModels = vi.fn(
    async (): Promise<ModelView[] | RError> => overrides.models ?? [model('m1')]
  )
  const loadAgents = vi.fn(
    async (): Promise<AgentView[] | RError> => overrides.agents ?? [agent('build')]
  )
  const store = createModelsStore({
    loadProviders,
    loadModels,
    loadAgents,
    now: overrides.now,
    subscribeInvalidate: overrides.subscribeInvalidate
  })
  return { store, loadProviders, loadModels, loadAgents }
}

describe('modelsStore — load / error states', () => {
  it('loads providers/models/agents once and exposes ready state', async () => {
    const { store, loadProviders, loadModels, loadAgents } = makeStore({
      now: () => 1234
    })
    expect(store.getState().status).toBe('idle')

    await store.ensureLoaded()
    const state = store.getState()
    expect(state.status).toBe('ready')
    expect(state.providers.map((item) => item.id)).toEqual(['p'])
    expect(state.models.map((item) => item.id)).toEqual(['m1'])
    expect(state.agents.map((item) => item.id)).toEqual(['build'])
    expect(state.lastLoadedAt).toBe(1234)
    expect(state.error).toBeNull()
    expect(state.stale).toBe(false)

    await store.ensureLoaded()
    expect(loadProviders).toHaveBeenCalledTimes(1)
    expect(loadModels).toHaveBeenCalledTimes(1)
    expect(loadAgents).toHaveBeenCalledTimes(1)

    await store.load()
    expect(loadProviders).toHaveBeenCalledTimes(2)
  })

  it('enters error state on RError and keeps previous data for retry', async () => {
    const okProviders = [provider('p')]
    const { store, loadProviders } = makeStore({ providers: okProviders })
    await store.load()
    expect(store.getState().status).toBe('ready')

    const modelError: RError = {
      code: 'CHAT_ENGINE_UNAVAILABLE',
      message: '引擎不可用',
      action: 'retry'
    }
    loadProviders.mockResolvedValueOnce(modelError)
    await store.load()

    const failed = store.getState()
    expect(failed.status).toBe('error')
    expect(failed.error).toEqual(modelError)
    // 保留上次成功数据
    expect(failed.providers.map((item) => item.id)).toEqual(['p'])

    await store.ensureLoaded()
    expect(store.getState().status).toBe('ready')
  })

  it('converts thrown loader failures into an INTERNAL RError', async () => {
    const { store, loadAgents } = makeStore({})
    loadAgents.mockRejectedValueOnce(new Error('boom'))

    await store.load()
    const failed = store.getState()
    expect(failed.status).toBe('error')
    expect(failed.error?.code).toBe('INTERNAL')
    expect(failed.error?.detail).toBe('boom')
  })
})

describe('modelsStore — invalidate refresh', () => {
  it('marks stale and reloads after invalidate; refreshes data', async () => {
    const { store, loadModels } = makeStore({ now: () => 1 })
    await store.load()
    expect(store.getState().models.map((item) => item.id)).toEqual(['m1'])

    loadModels.mockResolvedValueOnce([model('m2')])
    store.invalidate()
    expect(store.getState().stale).toBe(true)
    await store.load()

    const refreshed = store.getState()
    expect(refreshed.stale).toBe(false)
    expect(refreshed.models.map((item) => item.id)).toEqual(['m2'])
    expect(loadModels).toHaveBeenCalledTimes(2)
  })

  it('does not auto-load on invalidate before the first successful load', () => {
    const { store, loadProviders } = makeStore({})
    store.invalidate()
    expect(store.getState().stale).toBe(true)
    expect(loadProviders).not.toHaveBeenCalled()
  })

  it('queues one reload when invalidated during an in-flight load', async () => {
    const gate: { release: ((value: ProviderView[]) => void) | null } = { release: null }
    const loadProviders = vi.fn(
      async () =>
        await new Promise<ProviderView[]>((resolve) => {
          gate.release = resolve
        })
    )
    const store = createModelsStore({
      loadProviders,
      loadModels: async () => [],
      loadAgents: async () => []
    })

    const first = store.load()
    store.invalidate()
    gate.release?.([provider('p1')])
    await first
    // 排队重载（异步启动）→ 放行第二次加载并等待 ready
    await vi.waitFor(() => expect(loadProviders).toHaveBeenCalledTimes(2))
    gate.release?.([provider('p2')])
    await vi.waitFor(() => expect(store.getState().status).toBe('ready'))
    expect(store.getState().providers.map((item) => item.id)).toEqual(['p2'])
  })
})

describe('modelsStore — invalidate subscription', () => {
  it('wires subscribeInvalidate and unsubscribes on dispose', async () => {
    const holder: { listener: (() => void) | null } = { listener: null }
    const unsubscribe = vi.fn()
    const { store, loadAgents } = makeStore({
      subscribeInvalidate: (next) => {
        holder.listener = next
        return unsubscribe
      }
    })
    await store.load()
    expect(loadAgents).toHaveBeenCalledTimes(1)

    holder.listener?.()
    await store.load()
    expect(loadAgents).toHaveBeenCalledTimes(2)

    store.dispose()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('notifies subscribers on state transitions', async () => {
    const { store } = makeStore({})
    const states: string[] = []
    const off = store.subscribe((state) => states.push(state.status))
    await store.load()
    off()
    await store.load()
    expect(states).toEqual(['loading', 'ready'])
  })
})
