import { describe, expect, it, vi } from 'vitest'
import type {
  ModelInfo,
  PermissionRequest,
  PermissionSavedInfo,
  Project,
  SessionInfo,
  SessionMessageInfo,
  TokenUsageInfo
} from '@opencode/client'
import type { ChatConnectionInfo } from '../connection'
import {
  createChatGateway,
  normalizeChatError,
  type ChatGatewayClient
} from '../gateway'

/**
 * T007 命令网关（data-model.md §SessionView/§MessageView/§PermissionRequestView/§SavedPermissionView）：
 * SDK 2.4.3 封装与展示模型映射；输入校验；错误规范化（CHAT_* 码）。
 * 通过注入 fake client 验证参数透传与映射，不触网。
 */

const TOKENS: TokenUsageInfo = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }

function sessionInfo(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    location: { directory: 'D:/ws/a' },
    title: '会话',
    cost: 0,
    tokens: TOKENS,
    time: { created: 1, updated: 2 },
    ...overrides
  }
}

function makeClient(): ChatGatewayClient {
  return {
    session: {
      list: async () => ({ data: [], cursor: {} }),
      create: async () => sessionInfo(),
      get: async () => sessionInfo(),
      update: async () => undefined,
      remove: async () => undefined,
      active: async () => ({}),
      prompt: async () => ({}),
      interrupt: async () => ({ interrupted: true }),
      switchModel: async () => undefined,
      switchAgent: async () => undefined
    },
    message: { list: async () => ({ data: [], cursor: {} }) },
    permission: {
      request: { list: async () => ({ location: { directory: 'D:/ws/a' }, data: [] }) },
      reply: async () => undefined,
      saved: { list: async () => [], remove: async () => undefined }
    },
    project: { list: async () => [] }
  }
}

const CONNECTION: ChatConnectionInfo = {
  baseUrl: 'http://127.0.0.1:4096',
  headers: { authorization: 'Basic abc' }
}

/** T049：引擎 model.default 返回的模型（ModelInfo 最小结构）。 */
function engineModelInfo(overrides: Partial<ModelInfo> = {}): ModelInfo {
  return {
    id: 'echo',
    modelID: 'echo',
    providerID: 'riccon-mock',
    name: 'Echo',
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 1 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 128_000, output: 4_096 },
    ...overrides
  }
}

/** 给 fake client 挂 model.default（list 保留 T044 展示名解析所需表面）。 */
function withModelDefault(
  client: ChatGatewayClient,
  options: { data?: ModelInfo | null; reject?: boolean } = {}
): ReturnType<typeof vi.fn> {
  const modelDefault = vi.fn(async () => {
    if (options.reject === true) {
      throw new Error('model.default unavailable')
    }
    return {
      location: { directory: 'D:/ws/a' },
      data: options.data === undefined ? engineModelInfo() : options.data
    }
  })
  client.model = {
    list: async () => ({ location: { directory: 'D:/ws/a' }, data: [] }),
    default: modelDefault as unknown as NonNullable<ChatGatewayClient['model']>['default']
  }
  return modelDefault
}

function makeGateway(client: ChatGatewayClient = makeClient()) {
  const getConnection = vi.fn(async () => CONNECTION)
  const createClient = vi.fn(async (_connection: ChatConnectionInfo) => client)
  return {
    gateway: createChatGateway({ getConnection, createClient }),
    client,
    getConnection,
    createClient
  }
}

function httpError(status: number): Error {
  return Object.assign(new Error(`UnexpectedStatus: ${status}`), { cause: { status } })
}

