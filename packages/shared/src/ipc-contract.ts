/**
 * IPC 契约（唯一来源：specs/001-desktop-shell/contracts/ipc-contract.md；
 * 002 增量：specs/002-workspace-chat-core/contracts/ipc-contract.md；
 * 004 增量：specs/004-workspace-file-panel/contracts/ipc-contract.md；
 * 005 增量：specs/005-neutral-minimal-ui/contracts/ipc-contract.md（workspaces:createScratch））。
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
  AgentView,
  AttachmentRef,
  ChatConnectionState,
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
  OAuthCompleteInput,
  OAuthConnectInput,
  OAuthStatusInput,
  OAuthStatusView,
  PermissionDecision,
  PermissionRequestView,
  ProviderView,
  SavedPermissionView,
  SessionPageView,
  SessionView,
  WorkspaceStateView
} from './chat'
import type { FileFindResult, FileListResult, FilePreviewView, FileTarget } from './files'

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

  /* ---- 005：默认临时工作空间（specs/005-neutral-minimal-ui/contracts/ipc-contract.md §2） ---- */
  /** main 创建 `<userData>/scratch/<YYYY-MM-DD>/<uuid>`、注册索引并设为活动；handler 注册见 T007。 */
  'workspaces:createScratch': { request: undefined; response: CreateScratchWorkspaceResult }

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
    /**
     * 003：可选 model 用于「无会话临时选择」（仅本次创建、不写回默认设置，FR-015）。
     * 省略时 main 注入 settings 默认模型；选中不可用模型由 main 返回 MODEL_NOT_AVAILABLE。
     */
    request: { directory: string; title?: string; model?: { providerID: string; id: string } }
    response: CreateSessionResult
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

  /* ---- 003：模型目录与凭证（specs/003-model-and-usage/contracts/ipc-contract.md §模型目录） ---- */
  'models:listProviders': { request: undefined; response: ProviderView[] }
  'models:listModels': { request: undefined; response: ModelView[] }
  'models:listAgents': { request: undefined; response: AgentView[] }
  'models:createCredential': { request: CreateCredentialInput; response: CredentialView }
  'models:activateCredential': { request: { credentialID: string }; response: { ok: true } }
  'models:removeCredential': { request: { credentialID: string }; response: { ok: true } }
  'models:oauthConnect': { request: OAuthConnectInput; response: OAuthAttemptView }
  'models:oauthStatus': { request: OAuthStatusInput; response: OAuthStatusView }
  'models:oauthComplete': { request: OAuthCompleteInput; response: OAuthStatusView }
  'models:oauthCancel': { request: { attemptID: string }; response: { ok: true } }

  /* ---- 003：会话内模型/Agent 切换（§会话切换） ---- */
  'chat:switchModel': { request: ChatSwitchModelInput; response: SessionView }
  'chat:switchAgent': { request: ChatSwitchAgentInput; response: SessionView }

  /* ---- 004：工作区文件（specs/004-workspace-file-panel/contracts/ipc-contract.md §文件浏览与预览） ---- */
  'files:list': {
    request: { directory: string; path?: string }
    response: FileListResult
  }
  'files:read': { request: { directory: string; path: string }; response: FilePreviewView }
  'files:find': {
    request: { directory: string; query: string; limit?: number }
    response: FileFindResult
  }
  /** 在文件资源管理器中显示（仅本地模式；外部模式 FILE_UNSUPPORTED） */
  'files:reveal': { request: FileTarget; response: { ok: boolean } }
  /** 用系统应用打开（仅本地模式；外部模式 FILE_UNSUPPORTED） */
  'files:open': { request: FileTarget; response: { ok: boolean } }
}

export type IpcInvokeChannel = keyof IpcInvokeMap

/** 003：新建会话响应（main 默认模型失效回退时置 defaultModelFallback=true，提示一次）。 */
export type CreateSessionResult = SessionView & { defaultModelFallback?: boolean }

export type SettingsTab = 'engine' | 'update' | 'models' | 'privacy' | 'about'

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
  /** 003：引擎目录变更（provider/model/agent/integration/credential.updated），无载荷 */
  'models:invalidate': Record<string, never>
  /** 004：应用菜单「打开工作区文件」/CmdOrCtrl+Shift+E → renderer 切换到文件视图，无载荷 */
  'app:navigateFiles': Record<string, never>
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
  // 005：默认临时工作空间
  'workspaces:createScratch',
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
  'chat:getConnection',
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
  'chat:switchModel',
  'chat:switchAgent',
  'files:list',
  'files:read',
  'files:find',
  'files:reveal',
  'files:open'
] as const satisfies readonly IpcInvokeChannel[]

/** 事件通道全集。 */
export const IPC_EVENT_CHANNELS = [
  'engine:stateChanged',
  'update:progress',
  'app:error',
  'app:navigateSettings',
  'chat:events',
  'chat:connection',
  'models:invalidate',
  'app:navigateFiles'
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
