import { describe, expect, it } from 'vitest'
import type {
  AgentInfo,
  CredentialActivateInput,
  CredentialCreateInput,
  CredentialEntry,
  CredentialRemoveInput,
  IntegrationConnectExternalInput,
  IntegrationConnectKeyInput,
  IntegrationInfo,
  ModelInfo,
  ProviderGetInput,
  ProviderInfo
} from '@opencode/client'
import {
  MODEL_LIST_PAGE_SIZE,
  isRError,
  type RError
} from '@riccon/shared'
import {
  computeProviderStatus,
  createModelsGateway,
  defaultCredentialLabel,
  type ModelsGatewayClient
} from '../gateway'

/**
 * 003 T006/T007/T008：models gateway（fake SDK）
 * - Provider 四态聚合（data-model §状态机）与脱敏 CredentialView
 * - 扁平 ModelInfo → ModelView（enabled 叠加）与 AgentView 映射
 * - key/external 凭证新增（integration.connect.*）与 activate/remove、MODEL_* 错误映射
 */

const CONNECTION = { baseUrl: 'http://127.0.0.1:4096', headers: {} }

interface RecordedCalls {
  connectKey: unknown[]
  connectExternal: unknown[]
  activate: string[]
  remove: string[]
}

interface FakeState {
  providers: ProviderInfo[]
  integrations: IntegrationInfo[]
  models: ModelInfo[]
  agents: AgentInfo[]
  credentials: CredentialEntry[]
  failNext?: { target: 'provider.list' | 'model.list' | 'agent.list'; error: unknown }
}

function makeProvider(input: Partial<ProviderInfo> & { id: string }): ProviderInfo {
  return {
    name: input.id,
    activation: 'auto',
    package: 'test-provider',
    ...input
  }
}

function makeIntegration(
  input: Partial<IntegrationInfo> & { id: string }
): IntegrationInfo {
  return {
    name: input.id,
    methods: [],
    connections: [],
    ...input
  }
}

function makeModel(
  input: Partial<ModelInfo> & { id: string; providerID: string }
): ModelInfo {
  return {
    modelID: input.id.split('/').pop() ?? input.id,
    name: input.id,
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [{ input: 1, output: 2, cache: { read: 0.1, write: 0.2 } }],
    status: 'active',
    enabled: true,
    limit: { context: 128_000, output: 4096 },
    ...input
  }
}

function makeAgent(input: Partial<AgentInfo> & { id: string }): AgentInfo {
  return {
    name: input.id,
    request: { settings: {}, headers: {}, body: {} },
    mode: 'primary',
    hidden: false,
    permissions: {},
    ...input
  } as AgentInfo
}

