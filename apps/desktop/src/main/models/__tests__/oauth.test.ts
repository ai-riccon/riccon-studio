import { describe, expect, it } from 'vitest'
import type {
  CredentialActivateInput,
  CredentialEntry,
  IntegrationInfo,
  IntegrationOauthCancelInput,
  IntegrationOauthCompleteInput,
  IntegrationOauthConnectInput,
  IntegrationOauthStatusInput,
  ProviderGetInput,
  ProviderInfo
} from '@opencode/client'
import { OAUTH_ATTEMPT_MAX_MS, isRError, type RError } from '@riccon/shared'
import type { ModelsGatewayClient } from '../gateway'
import { createModelsOAuth, type ModelsOAuth } from '../oauth'

/**
 * 003 T009：OAuth 单并发状态机（fake SDK 全状态）
 * connect → pending → complete/failed/expired；cancel；本地兜底超时；重启丢弃；
 * 完成后确保凭证据存在并激活（引擎落凭证路径）。
 */

const CONNECTION = { baseUrl: 'http://127.0.0.1:4096', headers: {} }

interface OAuthState {
  status: 'pending' | 'complete' | 'failed' | 'expired'
  mode: 'auto' | 'code'
  expiresIn: number
  completeError?: unknown
  onComplete?: () => void
  provider?: ProviderInfo | null
  integration?: IntegrationInfo | null
  credentials: CredentialEntry[]
  attemptCounter: number
}

interface RecordedOAuthCalls {
  connect: unknown[]
  status: unknown[]
  complete: unknown[]
  cancel: unknown[]
  activate: string[]
}

interface Clock {
  value: number
}

function baseOAuthState(): OAuthState {
  return {
    status: 'pending',
    mode: 'auto',
    expiresIn: 60_000,
    credentials: [],
    attemptCounter: 0
  }
}

function defaultProvider(): ProviderInfo {
  return {
    id: 'p',
    name: 'Provider P',
    activation: 'auto',
    integrationID: 'int_1',
    package: 'test-provider'
  }
}

function defaultIntegration(): IntegrationInfo {
  return {
    id: 'int_1',
    name: 'Integration 1',
    methods: [{ type: 'oauth', id: 'm_oauth', label: 'OAuth' }],
    connections: []
  }
}

function oauthCredential(id: string, active = false): CredentialEntry {
  return {
    id,
    integrationID: 'int_1',
    label: 'OAuth',
    active,
    value: {
      type: 'oauth',
      methodID: 'm_oauth',
      refresh: 'refresh-secret-value',
      access: 'access-secret-value',
      expires: 42
    }
  }
}

function makeFakeOAuthClient(
  state: OAuthState,
  calls: RecordedOAuthCalls,
  clock: Clock
): ModelsGatewayClient {
  const provider = state.provider === null ? null : state.provider ?? defaultProvider()
  const integration = state.integration === null ? null : state.integration ?? defaultIntegration()

  const statusPayload = (): unknown => {
    const time = { created: clock.value, expires: clock.value + state.expiresIn }
    switch (state.status) {
      case 'pending':
        return { status: 'pending', time }
      case 'complete':
        return { status: 'complete', time }
      case 'failed':
        return { status: 'failed', message: 'denied', time }
      case 'expired':
        return { status: 'expired', time }
    }
  }

  return {
    provider: {
      list: async () => ({ location: {}, data: provider !== null ? [provider] : [] }) as never,
      get: async ({ providerID }: ProviderGetInput) => {
        if (provider === null || provider.id !== providerID) {
          throw Object.assign(new Error(`Provider not found: ${providerID}`), { status: 404 })
        }
        return { location: {}, data: provider } as never
      }
    },
    model: {
      list: async () => {
        throw new Error('model.list not used in oauth tests')
      }
    },
    agent: {
      list: async () => {
        throw new Error('agent.list not used in oauth tests')
      }
    },
    credential: {
      list: async () => state.credentials,
      create: async () => {
        throw new Error('credential.create not used in oauth tests')
      },
      activate: async ({ credentialID }: CredentialActivateInput) => {
        calls.activate.push(credentialID)
        const entry = state.credentials.find((item) => item.id === credentialID)
        if (entry === undefined) {
          throw Object.assign(new Error(`Credential not found: ${credentialID}`), { status: 404 })
        }
        entry.active = true
      },
      remove: async () => {
        throw new Error('credential.remove not used in oauth tests')
      }
    },
    integration: {
      list: async () =>
        ({ location: {}, data: integration !== null ? [integration] : [] }) as never,
      connect: {
        key: async () => {
          throw new Error('connect.key not used in oauth tests')
        },
        external: async () => {
          throw new Error('connect.external not used in oauth tests')
        }
      },
      oauth: {
        connect: async (input: IntegrationOauthConnectInput) => {
          calls.connect.push(input)
          state.attemptCounter += 1
          return {
            location: {},
            data: {
              attemptID: `att_${state.attemptCounter}`,
              url: 'https://auth.example.com/device',
              instructions: '打开浏览器完成授权后返回',
              mode: state.mode,
              time: { created: clock.value, expires: clock.value + state.expiresIn }
            }
          } as never
        },
        status: async (input: IntegrationOauthStatusInput) => {
          calls.status.push(input)
          const payload = statusPayload()
          // auto 模式由引擎在授权完成后落凭证；轮询到 complete 即可见
          if (state.status === 'complete') {
            state.onComplete?.()
          }
          return { location: {}, data: payload } as never
        },
        complete: async (input: IntegrationOauthCompleteInput) => {
          calls.complete.push(input)
          if (state.completeError !== undefined) {
            throw state.completeError
          }
          state.onComplete?.()
        },
        cancel: async (input: IntegrationOauthCancelInput) => {
          calls.cancel.push(input)
        }
      }
    }
  } as unknown as ModelsGatewayClient
}

