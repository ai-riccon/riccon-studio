import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RError } from '@riccon/shared'
import type { EngineLocation } from '../locate'
import {
  EngineLifecycle,
  type EngineInfo,
  type ServiceEndpoint,
  type ServiceEnsureOptions,
  type ServiceModuleLike
} from '../lifecycle'

const ENDPOINT: ServiceEndpoint = { url: 'http://127.0.0.1:4096' }

function makeLocation(): EngineLocation {
  return {
    platform: 'win32-x64',
    binaryPath: 'C:/resources/engine/win32-x64/opencode.exe',
    source: 'bundled',
    bundledVersion: '2.4.3',
    command: ['C:/resources/engine/win32-x64/opencode.exe', 'serve', '--service'],
    spawnEnv: { PATH: 'C:/resources/engine/win32-x64' }
  }
}

interface Harness {
  lifecycle: EngineLifecycle
  ensureCalls: ServiceEnsureOptions[]
  fetchInfo: ReturnType<typeof vi.fn>
  stopCalls: () => number
}

const active: EngineLifecycle[] = []

function createHarness(options: {
  ensure?: (callIndex: number) => Promise<ServiceEndpoint>
  locate?: () => Promise<EngineLocation>
  loadServiceModule?: () => Promise<ServiceModuleLike>
  fetchInfo?: (callIndex: number) => Promise<EngineInfo>
  monitorIntervalMs?: number
  startupTimeoutMs?: number
  maxStartAttempts?: number
} = {}): Harness {
  const ensureCalls: ServiceEnsureOptions[] = []
  let stopCalls = 0
  let fetchCount = 0
  const fetchInfo = vi.fn(async (_endpoint: ServiceEndpoint, _timeoutMs: number) => {
    fetchCount += 1
    if (options.fetchInfo !== undefined) {
      return await options.fetchInfo(fetchCount)
    }
    return { version: '2.4.3', pid: 4321 }
  })
  const service: ServiceModuleLike = {
    Service: {
      ensure: async (ensureOptions) => {
        ensureCalls.push(ensureOptions ?? {})
        const index = ensureCalls.length
        if (options.ensure !== undefined) {
          return await options.ensure(index)
        }
        return ENDPOINT
      },
      stop: async () => {
        stopCalls += 1
      }
    }
  }
  const lifecycle = new EngineLifecycle({
    locate: options.locate ?? (async () => makeLocation()),
    loadServiceModule: options.loadServiceModule ?? (async () => service),
    fetchInfo,
    monitorIntervalMs: options.monitorIntervalMs ?? 5000,
    startupTimeoutMs: options.startupTimeoutMs ?? 20000,
    monitorProbeTimeoutMs: 1000,
    maxStartAttempts: options.maxStartAttempts
  })
  active.push(lifecycle)
  return { lifecycle, ensureCalls, fetchInfo, stopCalls: () => stopCalls }
}

afterEach(async () => {
  vi.useRealTimers()
  for (const lifecycle of active.splice(0)) {
    await lifecycle.stop()
  }
})

