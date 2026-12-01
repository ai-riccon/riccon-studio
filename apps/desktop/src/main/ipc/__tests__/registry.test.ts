import { describe, expect, it } from 'vitest'
import { IPC_INVOKE_CHANNELS, isRError, type RError } from '@riccon/shared'
import { IpcRegistry, normalizeError, type IpcTransport } from '../registry'

interface RecordingTransport extends IpcTransport {
  channels: string[]
}

function makeTransport(): RecordingTransport {
  const transport: RecordingTransport = {
    channels: [],
    handle(channel) {
      transport.channels.push(channel)
    }
  }
  return transport
}

function asRError(value: unknown): RError {
  expect(isRError(value)).toBe(true)
  return value as RError
}

describe('IpcRegistry whitelist (NFR-002)', () => {
  it('installs handlers for exactly the shared contract channels', () => {
    const transport = makeTransport()
    const registry = new IpcRegistry(transport)
    registry.install()
    expect(transport.channels).toEqual([...IPC_INVOKE_CHANNELS])
  })

  it('refuses to register channels outside the whitelist', () => {
    const registry = new IpcRegistry(makeTransport())
    expect(() =>
      registry.register('evil:channel' as never, (() => undefined) as never)
    ).toThrow(/非白名单/)
  })

  it('refuses duplicate registration', () => {
    const registry = new IpcRegistry(makeTransport())
    registry.register('settings:get', () => ({
      schemaVersion: 1,
      update: { channel: 'official', sourceUrl: null, autoCheck: true },
      privacy: { telemetryOptIn: false, crashReportingOptIn: false },
      engine: { mode: 'bundled', activeVersion: null, previousVersion: null },
      externalServer: {
        enabled: false,
        url: null,
        authType: 'basic',
        username: 'opencode',
        headerName: null,
        hasSecret: false
      }
    }))
    expect(() =>
      registry.register('settings:get', () => {
        throw new Error('unreachable')
      })
    ).toThrow(/重复注册/)
  })

  it('refuses double install', () => {
    const registry = new IpcRegistry(makeTransport())
    registry.install()
    expect(() => registry.install()).toThrow(/已安装/)
  })
})

describe('IpcRegistry dispatch and error normalization', () => {
  it('rejects unknown channels with a structured RError', async () => {
    const registry = new IpcRegistry(makeTransport())
    const rerror = asRError(await registry.dispatch('evil:channel', undefined))
    expect(rerror.code).toBe('INTERNAL')
    expect(rerror.message).toContain('未知')
    expect(rerror.detail).toBe('evil:channel')
  })

  it('rejects whitelisted but unregistered channels with a structured RError', async () => {
    const registry = new IpcRegistry(makeTransport())
    const rerror = asRError(await registry.dispatch('settings:get', undefined))
    expect(rerror.code).toBe('INTERNAL')
    expect(rerror.message).toContain('未注册')
  })

  it('normalizes thrown Error and async rejection into RError', async () => {
    const registry = new IpcRegistry(makeTransport())
    registry.register('engine:restart', () => {
      throw new Error('boom')
    })
    const thrown = asRError(await registry.dispatch('engine:restart', undefined))
    expect(thrown.code).toBe('INTERNAL')
    expect(thrown.message).toContain('内部错误')
    expect(thrown.detail).toBe('boom')

    const asyncRegistry = new IpcRegistry(makeTransport())
    asyncRegistry.register('engine:restart', async () => {
      throw new Error('async-boom')
    })
    const rejected = asRError(await asyncRegistry.dispatch('engine:restart', undefined))
    expect(rejected.code).toBe('INTERNAL')
    expect(rejected.detail).toBe('async-boom')
  })

  it('passes through RError unchanged', async () => {
    const expected: RError = { code: 'ENGINE_MISSING', message: '引擎缺失', action: 'retry' }
    const registry = new IpcRegistry(makeTransport())
    registry.register('engine:restart', () => {
      throw expected
    })
    expect(await registry.dispatch('engine:restart', undefined)).toEqual(expected)
  })

  it('returns handler results and forwards payload/event', async () => {
    const transport = makeTransport()
    const registry = new IpcRegistry(transport)
    const seen: unknown[] = []
    registry.register('engine:checkCompat', (payload, event) => {
      seen.push(payload, event)
      return { compatible: true, current: payload.version ?? 'unknown' }
    })
    const event = { senderId: 42 }
    const result = await registry.dispatch('engine:checkCompat', { version: '1.2.3' }, event)
    expect(result).toEqual({ compatible: true, current: '1.2.3' })
    expect(seen).toEqual([{ version: '1.2.3' }, event])
    expect(registry.registeredChannels()).toEqual(['engine:checkCompat'])
  })

  it('normalizeError handles RError, Error, string and unknown values', () => {
    const rerror: RError = { code: 'SETTINGS_INVALID', message: '设置无效' }
    expect(normalizeError(rerror)).toBe(rerror)
    expect(normalizeError(new Error('x'))).toMatchObject({ code: 'INTERNAL', detail: 'x' })
    expect(normalizeError('oops')).toMatchObject({ code: 'INTERNAL', detail: 'oops' })
    expect(normalizeError(undefined)).toMatchObject({ code: 'INTERNAL' })
  })
})
