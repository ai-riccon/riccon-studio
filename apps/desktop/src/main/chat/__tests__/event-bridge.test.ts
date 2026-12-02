import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ChatConnectionState,
  ChatEventBatch,
  EngineRuntimeState
} from '@riccon/shared'
import {
  ChatEventLog,
  createChatEventBridge,
  type ChatEventBridge,
  type ChatEventLogEntry,
  type EventBridgeClient
} from '../event-bridge'

/**
 * T011 事件桥（data-model.md §ChatEvent / §ChatConnectionState，research R2）：
 * SSE 订阅 → toChatEvent 映射 → 16ms/200 条批处理；连接状态机与 1/2/5/10s 退避；
 * 未知/非法载荷限频日志（已知未消费静默）；引擎 failed/停止时停订阅。
 */

const READY: EngineRuntimeState = { status: 'ready', mode: 'bundled', restarts: 0 }

interface StreamHandle {
  iterable: AsyncIterable<unknown>
  push(item: unknown): void
  end(): void
  fail(error: unknown): void
}

/** 可控异步流：push/end/fail 驱动；signal abort 时结束（模拟 SSE 断流）。 */
function createStream(): StreamHandle {
  const queue: unknown[] = []
  let resume: (() => void) | null = null
  let done = false
  let failure: unknown = null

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
            if (failure !== null) {
              const error = failure
              failure = null
              throw error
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
    },
    fail: (error) => {
      failure = error
      wake()
    }
  }
}

interface Harness {
  bridge: ChatEventBridge
  states: ChatConnectionState[]
  batches: ChatEventBatch[]
  logs: ChatEventLogEntry[]
  streams: StreamHandle[]
  invalidations: number
  streamAt(index: number): StreamHandle
}

function createHarness(options: {
  streams?: StreamHandle[]
  getConnection?: () => Promise<{ baseUrl: string; headers: Record<string, string> }>
  engineState?: () => EngineRuntimeState
  batchIntervalMs?: number
  batchMax?: number
  logger?: { log(entry: ChatEventLogEntry): void | Promise<void> }
} = {}): Harness {
  const streams = options.streams ?? [createStream(), createStream(), createStream(), createStream()]
  let subscribeCount = 0
  const states: ChatConnectionState[] = []
  const batches: ChatEventBatch[] = []
  const logs: ChatEventLogEntry[] = []
  let invalidations = 0

  const createClient = async (): Promise<EventBridgeClient> => {
    const handle = streams[subscribeCount] ?? createStream()
    if (streams[subscribeCount] === undefined) {
      streams[subscribeCount] = handle
    }
    subscribeCount += 1
    return {
      event: {
        subscribe: (subscribeOptions: { signal?: AbortSignal; onActivity?: () => void }) => {
          subscribeOptions.signal?.addEventListener('abort', () => handle.end())
          return handle.iterable
        }
      }
    }
  }

  const bridge = createChatEventBridge({
    getConnection: options.getConnection ?? (async () => ({ baseUrl: 'http://127.0.0.1:4096', headers: {} })),
    createClient,
    getEngineState: options.engineState ?? (() => READY),
    onConnection: (state) => states.push(state),
    onBatch: (batch) => batches.push(batch),
    onModelsInvalidate: () => {
      invalidations += 1
    },
    logger: options.logger ?? {
      log: async (entry) => {
        logs.push(entry)
      }
    },
    batchIntervalMs: options.batchIntervalMs ?? 5,
    batchMax: options.batchMax ?? 200,
    reconnectDelaysMs: [5, 10, 20, 40]
  })

  return {
    bridge,
    states,
    batches,
    logs,
    streams,
    get invalidations() {
      return invalidations
    },
    streamAt: (index) => streams[index] as StreamHandle
  }
}

function raw(type: string, data: unknown, extra: Record<string, unknown> = {}): unknown {
  return { id: 'evt_1', created: 1700000000000, type, data, ...extra }
}

function textDelta(delta: string, ordinal: number): unknown {
  return raw('session.text.delta', {
    sessionID: 'ses_1',
    assistantMessageID: 'msg_1',
    ordinal,
    delta
  })
}

const started: ChatEventBridge[] = []

function track(harness: Harness): Harness {
  started.push(harness.bridge)
  return harness
}

afterEach(async () => {
  for (const bridge of started.splice(0)) {
    await bridge.stop()
  }
})