function makeFakeClient(state: FakeState, calls: RecordedCalls): ModelsGatewayClient {
  const pickFailure = (target: string): void => {
    if (state.failNext?.target === target) {
      const error = state.failNext.error
      state.failNext = undefined
      throw error
    }
  }
  return {
    provider: {
      list: async () => {
        pickFailure('provider.list')
        return { location: {}, data: state.providers } as never
      },
      get: async ({ providerID }: ProviderGetInput) => {
        const provider = state.providers.find((item) => item.id === providerID)
        if (provider === undefined) {
          throw Object.assign(new Error(`Provider not found: ${providerID}`), { status: 404 })
        }
        return { location: {}, data: provider } as never
      }
    },
    model: {
      list: async () => {
        pickFailure('model.list')
        return { location: {}, data: state.models } as never
      }
    },
    agent: {
      list: async () => {
        pickFailure('agent.list')
        return { location: {}, data: state.agents } as never
      }
    },
    credential: {
      list: async () => state.credentials,
      create: async (input: CredentialCreateInput) => {
        const entry: CredentialEntry = {
          id: `cred_created_${state.credentials.length + 1}`,
          integrationID: input.integrationID,
          label: input.label ?? 'created',
          active: false,
          value: input.value
        }
        state.credentials.push(entry)
        return entry
      },
      activate: async ({ credentialID }: CredentialActivateInput) => {
        calls.activate.push(credentialID)
        const entry = state.credentials.find((item) => item.id === credentialID)
        if (entry === undefined) {
          throw Object.assign(new Error(`Credential not found: ${credentialID}`), { status: 404 })
        }
        entry.active = true
      },
      remove: async ({ credentialID }: CredentialRemoveInput) => {
        calls.remove.push(credentialID)
        const index = state.credentials.findIndex((item) => item.id === credentialID)
        if (index < 0) {
          throw Object.assign(new Error(`Credential not found: ${credentialID}`), { status: 404 })
        }
        state.credentials.splice(index, 1)
      }
    },
    integration: {
      list: async () => ({ location: {}, data: state.integrations }) as never,
      connect: {
        key: async (input: IntegrationConnectKeyInput) => {
          calls.connectKey.push(input)
          state.credentials.push({
            id: `cred_key_${state.credentials.length + 1}`,
            integrationID: input.integrationID,
            label: input.label ?? 'key',
            active: false,
            value: { type: 'key', key: input.key }
          })
        },
        external: async (input: IntegrationConnectExternalInput) => {
          calls.connectExternal.push(input)
          state.credentials.push({
            id: `cred_ext_${state.credentials.length + 1}`,
            integrationID: input.integrationID,
            label: input.label ?? 'external',
            active: false,
            value: { type: 'external', methodID: input.methodID }
          })
        }
      },
      oauth: {
        connect: async () => {
          throw new Error('oauth.connect not used in gateway tests')
        },
        status: async () => {
          throw new Error('oauth.status not used in gateway tests')
        },
        complete: async () => {
          throw new Error('oauth.complete not used in gateway tests')
        },
        cancel: async () => {
          throw new Error('oauth.cancel not used in gateway tests')
        }
      }
    }
  } as unknown as ModelsGatewayClient
}

function makeGateway(state: FakeState, calls: RecordedCalls) {
  return createModelsGateway({
    getConnection: async () => CONNECTION,
    createClient: async () => makeFakeClient(state, calls)
  })
}

async function expectRCode(action: Promise<unknown>, code: RError['code']): Promise<RError> {
  try {
    await action
  } catch (error) {
    expect(isRError(error)).toBe(true)
    const rerror = error as RError
    expect(rerror.code).toBe(code)
    return rerror
  }
  throw new Error(`expected RError ${code} to be thrown`)
}

function baseState(): FakeState {
  return {
    providers: [
      makeProvider({ id: 'free' }),
      makeProvider({ id: 'connected', integrationID: 'int_connected' }),
      makeProvider({ id: 'needs', activation: 'enabled', integrationID: 'int_needs' }),
      makeProvider({ id: 'off', activation: 'disabled', integrationID: 'int_connected' })
    ],
    integrations: [
      makeIntegration({
        id: 'int_connected',
        name: 'Connected Int',
        connections: [
          { type: 'credential', id: 'cred_1', label: 'Work', method: 'key' }
        ],
        methods: [
          {
            type: 'key',
            label: 'API Key',
            form: [
              { key: 'apiKey', type: 'string', title: 'API Key', required: true },
              { key: 'secretHidden', type: 'string', hidden: true }
            ]
          },
          { type: 'oauth', id: 'm_oauth', label: 'OAuth' },
          { type: 'external', id: 'm_ext', label: 'External' },
          { type: 'command', id: 'm_cmd', label: 'CLI Login', command: ['login'] },
          { type: 'env', names: ['ACME_TOKEN'] }
        ]
      }),
      makeIntegration({
        id: 'int_needs',
        name: 'Needs Int',
        connections: [
          {
            type: 'credential',
            id: 'cred_2',
            label: 'Old',
            method: 'oauth',
            status: { status: 'needs_auth', message: 'expired' }
          }
        ]
      })
    ],
    models: [],
    agents: [],
    credentials: [
      {
        id: 'cred_1',
        integrationID: 'int_connected',
        label: 'Work',
        active: true,
        // 明文 secret：必须永不进入视图/IPC/序列化输出
        value: { type: 'key', key: 'sk-test-riccon-secret-0123456789' }
      },
      {
        id: 'cred_2',
        integrationID: 'int_needs',
        label: 'Old',
        active: false,
        value: {
          type: 'oauth',
          methodID: 'm_oauth',
          refresh: 'refresh-secret',
          access: 'access-secret',
          expires: 1
        }
      }
    ]
  }
}

