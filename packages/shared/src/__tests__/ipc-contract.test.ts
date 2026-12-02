import { describe, expect, expectTypeOf, it } from 'vitest'
import type { AppSettingsPatch, AppSettingsView } from '../engine'
import type {
  AgentView,
  AttachmentRef,
  ChatConnectionState,
  ChatEvent,
  ChatEventBatch,
  ChatSnapshotView,
  ChatSwitchAgentInput,
  ChatSwitchModelInput,
  CreateCredentialInput,
  CreateScratchWorkspaceResult,
  CredentialView,
  DeliveryMode,
  MessagePageView,
  ModelView,
  OAuthAttemptView,
  OAuthStatusView,
  PermissionRequestView,
  ProviderView,
  SavedPermissionView,
  SessionPageView,
  SessionView,
  WorkspaceStateView
} from '../chat'
import type { FileFindResult, FileListResult, FilePreviewView, FileTarget } from '../files'
import {
  IPC_EVENT_CHANNELS,
  IPC_INVOKE_CHANNELS,
  isIpcEventChannel,
  isIpcInvokeChannel,
  type AssertAllIpcEventChannelsListed,
  type AssertAllIpcInvokeChannelsListed,
  type CreateSessionResult,
  type IpcEventMap,
  type IpcInvokeMap,
  type SettingsTab
} from '../ipc-contract'

/**
 * T004 IPC 契约（contracts/ipc-contract.md §调用通道/§事件通道）：
 * 通道只增不减；映射、常量清单与守卫函数必须同源。
 */

const REQUIRED_INVOKE_CHANNELS = [
  // 001 既有
  'settings:get',
  'settings:update',
  'privacy:setConsent',
  'engine:getState',
  'engine:restart',
  'engine:setMode',
  'engine:testConnection',
  'engine:checkCompat',
  'update:check',
  'update:install',
  'update:rollback',
  'update:apply',
  'app:getInfo',
  'app:openLogs',
  'workspaces:list',
  // 002 工作空间
  'workspaces:getState',
  'workspaces:openDialog',
  'workspaces:add',
  'workspaces:remove',
  'workspaces:setActive',
  'workspaces:setActiveSession',
  // 005 默认临时工作空间
  'workspaces:createScratch',
  // 002 会话与消息
  'chat:listSessions',
  'chat:createSession',
  'chat:updateSession',
  'chat:deleteSession',
  'chat:listMessages',
  'chat:sendPrompt',
  'chat:interrupt',
  'chat:refresh',
  // 002 权限
  'chat:listPendingPermissions',
  'chat:replyPermission',
  'chat:listSavedPermissions',
  'chat:removeSavedPermission',
  // 002 附件与连接
  'chat:pickAttachments',
  'chat:getConnection',
  // 003 模型目录
  'models:listProviders',
  'models:listModels',
  'models:listAgents',
  'models:createCredential',
  'models:activateCredential',
  'models:removeCredential',
  'models:oauthConnect',
  'models:oauthStatus',
  'models:oauthComplete',
  'models:oauthCancel',
  // 003 会话切换
  'chat:switchModel',
  'chat:switchAgent',
  // 004 工作区文件
  'files:list',
  'files:read',
  'files:find',
  'files:reveal',
  'files:open'
] as const

const REQUIRED_EVENT_CHANNELS = [
  'engine:stateChanged',
  'update:progress',
  'app:error',
  'app:navigateSettings',
  'chat:events',
  'chat:connection',
  'models:invalidate',
  // 004：菜单导航到工作区文件视图
  'app:navigateFiles'
] as const

