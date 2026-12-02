import { describe, expect, it, vi } from 'vitest'
import type { SessionGetInput, SessionSwitchAgentInput, SessionSwitchModelInput } from '@opencode/client'
import type { RError } from '@riccon/shared'
import { createChatGateway, type ChatGatewayClient } from '../gateway'

/**
 * 003 T028（main 端补缺）：switchModel/switchAgent 错误映射与竞态——
 * 切换后拿快照 404 → CHAT_SESSION_NOT_FOUND；传输错误 → CHAT_ENGINE_UNAVAILABLE；
 * 输入校验在 gateway 内完成（空 id/agent 不触达 SDK）。
 * 目标可用性（MODEL_NOT_AVAILABLE）在 IPC 层，已由 main/ipc/__tests__/chat.test.ts 覆盖。
 */

const CONNECTION = { baseUrl: 'http://127.0.0.1:4096', headers: {} }

function sessionInfo(): never {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    location: { directory: 'D:/ws/a' },
    title: '会话',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 }
  } as never
}

function makeClient(overrides: {
  switchModel?: (input: SessionSwitchModelInput) => Promise<void>
  switchAgent?: (input: SessionSwitchAgentInput) => Promise<void>
  get?: (input: SessionGetInput) => Promise<ReturnType<typeof sessionInfo>>
}): ChatGatewayClient {
  return {
    session: {
      list: async () => ({ data: [], cursor: {} }) as never,
      create: async () => sessionInfo(),
      get: overrides.get ?? (async () => sessionInfo()),
      update: async () => undefined,
      remove: async () => undefined,
      active: async () => ({}),
      prompt: async () => ({}),
      interrupt: async () => ({ interrupted: true }),
      switchModel: overrides.switchModel ?? (async () => undefined),
      switchAgent: overrides.switchAgent ?? (async () => undefined)
    },
    message: { list: async () => ({ data: [], cursor: {} }) as never },
    permission: {
      request: { list: async () => ({ location: {}, data: [] }) as never },
      reply: async () => undefined,
      saved: { list: async () => [], remove: async () => undefined }
    },
    project: { list: async () => [] }
  } as unknown as ChatGatewayClient
}

function gatewayWith(client: ChatGatewayClient) {
  return createChatGateway({
    getConnection: async () => CONNECTION,
    createClient: async () => client
  })
}

describe('chat gateway switchModel/switchAgent error mapping (003)', () => {
  it('maps a missing session snapshot after switch to CHAT_SESSION_NOT_FOUND', async () => {
    const client = makeClient({
      get: async () => {
        throw Object.assign(new Error('Session not found: ses_1'), { status: 404 })
      }
    })
    const gateway = gatewayWith(client)
    await expect(
      gateway.switchModel({ sessionID: 'ses_1', model: { providerID: 'p', id: 'm1' } })
    ).rejects.toMatchObject({ code: 'CHAT_SESSION_NOT_FOUND' })
    await expect(
      gateway.switchAgent({ sessionID: 'ses_1', agent: 'build' })
    ).rejects.toMatchObject({ code: 'CHAT_SESSION_NOT_FOUND' })
  })

  it('maps transport failures to CHAT_ENGINE_UNAVAILABLE', async () => {
    const client = makeClient({
      switchModel: async () => {
        throw new TypeError('fetch failed')
      },
      switchAgent: async () => {
        throw new TypeError('fetch failed')
      }
    })
    const gateway = gatewayWith(client)
    const modelError = (await gateway
      .switchModel({ sessionID: 'ses_1', model: { providerID: 'p', id: 'm1' } })
      .catch((error: RError) => error)) as RError
    expect(modelError.code).toBe('CHAT_ENGINE_UNAVAILABLE')
    expect(modelError.action).toBe('retry')

    const agentError = (await gateway
      .switchAgent({ sessionID: 'ses_1', agent: 'build' })
      .catch((error: RError) => error)) as RError
    expect(agentError.code).toBe('CHAT_ENGINE_UNAVAILABLE')
  })

  it('rejects malformed switch payloads before touching the SDK', async () => {
    const switchModel = vi.fn(async () => undefined)
    const switchAgent = vi.fn(async () => undefined)
    const gateway = gatewayWith(makeClient({ switchModel, switchAgent }))

    await expect(
      gateway.switchModel({ sessionID: 'ses_1', model: { providerID: 'p', id: '  ' } })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    await expect(
      gateway.switchAgent({ sessionID: 'ses_1', agent: '   ' })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    expect(switchModel).not.toHaveBeenCalled()
    expect(switchAgent).not.toHaveBeenCalled()
  })
})
