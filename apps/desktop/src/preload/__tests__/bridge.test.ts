import { describe, expect, it, vi } from 'vitest'
import {
  IPC_INVOKE_CHANNELS,
  type AppSettingsPatch,
  type ChatConnectionState,
  type ChatEventBatch,
  type RError
} from '@riccon/shared'
import { createRicconBridge, type IpcInvoke, type IpcSubscribe } from '../bridge'

interface RecordedCall {
  channel: string
  payload: unknown
}

function makeInvoke(recorded: RecordedCall[], result: unknown = { ok: true }): IpcInvoke {
  return async (channel, payload) => {
    recorded.push({ channel, payload })
    return result
  }
}

const workspaceState = {
  workspaces: [],
  // 005：契约新增 scratchWorkspaces（类型要求；本测试不涉及 scratch 行为）
  scratchWorkspaces: [],
  activeWorkspacePath: null,
  activeSessionByWorkspace: {}
}

describe('createRicconBridge surface (contract-only exposure)', () => {
  it('maps every bridge method to exactly one contract channel', async () => {
    const recorded: RecordedCall[] = []
    const bridge = createRicconBridge(makeInvoke(recorded), () => () => undefined)

    // 001 表面
    await bridge.settings.get()
    await bridge.settings.update({ update: { autoCheck: false } } satisfies AppSettingsPatch)
    await bridge.privacy.setConsent({ telemetry: true })
    await bridge.engine.getState()
    await bridge.engine.restart()
    await bridge.engine.setMode({ mode: 'bundled' })
    await bridge.engine.testConnection({ url: 'http://127.0.0.1:4096', authType: 'basic', secret: 's' })
    await bridge.engine.checkCompat({ version: '1.2.3' })
    await bridge.update.check({ target: 'engine' })
    await bridge.update.install({ target: 'engine', version: '1.2.3' })
    await bridge.update.rollback()
    await bridge.update.apply()
    await bridge.app.getInfo()
    await bridge.app.openLogs()
    await bridge.workspaces.list()

    // 002 工作空间
    await bridge.workspaces.getState()
    await bridge.workspaces.openDialog()
    await bridge.workspaces.add({ path: 'D:/ws/a' })
    await bridge.workspaces.remove({ path: 'D:/ws/b' })
    await bridge.workspaces.setActive({ path: 'D:/ws/a' })
    await bridge.workspaces.setActiveSession({ workspacePath: 'D:/ws/a', sessionID: 'ses_1' })
    // 005：createScratch（无请求）
    await bridge.workspaces.createScratch()

    // 002 会话与消息
    await bridge.chat.listSessions({ directory: 'D:/ws/a', search: 'x', archived: false })
    await bridge.chat.createSession({ directory: 'D:/ws/a', title: '新会话' })
    await bridge.chat.updateSession({ sessionID: 'ses_1', title: '重命名' })
    await bridge.chat.deleteSession({ sessionID: 'ses_1' })
    await bridge.chat.listMessages({ sessionID: 'ses_1', limit: 50 })
    await bridge.chat.sendPrompt({ sessionID: 'ses_1', text: '你好', delivery: 'queue' })
    await bridge.chat.interrupt({ sessionID: 'ses_1' })
    await bridge.chat.refresh({ directory: 'D:/ws/a', sessionID: 'ses_1' })

    // 002 权限
    await bridge.chat.listPendingPermissions({ directory: 'D:/ws/a' })
    await bridge.chat.replyPermission({
      sessionID: 'ses_1',
      requestID: 'per_1',
      decision: 'always',
      message: '允许'
    })
    await bridge.chat.listSavedPermissions({ directory: 'D:/ws/a' })
    await bridge.chat.removeSavedPermission({ id: 'sav_1' })

    // 002 附件与连接
    await bridge.chat.pickAttachments({ workspacePath: 'D:/ws/a' })
    await bridge.chat.getConnection()

    // 003 模型目录、凭证与切换
    await bridge.models.listProviders()
    await bridge.models.listModels()
    await bridge.models.listAgents()
    await bridge.models.createCredential({
      providerID: 'p',
      type: 'key',
      key: 'sk-test-riccon-0123456789'
    })
    await bridge.models.activateCredential({ credentialID: 'cred_1' })
    await bridge.models.removeCredential({ credentialID: 'cred_1' })
    await bridge.models.oauthConnect({ providerID: 'p', methodID: 'm_1' })
    await bridge.models.oauthStatus({ attemptID: 'att_1' })
    await bridge.models.oauthComplete({ attemptID: 'att_1', code: 'code' })
    await bridge.models.oauthCancel({ attemptID: 'att_1' })
    await bridge.chat.switchModel({
      sessionID: 'ses_1',
      model: { providerID: 'p', id: 'm1' }
    })
    await bridge.chat.switchAgent({ sessionID: 'ses_1', agent: 'build' })

    // 004 工作区文件
    await bridge.files.list({ directory: 'D:/ws/a' })
    await bridge.files.read({ directory: 'D:/ws/a', path: 'src/main.ts' })
    await bridge.files.find({ directory: 'D:/ws/a', query: 'main', limit: 20 })
    await bridge.files.reveal({ directory: 'D:/ws/a', path: 'src/main.ts' })
    await bridge.files.open({ directory: 'D:/ws/a', path: 'src/main.ts' })

    const channels = recorded.map((call) => call.channel)
    // 005 T007：createScratch 已补桥，恢复全通道覆盖（003 D2 排除已移除）
    expect([...channels].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    expect(new Set(channels).size).toBe(IPC_INVOKE_CHANNELS.length)

    // 005：createScratch 无请求载荷
    const createScratchCall = recorded.find(
      (call) => call.channel === 'workspaces:createScratch'
    )
    expect(createScratchCall?.payload).toBeUndefined()

    const updateCall = recorded.find((call) => call.channel === 'settings:update')
    expect(updateCall?.payload).toEqual({ update: { autoCheck: false } })

    const openDialogCall = recorded.find((call) => call.channel === 'workspaces:openDialog')
    expect(openDialogCall?.payload).toBeUndefined()

    const sendPromptCall = recorded.find((call) => call.channel === 'chat:sendPrompt')
    expect(sendPromptCall?.payload).toEqual({
      sessionID: 'ses_1',
      text: '你好',
      delivery: 'queue'
    })

    const createCredentialCall = recorded.find(
      (call) => call.channel === 'models:createCredential'
    )
    expect(createCredentialCall?.payload).toEqual({
      providerID: 'p',
      type: 'key',
      key: 'sk-test-riccon-0123456789'
    })

    const switchModelCall = recorded.find((call) => call.channel === 'chat:switchModel')
    expect(switchModelCall?.payload).toEqual({
      sessionID: 'ses_1',
      model: { providerID: 'p', id: 'm1' }
    })

    const filesReadCall = recorded.find((call) => call.channel === 'files:read')
    expect(filesReadCall?.payload).toEqual({ directory: 'D:/ws/a', path: 'src/main.ts' })

    const filesFindCall = recorded.find((call) => call.channel === 'files:find')
    expect(filesFindCall?.payload).toEqual({ directory: 'D:/ws/a', query: 'main', limit: 20 })

    const zeroArgChannels = ['models:listProviders', 'models:listModels', 'models:listAgents']
    for (const channel of zeroArgChannels) {
      expect(recorded.find((call) => call.channel === channel)?.payload).toBeUndefined()
    }
  })

  it('subscribes to exactly the contract event channels and returns unsubscribe', () => {
    const subscriptions: Array<{
      channel: string
      unsubscribe: () => void
      listener: (payload: unknown) => void
    }> = []
    const unsubscribed: string[] = []
    const subscribe: IpcSubscribe = (channel, listener) => {
      const unsubscribe = (): void => {
        unsubscribed.push(channel)
      }
      subscriptions.push({ channel, unsubscribe, listener })
      return unsubscribe
    }
    const bridge = createRicconBridge(makeInvoke([]), subscribe)

    const listeners = {
      state: vi.fn(),
      progress: vi.fn(),
      error: vi.fn(),
      navigate: vi.fn(),
      chatEvents: vi.fn(),
      chatConnection: vi.fn(),
      modelsInvalidate: vi.fn(),
      navigateFiles: vi.fn()
    }
    const offState = bridge.onEngineStateChanged(listeners.state)
    bridge.onUpdateProgress(listeners.progress)
    bridge.onAppError(listeners.error)
    bridge.onNavigateSettings(listeners.navigate)
    bridge.onChatEvents(listeners.chatEvents)
    bridge.onChatConnection(listeners.chatConnection)
    bridge.onModelsInvalidate(listeners.modelsInvalidate)
    bridge.onNavigateFiles(listeners.navigateFiles)

    expect(subscriptions.map((item) => item.channel)).toEqual([
      'engine:stateChanged',
      'update:progress',
      'app:error',
      'app:navigateSettings',
      'chat:events',
      'chat:connection',
      'models:invalidate',
      'app:navigateFiles'
    ])

    subscriptions[3]?.listener({ tab: 'about' })
    expect(listeners.navigate).toHaveBeenCalledWith({ tab: 'about' })

    const batch: ChatEventBatch = {
      seq: 7,
      events: [{ type: 'text.delta', sessionID: 's', messageID: 'm', ordinal: 1, delta: 'hi' }]
    }
    subscriptions[4]?.listener(batch)
    expect(listeners.chatEvents).toHaveBeenCalledWith(batch)

    const connection: ChatConnectionState = { status: 'connected', reconnected: true }
    subscriptions[5]?.listener(connection)
    expect(listeners.chatConnection).toHaveBeenCalledWith(connection)

    subscriptions[6]?.listener({})
    expect(listeners.modelsInvalidate).toHaveBeenCalledTimes(1)

    subscriptions[7]?.listener({})
    expect(listeners.navigateFiles).toHaveBeenCalledTimes(1)

    offState()
    subscriptions[0]?.unsubscribe()
    expect(unsubscribed).toContain('engine:stateChanged')
  })

  it('passes through RError results unchanged', async () => {
    const rerror: RError = { code: 'ENGINE_START_FAILED', message: '引擎启动失败', action: 'retry' }
    const bridge = createRicconBridge(makeInvoke([], rerror), () => () => undefined)
    expect(await bridge.engine.getState()).toBe(rerror)
  })

  it('routes 002 workspace/chat commands to their contract channels', async () => {
    const recorded: RecordedCall[] = []
    const bridge = createRicconBridge(makeInvoke(recorded, workspaceState), () => () => undefined)

    const state = await bridge.workspaces.getState()
    expect(state).toEqual(workspaceState)

    await bridge.chat.refresh({ directory: 'D:/ws/a' })
    await bridge.chat.pickAttachments({ workspacePath: 'D:/ws/a' })

    expect(recorded).toEqual([
      { channel: 'workspaces:getState', payload: undefined },
      { channel: 'chat:refresh', payload: { directory: 'D:/ws/a' } },
      { channel: 'chat:pickAttachments', payload: { workspacePath: 'D:/ws/a' } }
    ])
  })
})