describe('IPC channel registry (002 increment)', () => {
  it('keeps every required invoke channel registered without duplicates', () => {
    for (const channel of REQUIRED_INVOKE_CHANNELS) {
      expect(IPC_INVOKE_CHANNELS).toContain(channel)
    }
    expect(new Set(IPC_INVOKE_CHANNELS).size).toBe(IPC_INVOKE_CHANNELS.length)
  })

  it('keeps every required event channel registered without duplicates', () => {
    for (const channel of REQUIRED_EVENT_CHANNELS) {
      expect(IPC_EVENT_CHANNELS).toContain(channel)
    }
    expect(new Set(IPC_EVENT_CHANNELS).size).toBe(IPC_EVENT_CHANNELS.length)
  })

  it('keeps invoke and event channel namespaces disjoint', () => {
    const eventChannels = new Set<string>(IPC_EVENT_CHANNELS)
    for (const channel of IPC_INVOKE_CHANNELS) {
      expect(eventChannels.has(channel)).toBe(false)
    }
  })

  it('guards unknown channels and routes known ones correctly', () => {
    expect(isIpcInvokeChannel('chat:sendPrompt')).toBe(true)
    expect(isIpcInvokeChannel('chat:events')).toBe(false)
    expect(isIpcInvokeChannel('chat:unknown')).toBe(false)

    expect(isIpcEventChannel('chat:events')).toBe(true)
    expect(isIpcEventChannel('chat:connection')).toBe(true)
    expect(isIpcEventChannel('chat:sendPrompt')).toBe(false)
    expect(isIpcEventChannel('engine:unknown')).toBe(false)
  })

  it('keeps map/list/guard single-sourced (compile-time assertions)', () => {
    expectTypeOf<AssertAllIpcInvokeChannelsListed>().toBeNever()
    expectTypeOf<AssertAllIpcEventChannelsListed>().toBeNever()
  })
})

describe('IPC payload types (contracts/ipc-contract.md §类型)', () => {
  it('declares workspace channels with contract payloads', () => {
    const addRequest: IpcInvokeMap['workspaces:add']['request'] = { path: 'D:/ws/a' }
    expect(addRequest.path).toBe('D:/ws/a')

    const setActiveSession: IpcInvokeMap['workspaces:setActiveSession']['request'] = {
      workspacePath: 'D:/ws/a',
      sessionID: null
    }
    expect(setActiveSession.sessionID).toBeNull()

    expectTypeOf<IpcInvokeMap['workspaces:getState']['response']>().toEqualTypeOf<WorkspaceStateView>()
    expectTypeOf<IpcInvokeMap['workspaces:openDialog']['response']>().toEqualTypeOf<
      WorkspaceStateView | null
    >()
  })

  it('declares the 005 workspaces:createScratch channel (contracts §2)', () => {
    // request 为 undefined；response 为 { state, workspace }
    expectTypeOf<IpcInvokeMap['workspaces:createScratch']['request']>().toEqualTypeOf<undefined>()
    expectTypeOf<IpcInvokeMap['workspaces:createScratch']['response']>().toEqualTypeOf<
      CreateScratchWorkspaceResult
    >()
    expect(isIpcInvokeChannel('workspaces:createScratch')).toBe(true)
    expect(isIpcEventChannel('workspaces:createScratch')).toBe(false)
  })

  it('declares session/message channels with paged response types', () => {
    const listRequest: IpcInvokeMap['chat:listSessions']['request'] = {
      directory: 'D:/ws/a',
      search: '会话',
      archived: false,
      cursor: undefined,
      limit: 50
    }
    expect(listRequest.archived).toBe(false)

    const sendRequest: IpcInvokeMap['chat:sendPrompt']['request'] = {
      sessionID: 'ses_1',
      text: '你好',
      files: [{ path: 'D:/ws/a/note.txt', name: 'note.txt', size: 10 }],
      delivery: 'queue' satisfies DeliveryMode
    }
    expect(sendRequest.files?.[0]?.name).toBe('note.txt')

    expectTypeOf<IpcInvokeMap['chat:listSessions']['response']>().toEqualTypeOf<SessionPageView>()
    expectTypeOf<IpcInvokeMap['chat:listMessages']['response']>().toEqualTypeOf<MessagePageView>()
    expectTypeOf<IpcInvokeMap['chat:createSession']['response']>().toEqualTypeOf<CreateSessionResult>()
    expectTypeOf<IpcInvokeMap['chat:updateSession']['response']>().toEqualTypeOf<SessionView>()
    expectTypeOf<IpcInvokeMap['chat:refresh']['response']>().toEqualTypeOf<ChatSnapshotView>()
  })

  it('declares permission/attachment/connection channels', () => {
    const reply: IpcInvokeMap['chat:replyPermission']['request'] = {
      sessionID: 'ses_1',
      requestID: 'per_1',
      decision: 'once',
      message: '仅本次'
    }
    expect(reply.decision).toBe('once')

    expectTypeOf<
      IpcInvokeMap['chat:listPendingPermissions']['response']
    >().toEqualTypeOf<PermissionRequestView[]>()
    expectTypeOf<
      IpcInvokeMap['chat:listSavedPermissions']['response']
    >().toEqualTypeOf<SavedPermissionView[]>()
    expectTypeOf<IpcInvokeMap['chat:pickAttachments']['response']>().toEqualTypeOf<
      AttachmentRef[]
    >()
    expectTypeOf<IpcInvokeMap['chat:getConnection']['response']>().toEqualTypeOf<ChatConnectionState>()
  })

  it('declares event channel payloads', () => {
    expectTypeOf<IpcInvokeMap['chat:sendPrompt']['request']['text']>().toEqualTypeOf<string>()
    expectTypeOf<ChatEventBatch['events'][number]>().toEqualTypeOf<ChatEvent>()
    expectTypeOf<ChatEventBatch['seq']>().toEqualTypeOf<number>()
  })
})