describe('event bridge — subscription, mapping, batching', () => {
  it('emits connecting→connected and batches mapped events with monotonic seq', async () => {
    const harness = track(createHarness({ batchIntervalMs: 10 }))
    harness.bridge.start()

    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connecting'))
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))
    expect(harness.states.at(-1)?.reconnected).toBeUndefined()

    harness.streamAt(0).push(textDelta('你', 1))
    await vi.waitFor(() => expect(harness.batches).toHaveLength(1))
    expect(harness.batches[0]).toEqual({
      seq: 1,
      events: [
        { type: 'text.delta', sessionID: 'ses_1', messageID: 'msg_1', ordinal: 1, delta: '你' }
      ]
    })

    harness.streamAt(0).push(textDelta('好', 2))
    await vi.waitFor(() => expect(harness.batches).toHaveLength(2))
    expect(harness.batches[1]?.seq).toBe(2)
  })

  it('flushes immediately when the batch reaches the size cap', async () => {
    const harness = track(createHarness({ batchIntervalMs: 10_000, batchMax: 3 }))
    harness.bridge.start()
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.streamAt(0).push(textDelta('a', 1))
    harness.streamAt(0).push(textDelta('b', 2))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(harness.batches).toHaveLength(0)

    harness.streamAt(0).push(textDelta('c', 3))
    await vi.waitFor(() => expect(harness.batches).toHaveLength(1))
    expect(harness.batches[0]?.events).toHaveLength(3)
  })

  it('maps 003 usage/model/agent events into the stream and emits models:invalidate for directory events', async () => {
    const harness = track(createHarness({ batchIntervalMs: 5 }))
    harness.bridge.start()
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    const tokens = { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } }
    harness.streamAt(0).push(
      raw('session.usage.updated', { sessionID: 'ses_1', cost: 0.2, tokens })
    )
    harness.streamAt(0).push(
      raw('session.model.selected', {
        sessionID: 'ses_1',
        model: { providerID: 'p', id: 'm1' }
      })
    )
    harness.streamAt(0).push(
      raw('session.agent.selected', { sessionID: 'ses_1', agent: 'build' })
    )
    await vi.waitFor(() =>
      expect(harness.batches.some((batch) => batch.events.some((e) => e.type === 'usage'))).toBe(
        true
      )
    )
    const mappedTypes = harness.batches.flatMap((batch) => batch.events.map((event) => event.type))
    expect(mappedTypes).toEqual(expect.arrayContaining(['usage', 'session', 'session']))

    const batchesBefore = harness.batches.length
    for (const type of [
      'provider.updated',
      'model.updated',
      'agent.updated',
      'integration.updated',
      'credential.updated'
    ]) {
      harness.streamAt(0).push(raw(type, { integrationID: 'int_1' }))
    }
    await vi.waitFor(() => expect(harness.invalidations).toBe(5))
    // 轻量失效信号：不进入 chat:events、不写诊断日志
    expect(harness.batches.length).toBe(batchesBefore)
    expect(harness.logs).toHaveLength(0)
  })

  it('silently ignores known unconsumed events and logs unknown/invalid payloads once per type', async () => {
    const logDir = await mkdtemp(path.join(tmpdir(), 'riccon-bridge-log-'))
    try {
      const fixedNow = Date.parse('2026-12-02T00:00:00Z')
      const logger = new ChatEventLog({ logDir, now: () => fixedNow })
      const harness = track(createHarness({ logger }))
      harness.bridge.start()
      harness.streamAt(0).push(raw('server.connected', {}))
      await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

      harness.streamAt(0).push(raw('session.viewed', { sessionID: 'ses_1', idle: 0 }))
      harness.streamAt(0).push(raw('future.event.type', { sessionID: 'ses_1' }))
      harness.streamAt(0).push(raw('future.event.type', { sessionID: 'ses_1' }))
      harness.streamAt(0).push(raw('session.text.delta', { sessionID: 'ses_1' }))
      harness.streamAt(0).push(raw('session.text.delta', { sessionID: 'ses_1' }))
      harness.streamAt(0).push('not-an-envelope')

      const logFile = path.join(logDir, 'chat-events.log')
      await vi.waitFor(async () => {
        const rawLog = await readFile(logFile, 'utf8')
        const types = rawLog
          .trim()
          .split('\n')
          .map((line) => (JSON.parse(line) as { type: string }).type)
        expect(types).toContain('future.event.type')
        expect(types).toContain('session.text.delta')
        expect(types).toContain('<invalid>')
      })

      const rawLog = await readFile(logFile, 'utf8')
      const entries = rawLog
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { type: string; reason: string })
      expect(entries.filter((entry) => entry.type === 'future.event.type')).toHaveLength(1)
      expect(entries.filter((entry) => entry.type === 'session.text.delta')).toHaveLength(1)
      expect(entries.filter((entry) => entry.type === '<invalid>')).toHaveLength(1)
      expect(entries.some((entry) => entry.type === 'session.viewed')).toBe(false)
      expect(
        entries.filter((entry) => entry.type === 'session.text.delta')[0]?.reason
      ).toBe('invalid-payload')
      expect(harness.batches).toHaveLength(0)
    } finally {
      await rm(logDir, { recursive: true, force: true })
    }
  })
})