describe('chat gateway — sessions', () => {
  it('maps session list with filters, active status and cursor', async () => {
    const client = makeClient()
    const list = vi.spyOn(client.session, 'list')
    list.mockResolvedValueOnce({
      data: [
        sessionInfo({ id: 'ses_busy', time: { created: 1, updated: 2, busy: 3 } }),
        sessionInfo({
          id: 'ses_arch',
          title: '',
          time: { created: 4, updated: 5, archived: 6 }
        })
      ],
      cursor: { next: 'cursor_2' }
    })
    const active = vi.spyOn(client.session, 'active')
    active.mockResolvedValueOnce({ ses_busy: { type: 'running' } })

    const { gateway, createClient, getConnection } = makeGateway(client)
    const page = await gateway.listSessions({ directory: 'D:/ws/a', search: '会话', archived: false })

    expect(list).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      search: '会话',
      archived: false,
      order: 'desc',
      limit: 50
    })
    expect(getConnection).toHaveBeenCalledTimes(1)
    expect(createClient).toHaveBeenCalledWith(CONNECTION)
    expect(page.cursor).toBe('cursor_2')
    expect(page.items).toHaveLength(2)
    expect(page.items[0]).toMatchObject({
      id: 'ses_busy',
      projectID: 'prj_1',
      directory: 'D:/ws/a',
      title: '会话',
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      status: 'busy'
    })
    expect(page.items[1]).toMatchObject({ status: 'idle', archived: true, title: '' })
  })

  it('still lists sessions when the active-status probe fails', async () => {
    const client = makeClient()
    const list = vi.spyOn(client.session, 'list')
    list.mockResolvedValueOnce({
      data: [sessionInfo()],
      cursor: {}
    })
    vi.spyOn(client.session, 'active').mockRejectedValueOnce(new Error('active unavailable'))

    const { gateway } = makeGateway(client)
    const page = await gateway.listSessions({ directory: 'D:/ws/a' })
    expect(list).toHaveBeenCalledWith({
      directory: 'D:/ws/a',
      order: 'desc',
      limit: 50,
      archived: false
    })
    expect(page.items[0]?.status).toBe('idle')
    expect(page.cursor).toBeNull()
  })

  it('rejects invalid list input before touching the engine', async () => {
    const client = makeClient()
    const { gateway, getConnection } = makeGateway(client)
    await expect(gateway.listSessions({ directory: '' })).rejects.toMatchObject({
      code: 'CHAT_INVALID_INPUT'
    })
    expect(getConnection).not.toHaveBeenCalled()
  })

  it('creates sessions with directory + trimmed title', async () => {
    const client = makeClient()
    const create = vi.spyOn(client.session, 'create')
    create.mockResolvedValueOnce(sessionInfo({ id: 'ses_new', title: '新会话' }))

    const { gateway } = makeGateway(client)
    const view = await gateway.createSession({ directory: 'D:/ws/a', title: '  新会话  ' })

    expect(create).toHaveBeenCalledWith({ location: { directory: 'D:/ws/a' }, title: '新会话' })
    expect(view.id).toBe('ses_new')
    expect(view.title).toBe('新会话')
  })

  it('rejects blank session titles', async () => {
    const { gateway } = makeGateway()
    await expect(
      gateway.createSession({ directory: 'D:/ws/a', title: '   ' })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
  })

  it('updates then re-reads the session snapshot', async () => {
    const client = makeClient()
    const update = vi.spyOn(client.session, 'update')
    const get = vi.spyOn(client.session, 'get')
    get.mockResolvedValueOnce(
      sessionInfo({ title: '重命名', time: { created: 1, updated: 9, archived: 10 } })
    )

    const { gateway } = makeGateway(client)
    const view = await gateway.updateSession({ sessionID: 'ses_1', title: '重命名', archived: true })

    expect(update).toHaveBeenCalledWith({ sessionID: 'ses_1', title: '重命名', archived: true })
    expect(get).toHaveBeenCalledWith({ sessionID: 'ses_1' })
    expect(view).toMatchObject({ title: '重命名', archived: true, updatedAt: 9 })
  })

  it('rejects update without any mutable field', async () => {
    const client = makeClient()
    const update = vi.spyOn(client.session, 'update')
    const { gateway } = makeGateway(client)
    await expect(gateway.updateSession({ sessionID: 'ses_1' })).rejects.toMatchObject({
      code: 'CHAT_INVALID_INPUT'
    })
    expect(update).not.toHaveBeenCalled()
  })

  it('gets a session by id with running status (T016 fallback)', async () => {
    const client = makeClient()
    const get = vi.spyOn(client.session, 'get')
    get.mockResolvedValueOnce(sessionInfo({ id: 'ses_x', title: '归档会话' }))
    const active = vi.spyOn(client.session, 'active')
    active.mockResolvedValueOnce({ ses_x: { type: 'running' } })

    const { gateway } = makeGateway(client)
    const view = await gateway.getSession({ sessionID: 'ses_x' })

    expect(get).toHaveBeenCalledWith({ sessionID: 'ses_x' })
    expect(view).toMatchObject({ id: 'ses_x', title: '归档会话', status: 'busy' })

    get.mockRejectedValueOnce(httpError(404))
    await expect(gateway.getSession({ sessionID: 'gone' })).rejects.toMatchObject({
      code: 'CHAT_SESSION_NOT_FOUND'
    })

    // 2.4.3 实测：session.get 可能以纯文本 "Session not found: <id>" 表达 404
    get.mockRejectedValueOnce(new Error('Session not found: gone'))
    await expect(gateway.getSession({ sessionID: 'gone' })).rejects.toMatchObject({
      code: 'CHAT_SESSION_NOT_FOUND'
    })
  })

  it('deletes sessions and maps 404 to CHAT_SESSION_NOT_FOUND', async () => {
    const client = makeClient()
    const remove = vi.spyOn(client.session, 'remove')
    const { gateway } = makeGateway(client)
    await expect(gateway.deleteSession({ sessionID: 'ses_1' })).resolves.toEqual({ ok: true })
    expect(remove).toHaveBeenCalledWith({ sessionID: 'ses_1' })

    remove.mockRejectedValueOnce(httpError(404))
    await expect(gateway.deleteSession({ sessionID: 'gone' })).rejects.toMatchObject({
      code: 'CHAT_SESSION_NOT_FOUND'
    })
  })
})