function emptyCalls(): RecordedCalls {
  return { connectKey: [], connectExternal: [], activate: [], remove: [] }
}

describe('T006 listProviders — 四态聚合与脱敏', () => {
  it('derives no-auth/connected/needs-auth/disabled and maps methods/fields/credentials', async () => {
    const state = baseState()
    state.providers.push(makeProvider({ id: 'orphan', integrationID: 'int_missing' }))
    const gateway = makeGateway(state, emptyCalls())

    const providers = await gateway.listProviders()
    const byID = new Map(providers.map((provider) => [provider.id, provider]))

    expect(byID.get('free')?.status).toBe('no-auth')
    expect(byID.get('free')?.integrationID).toBeUndefined()
    expect(byID.get('connected')?.status).toBe('connected')
    expect(byID.get('needs')?.status).toBe('needs-auth')
    expect(byID.get('off')?.status).toBe('disabled')
    expect(byID.get('orphan')?.status).toBe('needs-auth')

    const methods = byID.get('connected')?.methods ?? []
    expect(methods.map((method) => method.type)).toEqual([
      'key',
      'oauth',
      'external',
      'command',
      'env'
    ])
    const keyMethod = methods[0]
    expect(keyMethod?.methodID).toBeUndefined()
    expect(keyMethod?.fields?.map((field) => field.name)).toEqual(['apiKey'])
    expect(keyMethod?.fields?.[0]?.required).toBe(true)
    expect(methods[1]?.methodID).toBe('m_oauth')
    expect(methods[2]?.methodID).toBe('m_ext')
    expect(methods[3]?.methodID).toBe('m_cmd')
    expect(methods[4]?.label).toContain('ACME_TOKEN')

    expect(byID.get('connected')?.credentials).toEqual([
      { id: 'cred_1', integrationID: 'int_connected', label: 'Work', type: 'key', active: true }
    ])

    const serialized = JSON.stringify(providers)
    expect(serialized).not.toContain('sk-test-riccon-secret')
    expect(serialized).not.toContain('refresh-secret')
    expect(serialized).not.toContain('"value"')
  })
})