describe('003 model channels (contracts/ipc-contract.md §模型目录/§会话切换)', () => {
  it('declares model catalog channels with contract payloads', () => {
    expectTypeOf<IpcInvokeMap['models:listProviders']['response']>().toEqualTypeOf<ProviderView[]>()
    expectTypeOf<IpcInvokeMap['models:listModels']['response']>().toEqualTypeOf<ModelView[]>()
    expectTypeOf<IpcInvokeMap['models:listAgents']['response']>().toEqualTypeOf<AgentView[]>()

    const keyInput: CreateCredentialInput = {
      providerID: 'p',
      type: 'key',
      key: 'sk-test-riccon-0123456789'
    }
    const createRequest: IpcInvokeMap['models:createCredential']['request'] = keyInput
    expect(createRequest.type).toBe('key')
    expectTypeOf<IpcInvokeMap['models:createCredential']['response']>().toEqualTypeOf<CredentialView>()

    expectTypeOf<IpcInvokeMap['models:oauthConnect']['response']>().toEqualTypeOf<OAuthAttemptView>()
    expectTypeOf<IpcInvokeMap['models:oauthStatus']['response']>().toEqualTypeOf<OAuthStatusView>()
    const statusInput: IpcInvokeMap['models:oauthStatus']['request'] = { attemptID: 'att_1' }
    expect(statusInput.attemptID).toBe('att_1')
  })

  it('accepts the temporary model on chat:createSession and types the fallback flag', () => {
    const request: IpcInvokeMap['chat:createSession']['request'] = {
      directory: 'D:/ws/a',
      model: { providerID: 'riccon-mock', id: 'echo' }
    }
    expect(request.model?.id).toBe('echo')
    expectTypeOf<CreateSessionResult['defaultModelFallback']>().toEqualTypeOf<
      boolean | undefined
    >()
    const fallback: CreateSessionResult = {
      id: 'ses_1',
      projectID: 'prj_1',
      directory: 'D:/ws/a',
      title: '会话',
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      status: 'idle',
      defaultModelFallback: true
    }
    expect(fallback.defaultModelFallback).toBe(true)
  })

  it('declares chat switch channels returning the updated SessionView', () => {
    const modelInput: ChatSwitchModelInput = {
      sessionID: 'ses_1',
      model: { providerID: 'p', id: 'm1' }
    }
    const agentInput: ChatSwitchAgentInput = { sessionID: 'ses_1', agent: 'build' }
    const switchModel: IpcInvokeMap['chat:switchModel']['request'] = modelInput
    const switchAgent: IpcInvokeMap['chat:switchAgent']['request'] = agentInput
    expect(switchModel.model.id).toBe('m1')
    expect(switchAgent.agent).toBe('build')
    expectTypeOf<IpcInvokeMap['chat:switchModel']['response']>().toEqualTypeOf<SessionView>()
    expectTypeOf<IpcInvokeMap['chat:switchAgent']['response']>().toEqualTypeOf<SessionView>()
  })

  it('exposes payload-free models:invalidate and the models settings tab', () => {
    expectTypeOf<IpcEventMap['models:invalidate']>().toEqualTypeOf<Record<string, never>>()
    expectTypeOf<'models'>().toMatchTypeOf<SettingsTab>()
    expect(isIpcEventChannel('models:invalidate')).toBe(true)
    expect(isIpcInvokeChannel('models:invalidate')).toBe(false)
  })

  it('accepts models through settings:get/update payloads', () => {
    expectTypeOf<IpcInvokeMap['settings:get']['response']>().toEqualTypeOf<AppSettingsView>()
    const patch: AppSettingsPatch = {
      models: { defaultModel: { providerID: 'p', id: 'm1' } }
    }
    const updateRequest: IpcInvokeMap['settings:update']['request'] = patch
    expect(updateRequest.models?.defaultModel?.providerID).toBe('p')

    const cleared: IpcInvokeMap['settings:update']['request'] = {
      models: { defaultModel: null }
    }
    expect(cleared.models?.defaultModel).toBeNull()
  })
})