describe('chat gateway — engine default model (T049)', () => {
  it('fills the engine default model when creating without an explicit model', async () => {
    const client = makeClient()
    const modelDefault = withModelDefault(client)
    const create = vi.spyOn(client.session, 'create')
    create.mockResolvedValueOnce(sessionInfo({ id: 'ses_new' }))

    const { gateway } = makeGateway(client)
    const view = await gateway.createSession({ directory: 'D:/ws/a' })

    expect(create).toHaveBeenCalledWith({ location: { directory: 'D:/ws/a' } })
    expect(modelDefault).toHaveBeenCalledWith({ location: { directory: 'D:/ws/a' } })
    expect(view.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })
  })

  it('keeps the placeholder when model.default is empty', async () => {
    const client = makeClient()
    const modelDefault = withModelDefault(client, { data: null })
    vi.spyOn(client.session, 'create').mockResolvedValueOnce(sessionInfo())

    const { gateway } = makeGateway(client)
    const view = await gateway.createSession({ directory: 'D:/ws/a' })

    expect(modelDefault).toHaveBeenCalledTimes(1)
    expect(view.model).toBeUndefined()
  })

  it('does not fail session creation when model.default errors', async () => {
    const client = makeClient()
    withModelDefault(client, { reject: true })
    vi.spyOn(client.session, 'create').mockResolvedValueOnce(sessionInfo({ id: 'ses_ok' }))

    const { gateway } = makeGateway(client)
    const view = await gateway.createSession({ directory: 'D:/ws/a' })

    expect(view.id).toBe('ses_ok')
    expect(view.model).toBeUndefined()
  })

  it('skips model.default when the request or the engine already carries a model', async () => {
    const client = makeClient()
    const modelDefault = withModelDefault(client)
    const create = vi.spyOn(client.session, 'create')
    create.mockResolvedValue(sessionInfo({ model: { providerID: 'riccon-mock', id: 'echo' } }))
    const { gateway } = makeGateway(client)

    const requested = await gateway.createSession({
      directory: 'D:/ws/a',
      model: { providerID: 'openai', id: 'gpt-4o-mini' }
    })
    expect(modelDefault).not.toHaveBeenCalled()
    expect(requested.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })

    // 未传 model 但引擎已持久化 → 保留引擎值，不再查询默认
    const persisted = await gateway.createSession({ directory: 'D:/ws/a' })
    expect(modelDefault).not.toHaveBeenCalled()
    expect(persisted.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })
  })

  it('fills the engine default for listed sessions without a persisted model', async () => {
    const client = makeClient()
    const modelDefault = withModelDefault(client)
    vi.spyOn(client.session, 'list').mockResolvedValueOnce({
      data: [
        sessionInfo({ id: 'ses_explicit', model: { providerID: 'p', id: 'm1' } }),
        sessionInfo({ id: 'ses_default' })
      ],
      cursor: {}
    })

    const { gateway } = makeGateway(client)
    const page = await gateway.listSessions({ directory: 'D:/ws/a' })

    expect(modelDefault).toHaveBeenCalledTimes(1)
    expect(page.items[0]?.model).toEqual({ providerID: 'p', id: 'm1' })
    expect(page.items[1]?.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })
  })

  it('fills the engine default on a single session snapshot', async () => {
    const client = makeClient()
    const modelDefault = withModelDefault(client)
    vi.spyOn(client.session, 'get').mockResolvedValueOnce(sessionInfo({ id: 'ses_x' }))

    const { gateway } = makeGateway(client)
    const view = await gateway.getSession({ sessionID: 'ses_x' })

    expect(modelDefault).toHaveBeenCalledWith({ location: { directory: 'D:/ws/a' } })
    expect(view.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })
  })
})