describe('T007 listModels / listAgents', () => {
  it('maps ModelInfo fields and overlays provider availability on enabled', async () => {
    const state = baseState()
    state.models = [
      makeModel({ id: 'free/m1', providerID: 'free' }),
      makeModel({ id: 'connected/m2', providerID: 'connected' }),
      makeModel({ id: 'needs/m3', providerID: 'needs' }),
      makeModel({ id: 'off/m4', providerID: 'off' }),
      makeModel({ id: 'connected/m5', providerID: 'connected', enabled: false }),
      makeModel({ id: 'ghost/m6', providerID: 'ghost' })
    ]
    const gateway = makeGateway(state, emptyCalls())

    const models = await gateway.listModels()
    const byID = new Map(models.map((model) => [model.id, model]))

    const free = byID.get('free/m1')
    expect(free?.enabled).toBe(true)
    expect(free?.providerName).toBe('free')
    expect(free?.contextLimit).toBe(128_000)
    expect(free?.outputLimit).toBe(4096)
    expect(free?.tools).toBe(true)
    expect(free?.inputModalities).toEqual(['text'])
    expect(free?.outputModalities).toEqual(['text'])
    expect(free?.cost).toEqual([{ input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0.2 }])
    expect(free?.status).toBe('active')
    expect(free?.modelID).toBe('m1')

    expect(byID.get('connected/m2')?.enabled).toBe(true)
    expect(byID.get('needs/m3')?.enabled).toBe(false)
    expect(byID.get('off/m4')?.enabled).toBe(false)
    expect(byID.get('connected/m5')?.enabled).toBe(false)
    expect(byID.get('ghost/m6')?.enabled).toBe(false)
  })

  it('caps the model payload at MODEL_LIST_PAGE_SIZE', async () => {
    const state = baseState()
    const overflow = MODEL_LIST_PAGE_SIZE + 25
    state.models = Array.from({ length: overflow }, (_, index) =>
      makeModel({ id: `free/m${index}`, providerID: 'free' })
    )
    const gateway = makeGateway(state, emptyCalls())

    const models = await gateway.listModels()
    expect(models).toHaveLength(MODEL_LIST_PAGE_SIZE)
  })

  it('maps agent mode/hidden for primary and subagent entries', async () => {
    const state = baseState()
    state.agents = [
      makeAgent({ id: 'build', name: 'Build', mode: 'primary', hidden: false }),
      makeAgent({ id: 'plan', name: 'Plan', mode: 'all', hidden: false }),
      makeAgent({ id: 'explore', name: 'Explore', mode: 'subagent', hidden: true })
    ]
    const gateway = makeGateway(state, emptyCalls())

    await expect(gateway.listAgents()).resolves.toEqual([
      { id: 'build', name: 'Build', mode: 'primary', hidden: false },
      { id: 'plan', name: 'Plan', mode: 'all', hidden: false },
      { id: 'explore', name: 'Explore', mode: 'subagent', hidden: true }
    ])
  })
})

describe('T008 createCredential — key', () => {
  it('connects a key, returns a sanitized view and activates by default', async () => {
    const state = baseState()
    const calls = emptyCalls()
    const gateway = makeGateway(state, calls)

    const view = await gateway.createCredential({
      providerID: 'connected',
      type: 'key',
      key: '  sk-test-riccon-0123456789  '
    })

    expect(calls.connectKey).toHaveLength(1)
    const connectInput = calls.connectKey[0] as {
      integrationID: string
      key: string
      label: string
    }
    expect(connectInput.integrationID).toBe('int_connected')
    expect(connectInput.key).toBe('sk-test-riccon-0123456789')
    expect(connectInput.label).toMatch(/^connected · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)

    expect(calls.activate).toEqual([view.id])
    expect(view.active).toBe(true)
    expect(view.type).toBe('key')
    expect(view.integrationID).toBe('int_connected')
    expect(JSON.stringify(view)).not.toContain('sk-test-riccon-0123456789')
    expect(JSON.stringify(view)).not.toContain('"value"')
  })

  it('honors activate=false and validates key/label/provider preconditions', async () => {
    const state = baseState()
    const calls = emptyCalls()
    const gateway = makeGateway(state, calls)

    const view = await gateway.createCredential({
      providerID: 'connected',
      type: 'key',
      key: 'sk-test-riccon-0123456789',
      label: '  工作账号  ',
      activate: false
    })
    expect(calls.activate).toEqual([])
    expect(view.active).toBe(false)
    expect(view.label).toBe('工作账号')

    await expectRCode(
      gateway.createCredential({ providerID: 'connected', type: 'key', key: 'short' }),
      'MODEL_INVALID_INPUT'
    )
    await expectRCode(
      gateway.createCredential({
        providerID: 'connected',
        type: 'key',
        key: 'sk-test-riccon-0123456789',
        label: 'x'.repeat(65)
      }),
      'MODEL_INVALID_INPUT'
    )
    await expectRCode(
      gateway.createCredential({ providerID: 'free', type: 'key', key: 'sk-test-riccon-0123456789' }),
      'MODEL_PROVIDER_NOT_FOUND'
    )
    await expectRCode(
      gateway.createCredential({
        providerID: 'ghost',
        type: 'key',
        key: 'sk-test-riccon-0123456789'
      }),
      'MODEL_PROVIDER_NOT_FOUND'
    )
  })
})

