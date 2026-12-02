import { describe, expect, it, vi } from 'vitest'
import type { AppSettingsView, EngineRuntimeState } from '@riccon/shared'
import { createDefaultAppSettings } from '@riccon/shared'
import type { ServiceEndpoint } from '../../engine/lifecycle'
import {
  resolveChatConnection,
  type ChatConnectionDeps
} from '../connection'

/**
 * T008 连接解析（data-model.md §ChatConnectionState.status）：
 * - bundled：生命周期 ready 端点 + Basic auth → headers（秘密仅在 main）
 * - external：持久化设置 + safeStorage 凭证 → headers；失败映射 CHAT_ENGINE_UNAVAILABLE
 */

function settingsView(patch: {
  mode?: 'bundled' | 'external'
  external?: Partial<AppSettingsView['externalServer']>
} = {}): AppSettingsView {
  const { secretRef: _secretRef, ...externalServer } = createDefaultAppSettings().externalServer
  const view: AppSettingsView = {
    schemaVersion: 1,
    update: createDefaultAppSettings().update,
    privacy: createDefaultAppSettings().privacy,
    engine: createDefaultAppSettings().engine,
    externalServer: { ...externalServer, hasSecret: false }
  }
  if (patch.mode !== undefined) {
    view.engine = { ...view.engine, mode: patch.mode }
  }
  if (patch.external !== undefined) {
    view.externalServer = { ...view.externalServer, ...patch.external }
  }
  return view
}

const READY_STATE: EngineRuntimeState = {
  status: 'ready',
  mode: 'bundled',
  url: 'http://127.0.0.1:4096',
  version: '2.4.3',
  restarts: 0
}

function makeDeps(overrides: Partial<ChatConnectionDeps> = {}): ChatConnectionDeps {
  return {
    getRuntimeState: () => READY_STATE,
    getEndpoint: () => ({ url: 'http://127.0.0.1:4096' }),
    readSettings: async () => settingsView(),
    getSecret: async () => null,
    ...overrides
  }
}

function basicAuth(password: string, username = 'opencode'): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`
}

describe('resolveChatConnection (bundled)', () => {
  it('uses the lifecycle endpoint and derives Basic auth headers', async () => {
    const endpoint: ServiceEndpoint = {
      url: 'http://127.0.0.1:4096',
      auth: { type: 'basic', username: 'opencode', password: 'svc-pass' }
    }
    const connection = await resolveChatConnection(
      makeDeps({ getEndpoint: () => endpoint })
    )
    expect(connection).toEqual({
      baseUrl: 'http://127.0.0.1:4096',
      headers: { authorization: basicAuth('svc-pass') }
    })
  })

  it('uses empty headers when the bundled service has no auth', async () => {
    const connection = await resolveChatConnection(makeDeps())
    expect(connection).toEqual({
      baseUrl: 'http://127.0.0.1:4096',
      headers: {}
    })
  })

  it.each([
    ['starting' as const],
    ['stopped' as const],
    ['failed' as const]
  ])('rejects with CHAT_ENGINE_UNAVAILABLE while engine is %s', async (status) => {
    await expect(
      resolveChatConnection(
        makeDeps({
          getRuntimeState: () => ({ ...READY_STATE, status })
        })
      )
    ).rejects.toMatchObject({
      code: 'CHAT_ENGINE_UNAVAILABLE',
      action: 'retry'
    })
  })

  it('rejects when ready but the endpoint is missing', async () => {
    await expect(
      resolveChatConnection(makeDeps({ getEndpoint: () => null }))
    ).rejects.toMatchObject({ code: 'CHAT_ENGINE_UNAVAILABLE' })
  })
})

describe('resolveChatConnection (external)', () => {
  const externalBase = {
    mode: 'external' as const,
    external: {
      enabled: true,
      url: 'http://10.0.0.5:4096',
      authType: 'basic' as const,
      username: 'opencode',
      headerName: null as string | null
    }
  }

  it('builds Basic headers from persisted settings + secret', async () => {
    const getSecret = vi.fn(async () => 'external-pass')
    const connection = await resolveChatConnection(
      makeDeps({
        readSettings: async () => settingsView(externalBase),
        getSecret
      })
    )
    expect(connection).toEqual({
      baseUrl: 'http://10.0.0.5:4096',
      headers: { authorization: basicAuth('external-pass') }
    })
    expect(getSecret).toHaveBeenCalledTimes(1)
  })

  it('supports bearer and custom-header auth types', async () => {
    const bearer = await resolveChatConnection(
      makeDeps({
        readSettings: async () =>
          settingsView({
            ...externalBase,
            external: { ...externalBase.external, authType: 'bearer' }
          }),
        getSecret: async () => 'bearer-token'
      })
    )
    expect(bearer.headers).toEqual({ authorization: 'Bearer bearer-token' })

    const header = await resolveChatConnection(
      makeDeps({
        readSettings: async () =>
          settingsView({
            ...externalBase,
            external: {
              ...externalBase.external,
              authType: 'header',
              headerName: 'x-api-key'
            }
          }),
        getSecret: async () => 'header-secret'
      })
    )
    expect(header.headers).toEqual({ 'x-api-key': 'header-secret' })
  })

  it('rejects with CHAT_ENGINE_UNAVAILABLE when the secret is missing', async () => {
    await expect(
      resolveChatConnection(
        makeDeps({
          readSettings: async () => settingsView(externalBase),
          getSecret: async () => null
        })
      )
    ).rejects.toMatchObject({
      code: 'CHAT_ENGINE_UNAVAILABLE',
      action: 'openSettings'
    })
  })

  it('rejects when external mode is enabled but the url is missing', async () => {
    await expect(
      resolveChatConnection(
        makeDeps({
          readSettings: async () =>
            settingsView({
              ...externalBase,
              external: { ...externalBase.external, enabled: false, url: null }
            })
        })
      )
    ).rejects.toMatchObject({
      code: 'CHAT_ENGINE_UNAVAILABLE',
      action: 'openSettings'
    })
  })

  it('surfaces invalid external configuration as SETTINGS_INVALID', async () => {
    await expect(
      resolveChatConnection(
        makeDeps({
          readSettings: async () =>
            settingsView({
              ...externalBase,
              external: { ...externalBase.external, url: 'not-a-url' }
            }),
          getSecret: async () => 'secret'
        })
      )
    ).rejects.toMatchObject({ code: 'SETTINGS_INVALID' })
  })

  it('wraps unreadable secrets as CHAT_ENGINE_UNAVAILABLE with actionable message', async () => {
    await expect(
      resolveChatConnection(
        makeDeps({
          readSettings: async () => settingsView(externalBase),
          getSecret: async () => {
            throw new Error('safeStorage unavailable')
          }
        })
      )
    ).rejects.toMatchObject({
      code: 'CHAT_ENGINE_UNAVAILABLE',
      action: 'openSettings'
    })
  })
})