describe('chat gateway — messages', () => {
  function messageFixtures(): SessionMessageInfo[] {
    return [
      {
        id: 'msg_user',
        type: 'user',
        time: { created: 10 },
        text: 'hi',
        files: [
          {
            data: 'eA==',
            mime: 'text/plain',
            source: { type: 'uri', uri: 'file:///D:/ws/a/n.txt' },
            name: 'n.txt'
          }
        ]
      },
      {
        id: 'msg_assistant',
        type: 'assistant',
        agent: 'build',
        model: { id: 'echo', providerID: 'riccon-mock' },
        time: { created: 11 },
        content: [
          { type: 'text', text: 'hello' },
          { type: 'reasoning', text: 'think', time: { created: 1, completed: 5 } },
          {
            type: 'tool',
            id: 't1',
            name: 'shell',
            state: {
              status: 'completed',
              input: { command: 'echo hi' },
              content: [{ type: 'text', text: 'out' }]
            },
            time: { created: 12, ran: 13, completed: 14 }
          },
          {
            type: 'tool',
            id: 't2',
            name: 'edit',
            state: {
              status: 'error',
              input: {},
              error: { type: 'tool_error', message: 'boom' }
            },
            time: { created: 15 }
          },
          {
            type: 'tool',
            id: 't3',
            name: 'read',
            state: { status: 'streaming', input: '{"path":' },
            time: { created: 16 }
          }
        ]
      },
      { id: 'msg_system', type: 'system', time: { created: 12 }, text: 'sys' },
      { id: 'msg_idle', type: 'idle', time: { created: 13 }, outcome: 'failed' },
      { id: 'msg_synthetic', type: 'synthetic', time: { created: 14 }, text: 'syn' },
      {
        id: 'msg_agent',
        type: 'agent-switched',
        time: { created: 15 },
        agent: 'build'
      },
      {
        id: 'msg_model',
        type: 'model-switched',
        time: { created: 16 },
        model: { id: 'echo', providerID: 'riccon-mock' }
      }
    ]
  }

  it('maps engine message union to MessageView parts/roles/outcome', async () => {
    const client = makeClient()
    const list = vi.spyOn(client.message, 'list')
    list.mockResolvedValueOnce({
      data: messageFixtures(),
      cursor: { previous: 'older', next: 'newer' }
    })

    const { gateway } = makeGateway(client)
    const page = await gateway.listMessages({ sessionID: 'ses_1' })

    expect(list).toHaveBeenCalledWith({ sessionID: 'ses_1', order: 'desc', limit: 50 })
    expect(page.cursor).toBe('newer')
    expect(page.hasMore).toBe(true)
    expect(page.items).toHaveLength(7)

    const [user, assistant, system, idle, synthetic, agent, model] = page.items

    expect(user).toMatchObject({ id: 'msg_user', role: 'user', createdAt: 10 })
    expect(user?.parts).toEqual([
      { type: 'text', text: 'hi' },
      { type: 'file', uri: 'file:///D:/ws/a/n.txt', name: 'n.txt', mime: 'text/plain' }
    ])

    expect(assistant).toMatchObject({ id: 'msg_assistant', role: 'assistant', createdAt: 11 })
    expect(assistant?.parts).toEqual([
      { type: 'text', text: 'hello' },
      { type: 'reasoning', text: 'think', completed: true },
      {
        type: 'tool',
        id: 't1',
        name: 'shell',
        status: 'completed',
        input: { command: 'echo hi' },
        output: 'out',
        startedAt: 13,
        completedAt: 14
      },
      {
        type: 'tool',
        id: 't2',
        name: 'edit',
        status: 'error',
        input: {},
        error: 'boom',
        startedAt: 15
      },
      {
        type: 'tool',
        id: 't3',
        name: 'read',
        status: 'streaming',
        input: '{"path":',
        startedAt: 16
      }
    ])

    expect(system).toMatchObject({ role: 'system', parts: [{ type: 'text', text: 'sys' }] })
    expect(idle).toMatchObject({ role: 'system', outcome: 'failed', parts: [] })
    expect(synthetic).toMatchObject({ role: 'system', parts: [{ type: 'text', text: 'syn' }] })
    // 003：切换消息由空占位升级为系统提示语义（data-model §ModelSwitchNotice）
    expect(agent).toMatchObject({
      role: 'system',
      parts: [{ type: 'text', text: '已切换 Agent 至 build' }]
    })
    expect(model).toMatchObject({
      role: 'system',
      parts: [{ type: 'text', text: '已切换模型至 echo' }]
    })
  })

  it('passes cursor and explicit limit through (cursor encodes order)', async () => {
    const client = makeClient()
    const list = vi.spyOn(client.message, 'list')
    const { gateway } = makeGateway(client)
    await gateway.listMessages({ sessionID: 'ses_1', cursor: 'c1', limit: 20 })
    expect(list).toHaveBeenCalledWith({ sessionID: 'ses_1', limit: 20, cursor: 'c1' })
  })

  it('maps message fetch 404 to CHAT_SESSION_NOT_FOUND', async () => {
    const client = makeClient()
    vi.spyOn(client.message, 'list').mockRejectedValueOnce(httpError(404))
    const { gateway } = makeGateway(client)
    await expect(gateway.listMessages({ sessionID: 'gone' })).rejects.toMatchObject({
      code: 'CHAT_SESSION_NOT_FOUND'
    })
  })
})

