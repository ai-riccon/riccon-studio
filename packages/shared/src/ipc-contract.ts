/**
 * IPC 契约（唯一来源：specs/001-desktop-shell/contracts/ipc-contract.md；
 * 002 增量：specs/002-workspace-chat-core/contracts/ipc-contract.md）。
 * 通道常量与载荷映射为同一事实的两种视图；下方断言保证「映射键 = 常量清单」双向无遗漏。
 */

import type {
  AppInfo,
  AppSettingsPatch,
  AppSettingsView,
  ConnectionTestResult,
  EngineCompatResult,
  EngineModeSwitchResult,
  EngineRuntimeState,
  ExternalServerInput,
  RError,
  UpdateCheckResult,
  UpdateInstallResult,
  UpdateProgress,
  UpdateRollbackResult,
  WorkspaceRef
} from './engine'
import type {
  AttachmentRef,
  ChatConnectionState,
  ChatEventBatch,
  ChatSnapshotView,
  DeliveryMode,
  MessagePageView,
  PermissionDecision,
  PermissionRequestView,
  SavedPermissionView,
  SessionPageView,
  SessionView,
  WorkspaceStateView
} from './chat'

export interface IpcInvokeMap {
  'settings:get': { request: undefined; response: AppSettingsView }
  'settings:update': { request: AppSettingsPatch; response: AppSettingsView }
  'privacy:setConsent': {
    request: { telemetry?: boolean; crashReporting?: boolean }
    response: AppSettingsView
  }
  'engine:getState': { request: undefined; response: EngineRuntimeState }
  'engine:restart': { request: undefined; response: EngineRuntimeState }
  'engine:setMode': {
    request: { mode: 'bundled' | 'external'; external?: ExternalServerInput }
    response: EngineModeSwitchResult
  }
  'engine:testConnection': { request: ExternalServerInput; response: ConnectionTestResult }
  'engine:checkCompat': {
    request: { version?: string }
    response: EngineCompatResult
  }
  'update:check': { request: { target: 'app' | 'engine' }; response: UpdateCheckResult }
  'update:install': {
    request: { target: 'app' | 'engine'; version: string }
    response: UpdateInstallResult
  }
  'update:rollback': { request: undefined; response: UpdateRollbackResult }
  /** 用户确认安装已下载的客户端更新（quitAndInstall；T039） */
  'update:apply': { request: undefined; response: { ok: boolean } }
  'app:getInfo': { request: undefined; response: AppInfo }
  'app:openLogs': { request: undefined; response: { ok: boolean } }
  'workspaces:list': { request: undefined; response: WorkspaceRef[] }

  /* ---- 002：工作空间（contracts/ipc-contract.md §工作空间） ---- */
  'workspaces:getState': { request: undefined; response: WorkspaceStateView }
  'workspaces:openDialog': { request: undefined; response: WorkspaceStateView | null }
  'workspaces:add': { request: { path: string }; response: WorkspaceStateView }
  'workspaces:remove': { request: { path: string }; response: WorkspaceStateView }
  'workspaces:setActive': { request: { path: string }; response: WorkspaceStateView }
  'workspaces:setActiveSession': {
    request: { workspacePath: string; sessionID: string | null }
    response: { ok: boolean }
  }

  /* ---- 002：会话与消息 ---- */
  'chat:listSessions': {
    request: {
      directory: string
      search?: string
      archived?: boolean
      cursor?: string
      limit?: number
    }
    response: SessionPageView
  }
  'chat:createSession': {
    request: { directory: string; title?: string }
    response: SessionView
  }
  'chat:updateSession': {
    request: { sessionID: string; title?: string; archived?: boolean }
    response: SessionView
  }
  'chat:deleteSession': { request: { sessionID: string }; response: { ok: boolean } }
  'chat:listMessages': {
    request: { sessionID: string; cursor?: string; limit?: number }
    response: MessagePageView
  }
  'chat:sendPrompt': {
    request: {
      sessionID: string
      text: string
      files?: AttachmentRef[]
      delivery?: DeliveryMode
    }
    response: { accepted: boolean }
  }
  'chat:interrupt': { request: { sessionID: string }; response: { ok: boolean } }
  'chat:refresh': {
    request: { directory: string; sessionID?: string }
    response: ChatSnapshotView
  }

