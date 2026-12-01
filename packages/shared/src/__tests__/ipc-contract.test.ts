import { describe, expect, expectTypeOf, it } from 'vitest'
import type {
  AttachmentRef,
  ChatConnectionState,
  ChatEvent,
  ChatEventBatch,
  ChatSnapshotView,
  DeliveryMode,
  MessagePageView,
  PermissionRequestView,
  SavedPermissionView,
  SessionPageView,
  SessionView,
  WorkspaceStateView
} from '../chat'
import {
  IPC_EVENT_CHANNELS,
  IPC_INVOKE_CHANNELS,
  isIpcEventChannel,
  isIpcInvokeChannel,
  type AssertAllIpcEventChannelsListed,
  type AssertAllIpcInvokeChannelsListed,
  type IpcInvokeMap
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
  'chat:getConnection'
] as const

const REQUIRED_EVENT_CHANNELS = [
  'engine:stateChanged',
  'update:progress',
  'app:error',
  'app:navigateSettings',
  'chat:events',
  'chat:connection'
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
    expectTypeOf<IpcInvokeMap['chat:createSession']['response']>().toEqualTypeOf<SessionView>()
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