function makeOAuth(
  state: OAuthState,
  calls: RecordedOAuthCalls,
  clock: Clock
): ModelsOAuth {
  return createModelsOAuth({
    getConnection: async () => CONNECTION,
    createClient: async () => makeFakeOAuthClient(state, calls, clock),
    now: () => clock.value
  })
}

function emptyCalls(): RecordedOAuthCalls {
  return { connect: [], status: [], complete: [], cancel: [], activate: [] }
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

describe('T009 connect', () => {
  it('creates a single attempt and returns a token-free view', async () => {
    const state = baseOAuthState()
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    const view = await oauth.connect({ providerID: 'p', methodID: 'm_oauth', label: '工作' })

    expect(view).toEqual({
      attemptID: 'att_1',
      integrationID: 'int_1',
      url: 'https://auth.example.com/device',
      instructions: '打开浏览器完成授权后返回',
      mode: 'auto',
      expiresAt: clock.value + state.expiresIn
    })
    expect(calls.connect[0]).toMatchObject({
      integrationID: 'int_1',
      methodID: 'm_oauth',
      label: '工作'
    })
    const serialized = JSON.stringify(view)
    expect(serialized).not.toContain('refresh-secret')
    expect(serialized).not.toContain('access-secret')
    expect(serialized).not.toContain('token')
  })

  it('defaults the credential label when omitted and preserves explicit labels (T043)', async () => {
    const defaultsState = baseOAuthState()
    const defaultsCalls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const defaultsOAuth = makeOAuth(defaultsState, defaultsCalls, clock)
    await defaultsOAuth.connect({ providerID: 'p', methodID: 'm_oauth' })
    expect((defaultsCalls.connect[0] as { label?: string }).label).toMatch(
      /^Provider P · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
    )

    const explicitState = baseOAuthState()
    const explicitCalls = emptyCalls()
    const explicitOAuth = makeOAuth(explicitState, explicitCalls, clock)
    await explicitOAuth.connect({ providerID: 'p', methodID: 'm_oauth', label: '我的账号' })
    expect((explicitCalls.connect[0] as { label?: string }).label).toBe('我的账号')
  })

  it('rejects a second concurrent attempt and unknown providers/methods', async () => {
    const state = baseOAuthState()
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })
    await expectRCode(
      oauth.connect({ providerID: 'p', methodID: 'm_oauth' }),
      'MODEL_OAUTH_FAILED'
    )
    expect(calls.connect).toHaveLength(1)

    const noProvider = makeOAuth(
      { ...baseOAuthState(), provider: null },
      emptyCalls(),
      clock
    )
    await expectRCode(
      noProvider.connect({ providerID: 'ghost', methodID: 'm_oauth' }),
      'MODEL_PROVIDER_NOT_FOUND'
    )

    const noMethod = makeOAuth(
      {
        ...baseOAuthState(),
        integration: { id: 'int_1', name: 'Int', methods: [], connections: [] }
      },
      emptyCalls(),
      clock
    )
    await expectRCode(
      noMethod.connect({ providerID: 'p', methodID: 'm_oauth' }),
      'MODEL_PROVIDER_NOT_FOUND'
    )
  })
})