  /* ---- 002：权限 ---- */
  'chat:listPendingPermissions': {
    request: { directory: string }
    response: PermissionRequestView[]
  }
  'chat:replyPermission': {
    request: {
      sessionID: string
      requestID: string
      decision: PermissionDecision
      message?: string
    }
    response: { ok: boolean }
  }
  'chat:listSavedPermissions': {
    request: { directory: string }
    response: SavedPermissionView[]
  }
  'chat:removeSavedPermission': { request: { id: string }; response: { ok: boolean } }

  /* ---- 002：附件与连接 ---- */
  'chat:pickAttachments': {
    request: { workspacePath: string }
    response: AttachmentRef[]
  }
  'chat:getConnection': { request: undefined; response: ChatConnectionState }
}

export type IpcInvokeChannel = keyof IpcInvokeMap

export type SettingsTab = 'engine' | 'update' | 'privacy' | 'about'

export interface IpcEventMap {
  'engine:stateChanged': EngineRuntimeState
  'update:progress': UpdateProgress
  'app:error': RError
  /** 菜单等主进程入口导航到设置页签（T036） */
  'app:navigateSettings': { tab: SettingsTab }
  /** 引擎事件批处理（16ms/200 条上限，seq 单调；断档触发 chat:refresh） */
  'chat:events': ChatEventBatch
  /** 事件流连接状态（connecting/connected/reconnecting/failed/disconnected） */
  'chat:connection': ChatConnectionState
}

export type IpcEventChannel = keyof IpcEventMap

/** 调用通道全集（顺序即契约文档顺序）。 */
export const IPC_INVOKE_CHANNELS = [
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
  'workspaces:getState',
  'workspaces:openDialog',
  'workspaces:add',
  'workspaces:remove',
  'workspaces:setActive',
  'workspaces:setActiveSession',
  'chat:listSessions',
  'chat:createSession',
  'chat:updateSession',
  'chat:deleteSession',
  'chat:listMessages',
  'chat:sendPrompt',
  'chat:interrupt',
  'chat:refresh',
  'chat:listPendingPermissions',
  'chat:replyPermission',
  'chat:listSavedPermissions',
  'chat:removeSavedPermission',
  'chat:pickAttachments',
  'chat:getConnection'
] as const satisfies readonly IpcInvokeChannel[]

/** 事件通道全集。 */
export const IPC_EVENT_CHANNELS = [
  'engine:stateChanged',
  'update:progress',
  'app:error',
  'app:navigateSettings',
  'chat:events',
  'chat:connection'
] as const satisfies readonly IpcEventChannel[]

type AssertNever<T extends never> = T

/**
 * 编译期断言：IpcInvokeMap 中不存在未列入 IPC_INVOKE_CHANNELS 的通道。
 * 若新增通道忘记登记常量，此处报错。
 */
export type AssertAllIpcInvokeChannelsListed = AssertNever<
  Exclude<IpcInvokeChannel, (typeof IPC_INVOKE_CHANNELS)[number]>
>

/** 编译期断言：IpcEventMap 中不存在未列入 IPC_EVENT_CHANNELS 的事件。 */
export type AssertAllIpcEventChannelsListed = AssertNever<
  Exclude<IpcEventChannel, (typeof IPC_EVENT_CHANNELS)[number]>
>

const INVOKE_CHANNEL_SET: ReadonlySet<string> = new Set(IPC_INVOKE_CHANNELS)
const EVENT_CHANNEL_SET: ReadonlySet<string> = new Set(IPC_EVENT_CHANNELS)

export function isIpcInvokeChannel(channel: string): channel is IpcInvokeChannel {
  return INVOKE_CHANNEL_SET.has(channel)
}

export function isIpcEventChannel(channel: string): channel is IpcEventChannel {
  return EVENT_CHANNEL_SET.has(channel)
}