describe('chat gateway — 003 create with model/agent and switching', () => {
  it('passes model/agent through session.create', async () => {
    const client = makeClient()
    const create = vi.spyOn(client.session, 'create')
    const { gateway } = makeGateway(client)

    const view = await gateway.createSession({
      directory: 'D:/ws/a',
      title: '新会话',
      model: { providerID: 'riccon-mock', id: 'echo' },
      agent: 'build'
    })

    expect(create).toHaveBeenCalledWith({
      location: { directory: 'D:/ws/a' },
      title: '新会话',
      model: { providerID: 'riccon-mock', id: 'echo' },
      agent: 'build'
    })
    expect(view.id).toBe('ses_1')
  })

  it('switches model/agent then returns the refreshed session snapshot', async () => {
    const client = makeClient()
    const switchModel = vi.spyOn(client.session, 'switchModel')
    const switchAgent = vi.spyOn(client.session, 'switchAgent')
    const get = vi.spyOn(client.session, 'get').mockResolvedValue(
      sessionInfo({ model: { providerID: 'riccon-mock', id: 'echo' }, agent: 'build' })
    )
    const { gateway } = makeGateway(client)

    const switched = await gateway.switchModel({
      sessionID: 'ses_1',
      model: { providerID: 'riccon-mock', id: 'echo' }
    })
    expect(switchModel).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      model: { providerID: 'riccon-mock', id: 'echo' }
    })
    expect(get).toHaveBeenCalledWith({ sessionID: 'ses_1' })
    expect(switched.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })

    const agentSwitched = await gateway.switchAgent({ sessionID: 'ses_1', agent: 'build' })
    expect(switchAgent).toHaveBeenCalledWith({ sessionID: 'ses_1', agent: 'build' })
    expect(agentSwitched.agent).toBe('build')

    await expect(
      gateway.switchModel({ sessionID: 'ses_1', model: { providerID: 'p', id: '  ' } })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    await expect(
      gateway.switchAgent({ sessionID: 'ses_1', agent: '   ' })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
  })
})

