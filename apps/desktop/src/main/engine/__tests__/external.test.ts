import { describe, expect, it, vi } from 'vitest'
import { isRError, type ExternalServerInput, type RError } from '@riccon/shared'
import {
  buildExternalAuthHeaders,
  resolveModePolicy,
  switchToBundled,
  switchToExternal,
  testExternalConnection,
  validateExternalServerInput
} from '../external'

const BASE_INPUT: ExternalServerInput = {
  url: 'http://127.0.0.1:4096',
  authType: 'basic',
  username: 'opencode',
  secret: 'sk-ext-secret'
}

function makeInput(overrides: Partial<ExternalServerInput> = {}): ExternalServerInput {
  return { ...BASE_INPUT, ...overrides }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

async function asRError(promise: Promise<unknown> | (() => unknown)): Promise<RError> {
  try {
    if (typeof promise === 'function') {
      await promise()
    } else {
      await promise
    }
  } catch (error) {
    expect(isRError(error)).toBe(true)
    return error as RError
  }
  throw new Error('expected rejection')
}

describe('input validation', () => {
  it('accepts http(s) URLs and rejects invalid configs', () => {
    expect(validateExternalServerInput(makeInput())).toBeNull()
    expect(validateExternalServerInput(makeInput({ url: 'https://server.example.com' }))).toBeNull()

    const cases: Array<{ override: Partial<ExternalServerInput>; fragment: string }> = [
      { override: { url: 'ftp://server.example.com' }, fragment: 'url' },
      { override: { url: 'not-a-url' }, fragment: 'url' },
      { override: { authType: 'bogus' as never }, fragment: 'authType' },
      { override: { secret: '' }, fragment: 'secret' },
      { override: { authType: 'header' }, fragment: 'headerName' },
      { override: { authType: 'header', headerName: 'bad header' }, fragment: 'headerName' }
    ]
    for (const testCase of cases) {
      const rerror = validateExternalServerInput(makeInput(testCase.override))
      expect(rerror?.code).toBe('SETTINGS_INVALID')
      expect(rerror?.detail).toContain(testCase.fragment)
    }
  })

  it('rejects URLs that embed credentials', () => {
    const rerror = validateExternalServerInput(
      makeInput({ url: 'http://user:pass@127.0.0.1:4096' })
    )
    expect(rerror?.code).toBe('SETTINGS_INVALID')
    expect(rerror?.detail).toContain('凭证')
  })
})

describe('credential header encoding (secret 仅内存)', () => {
  it('encodes basic auth with default username', () => {
    const headers = buildExternalAuthHeaders(makeInput({ username: undefined }))
    const expected = `Basic ${Buffer.from('opencode:sk-ext-secret', 'utf8').toString('base64')}`
    expect(headers).toEqual({ authorization: expected })
  })

  it('encodes basic auth with custom username', () => {
    const headers = buildExternalAuthHeaders(makeInput({ username: 'admin', secret: 'p@ss' }))
    expect(headers['authorization']).toBe(
      `Basic ${Buffer.from('admin:p@ss', 'utf8').toString('base64')}`
    )
  })

  it('encodes bearer token', () => {
    const headers = buildExternalAuthHeaders(makeInput({ authType: 'bearer', secret: 'tok-123' }))
    expect(headers).toEqual({ authorization: 'Bearer tok-123' })
  })

  it('encodes custom header', () => {
    const headers = buildExternalAuthHeaders(
      makeInput({ authType: 'header', headerName: 'X-Api-Key', secret: 'hdr-secret' })
    )
    expect(headers).toEqual({ 'X-Api-Key': 'hdr-secret' })
  })

  it('throws SETTINGS_INVALID instead of silently weakening auth', async () => {
    const rerror = await asRError(() =>
      buildExternalAuthHeaders(makeInput({ authType: 'header' }))
    )
    expect(rerror.code).toBe('SETTINGS_INVALID')
  })
})

describe('testExternalConnection (401 vs connectivity)', () => {
  it('returns ok + version on 200 /api/info', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { version: '2.4.3', pid: 1 }))
    const result = await testExternalConnection(makeInput(), {
      fetchImpl: fetchImpl as unknown as typeof fetch
    })
    expect(result).toEqual({ ok: true, version: '2.4.3' })
    const call = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit]
    expect(String(call[0])).toBe('http://127.0.0.1:4096/api/info')
    expect((call[1].headers as Record<string, string>)['authorization']).toContain('Basic ')
  })

  it('rejects non-opencode 200 responses (identity check, T040)', async () => {
    const nonOpencode = await testExternalConnection(makeInput(), {
      fetchImpl: (async () => jsonResponse(200, { hello: 'world' })) as unknown as typeof fetch
    })
    expect(nonOpencode.ok).toBe(false)
    expect(nonOpencode.error?.code).toBe('EXTERNAL_UNREACHABLE')
    expect(nonOpencode.error?.message).toContain('opencode')

    const nonJson = await testExternalConnection(makeInput(), {
      fetchImpl: (async () => new Response('OK', { status: 200 })) as unknown as typeof fetch
    })
    expect(nonJson.ok).toBe(false)
    expect(nonJson.error?.message).toContain('opencode')
  })

  it('rejects incompatible external server versions with a readable reason (T040)', async () => {
    const result = await testExternalConnection(makeInput(), {
      fetchImpl: (async () =>
        jsonResponse(200, { version: '9.9.9', pid: 123 })) as unknown as typeof fetch
    })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('ENGINE_INCOMPATIBLE')
    expect(result.error?.detail).toContain('2.4')
    expect(result.error?.detail).toContain('9.9.9')
  })

  it('distinguishes auth failures (401/403) from unreachable (5xx/network)', async () => {
    for (const status of [401, 403]) {
      const result = await testExternalConnection(makeInput(), {
        fetchImpl: (async () => jsonResponse(status, {})) as unknown as typeof fetch
      })
      expect(result.ok).toBe(false)
      expect(result.error?.code).toBe('EXTERNAL_AUTH_FAILED')
    }

    const serverError = await testExternalConnection(makeInput(), {
      fetchImpl: (async () => jsonResponse(503, {})) as unknown as typeof fetch
    })
    expect(serverError.error?.code).toBe('EXTERNAL_UNREACHABLE')

    const networkError = await testExternalConnection(makeInput(), {
      fetchImpl: (async () => {
        throw new Error('ECONNREFUSED')
      }) as unknown as typeof fetch
    })
    expect(networkError.error?.code).toBe('EXTERNAL_UNREACHABLE')
    expect(networkError.error?.detail).toContain('ECONNREFUSED')
  })

  it('rejects invalid input without performing a network call', async () => {
    const fetchImpl = vi.fn()
    const result = await testExternalConnection(makeInput({ url: 'nope' }), {
      fetchImpl: fetchImpl as unknown as typeof fetch
    })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('SETTINGS_INVALID')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('mode switching and policy', () => {
  it('stops bundled engine only after a successful connectivity test', async () => {
    const stopBundled = vi.fn(async () => undefined)
    const failed = await switchToExternal(makeInput(), {
      stopBundled,
      connect: async () => ({
        ok: false,
        error: { code: 'EXTERNAL_UNREACHABLE', message: 'down' }
      })
    })
    expect(failed.ok).toBe(false)
    expect(stopBundled).not.toHaveBeenCalled()

    const succeeded = await switchToExternal(makeInput(), {
      stopBundled,
      connect: async () => ({ ok: true, version: '2.4.3' })
    })
    expect(succeeded).toEqual({ ok: true, version: '2.4.3' })
    expect(stopBundled).toHaveBeenCalledTimes(1)
  })

  it('exposes mode policy: external disables updates/rollback and requires stopping bundled', () => {
    expect(resolveModePolicy('bundled')).toEqual({
      updatesEnabled: true,
      rollbackEnabled: true,
      requiresStopBundled: false
    })
    expect(resolveModePolicy('external')).toEqual({
      updatesEnabled: false,
      rollbackEnabled: false,
      requiresStopBundled: true
    })
  })

  it('switchToBundled delegates to lifecycle start', async () => {
    const state = { status: 'ready', mode: 'bundled', restarts: 0 } as const
    const startBundled = vi.fn(async () => ({ ...state }))
    await expect(switchToBundled({ startBundled })).resolves.toEqual(state)
    expect(startBundled).toHaveBeenCalledTimes(1)
  })
})
