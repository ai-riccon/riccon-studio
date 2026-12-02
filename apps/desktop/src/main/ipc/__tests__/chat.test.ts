import { describe, expect, it, vi } from 'vitest'
import {
  IPC_INVOKE_CHANNELS,
  type ChatConnectionState,
  type ChatSnapshotView,
  type MessagePageView,
  type PermissionRequestView,
  type RError,
  type SessionPageView,
  type SessionView
} from '@riccon/shared'
import type { ChatGateway } from '../../chat/gateway'
import { IpcRegistry } from '../registry'
import { registerChatIpc, type ChatIpcDeps } from '../chat'

/**
 * T012 chat:* IPC 注册（contracts/ipc-contract.md）：
 * 通道全集、命令直通、chat:refresh 快照组合、错误透传、输入校验。
 */

const SESSION_PAGE: SessionPageView = {
  items: [
    {
      id: 'ses_1',
      projectID: 'prj_1',
      directory: 'D:/ws/a',
      title: '会话 1',
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      status: 'busy'
    },
    {
      id: 'ses_2',
      projectID: 'prj_1',
      directory: 'D:/ws/a',
      title: '会话 2',
      archived: false,
      createdAt: 3,
      updatedAt: 4,
      status: 'idle'
    }
  ],
  cursor: null
}

const MESSAGE_PAGE: MessagePageView = { items: [], cursor: null, hasMore: false }

const PENDING: PermissionRequestView[] = [
  { id: 'per_1', sessionID: 'ses_1', action: 'shell', resources: ['echo hi'], createdAt: 0 },
  { id: 'per_2', sessionID: 'ses_2', action: 'shell', resources: ['echo bye'], createdAt: 0 }
]

const CONNECTION: ChatConnectionState = { status: 'connected' }

function makeGateway(): ChatGateway & Record<string, ReturnType<typeof vi.fn>> {
  return {
    listSessions: vi.fn(async () => SESSION_PAGE),
    createSession: vi.fn(async () => SESSION_PAGE.items[0]!),
    switchModel: vi.fn(async () => SESSION_PAGE.items[1]!),
    switchAgent: vi.fn(async () => SESSION_PAGE.items[1]!),
    getSession: vi.fn(async () => {
      throw { code: 'CHAT_SESSION_NOT_FOUND', message: '会话不存在' } satisfies RError
    }),
    updateSession: vi.fn(async () => SESSION_PAGE.items[0]!),
    deleteSession: vi.fn(async () => ({ ok: true })),
    listMessages: vi.fn(async () => MESSAGE_PAGE),
    sendPrompt: vi.fn(async () => ({ accepted: true })),
    interrupt: vi.fn(async () => ({ ok: true })),
    listPendingPermissions: vi.fn(async () => PENDING),
    replyPermission: vi.fn(async () => ({ ok: true })),
    listSavedPermissions: vi.fn(async () => []),
    removeSavedPermission: vi.fn(async () => ({ ok: true })),
    listProjects: vi.fn(async () => [])
  }
}

function makeRegistry(deps?: Partial<ChatIpcDeps>) {
  const registry = new IpcRegistry({ handle: () => undefined })
  const gateway = makeGateway()
  const attachments = { pick: vi.fn(async () => []), validatePaths: vi.fn(async () => []) }
  registerChatIpc(registry, {
    gateway,
    attachments,
    eventBridge: { getState: () => CONNECTION },
    ...deps
  })
  return { registry, gateway, attachments }
}

function asError(value: unknown): RError {
  expect(typeof value).toBe('object')
  expect(value).not.toBeNull()
  return value as RError
}

describe('registerChatIpc — channel registration', () => {
  it('registers every chat:* contract channel and nothing else', () => {
    const { registry } = makeRegistry()
    const registered = new Set(registry.registeredChannels())
    const chatChannels = IPC_INVOKE_CHANNELS.filter((channel) => channel.startsWith('chat:'))
    for (const channel of chatChannels) {
      expect(registered.has(channel)).toBe(true)
    }
    for (const channel of registered) {
      expect(channel.startsWith('chat:')).toBe(true)
    }
  })
})

