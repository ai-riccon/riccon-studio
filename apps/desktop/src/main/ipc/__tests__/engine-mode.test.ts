import { describe, expect, it, vi } from 'vitest'
import type { AppSettingsView, EngineRuntimeState } from '@riccon/shared'
import type { testExternalConnection } from '../../engine/external'
import { EngineModeController } from '../engine'

function makeSettings(mode: 'bundled' | 'external'): AppSettingsView {
  return {
    schemaVersion: 1,
    update: { channel: 'official', sourceUrl: null, autoCheck: false },
    privacy: { telemetryOptIn: false, crashReportingOptIn: false },
    engine: { mode, activeVersion: null, previousVersion: null },
    externalServer: {
      enabled: mode === 'external',
      url: mode === 'external' ? 'http://127.0.0.1:4096' : null,
      authType: 'basic',
      username: 'opencode',
      headerName: null,
      hasSecret: mode === 'external'
    }
  }
}

const READY: EngineRuntimeState = {
  status: 'ready',
  mode: 'bundled',
  url: 'http://127.0.0.1:4096',
  version: '2.4.3',
  restarts: 0
}

function makeLifecycle(): {
  lifecycle: {
    getState: () => EngineRuntimeState
    start: () => Promise<EngineRuntimeState>
    restart: () => Promise<EngineRuntimeState>
    stop: () => Promise<void>
    subscribe: (listener: (state: EngineRuntimeState) => void) => () => void
  }
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
} {
  const start = vi.fn(async () => READY)
  const restart = vi.fn(async () => READY)
  const stop = vi.fn(async () => undefined)
  return {
    lifecycle: {
      getState: () => READY,
      start: start as unknown as () => Promise<EngineRuntimeState>,
      restart: restart as unknown as () => Promise<EngineRuntimeState>,
      stop: stop as unknown as () => Promise<void>,
      subscribe: () => () => undefined
    },
    start,
    stop
  }
}

describe('EngineModeController external switch guards (T043)', () => {
  it('rejects external switch while an engine update is in progress', async () => {
    const { lifecycle, start, stop } = makeLifecycle()
    const connect = vi.fn(async () => ({ ok: true as const, version: '2.4.3' }))
    const saveSettings = vi.fn(async () => makeSettings('external'))
    const controller = new EngineModeController({
      lifecycle,
      readSettings: async () => makeSettings('bundled'),
      saveSettings,
      connect: connect as unknown as typeof testExternalConnection,
      isEngineUpdateInProgress: () => true
    })
    const result = await controller.setMode({
      mode: 'external',
      external: { url: 'http://127.0.0.1:4096', authType: 'basic', secret: 'pw' }
    })
    expect(result.ok).toBe(false)
    expect(result.error?.message).toContain('更新进行中')
    expect(connect).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()
    expect(saveSettings).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
  })

  it('switches to external after successful connectivity test and persists secret', async () => {
    const { lifecycle, stop } = makeLifecycle()
    const connect = vi.fn(async () => ({ ok: true as const, version: '2.4.3' }))
    const saveSettings = vi.fn(async () => makeSettings('external'))
    const controller = new EngineModeController({
      lifecycle,
      readSettings: async () => makeSettings('bundled'),
      saveSettings,
      connect: connect as unknown as typeof testExternalConnection,
      isEngineUpdateInProgress: () => false
    })
    const result = await controller.setMode({
      mode: 'external',
      external: {
        url: 'http://127.0.0.1:4096',
        authType: 'basic',
        username: 'admin',
        secret: 'pw'
      }
    })
    expect(result.ok).toBe(true)
    expect(result.state).toMatchObject({ status: 'ready', mode: 'external', version: '2.4.3' })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(saveSettings).toHaveBeenCalledWith({
      engine: { mode: 'external' },
      externalServer: {
        enabled: true,
        url: 'http://127.0.0.1:4096',
        authType: 'basic',
        username: 'admin',
        headerName: null,
        secret: 'pw'
      }
    })
  })

  it('does not stop the bundled engine when connectivity fails', async () => {
    const { lifecycle, stop } = makeLifecycle()
    const controller = new EngineModeController({
      lifecycle,
      readSettings: async () => makeSettings('bundled'),
      saveSettings: async () => makeSettings('bundled'),
      connect: async () => ({
        ok: false,
        error: { code: 'EXTERNAL_UNREACHABLE', message: 'down' }
      }),
      isEngineUpdateInProgress: () => false
    })
    const result = await controller.setMode({
      mode: 'external',
      external: { url: 'http://127.0.0.1:4096', authType: 'basic', secret: 'pw' }
    })
    expect(result.ok).toBe(false)
    expect(stop).not.toHaveBeenCalled()
  })

  it('switches back to bundled by persisting settings and starting lifecycle', async () => {
    const { lifecycle, start } = makeLifecycle()
    const saveSettings = vi.fn(async () => makeSettings('bundled'))
    const controller = new EngineModeController({
      lifecycle,
      readSettings: async () => makeSettings('external'),
      saveSettings,
      isEngineUpdateInProgress: () => false
    })
    await controller.initialize()
    const result = await controller.setMode({ mode: 'bundled' })
    expect(result.ok).toBe(true)
    expect(saveSettings).toHaveBeenCalledWith({
      engine: { mode: 'bundled' },
      externalServer: { enabled: false }
    })
    expect(start).toHaveBeenCalledTimes(1)
  })
})