describe('EngineLifecycle startup', () => {
  it('starts via Service.ensure with command/env/version predicate and becomes ready', async () => {
    const harness = createHarness()
    const events: string[] = []
    harness.lifecycle.subscribe((state) => events.push(state.status))

    const state = await harness.lifecycle.start()

    expect(state).toMatchObject({
      status: 'ready',
      mode: 'bundled',
      url: ENDPOINT.url,
      version: '2.4.3',
      restarts: 0
    })
    expect(events).toEqual(['starting', 'ready'])
    expect(harness.ensureCalls).toHaveLength(1)
    const first = harness.ensureCalls.at(0)
    expect(first?.command).toEqual(makeLocation().command)
    expect(first?.env).toEqual(makeLocation().spawnEnv)
    expect(typeof first?.version).toBe('function')
    const predicate = first?.version as (version: string) => boolean
    expect(predicate('2.4.3')).toBe(true)
    expect(predicate('3.0.0')).toBe(false)
    expect(typeof first?.onStart).toBe('function')
  })

  it('is idempotent while ready', async () => {
    const harness = createHarness()
    await harness.lifecycle.start()
    const again = await harness.lifecycle.start()
    expect(again.status).toBe('ready')
    expect(harness.ensureCalls).toHaveLength(1)
  })

  it('retries at most twice before succeeding', async () => {
    const harness = createHarness({
      ensure: async (index) => {
        if (index < 3) {
          throw new Error(`spawn failed #${index}`)
        }
        return ENDPOINT
      }
    })
    const state = await harness.lifecycle.start()
    expect(state.status).toBe('ready')
    expect(harness.ensureCalls).toHaveLength(3)
  })

  it('treats /api/info health failure as not ready and retries until healthy', async () => {
    const harness = createHarness({
      fetchInfo: async (call) => {
        if (call < 3) {
          throw new Error('info endpoint down')
        }
        return { version: '2.4.3', pid: 777 }
      }
    })
    const state = await harness.lifecycle.start()
    expect(state.status).toBe('ready')
    expect(state.version).toBe('2.4.3')
    expect(harness.ensureCalls).toHaveLength(3)
  })

  it('fails after exhausting retries with ENGINE_START_FAILED', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const harness = createHarness({
      ensure: async () => {
        throw new Error('always broken')
      }
    })
    const state = await harness.lifecycle.start()
    expect(state.status).toBe('failed')
    expect(state.error?.code).toBe('ENGINE_START_FAILED')
    expect(state.error?.message).toContain('引擎启动失败')
    expect(state.error?.action).toBe('retry')
    expect(state.error).not.toHaveProperty('detail')
    expect(warnSpy.mock.calls.flat().join(' ')).toContain('always broken')
    expect(harness.ensureCalls).toHaveLength(3)
    warnSpy.mockRestore()
  })

  it('enforces the 20s startup timeout per attempt', async () => {
    vi.useFakeTimers()
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const harness = createHarness({
      startupTimeoutMs: 20000,
      ensure: () => new Promise<ServiceEndpoint>(() => undefined)
    })
    const pending = harness.lifecycle.start()
    await vi.advanceTimersByTimeAsync(20000)
    await vi.advanceTimersByTimeAsync(20000)
    await vi.advanceTimersByTimeAsync(20000)
    const state = await pending
    expect(state.status).toBe('failed')
    expect(warnSpy.mock.calls.flat().join(' ')).toContain('启动超时')
    expect(harness.ensureCalls).toHaveLength(3)
    warnSpy.mockRestore()
  })

  it('fails fast without retries when the binary is missing', async () => {
    const missing: RError = { code: 'ENGINE_MISSING', message: '未找到引擎', action: 'retry' }
    const harness = createHarness({
      locate: async () => {
        throw missing
      }
    })
    const state = await harness.lifecycle.start()
    expect(state.status).toBe('failed')
    expect(state.error).toMatchObject({ code: 'ENGINE_MISSING', action: 'retry' })
    expect(harness.ensureCalls).toHaveLength(0)
  })

  it('fails with a readable error when the SDK module cannot load', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const harness = createHarness({
      loadServiceModule: async () => {
        throw new Error('sdk not installed')
      }
    })
    const state = await harness.lifecycle.start()
    expect(state.status).toBe('failed')
    expect(state.error?.code).toBe('ENGINE_START_FAILED')
    expect(state.error?.message).toContain('加载失败')
    expect(warnSpy.mock.calls.flat().join(' ')).toContain('sdk not installed')
    expect(harness.ensureCalls).toHaveLength(0)
    warnSpy.mockRestore()
  })
})

