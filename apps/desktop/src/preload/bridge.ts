import type {
  AppInfo,
  AppSettingsPatch,
  AppSettingsView,
  ChatConnectionState,
  ChatEventBatch,
  ConnectionTestResult,
  EngineCompatResult,
  EngineModeSwitchResult,
  EngineRuntimeState,
  ExternalServerInput,
  IpcEventChannel,
  IpcInvokeChannel,
  IpcInvokeMap,
  RError,
  UpdateCheckResult,
  UpdateInstallResult,
  UpdateProgress,
  UpdateRollbackResult,
  SettingsTab,
  WorkspaceRef
} from '@riccon/shared'

/**
 * preload 类型化桥（contracts/ipc-contract.md）：
 * 仅暴露契约方法，不暴露 ipcRenderer 原始能力；本模块不 import electron，
 * 通过注入 invoke/subscribe 实现（preload/index.ts 注入 ipcRenderer，测试注入 fake）。
 * 002 增量：workspaces 与 chat 命令通道，chat:events / chat:connection 事件。
 */

export type IpcInvoke = (channel: IpcInvokeChannel, payload?: unknown) => Promise<unknown>
export type IpcSubscribe = (
  channel: IpcEventChannel,
  listener: (payload: unknown) => void
) => () => void

/** 调用结果：成功载荷或规范化 RError（禁止裸异常穿进程边界）。 */
export type IpcReply<T> = T | RError

type BridgeRequest<C extends IpcInvokeChannel> = IpcInvokeMap[C]['request']
type BridgeResponse<C extends IpcInvokeChannel> = Promise<IpcReply<IpcInvokeMap[C]['response']>>

export interface RicconBridge {
  settings: {
    get(): Promise<IpcReply<AppSettingsView>>
    update(patch: AppSettingsPatch): Promise<IpcReply<AppSettingsView>>
  }
  privacy: {
    setConsent(consent: {
      telemetry?: boolean
      crashReporting?: boolean
    }): Promise<IpcReply<AppSettingsView>>
  }
  engine: {
    getState(): Promise<IpcReply<EngineRuntimeState>>
    restart(): Promise<IpcReply<EngineRuntimeState>>
    setMode(input: {
      mode: 'bundled' | 'external'
      external?: ExternalServerInput
    }): Promise<IpcReply<EngineModeSwitchResult>>
    testConnection(input: ExternalServerInput): Promise<IpcReply<ConnectionTestResult>>
    checkCompat(input: { version?: string }): Promise<IpcReply<EngineCompatResult>>
  }
  update: {
    check(input: { target: 'app' | 'engine' }): Promise<IpcReply<UpdateCheckResult>>
    install(input: {
      target: 'app' | 'engine'
      version: string
    }): Promise<IpcReply<UpdateInstallResult>>
    rollback(): Promise<IpcReply<UpdateRollbackResult>>
    apply(): Promise<IpcReply<{ ok: boolean }>>
  }
  app: {
    getInfo(): Promise<IpcReply<AppInfo>>
    openLogs(): Promise<IpcReply<{ ok: boolean }>>
  }
  workspaces: {
    list(): Promise<IpcReply<WorkspaceRef[]>>
    getState(): BridgeResponse<'workspaces:getState'>
    openDialog(): BridgeResponse<'workspaces:openDialog'>
    add(input: BridgeRequest<'workspaces:add'>): BridgeResponse<'workspaces:add'>
    remove(input: BridgeRequest<'workspaces:remove'>): BridgeResponse<'workspaces:remove'>
    setActive(input: BridgeRequest<'workspaces:setActive'>): BridgeResponse<'workspaces:setActive'>
    setActiveSession(
      input: BridgeRequest<'workspaces:setActiveSession'>
    ): BridgeResponse<'workspaces:setActiveSession'>
  }
  chat: {
    listSessions(input: BridgeRequest<'chat:listSessions'>): BridgeResponse<'chat:listSessions'>
    createSession(input: BridgeRequest<'chat:createSession'>): BridgeResponse<'chat:createSession'>
    updateSession(input: BridgeRequest<'chat:updateSession'>): BridgeResponse<'chat:updateSession'>
    deleteSession(input: BridgeRequest<'chat:deleteSession'>): BridgeResponse<'chat:deleteSession'>
    listMessages(input: BridgeRequest<'chat:listMessages'>): BridgeResponse<'chat:listMessages'>
    sendPrompt(input: BridgeRequest<'chat:sendPrompt'>): BridgeResponse<'chat:sendPrompt'>
    interrupt(input: BridgeRequest<'chat:interrupt'>): BridgeResponse<'chat:interrupt'>
    refresh(input: BridgeRequest<'chat:refresh'>): BridgeResponse<'chat:refresh'>
    listPendingPermissions(
      input: BridgeRequest<'chat:listPendingPermissions'>
    ): BridgeResponse<'chat:listPendingPermissions'>
    replyPermission(
      input: BridgeRequest<'chat:replyPermission'>
    ): BridgeResponse<'chat:replyPermission'>
    listSavedPermissions(
      input: BridgeRequest<'chat:listSavedPermissions'>
    ): BridgeResponse<'chat:listSavedPermissions'>
    removeSavedPermission(
      input: BridgeRequest<'chat:removeSavedPermission'>
    ): BridgeResponse<'chat:removeSavedPermission'>
    pickAttachments(
      input: BridgeRequest<'chat:pickAttachments'>
    ): BridgeResponse<'chat:pickAttachments'>
    getConnection(): BridgeResponse<'chat:getConnection'>
  }
  onEngineStateChanged(listener: (state: EngineRuntimeState) => void): () => void
  onUpdateProgress(listener: (progress: UpdateProgress) => void): () => void
  onAppError(listener: (error: RError) => void): () => void
  onNavigateSettings(listener: (payload: { tab: SettingsTab }) => void): () => void
  onChatEvents(listener: (batch: ChatEventBatch) => void): () => void
  onChatConnection(listener: (state: ChatConnectionState) => void): () => void
}