describe('registerChatIpc — command delegation', () => {
  it('forwards commands to the gateway with their payloads', async () => {
    const { registry, gateway } = makeRegistry()

    await expect(
      registry.dispatch('chat:listSessions', { directory: 'D:/ws/a', search: 'x' })
    ).resolves.toEqual(SESSION_PAGE)
    expect(gateway.listSessions).toHaveBeenCalledWith({ directory: 'D:/ws/a', search: 'x' })

    await expect(
      registry.dispatch('chat:createSession', { directory: 'D:/ws/a', title: '新会话' })
    ).resolves.toEqual(SESSION_PAGE.items[0])
    expect(gateway.createSession).toHaveBeenCalledWith({ directory: 'D:/ws/a', title: '新会话' })

    await expect(
      registry.dispatch('chat:updateSession', { sessionID: 'ses_1', archived: true })
    ).resolves.toEqual(SESSION_PAGE.items[0])
    expect(gateway.updateSession).toHaveBeenCalledWith({ sessionID: 'ses_1', archived: true })

    await expect(registry.dispatch('chat:deleteSession', { sessionID: 'ses_1' })).resolves.toEqual({
      ok: true
    })
    expect(gateway.deleteSession).toHaveBeenCalledWith({ sessionID: 'ses_1' })

    await expect(registry.dispatch('chat:listMessages', { sessionID: 'ses_1' })).resolves.toEqual(
      MESSAGE_PAGE
    )
    expect(gateway.listMessages).toHaveBeenCalledWith({ sessionID: 'ses_1' })

    await expect(
      registry.dispatch('chat:sendPrompt', { sessionID: 'ses_1', text: '你好' })
    ).resolves.toEqual({ accepted: true })
    expect(gateway.sendPrompt).toHaveBeenCalledWith({ sessionID: 'ses_1', text: '你好' })

    await expect(registry.dispatch('chat:interrupt', { sessionID: 'ses_1' })).resolves.toEqual({
      ok: true
    })
    expect(gateway.interrupt).toHaveBeenCalledWith({ sessionID: 'ses_1' })
  })

  it('forward permission commands and attachment picks', async () => {
    const { registry, gateway, attachments } = makeRegistry()

    await expect(
      registry.dispatch('chat:listPendingPermissions', { directory: 'D:/ws/a' })
    ).resolves.toEqual(PENDING)
    expect(gateway.listPendingPermissions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })

    await expect(
      registry.dispatch('chat:replyPermission', {
        sessionID: 'ses_1',
        requestID: 'per_1',
        decision: 'once'
      })
    ).resolves.toEqual({ ok: true })
    expect(gateway.replyPermission).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      requestID: 'per_1',
      decision: 'once'
    })

    await expect(
      registry.dispatch('chat:listSavedPermissions', { directory: 'D:/ws/a' })
    ).resolves.toEqual([])
    expect(gateway.listSavedPermissions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })

    await expect(registry.dispatch('chat:removeSavedPermission', { id: 'sav_1' })).resolves.toEqual({
      ok: true
    })
    expect(gateway.removeSavedPermission).toHaveBeenCalledWith({ id: 'sav_1' })

    await expect(
      registry.dispatch('chat:pickAttachments', { workspacePath: 'D:/ws/a' })
    ).resolves.toEqual([])
    expect(attachments.pick).toHaveBeenCalledWith('D:/ws/a')
  })

  it('exposes the event bridge connection state', async () => {
    const { registry } = makeRegistry()
    await expect(registry.dispatch('chat:getConnection', undefined)).resolves.toEqual(CONNECTION)
  })
})