describe('EngineLifecycle recovery', () => {
  it('auto-restarts once after unexpected exit, then fails if unavailable again', async () => {
    vi.useFakeTimers()
    const harness = createHarness({ monitorIntervalMs: 5000 })
    await harness.lifecycle.start()
    expect(harness.lifecycle.getState().status).toBe('ready')

    harness.fetchInfo.mockRejectedValueOnce(new Error('engine gone'))
    await vi.advanceTimersByTimeAsync(5000)
    const afterCrash = harness.lifecycle.getState()
    expect(afterCrash.status).toBe('ready')
    expect(afterCrash.restarts).toBe(1)
    expect(harness.ensureCalls).toHaveLength(2)

    harness.fetchInfo.mockRejectedValueOnce(new Error('engine gone again'))
    await vi.advanceTimersByTimeAsync(5000)
    const afterSecondCrash = harness.lifecycle.getState()
    expect(afterSecondCrash.status).toBe('failed')
    expect(afterSecondCrash.error?.message).toContain('自动重启')
    expect(harness.ensureCalls).toHaveLength(2)
  })

  it('manual restart from ready actually respawns (does not return stale state) (T037)', async () => {
    const harness = createHarness()
    await harness.lifecycle.start()
    expect(harness.ensureCalls).toHaveLength(1)

    const restarted = await harness.lifecycle.restart()
    expect(restarted.status).toBe('ready')
    expect(restarted.restarts).toBe(1)
    expect(harness.ensureCalls).toHaveLength(2)
    expect(harness.stopCalls()).toBeGreaterThanOrEqual(1)
  })

  it('manual restart from failed recovers and counts restarts', async () => {
    const harness = createHarness({
      ensure: async (index) => {
        if (index <= 3) {
          throw new Error('startup broken')
        }
        return ENDPOINT
      }
    })
    const failedState = await harness.lifecycle.start()
    expect(failedState.status).toBe('failed')

    const recovered = await harness.lifecycle.restart()
    expect(recovered.status).toBe('ready')
    expect(recovered.restarts).toBe(1)
    expect(harness.ensureCalls).toHaveLength(4)
  })

  it('stop clears the health monitor and reports stopped', async () => {
    vi.useFakeTimers()
    const harness = createHarness({ monitorIntervalMs: 5000 })
    await harness.lifecycle.start()
    await harness.lifecycle.stop()
    expect(harness.lifecycle.getState().status).toBe('stopped')

    harness.fetchInfo.mockClear()
    await vi.advanceTimersByTimeAsync(10000)
    expect(harness.fetchInfo).not.toHaveBeenCalled()
  })

  it('unsubscribes state listeners', async () => {
    const harness = createHarness()
    const events: string[] = []
    const unsubscribe = harness.lifecycle.subscribe((state) => events.push(state.status))
    unsubscribe()
    await harness.lifecycle.start()
    expect(events).toEqual([])
  })
})

describe('EngineLifecycle getEndpoint (T006)', () => {
  it('returns null before the engine is ready', async () => {
    const harness = createHarness()
    expect(harness.lifecycle.getEndpoint()).toBeNull()

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failing = createHarness({
      ensure: async () => {
        throw new Error('startup broken')
      }
    })
    const failed = await failing.lifecycle.start()
    expect(failed.status).toBe('failed')
    expect(failing.lifecycle.getEndpoint()).toBeNull()
    warnSpy.mockRestore()
  })

  it('exposes url + auth while ready as a defensive copy', async () => {
    const endpoint: ServiceEndpoint = {
      url: 'http://127.0.0.1:4096',
      auth: { type: 'basic', username: 'opencode', password: 'secret-token' }
    }
    const harness = createHarness({ ensure: async () => endpoint })
    await harness.lifecycle.start()

    const current = harness.lifecycle.getEndpoint()
    expect(current).toEqual(endpoint)
    expect(current).not.toBe(endpoint)

    current!.auth!.password = 'tampered'
    expect(harness.lifecycle.getEndpoint()).toEqual(endpoint)

    await harness.lifecycle.stop()
    expect(harness.lifecycle.getEndpoint()).toBeNull()
  })
})