describe('T009 status transitions', () => {
  it('keeps pending, then completes by activating the engine-created credential', async () => {
    const state = baseOAuthState()
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })
    await expect(oauth.status({ attemptID: 'att_1' })).resolves.toEqual({ status: 'pending' })
    expect(calls.status[0]).toMatchObject({ integrationID: 'int_1', attemptID: 'att_1' })

    state.status = 'complete'
    state.onComplete = () => {
      state.credentials.push(oauthCredential('cred_oauth_1', false))
    }
    await expect(oauth.status({ attemptID: 'att_1' })).resolves.toEqual({ status: 'complete' })
    expect(calls.activate).toEqual(['cred_oauth_1'])
    expect(state.credentials[0]?.active).toBe(true)

    // 完成后 attempt 丢弃
    await expectRCode(oauth.status({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')
  })

  it('drops the attempt on failed/expired and never activates', async () => {
    const failedState = baseOAuthState()
    const failedCalls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const failedOAuth = makeOAuth(failedState, failedCalls, clock)
    await failedOAuth.connect({ providerID: 'p', methodID: 'm_oauth' })
    failedState.status = 'failed'
    await expect(failedOAuth.status({ attemptID: 'att_1' })).resolves.toEqual({
      status: 'failed'
    })
    expect(failedCalls.activate).toEqual([])
    await expectRCode(failedOAuth.status({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')

    const expiredState = baseOAuthState()
    const expiredCalls = emptyCalls()
    const expiredOAuth = makeOAuth(expiredState, expiredCalls, clock)
    await expiredOAuth.connect({ providerID: 'p', methodID: 'm_oauth' })
    expiredState.status = 'expired'
    await expect(expiredOAuth.status({ attemptID: 'att_1' })).resolves.toEqual({
      status: 'expired'
    })
    await expectRCode(expiredOAuth.status({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')
  })

  it('enforces the local OAUTH_ATTEMPT_MAX_MS fallback without calling the engine', async () => {
    const state = baseOAuthState()
    state.expiresIn = OAUTH_ATTEMPT_MAX_MS * 2
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })
    clock.value += OAUTH_ATTEMPT_MAX_MS
    await expect(oauth.status({ attemptID: 'att_1' })).resolves.toEqual({ status: 'expired' })
    expect(calls.status).toEqual([])
    await expectRCode(oauth.status({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')
  })
})

describe('T009 complete', () => {
  it('submits the code in code mode and activates the created credential', async () => {
    const state = baseOAuthState()
    state.mode = 'code'
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })
    await expectRCode(
      oauth.complete({ attemptID: 'att_1' }),
      'MODEL_INVALID_INPUT'
    )
    expect(calls.complete).toEqual([])

    state.onComplete = () => {
      state.credentials.push(oauthCredential('cred_oauth_1', false))
    }
    await expect(
      oauth.complete({ attemptID: 'att_1', code: '  abc-123  ' })
    ).resolves.toEqual({ status: 'complete' })
    expect(calls.complete[0]).toMatchObject({ integrationID: 'int_1', attemptID: 'att_1', code: 'abc-123' })
    expect(calls.activate).toEqual(['cred_oauth_1'])
  })

  it('retains the attempt when the engine fails or no credential is produced', async () => {
    const state = baseOAuthState()
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)
    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })

    state.completeError = Object.assign(new Error('UnexpectedStatus: 400'), { status: 400 })
    await expectRCode(oauth.complete({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')

    state.completeError = undefined
    // 引擎完成但未落凭证（SDK 不暴露 token，main 无法补建）
    await expectRCode(oauth.complete({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')

    // attempt 仍保留：引擎后续落凭证后可重试成功
    state.onComplete = () => {
      state.credentials.push(oauthCredential('cred_oauth_2', false))
    }
    await expect(oauth.complete({ attemptID: 'att_1' })).resolves.toEqual({
      status: 'complete'
    })
    expect(calls.activate).toEqual(['cred_oauth_2'])
  })

  it('reuses the only existing oauth credential of the integration when it is not newly added', async () => {
    const state = baseOAuthState()
    state.credentials = [oauthCredential('cred_existing', false)]
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })
    state.status = 'complete'
    await expect(oauth.status({ attemptID: 'att_1' })).resolves.toEqual({ status: 'complete' })
    expect(calls.activate).toEqual(['cred_existing'])
  })
})

describe('T009 cancel / restart / sanitization', () => {
  it('cancels and discards the attempt', async () => {
    const state = baseOAuthState()
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const oauth = makeOAuth(state, calls, clock)

    await oauth.connect({ providerID: 'p', methodID: 'm_oauth' })
    await expect(oauth.cancel({ attemptID: 'att_1' })).resolves.toEqual({ ok: true })
    expect(calls.cancel[0]).toMatchObject({ integrationID: 'int_1', attemptID: 'att_1' })
    await expectRCode(oauth.status({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')
  })

  it('discards attempts on restart (new in-memory instance)', async () => {
    const state = baseOAuthState()
    const calls = emptyCalls()
    const clock: Clock = { value: 1_000 }
    const first = makeOAuth(state, calls, clock)
    await first.connect({ providerID: 'p', methodID: 'm_oauth' })

    const restarted = makeOAuth(state, emptyCalls(), clock)
    await expectRCode(restarted.status({ attemptID: 'att_1' }), 'MODEL_OAUTH_FAILED')
  })
})