describe('registerChatIpc — chat:refresh snapshot', () => {
  it('composes sessions, active messages, pending permissions and connection', async () => {
    const { registry, gateway } = makeRegistry()
    const snapshot = (await registry.dispatch('chat:refresh', {
      directory: 'D:/ws/a',
      sessionID: 'ses_1'
    })) as ChatSnapshotView

    expect(gateway.listSessions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(gateway.listPendingPermissions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(gateway.listMessages).toHaveBeenCalledWith({ sessionID: 'ses_1' })

    expect(snapshot.workspacePath).toBe('D:/ws/a')
    expect(snapshot.sessions).toEqual(SESSION_PAGE)
    expect(snapshot.pendingPermissionCounts).toEqual({ ses_1: 1, ses_2: 1 })
    expect(snapshot.connection).toEqual(CONNECTION)
    expect(snapshot.activeSession?.session.id).toBe('ses_1')
    expect(snapshot.activeSession?.messages).toEqual(MESSAGE_PAGE)
    expect(snapshot.activeSession?.pendingPermissions.map((request) => request.id)).toEqual([
      'per_1'
    ])
  })

  it('returns null activeSession without sessionID or when the session is not listed', async () => {
    const { registry, gateway } = makeRegistry()
    const withoutSession = (await registry.dispatch('chat:refresh', {
      directory: 'D:/ws/a'
    })) as ChatSnapshotView
    expect(withoutSession.activeSession).toBeNull()
    expect(gateway.listMessages).not.toHaveBeenCalled()

    const missing = (await registry.dispatch('chat:refresh', {
      directory: 'D:/ws/a',
      sessionID: 'ses_gone'
    })) as ChatSnapshotView
    expect(missing.activeSession).toBeNull()
  })

  it('falls back to getSession when the target is outside the first page (T016)', async () => {
    const { registry, gateway } = makeRegistry()
    const archived: SessionView = {
      ...SESSION_PAGE.items[0]!,
      id: 'ses_arch',
      title: '归档会话',
      archived: true
    }
    vi.mocked(gateway.getSession).mockResolvedValueOnce(archived)

    const snapshot = (await registry.dispatch('chat:refresh', {
      directory: 'D:/ws/a',
      sessionID: 'ses_arch'
    })) as ChatSnapshotView

    expect(gateway.getSession).toHaveBeenCalledWith({ sessionID: 'ses_arch' })
    expect(gateway.listMessages).toHaveBeenCalledWith({ sessionID: 'ses_arch' })
    expect(snapshot.activeSession?.session.id).toBe('ses_arch')
    expect(snapshot.activeSession?.session.archived).toBe(true)
  })

  it('returns null activeSession when the session vanishes during refresh (concurrent delete)', async () => {
    const { registry, gateway } = makeRegistry()
    vi.mocked(gateway.listMessages).mockRejectedValueOnce({
      code: 'CHAT_SESSION_NOT_FOUND',
      message: '会话不存在'
    } satisfies RError)

    const snapshot = (await registry.dispatch('chat:refresh', {
      directory: 'D:/ws/a',
      sessionID: 'ses_1'
    })) as ChatSnapshotView
    expect(snapshot.activeSession).toBeNull()
  })

  it('rejects malformed refresh input with CHAT_INVALID_INPUT', async () => {
    const { registry } = makeRegistry()
    const error = asError(await registry.dispatch('chat:refresh', {}))
    expect(error.code).toBe('CHAT_INVALID_INPUT')
  })
})

describe('registerChatIpc — 003 default model and switching', () => {
  const enabledModel = { providerID: 'riccon-mock', id: 'echo' }

  it('injects an enabled default model into chat:createSession', async () => {
    const models = {
      resolveDefaultModel: vi.fn(async () => ({ model: enabledModel, fallback: false })),
      isModelAvailable: vi.fn(async () => true),
      isAgentAvailable: vi.fn(async () => true)
    }
    const { registry, gateway } = makeRegistry({ models })

    await registry.dispatch('chat:createSession', { directory: 'D:/ws/a' })
    expect(gateway.createSession).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      model: enabledModel
    })
  })

  it('falls back with defaultModelFallback when the configured model is unavailable', async () => {
    const models = {
      resolveDefaultModel: vi.fn(async () => ({ model: null, fallback: true })),
      isModelAvailable: vi.fn(async () => false),
      isAgentAvailable: vi.fn(async () => false)
    }
    const { registry, gateway } = makeRegistry({ models })

    const result = (await registry.dispatch('chat:createSession', {
      directory: 'D:/ws/a'
    })) as SessionView & { defaultModelFallback?: boolean }
    expect(gateway.createSession).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(result.defaultModelFallback).toBe(true)
  })

  it('validates switch targets with MODEL_NOT_AVAILABLE and delegates valid ones', async () => {
    const models = {
      resolveDefaultModel: vi.fn(async () => ({ model: null, fallback: false })),
      isModelAvailable: vi.fn(async (model: { providerID: string; id: string }) =>
        model.providerID === 'riccon-mock' && model.id === 'echo'
      ),
      isAgentAvailable: vi.fn(async (agent: string) => agent === 'build')
    }
    const { registry, gateway } = makeRegistry({ models })

    const switched = (await registry.dispatch('chat:switchModel', {
      sessionID: 'ses_1',
      model: enabledModel
    })) as SessionView
    expect(switched.id).toBe(SESSION_PAGE.items[1]!.id)
    expect(gateway.switchModel).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      model: enabledModel
    })

    const missingModel = asError(
      await registry.dispatch('chat:switchModel', {
        sessionID: 'ses_1',
        model: { providerID: 'riccon-mock', id: 'missing' }
      })
    )
    expect(missingModel.code).toBe('MODEL_NOT_AVAILABLE')

    await registry.dispatch('chat:switchAgent', { sessionID: 'ses_1', agent: 'build' })
    expect(gateway.switchAgent).toHaveBeenCalledWith({ sessionID: 'ses_1', agent: 'build' })

    const missingAgent = asError(
      await registry.dispatch('chat:switchAgent', { sessionID: 'ses_1', agent: 'explore' })
    )
    expect(missingAgent.code).toBe('MODEL_NOT_AVAILABLE')

    const malformed = asError(
      await registry.dispatch('chat:switchModel', {
        sessionID: 'ses_1',
        model: { providerID: 'riccon-mock' }
      })
    )
    expect(malformed.code).toBe('CHAT_INVALID_INPUT')
  })
})

describe('registerChatIpc — error passthrough', () => {
  it('returns RError unchanged and does not leak exceptions', async () => {
    const gateway = makeGateway()
    const rerror: RError = {
      code: 'CHAT_ENGINE_UNAVAILABLE',
      message: '引擎尚未就绪',
      action: 'retry'
    }
    vi.mocked(gateway.listSessions).mockRejectedValueOnce(rerror)
    const { registry } = makeRegistry({ gateway })

    const result = asError(await registry.dispatch('chat:listSessions', { directory: 'D:/ws/a' }))
    expect(result).toEqual(rerror)
  })
})
