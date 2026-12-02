import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  APP_SETTINGS_SCHEMA_VERSION,
  createDefaultAppSettings,
  type AppSettingsModels,
  type AppSettingsPatch,
  type AppSettingsView
} from '../engine'
import {
  COST_DISPLAY_DECIMALS,
  MODEL_LIST_PAGE_SIZE,
  OAUTH_ATTEMPT_MAX_MS,
  OAUTH_POLL_INTERVAL_MS,
  type AgentView,
  type AuthMethodView,
  type ChatEvent,
  type ChatSwitchAgentInput,
  type ChatSwitchModelInput,
  type CreateCredentialInput,
  type CredentialView,
  type FormFieldView,
  type MessageView,
  type ModelCostView,
  type ModelView,
  type OAuthAttemptView,
  type OAuthCompleteInput,
  type OAuthConnectInput,
  type OAuthStatusInput,
  type OAuthStatusView,
  type ProviderAuthStatus,
  type ProviderView,
  type SessionEvent,
  type SessionEventKind,
  type StepEvent,
  type TokenUsageView,
  type UsageEvent
} from '../chat'

/**
 * 003 T001/T002：模型目录、凭证、OAuth、用量与默认模型设置契约
 * （data-model.md §实体与视图类型 / §常量；contracts/ipc-contract.md §类型与错误契约）。
 * 断言以可赋值性/行为/往返序列化为主；键集合断言用于「凭证不含 secret」的编译期约束。
 */

describe('003 constants (data-model §常量)', () => {
  it('exposes the oauth windows and cost precision', () => {
    expect(OAUTH_POLL_INTERVAL_MS).toBe(500)
    expect(OAUTH_ATTEMPT_MAX_MS).toBe(300_000)
    expect(COST_DISPLAY_DECIMALS).toBe(4)
    // 003 T007（B1 R3 裁决）：模型列表一次拉取上限
    expect(MODEL_LIST_PAGE_SIZE).toBe(500)
  })
})

describe('provider/auth/credential views', () => {
  it('covers provider four-state status and activation', () => {
    expectTypeOf<ProviderAuthStatus>().toEqualTypeOf<
      'no-auth' | 'connected' | 'needs-auth' | 'disabled'
    >()
    expectTypeOf<ProviderView['activation']>().toEqualTypeOf<'auto' | 'enabled' | 'disabled'>()

    const provider: ProviderView = {
      id: 'riccon-mock',
      name: 'Riccon Mock',
      activation: 'auto',
      status: 'connected',
      integrationID: 'int_1',
      methods: [
        {
          type: 'key',
          label: 'API Key',
          fields: [{ name: 'key', type: 'password', label: 'Key', required: true }]
        }
      ],
      credentials: [
        { id: 'cred_1', integrationID: 'int_1', label: '默认', type: 'key', active: true }
      ]
    }
    expect(provider.status).toBe('connected')
    expect(JSON.parse(JSON.stringify(provider))).toEqual(provider)

    const noAuth: ProviderView = {
      id: 'local',
      name: 'Local',
      activation: 'enabled',
      status: 'no-auth',
      methods: [],
      credentials: []
    }
    expect(noAuth.integrationID).toBeUndefined()
  })

  it('covers the five auth method types and form fields', () => {
    expectTypeOf<AuthMethodView['type']>().toEqualTypeOf<
      'key' | 'oauth' | 'external' | 'command' | 'env'
    >()

    const field: FormFieldView = {
      name: 'region',
      type: 'select',
      label: '区域',
      required: false,
      options: ['cn', 'global']
    }
    expect(field.options).toContain('cn')

    const oauthMethod: AuthMethodView = { type: 'oauth', methodID: 'm_1', label: 'OAuth' }
    expectTypeOf<AuthMethodView['fields']>().toEqualTypeOf<FormFieldView[] | undefined>()
    expect(oauthMethod.fields).toBeUndefined()
  })

  it('keeps credentials sanitized (exact key set, no secret value)', () => {
    expectTypeOf<keyof CredentialView>().toEqualTypeOf<
      'id' | 'integrationID' | 'label' | 'type' | 'active'
    >()
    expectTypeOf<CredentialView['type']>().toEqualTypeOf<'key' | 'oauth' | 'external'>()

    const credential: CredentialView = {
      id: 'cred_1',
      integrationID: 'int_1',
      label: '工作账号',
      type: 'oauth',
      active: false
    }
    const serialized = JSON.stringify(credential)
    expect(serialized).not.toContain('"value"')
    expect(serialized).not.toContain('secret')
  })
})

