import { describe, expect, it, vi } from 'vitest'
import { isRError, type AppInfo } from '@riccon/shared'
import { IpcRegistry, type IpcTransport } from '../registry'
import { registerAppIpc } from '../app'

const INFO: AppInfo = {
  appVersion: '0.1.0',
  platform: 'win32',
  arch: 'x64',
  engine: { version: '2.4.3', url: 'http://127.0.0.1:4096' }
}

function makeRegistry(): IpcRegistry {
  const transport: IpcTransport = { handle: () => undefined }
  return new IpcRegistry(transport)
}

describe('registerAppIpc (T032)', () => {
  it('registers app:getInfo / app:openLogs and serves info', async () => {
    const registry = makeRegistry()
    registerAppIpc(registry, {
      getAppInfo: () => INFO,
      openLogs: async () => undefined
    })
    expect(registry.registeredChannels().sort()).toEqual(['app:getInfo', 'app:openLogs'])
    expect(await registry.dispatch('app:getInfo', undefined)).toEqual(INFO)
  })

  it('opens logs and returns ok', async () => {
    const openLogs = vi.fn(async () => undefined)
    const registry = makeRegistry()
    registerAppIpc(registry, { getAppInfo: () => INFO, openLogs })
    expect(await registry.dispatch('app:openLogs', undefined)).toEqual({ ok: true })
    expect(openLogs).toHaveBeenCalledTimes(1)
  })

  it('normalizes openLogs failures into RError', async () => {
    const registry = makeRegistry()
    registerAppIpc(registry, {
      getAppInfo: () => INFO,
      openLogs: async () => {
        throw new Error('shell.openPath failed')
      }
    })
    const result = await registry.dispatch('app:openLogs', undefined)
    expect(isRError(result)).toBe(true)
    expect((result as { detail?: string }).detail).toContain('shell.openPath failed')
  })
})