export function createRicconBridge(invoke: IpcInvoke, subscribe: IpcSubscribe): RicconBridge {
  const call = async <C extends IpcInvokeChannel>(
    channel: C,
    payload?: BridgeRequest<C>
  ): Promise<IpcReply<IpcInvokeMap[C]['response']>> =>
    (await invoke(channel, payload)) as IpcReply<IpcInvokeMap[C]['response']>

  return {
    settings: {
      get: () => call('settings:get'),
      update: (patch) => call('settings:update', patch)
    },
    privacy: {
      setConsent: (consent) => call('privacy:setConsent', consent)
    },
    engine: {
      getState: () => call('engine:getState'),
      restart: () => call('engine:restart'),
      setMode: (input) => call('engine:setMode', input),
      testConnection: (input) => call('engine:testConnection', input),
      checkCompat: (input) => call('engine:checkCompat', input)
    },
    update: {
      check: (input) => call('update:check', input),
      install: (input) => call('update:install', input),
      rollback: () => call('update:rollback'),
      apply: () => call('update:apply')
    },
    app: {
      getInfo: () => call('app:getInfo'),
      openLogs: () => call('app:openLogs')
    },
    workspaces: {
      list: () => call('workspaces:list'),
      getState: () => call('workspaces:getState'),
      openDialog: () => call('workspaces:openDialog'),
      add: (input) => call('workspaces:add', input),
      remove: (input) => call('workspaces:remove', input),
      setActive: (input) => call('workspaces:setActive', input),
      setActiveSession: (input) => call('workspaces:setActiveSession', input)
    },
    chat: {
      listSessions: (input) => call('chat:listSessions', input),
      createSession: (input) => call('chat:createSession', input),
      updateSession: (input) => call('chat:updateSession', input),
      deleteSession: (input) => call('chat:deleteSession', input),
      listMessages: (input) => call('chat:listMessages', input),
      sendPrompt: (input) => call('chat:sendPrompt', input),
      interrupt: (input) => call('chat:interrupt', input),
      refresh: (input) => call('chat:refresh', input),
      listPendingPermissions: (input) => call('chat:listPendingPermissions', input),
      replyPermission: (input) => call('chat:replyPermission', input),
      listSavedPermissions: (input) => call('chat:listSavedPermissions', input),
      removeSavedPermission: (input) => call('chat:removeSavedPermission', input),
      pickAttachments: (input) => call('chat:pickAttachments', input),
      getConnection: () => call('chat:getConnection')
    },
    onEngineStateChanged: (listener) =>
      subscribe('engine:stateChanged', (payload) => listener(payload as EngineRuntimeState)),
    onUpdateProgress: (listener) =>
      subscribe('update:progress', (payload) => listener(payload as UpdateProgress)),
    onAppError: (listener) => subscribe('app:error', (payload) => listener(payload as RError)),
    onNavigateSettings: (listener) =>
      subscribe('app:navigateSettings', (payload) =>
        listener(payload as { tab: SettingsTab })
      ),
    onChatEvents: (listener) =>
      subscribe('chat:events', (payload) => listener(payload as ChatEventBatch)),
    onChatConnection: (listener) =>
      subscribe('chat:connection', (payload) => listener(payload as ChatConnectionState))
  }
}
