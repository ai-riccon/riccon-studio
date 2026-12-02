import { describe, expect, it, vi } from 'vitest'
import { isRError, type RError, type SessionView } from '@riccon/shared'
import type { ChatGateway } from '../../chat/gateway'
import { registerChatIpc } from '../chat'
import { IpcRegistry } from '../registry'

/**
 * 003 T021 默认模型注入/临时选择（data-model.md §默认模型解析、§DefaultModelSetting）：
 * - 无 request.model：settings 默认 enabled → 注入；失效 → 不注入 + defaultModelFallback=true
 * - request.model（无会话临时选择）：enabled → 直接使用且不读默认；不可用 → MODEL_NOT_AVAILABLE
 * - 响应类型 CreateSessionResult（defaultModelFallback 可选）
 */

const SESSION: SessionView = {
  id: 'ses_1',
  projectID: 'prj_1',
  directory: 'D:/ws/a',
  title: '会话',
  archived: false,
  createdAt: 1,
  updatedAt: 2,
  status: 'idle'
}

function makeRegistry(options: {
  resolveDefaultModel?: () => Promise<{
    model: { providerID: string; id: string } | null
    fallback: boolean
  }>
  isModelAvailable?: (model: { providerID: string; id: string }) => Promise<boolean>
  /** T049：网关在无 model 创建时回填的引擎默认（CreateSessionResult.model）。 */
  createSessionResult?: SessionView
} = {}) {
  const registry = new IpcRegistry({ handle: () => undefined })
  const gateway: ChatGateway & Record<string, ReturnType<typeof vi.fn>> = {
    listSessions: vi.fn(async () => ({ items: [], cursor: null })),
    createSession: vi.fn(async () => options.createSessionResult ?? SESSION),
    switchModel: vi.fn(async () => SESSION),
    switchAgent: vi.fn(async () => SESSION),
    getSession: vi.fn(async () => SESSION),
    updateSession: vi.fn(async () => SESSION),
    deleteSession: vi.fn(async () => ({ ok: true })),
    listMessages: vi.fn(async () => ({ items: [], cursor: null, hasMore: false })),
    sendPrompt: vi.fn(async () => ({ accepted: true })),
    interrupt: vi.fn(async () => ({ ok: true })),
    listPendingPermissions: vi.fn(async () => []),
    replyPermission: vi.fn(async () => ({ ok: true })),
    listSavedPermissions: vi.fn(async () => []),
    removeSavedPermission: vi.fn(async () => ({ ok: true })),
    listProjects: vi.fn(async () => [])
  }
  registerChatIpc(registry, {
    gateway,
    attachments: { pick: async () => [], validatePaths: async () => [] },
    eventBridge: { getState: () => ({ status: 'disconnected' as const }) },
    models: {
      resolveDefaultModel:
        options.resolveDefaultModel ?? (async () => ({ model: null, fallback: false })),
      isModelAvailable: options.isModelAvailable ?? (async () => true),
      isAgentAvailable: async () => true
    }
  })
  return { registry, gateway }
}

const MODEL = { providerID: 'riccon-mock', id: 'echo' }

describe('chat:createSession default model resolution (003)', () => {
  it('injects an enabled settings default model', async () => {
    const { registry, gateway } = makeRegistry({
      resolveDefaultModel: async () => ({ model: MODEL, fallback: false })
    })
    const result = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a'
    })) as SessionView & { defaultModelFallback?: boolean }

    expect(gateway.createSession).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      model: MODEL
    })
    expect(result.defaultModelFallback).toBeUndefined()
  })

  it('marks defaultModelFallback when the settings default is unavailable', async () => {
    const { registry, gateway } = makeRegistry({
      resolveDefaultModel: async () => ({ model: null, fallback: true })
    })
    const result = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a'
    })) as SessionView & { defaultModelFallback?: boolean }

    expect(gateway.createSession).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(result.defaultModelFallback).toBe(true)
  })

  it('surfaces the engine-resolved default model on fallback creation (T049)', async () => {
    // 网关在未传 model 时经引擎 model.default 回填 SessionView.model（gateway.test.ts）；
    // IPC 层须原样透出到 CreateSessionResult，renderer 头部/Composer 才能显示（US2 AC3）。
    const { registry } = makeRegistry({
      resolveDefaultModel: async () => ({ model: null, fallback: true }),
      createSessionResult: { ...SESSION, model: MODEL }
    })
    const result = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a'
    })) as SessionView & { defaultModelFallback?: boolean }

    expect(result.model).toEqual(MODEL)
    expect(result.defaultModelFallback).toBe(true)
  })

  it('omits model and fallback when no default is configured', async () => {
    const { registry, gateway } = makeRegistry()
    const result = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a'
    })) as SessionView & { defaultModelFallback?: boolean }
    expect(gateway.createSession).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(result.defaultModelFallback).toBeUndefined()
  })

  it('uses the temporary request model without consulting the settings default', async () => {
    const resolveDefaultModel = vi.fn(async () => ({ model: MODEL, fallback: false }))
    const isModelAvailable = vi.fn(async () => true)
    const { registry, gateway } = makeRegistry({ resolveDefaultModel, isModelAvailable })

    await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a',
      title: '临时',
      model: { providerID: 'openai', id: 'gpt-4o-mini' }
    })

    expect(gateway.createSession).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      title: '临时',
      model: { providerID: 'openai', id: 'gpt-4o-mini' }
    })
    expect(resolveDefaultModel).not.toHaveBeenCalled()
  })

  it('rejects unavailable temporary models with MODEL_NOT_AVAILABLE', async () => {
    const { registry, gateway } = makeRegistry({
      isModelAvailable: async (model) => model.id === 'echo'
    })
    const error = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a',
      model: { providerID: 'openai', id: 'missing' }
    })) as RError

    expect(isRError(error)).toBe(true)
    expect(error.code).toBe('MODEL_NOT_AVAILABLE')
    expect(gateway.createSession).not.toHaveBeenCalled()
  })

  it('rejects malformed request models with CHAT_INVALID_INPUT', async () => {
    const { registry, gateway } = makeRegistry()
    const error = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a',
      model: { providerID: 'riccon-mock' }
    })) as RError

    expect(error.code).toBe('CHAT_INVALID_INPUT')
    expect(gateway.createSession).not.toHaveBeenCalled()
  })
})