describe('model/agent views', () => {
  it('covers ModelView capabilities, limits, cost and enabled flag', () => {
    const cost: ModelCostView = { input: 0.5, output: 1.5, cacheRead: 0.1, cacheWrite: 0.2 }
    const model: ModelView = {
      id: 'riccon-mock/mock-1',
      modelID: 'mock-1',
      providerID: 'riccon-mock',
      providerName: 'Riccon Mock',
      name: 'Mock 1',
      tools: true,
      inputModalities: ['text'],
      outputModalities: ['text'],
      contextLimit: 128_000,
      outputLimit: 8_192,
      cost: [cost],
      status: 'active',
      enabled: true
    }
    expectTypeOf<ModelView['status']>().toEqualTypeOf<
      'alpha' | 'beta' | 'deprecated' | 'active'
    >()
    expect(model.cost[0]?.cacheRead).toBe(0.1)
    expect(JSON.parse(JSON.stringify(model))).toEqual(model)
  })

  it('covers AgentView mode/hidden flags', () => {
    expectTypeOf<AgentView['mode']>().toEqualTypeOf<'primary' | 'all' | 'subagent'>()
    const agent: AgentView = { id: 'build', name: 'Build', mode: 'primary', hidden: false }
    const subagent: AgentView = { id: 'explore', name: 'Explore', mode: 'subagent', hidden: true }
    expect([agent.mode, subagent.mode]).toEqual(['primary', 'subagent'])
    expect(subagent.hidden).toBe(true)
  })
})

describe('oauth views and inputs', () => {
  it('covers attempt fields (auth url only, no tokens) and status union', () => {
    expectTypeOf<keyof OAuthAttemptView>().toEqualTypeOf<
      'attemptID' | 'integrationID' | 'url' | 'instructions' | 'mode' | 'expiresAt'
    >()
    expectTypeOf<OAuthAttemptView['mode']>().toEqualTypeOf<'auto' | 'code'>()
    expectTypeOf<OAuthStatusView['status']>().toEqualTypeOf<
      'pending' | 'complete' | 'failed' | 'expired'
    >()

    const attempt: OAuthAttemptView = {
      attemptID: 'att_1',
      integrationID: 'int_1',
      url: 'https://auth.example.com/device',
      instructions: '在浏览器完成授权',
      mode: 'code',
      expiresAt: Date.now() + OAUTH_ATTEMPT_MAX_MS
    }
    expect(attempt.url.startsWith('https://')).toBe(true)
    expect(JSON.stringify(attempt)).not.toContain('token')
  })

  it('covers oauth connect/status/complete inputs', () => {
    const connect: OAuthConnectInput = { providerID: 'p', methodID: 'm_1', label: '工作' }
    const status: OAuthStatusInput = { attemptID: 'att_1' }
    const complete: OAuthCompleteInput = { attemptID: 'att_1', code: 'abc' }
    const autoComplete: OAuthCompleteInput = { attemptID: 'att_1' }

    expect(connect.methodID).toBe('m_1')
    expect(status.attemptID).toBe('att_1')
    expect(complete.code).toBe('abc')
    expect(autoComplete.code).toBeUndefined()
  })
})

