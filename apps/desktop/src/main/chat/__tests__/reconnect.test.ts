import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatConnectionState, EngineRuntimeState } from '@riccon/shared'
import {
  createChatEventBridge,
  type ChatEventBridge,
  type EventBridgeClient
} from '../event-bridge'

/**
 * T033 连接状态机与重连（data-model §ChatConnectionState）：
 * - SSE 断线（引擎仍 ready）→ 仅重建事件流（reconnecting 退避 → connected(reconnected=true)）
 * - 引擎 restart/failed → 停订阅；ready 后重新连接（新会话连接，不置 reconnected）
 * - failed 暴露可操作错误（CHAT_ENGINE_UNAVAILABLE / retry）
 */

interface StreamHandle {
  iterable: AsyncIterable<unknown>
  push(item: unknown): void
  end(): void
}

function createStream(): StreamHandle {
  const queue: unknown[] = []
  let resume: (() => void) | null = null
  let done = false
  const wake = (): void => {
    const fn = resume
    resume = null
    fn?.()
  }
  const iterable: AsyncIterable<unknown> = {
    [Symbol.asyncIterator]() {
      return {
        async next(): Promise<IteratorResult<unknown>> {
          for (;;) {
            if (queue.length > 0) {
              return { value: queue.shift(), done: false }
            }
            if (done) {
              return { value: undefined, done: true }
            }
            await new Promise<void>((resolve) => {
              resume = resolve
            })
          }
        },
        async return(): Promise<IteratorResult<unknown>> {
          done = true
          wake()
          return { value: undefined, done: true }
        }
      }
    }
  }
  return {
    iterable,
    push: (item) => {
      queue.push(item)
      wake()
    },
    end: () => {
      done = true
      wake()
    }
  }
}

const active: ChatEventBridge[] = []

interface Harness {
  bridge: ChatEventBridge
  states: ChatConnectionState[]
  streams: StreamHandle[]
  setEngineStatus(status: EngineRuntimeState['status']): void
  streamAt(index: number): StreamHandle
}

function createHarness(streamCount = 6): Harness {
  let engineStatus: EngineRuntimeState['status'] = 'ready'
  const streams = Array.from({ length: streamCount }, () => createStream())
  let subscribeCount = 0
  const states: ChatConnectionState[] = []

  const createClient = async (): Promise<EventBridgeClient> => {
    const handle = streams[subscribeCount] ?? createStream()
    const index = subscribeCount
    subscribeCount += 1
    return {
      event: {
        subscribe: (options: { signal?: AbortSignal }) => {
          options.signal?.addEventListener('abort', () => streams[index]?.end())
          return handle.iterable
        }
      }
    }
  }

  const bridge = createChatEventBridge({
    getConnection: async () => ({ baseUrl: 'http://127.0.0.1:4096', headers: {} }),
    createClient,
    getEngineState: () => ({ status: engineStatus, mode: 'bundled', restarts: 0 }),
    onConnection: (state) => states.push(state),
    onBatch: () => undefined,
    batchIntervalMs: 5,
    reconnectDelaysMs: [5, 10, 20, 40]
  })
  active.push(bridge)

  return {
    bridge,
    states,
    streams,
    setEngineStatus: (status) => {
      engineStatus = status
    },
    streamAt: (index) => streams[index] as StreamHandle
  }
}

function connectedEvent(): unknown {
  return { id: 'evt', created: 1, type: 'server.connected', data: {} }
}

afterEach(async () => {
  for (const bridge of active.splice(0)) {
    await bridge.stop()
  }
})

describe('event bridge reconnect — SSE drop while engine ready', () => {
  it('rebuilds only the event stream and flags reconnected on recovery', async () => {
    const harness = createHarness()
    harness.bridge.start()
    harness.streamAt(0).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.streamAt(0).end()
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('reconnecting'))
    expect(harness.states.at(-1)?.attempt).toBe(1)
    // 引擎仍 ready：不应出现 disconnected/failed
    expect(harness.states.some((state) => state.status === 'disconnected')).toBe(false)
    expect(harness.states.some((state) => state.status === 'failed')).toBe(false)

    harness.streamAt(1).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))
    expect(harness.states.at(-1)?.reconnected).toBe(true)
  })

  it('escalates reconnect attempts across repeated stream drops', async () => {
    const harness = createHarness()
    harness.bridge.start()
    harness.streamAt(0).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.streamAt(0).end()
    await vi.waitFor(() => expect(harness.states.at(-1)?.attempt).toBe(1))
    harness.streamAt(1).end()
    await vi.waitFor(() => expect(harness.states.at(-1)?.attempt).toBe(2))

    harness.streamAt(2).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))
    expect(harness.states.at(-1)?.reconnected).toBe(true)
  })
})

describe('event bridge reconnect — engine restart/failed semantics', () => {
  it('stops the subscription on engine restart and reconnects once ready (fresh connection)', async () => {
    const harness = createHarness()
    harness.bridge.start()
    harness.streamAt(0).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.setEngineStatus('starting')
    harness.bridge.handleEngineState({ status: 'starting', mode: 'bundled', restarts: 1 })
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('disconnected'))

    // 停订阅后不再自动重连
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(harness.states.at(-1)?.status).toBe('disconnected')

    harness.setEngineStatus('ready')
    harness.bridge.handleEngineState({ status: 'ready', mode: 'bundled', restarts: 1 })
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connecting'))
    harness.streamAt(1).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))
    // 引擎重启后的新连接不是「断线恢复」，UI 以 disconnected→connected 迁移触发刷新
    expect(harness.states.at(-1)?.reconnected).toBeUndefined()
  })

  it('reports an actionable failed state and stops retrying on engine failure', async () => {
    const harness = createHarness()
    harness.bridge.start()
    harness.streamAt(0).push(connectedEvent())
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.setEngineStatus('failed')
    harness.bridge.handleEngineState({ status: 'failed', mode: 'bundled', restarts: 2 })
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('failed'))
    expect(harness.states.at(-1)?.error?.code).toBe('CHAT_ENGINE_UNAVAILABLE')
    expect(harness.states.at(-1)?.error?.action).toBe('retry')

    const stateCount = harness.states.length
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(harness.states).toHaveLength(stateCount)
  })
})