describe('T008 createCredential — external', () => {
  it('registers an external credential and requires a matching method', async () => {
    const state = baseState()
    const calls = emptyCalls()
    const gateway = makeGateway(state, calls)

    const view = await gateway.createCredential({
      providerID: 'connected',
      type: 'external',
      methodID: 'm_ext',
      label: '外部来源'
    })
    expect(calls.connectExternal).toHaveLength(1)
    expect(calls.connectExternal[0]).toMatchObject({
      integrationID: 'int_connected',
      methodID: 'm_ext',
      label: '外部来源'
    })
    expect(view.type).toBe('external')
    expect(view.active).toBe(true)

    await expectRCode(
      gateway.createCredential({
        providerID: 'connected',
        type: 'external',
        methodID: 'm_unknown'
      }),
      'MODEL_PROVIDER_NOT_FOUND'
    )
  })
})

describe('T008 activate/remove + error mapping', () => {
  it('activates and removes credentials; unknown ids map to MODEL_CREDENTIAL_INVALID', async () => {
    const state = baseState()
    const calls = emptyCalls()
    const gateway = makeGateway(state, calls)

    await expect(gateway.activateCredential({ credentialID: 'cred_1' })).resolves.toEqual({
      ok: true
    })
    expect(calls.activate).toEqual(['cred_1'])

    await expect(gateway.removeCredential({ credentialID: 'cred_1' })).resolves.toEqual({
      ok: true
    })
    expect(calls.remove).toEqual(['cred_1'])
    expect(state.credentials.find((entry) => entry.id === 'cred_1')).toBeUndefined()

    await expectRCode(
      gateway.activateCredential({ credentialID: 'cred_missing' }),
      'MODEL_CREDENTIAL_INVALID'
    )
    await expectRCode(
      gateway.removeCredential({ credentialID: 'cred_missing' }),
      'MODEL_CREDENTIAL_INVALID'
    )
    await expectRCode(
      gateway.activateCredential({ credentialID: '   ' }),
      'MODEL_INVALID_INPUT'
    )
  })

  it('maps transport failures to CHAT_ENGINE_UNAVAILABLE and sanitizes detail', async () => {
    const state = baseState()
    state.failNext = { target: 'provider.list', error: new TypeError('fetch failed') }
    const gateway = makeGateway(state, emptyCalls())

    const error = await expectRCode(gateway.listProviders(), 'CHAT_ENGINE_UNAVAILABLE')
    expect(error.action).toBe('retry')
    expect(error.detail).toContain('fetch failed')
  })

  it('exposes deterministic default credential labels', () => {
    const label = defaultCredentialLabel('Mock Provider', new Date(2026, 11, 2, 9, 5))
    expect(label).toBe('Mock Provider · 2026-12-02 09:05')
  })
})

describe('computeProviderStatus (data-model §状态机)', () => {
  it('prioritizes disabled and treats missing integrations as needs-auth', () => {
    const integration = makeIntegration({
      id: 'int_1',
      connections: [{ type: 'env', name: 'TOKEN' }]
    })
    expect(computeProviderStatus(makeProvider({ id: 'p' }), undefined)).toBe('no-auth')
    expect(
      computeProviderStatus(makeProvider({ id: 'p', activation: 'disabled', integrationID: 'int_1' }), integration)
    ).toBe('disabled')
    expect(
      computeProviderStatus(makeProvider({ id: 'p', integrationID: 'int_1' }), integration)
    ).toBe('connected')
    expect(
      computeProviderStatus(makeProvider({ id: 'p', integrationID: 'int_missing' }), undefined)
    ).toBe('needs-auth')
  })
})