describe('event bridge — reconnect and engine lifecycle', () => {
  it('reconnects after stream end and flags reconnected on the next connected', async () => {
    const harness = track(createHarness())
    harness.bridge.start()
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.streamAt(0).end()
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('reconnecting'))
    expect(harness.states.at(-1)?.attempt).toBe(1)

    harness.streamAt(1).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))
    expect(harness.states.at(-1)?.reconnected).toBe(true)
  })

  it('keeps retrying with capped backoff when connection resolution fails', async () => {
    const failure = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎尚未就绪' }
    const harness = track(
      createHarness({
        getConnection: async () => {
          throw failure
        }
      })
    )
    harness.bridge.start()

    await vi.waitFor(() => expect(harness.states.some((s) => s.status === 'reconnecting')).toBe(true))
    await vi.waitFor(() => expect(harness.states.at(-1)?.attempt).toBeGreaterThanOrEqual(2))
    expect(harness.states.filter((s) => s.status === 'reconnecting').length).toBeGreaterThanOrEqual(2)
  })

  it('stops the subscription and reports failed when the engine fails', async () => {
    const harness = track(createHarness())
    harness.bridge.start()
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.bridge.handleEngineState({ status: 'failed', mode: 'bundled', restarts: 1 })
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('failed'))
    expect(harness.states.at(-1)?.error?.code).toBe('CHAT_ENGINE_UNAVAILABLE')

    harness.streamAt(0).push(textDelta('x', 1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(harness.batches).toHaveLength(0)
    expect(harness.states.at(-1)?.status).toBe('failed')
  })

  it('reconnects when the engine becomes ready again after being stopped', async () => {
    const harness = track(createHarness())
    harness.bridge.start()
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    harness.bridge.handleEngineState({ status: 'stopped', mode: 'bundled', restarts: 0 })
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('disconnected'))

    harness.bridge.handleEngineState(READY)
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connecting'))
    harness.streamAt(1).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))
  })

  it('stop() aborts the stream and prevents further batches', async () => {
    const harness = createHarness()
    harness.bridge.start()
    harness.streamAt(0).push(raw('server.connected', {}))
    await vi.waitFor(() => expect(harness.states.at(-1)?.status).toBe('connected'))

    await harness.bridge.stop()
    harness.streamAt(0).push(textDelta('x', 1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(harness.batches).toHaveLength(0)
  })
})

describe('ChatEventLog (userData/logs/chat-events.log)', () => {
  let dir: string

  afterEach(async () => {
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('writes JSON lines and rate-limits per event type', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'riccon-eventlog-'))
    let now = 0
    const log = new ChatEventLog({ logDir: dir, now: () => now, minIntervalMs: 60_000 })

    await log.log({ type: 'future.event', reason: 'unknown-event', sessionID: 'ses_1' })
    now = 30_000
    await log.log({ type: 'future.event', reason: 'unknown-event' })
    now = 30_001
    await log.log({ type: 'other.event', reason: 'unknown-event' })
    now = 61_000
    await log.log({ type: 'future.event', reason: 'unknown-event' })

    const raw = await readFile(path.join(dir, 'chat-events.log'), 'utf8')
    const lines = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string; reason: string; at: string })
    expect(lines).toHaveLength(3)
    expect(lines.map((line) => line.type)).toEqual([
      'future.event',
      'other.event',
      'future.event'
    ])
    expect(lines[0]?.reason).toBe('unknown-event')
    expect(Number.isNaN(Date.parse(lines[0]?.at ?? ''))).toBe(false)
  })

  it('rolls over to a single backup when exceeding the size cap', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'riccon-eventlog-'))
    let now = 0
    const log = new ChatEventLog({ logDir: dir, now: () => now, minIntervalMs: 1, maxBytes: 120 })

    await log.log({ type: 'a', reason: 'unknown-event' })
    now = 10
    await log.log({ type: 'b', reason: 'unknown-event' })

    const entries = await readdir(dir)
    expect(entries).toContain('chat-events.log')
    expect(entries).toContain('chat-events.log.1')
    const backup = await readFile(path.join(dir, 'chat-events.log.1'), 'utf8')
    expect(backup).toContain('"type":"a"')
  })
})