describe('usage events and session extensions', () => {
  it('covers TokenUsageView fields and UsageEvent in the ChatEvent union', () => {
    expectTypeOf<keyof TokenUsageView>().toEqualTypeOf<
      'input' | 'output' | 'reasoning' | 'cacheRead' | 'cacheWrite'
    >()

    const tokens: TokenUsageView = {
      input: 100,
      output: 50,
      reasoning: 20,
      cacheRead: 10,
      cacheWrite: 5
    }
    const usage: UsageEvent = { type: 'usage', sessionID: 'ses_1', cost: 0.0123, tokens }
    expect(usage.type).toBe('usage')
    expect(usage.tokens.input).toBe(100)

    const asChatEvent: ChatEvent = usage
    expect(asChatEvent.type).toBe('usage')
    expect(JSON.parse(JSON.stringify(asChatEvent))).toEqual(asChatEvent)
  })

  it('extends SessionEventKind with model/agent and carries switch payloads', () => {
    expectTypeOf<'model'>().toMatchTypeOf<SessionEventKind>()
    expectTypeOf<'agent'>().toMatchTypeOf<SessionEventKind>()

    const modelSwitch: SessionEvent = {
      type: 'session',
      sessionID: 'ses_1',
      kind: 'model',
      model: { providerID: 'p', id: 'm1' }
    }
    const agentSwitch: SessionEvent = {
      type: 'session',
      sessionID: 'ses_1',
      kind: 'agent',
      agent: 'build'
    }
    expect(modelSwitch.model?.id).toBe('m1')
    expect(agentSwitch.agent).toBe('build')
    expect(JSON.parse(JSON.stringify([modelSwitch, agentSwitch]))).toEqual([
      modelSwitch,
      agentSwitch
    ])
  })

  it('carries usage on steps and messages (optional)', () => {
    const tokens: TokenUsageView = {
      input: 1,
      output: 2,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    }
    const step: StepEvent = {
      type: 'step',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      phase: 'ended',
      cost: 0.5,
      tokens
    }
    const bareStep: StepEvent = {
      type: 'step',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      phase: 'started'
    }
    expect(step.tokens?.output).toBe(2)
    expect(bareStep.cost).toBeUndefined()

    const message: MessageView = {
      id: 'msg_1',
      role: 'assistant',
      createdAt: 1,
      parts: [{ type: 'text', text: 'hi' }],
      cost: 0.25,
      tokens
    }
    expect(message.cost).toBe(0.25)
    expect(message.tokens?.input).toBe(1)
  })
})

describe('003 request inputs', () => {
  it('covers CreateCredentialInput key/external variants', () => {
    const key: CreateCredentialInput = {
      providerID: 'p',
      type: 'key',
      key: 'sk-test-riccon-0123456789',
      label: '默认',
      activate: true
    }
    const external: CreateCredentialInput = {
      providerID: 'p',
      type: 'external',
      methodID: 'm_ext'
    }
    expect(key.type).toBe('key')
    expect(external.type).toBe('external')
    if (external.type === 'external') {
      expect(external.methodID).toBe('m_ext')
      expect(external.label).toBeUndefined()
    }
  })

  it('covers chat switch inputs', () => {
    const switchModel: ChatSwitchModelInput = {
      sessionID: 'ses_1',
      model: { providerID: 'p', id: 'm1' }
    }
    const switchAgent: ChatSwitchAgentInput = { sessionID: 'ses_1', agent: 'build' }
    expect(switchModel.model.providerID).toBe('p')
    expect(switchAgent.agent).toBe('build')
  })
})

describe('default model setting (data-model §DefaultModelSetting)', () => {
  it('createDefaultAppSettings exposes models.defaultModel=null without schema bump', () => {
    const defaults = createDefaultAppSettings()
    expect(defaults.schemaVersion).toBe(APP_SETTINGS_SCHEMA_VERSION)
    expect(defaults.models).toEqual({ defaultModel: null })
  })

  it('AppSettingsView/Patch accept the models field', () => {
    const models: AppSettingsModels = {
      defaultModel: { providerID: 'p', id: 'm1' }
    }
    const patch: AppSettingsPatch = { models: { defaultModel: { providerID: 'p', id: 'm1' } } }
    expect(patch.models?.defaultModel?.id).toBe('m1')

    const defaults = createDefaultAppSettings()
    const view: AppSettingsView = {
      schemaVersion: defaults.schemaVersion,
      update: defaults.update,
      privacy: defaults.privacy,
      engine: defaults.engine,
      externalServer: {
        enabled: defaults.externalServer.enabled,
        url: defaults.externalServer.url,
        authType: defaults.externalServer.authType,
        username: defaults.externalServer.username,
        headerName: defaults.externalServer.headerName,
        hasSecret: false
      },
      models
    }
    expect(view.models?.defaultModel?.providerID).toBe('p')

    const cleared: AppSettingsPatch = { models: { defaultModel: null } }
    expect(cleared.models?.defaultModel).toBeNull()
  })
})