describe('chat gateway — prompt / interrupt', () => {
  it('sends prompts with file URIs and delivery mode', async () => {
    const client = makeClient()
    const prompt = vi.spyOn(client.session, 'prompt')
    const { gateway } = makeGateway(client)

    const result = await gateway.sendPrompt({
      sessionID: 'ses_1',
      text: '你好',
      files: [{ path: 'D:/ws/a/n.txt', name: 'n.txt', size: 10 }],
      delivery: 'steer'
    })

    expect(result).toEqual({ accepted: true })
    expect(prompt).toHaveBeenCalledTimes(1)
    const input = prompt.mock.calls[0]?.[0]
    expect(input).toMatchObject({ sessionID: 'ses_1', text: '你好', delivery: 'steer' })
    expect(input?.files).toEqual([{ uri: new URL('file:///D:/ws/a/n.txt').href, name: 'n.txt' }])
  })

  it('omits files/delivery when not provided', async () => {
    const client = makeClient()
    const prompt = vi.spyOn(client.session, 'prompt')
    const { gateway } = makeGateway(client)
    await gateway.sendPrompt({ sessionID: 'ses_1', text: 'hi' })
    expect(prompt.mock.calls[0]?.[0]).toEqual({ sessionID: 'ses_1', text: 'hi' })
  })

  it('maps prompt 404 to CHAT_SESSION_NOT_FOUND', async () => {
    const client = makeClient()
    vi.spyOn(client.session, 'prompt').mockRejectedValueOnce(httpError(404))
    const { gateway } = makeGateway(client)
    await expect(gateway.sendPrompt({ sessionID: 'gone', text: 'x' })).rejects.toMatchObject({
      code: 'CHAT_SESSION_NOT_FOUND'
    })
  })

  it('interrupts and returns the engine interruption result', async () => {
    const client = makeClient()
    const interrupt = vi.spyOn(client.session, 'interrupt')
    const { gateway } = makeGateway(client)
    await expect(gateway.interrupt({ sessionID: 'ses_1' })).resolves.toEqual({ ok: true })
    expect(interrupt).toHaveBeenCalledWith({ sessionID: 'ses_1' })

    interrupt.mockResolvedValueOnce({ interrupted: false })
    await expect(gateway.interrupt({ sessionID: 'ses_1' })).resolves.toEqual({ ok: false })
  })
})