describe('004 file channels (contracts/ipc-contract.md §文件浏览与预览)', () => {
  it('declares files:* payloads from the shared file view types', () => {
    const listRequest: IpcInvokeMap['files:list']['request'] = { directory: 'D:/ws/a' }
    expect(listRequest.path).toBeUndefined()
    expectTypeOf<IpcInvokeMap['files:list']['response']>().toEqualTypeOf<FileListResult>()

    const readRequest: IpcInvokeMap['files:read']['request'] = {
      directory: 'D:/ws/a',
      path: 'src/main.ts'
    }
    expect(readRequest.path).toBe('src/main.ts')
    expectTypeOf<IpcInvokeMap['files:read']['response']>().toEqualTypeOf<FilePreviewView>()

    const findRequest: IpcInvokeMap['files:find']['request'] = {
      directory: 'D:/ws/a',
      query: 'main',
      limit: 20
    }
    expect(findRequest.limit).toBe(20)
    expectTypeOf<IpcInvokeMap['files:find']['response']>().toEqualTypeOf<FileFindResult>()

    const target: FileTarget = { directory: 'D:/ws/a', path: 'src/main.ts' }
    expectTypeOf<IpcInvokeMap['files:reveal']['request']>().toEqualTypeOf<FileTarget>()
    expectTypeOf<IpcInvokeMap['files:open']['request']>().toEqualTypeOf<FileTarget>()
    expectTypeOf<IpcInvokeMap['files:reveal']['response']>().toEqualTypeOf<{ ok: boolean }>()
    expectTypeOf<IpcInvokeMap['files:open']['response']>().toEqualTypeOf<{ ok: boolean }>()
    expect(target.path).toBe('src/main.ts')
  })

  it('exposes payload-free app:navigateFiles as an event channel only', () => {
    expectTypeOf<IpcEventMap['app:navigateFiles']>().toEqualTypeOf<Record<string, never>>()
    expect(isIpcEventChannel('app:navigateFiles')).toBe(true)
    expect(isIpcInvokeChannel('app:navigateFiles')).toBe(false)
    expect(isIpcInvokeChannel('files:list')).toBe(true)
    expect(isIpcEventChannel('files:list')).toBe(false)
  })
})