describe('chat gateway — permissions', () => {
  it('lists pending permission requests for a directory', async () => {
    const client = makeClient()
    const list = vi.spyOn(client.permission.request, 'list')
    const request: PermissionRequest = {
      id: 'per_1',
      sessionID: 'ses_1',
      action: 'shell',
      resources: ['echo hi'],
      message: '需要执行命令',
      source: { type: 'tool', messageID: 'msg_1', id: 'tool_1' }
    }
    list.mockResolvedValueOnce({ location: { directory: 'D:/ws/a' }, data: [request] })

    const { gateway } = makeGateway(client)
    const views = await gateway.listPendingPermissions({ directory: 'D:/ws/a' })

    expect(list).toHaveBeenCalledWith({ location: { directory: 'D:/ws/a' } })
    expect(views).toEqual([
      {
        id: 'per_1',
        sessionID: 'ses_1',
        action: 'shell',
        resources: ['echo hi'],
        message: '需要执行命令',
        source: { type: 'tool', messageID: 'msg_1', id: 'tool_1' },
        createdAt: 0
      }
    ])
  })

  it('replies to permission requests and maps 404 to CHAT_PERMISSION_NOT_FOUND', async () => {
    const client = makeClient()
    const reply = vi.spyOn(client.permission, 'reply')
    const { gateway } = makeGateway(client)

    await expect(
      gateway.replyPermission({
        sessionID: 'ses_1',
        requestID: 'per_1',
        decision: 'always',
        message: '允许'
      })
    ).resolves.toEqual({ ok: true })
    expect(reply).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      requestID: 'per_1',
      decision: 'always',
      message: '允许'
    })

    reply.mockRejectedValueOnce(httpError(404))
    await expect(
      gateway.replyPermission({ sessionID: 'ses_1', requestID: 'gone', decision: 'once' })
    ).rejects.toMatchObject({ code: 'CHAT_PERMISSION_NOT_FOUND' })
  })

  it('rejects invalid permission decisions before calling the engine', async () => {
    const client = makeClient()
    const reply = vi.spyOn(client.permission, 'reply')
    const { gateway } = makeGateway(client)
    await expect(
      gateway.replyPermission({
        sessionID: 'ses_1',
        requestID: 'per_1',
        decision: 'maybe' as never
      })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    expect(reply).not.toHaveBeenCalled()
  })

  it('resolves saved permission scope through project.list canonical match', async () => {
    const client = makeClient()
    const projects = vi.spyOn(client.project, 'list')
    const savedList = vi.spyOn(client.permission.saved, 'list')
    const project: Project = {
      id: 'prj_1',
      canonical: 'D:/ws/a',
      time: { created: 1, updated: 2, active: 3 },
      sandboxes: []
    }
    const saved: PermissionSavedInfo = {
      id: 'sav_1',
      projectID: 'prj_1',
      action: 'shell',
      resource: 'echo *',
      time: { created: 7, updated: 8 }
    }
    projects.mockResolvedValueOnce([project])
    savedList.mockResolvedValueOnce([saved])

    const { gateway } = makeGateway(client)
    const views = await gateway.listSavedPermissions({ directory: 'D:/ws/a/.' })

    expect(projects).toHaveBeenCalled()
    expect(savedList).toHaveBeenCalledWith({ projectID: 'prj_1' })
    expect(views).toEqual([
      {
        id: 'sav_1',
        projectID: 'prj_1',
        action: 'shell',
        resource: 'echo *',
        createdAt: 7,
        updatedAt: 8
      }
    ])
  })

  it('returns an empty saved list when no project matches the workspace', async () => {
    const client = makeClient()
    const savedList = vi.spyOn(client.permission.saved, 'list')
    vi.spyOn(client.project, 'list').mockResolvedValueOnce([
      { id: 'prj_other', canonical: 'D:/ws/other', time: { created: 1, updated: 1, active: 1 }, sandboxes: [] }
    ])
    const { gateway } = makeGateway(client)
    await expect(gateway.listSavedPermissions({ directory: 'D:/ws/a' })).resolves.toEqual([])
    expect(savedList).not.toHaveBeenCalled()
  })

  it('removes saved rules and maps 404 to CHAT_PERMISSION_NOT_FOUND', async () => {
    const client = makeClient()
    const remove = vi.spyOn(client.permission.saved, 'remove')
    const { gateway } = makeGateway(client)
    await expect(gateway.removeSavedPermission({ id: 'sav_1' })).resolves.toEqual({ ok: true })
    expect(remove).toHaveBeenCalledWith({ id: 'sav_1' })

    remove.mockRejectedValueOnce(httpError(404))
    await expect(gateway.removeSavedPermission({ id: 'gone' })).rejects.toMatchObject({
      code: 'CHAT_PERMISSION_NOT_FOUND'
    })
  })
})

describe('chat gateway — projects & errors', () => {
  it('lists projects as summaries', async () => {
    const client = makeClient()
    vi.spyOn(client.project, 'list').mockResolvedValueOnce([
      {
        id: 'prj_1',
        canonical: 'D:/ws/a',
        name: 'a',
        time: { created: 1, updated: 2, active: 3 },
        sandboxes: []
      }
    ])
    const { gateway } = makeGateway(client)
    await expect(gateway.listProjects()).resolves.toEqual([
      { id: 'prj_1', canonical: 'D:/ws/a', name: 'a' }
    ])
  })

  it('passes through connection resolution RErrors unchanged', async () => {
    const createClient = vi.fn()
    const gateway = createChatGateway({
      getConnection: async () => {
        throw {
          code: 'CHAT_ENGINE_UNAVAILABLE',
          message: '引擎尚未就绪',
          action: 'retry'
        }
      },
      createClient
    })
    await expect(gateway.listSessions({ directory: 'D:/ws/a' })).rejects.toMatchObject({
      code: 'CHAT_ENGINE_UNAVAILABLE'
    })
    expect(createClient).not.toHaveBeenCalled()
  })

  it('maps transport failures to CHAT_ENGINE_UNAVAILABLE and other failures to INTERNAL', async () => {
    const client = makeClient()
    vi.spyOn(client.session, 'list')
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new Error('unexpected schema'))
    const { gateway } = makeGateway(client)

    await expect(gateway.listSessions({ directory: 'D:/ws/a' })).rejects.toMatchObject({
      code: 'CHAT_ENGINE_UNAVAILABLE',
      action: 'retry'
    })
    await expect(gateway.listSessions({ directory: 'D:/ws/a' })).rejects.toMatchObject({
      code: 'INTERNAL'
    })
  })
})

describe('chat gateway — 003 usage snapshots', () => {
  it('maps SessionInfo.cost/tokens and assistant message cost/tokens', async () => {
    const client = makeClient()
    vi.spyOn(client.session, 'get').mockResolvedValueOnce(
      sessionInfo({
        cost: 0.5,
        tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } }
      })
    )
    const assistantUsage = {
      id: 'msg_usage',
      type: 'assistant',
      agent: 'build',
      model: { id: 'echo', providerID: 'riccon-mock' },
      time: { created: 20 },
      content: [{ type: 'text', text: 'hi' }],
      cost: 0.25,
      tokens: { input: 4, output: 2, reasoning: 1, cache: { read: 1, write: 0 } }
    }
    vi.spyOn(client.message, 'list').mockResolvedValueOnce({
      data: [assistantUsage],
      cursor: {}
    } as never)

    const { gateway } = makeGateway(client)
    const sessionView = await gateway.getSession({ sessionID: 'ses_1' })
    expect(sessionView.cost).toBe(0.5)
    expect(sessionView.tokens).toEqual({
      input: 10,
      output: 5,
      reasoning: 2,
      cacheRead: 3,
      cacheWrite: 1
    })

    const page = await gateway.listMessages({ sessionID: 'ses_1' })
    expect(page.items[0]?.cost).toBe(0.25)
    expect(page.items[0]?.tokens).toEqual({
      input: 4,
      output: 2,
      reasoning: 1,
      cacheRead: 1,
      cacheWrite: 0
    })
  })
})

describe('normalizeChatError — 003 T042 no-model guidance', () => {
  it('maps engine ModelNotSelectedError to MODEL_NOT_AVAILABLE with openSettings', () => {
    const error = normalizeChatError(new Error('No model is available for session ses_1'), {
      fallbackMessage: '发送消息失败'
    })
    expect(error).toMatchObject({ code: 'MODEL_NOT_AVAILABLE', action: 'openSettings' })
    expect(error.message).toContain('设置')
  })
})

describe('chat gateway — 003 T044 switch display names', () => {
  it('prefers directory names for model/agent switch messages and falls back to ids', async () => {
    const client = makeClient()
    Object.assign(client, {
      model: {
        list: async () =>
          ({
            location: {},
            data: [{ id: 'echo-b', name: 'Echo B', providerID: 'riccon-mock-b' }]
          }) as never
      },
      agent: {
        list: async () =>
          ({ location: {}, data: [{ id: 'build', name: 'Build' }] }) as never
      }
    })
    vi.spyOn(client.message, 'list').mockResolvedValueOnce({
      data: [
        {
          id: 'msg_model',
          type: 'model-switched',
          time: { created: 1 },
          model: { id: 'echo-b', providerID: 'riccon-mock-b' }
        },
        { id: 'msg_agent', type: 'agent-switched', time: { created: 2 }, agent: 'build' }
      ],
      cursor: {}
    } as never)

    const { gateway } = makeGateway(client)
    const page = await gateway.listMessages({ sessionID: 'ses_1' })
    expect(page.items[0]?.parts).toEqual([{ type: 'text', text: '已切换模型至 Echo B' }])
    expect(page.items[1]?.parts).toEqual([{ type: 'text', text: '已切换 Agent 至 Build' }])
  })

  it('falls back to ids when directory lookups are unavailable', async () => {
    const client = makeClient()
    vi.spyOn(client.message, 'list').mockResolvedValueOnce({
      data: [
        {
          id: 'msg_model',
          type: 'model-switched',
          time: { created: 1 },
          model: { id: 'echo-b', providerID: 'riccon-mock-b' }
        }
      ],
      cursor: {}
    } as never)
    const { gateway } = makeGateway(client)
    const page = await gateway.listMessages({ sessionID: 'ses_1' })
    expect(page.items[0]?.parts).toEqual([{ type: 'text', text: '已切换模型至 echo-b' }])
  })
})
