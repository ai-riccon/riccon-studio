import type {
  AppInfo,
  AppSettingsPatch,
  AppSettingsView,
  ConnectionTestResult,
  EngineCompatResult,
  EngineModeSwitchResult,
  EngineRuntimeState,
  ExternalServerInput,
  IpcEventChannel,
  IpcInvokeChannel,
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
 */

export type IpcInvoke = (channel: IpcInvokeChannel, payload?: unknown) => Promise<unknown>
export type IpcSubscribe = (
  channel: IpcEventChannel,
  listener: (payload: unknown) => void
) => () => void

/** 调用结果：成功载荷或规范化 RError（禁止裸异常穿进程边界）。 */
export type IpcReply<T> = T | RError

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
  }
  onEngineStateChanged(listener: (state: EngineRuntimeState) => void): () => void
  onUpdateProgress(listener: (progress: UpdateProgress) => void): () => void
  onAppError(listener: (error: RError) => void): () => void
  onNavigateSettings(listener: (payload: { tab: SettingsTab }) => void): () => void
}

export function createRicconBridge(invoke: IpcInvoke, subscribe: IpcSubscribe): RicconBridge {
  const call = async <T>(channel: IpcInvokeChannel, payload?: unknown): Promise<IpcReply<T>> =>
    (await invoke(channel, payload)) as IpcReply<T>

  return {
    settings: {
      get: () => call<AppSettingsView>('settings:get'),
      update: (patch) => call<AppSettingsView>('settings:update', patch)
    },
    privacy: {
      setConsent: (consent) => call<AppSettingsView>('privacy:setConsent', consent)
    },
    engine: {
      getState: () => call<EngineRuntimeState>('engine:getState'),
      restart: () => call<EngineRuntimeState>('engine:restart'),
      setMode: (input) => call<EngineModeSwitchResult>('engine:setMode', input),
      testConnection: (input) => call<ConnectionTestResult>('engine:testConnection', input),
      checkCompat: (input) => call<EngineCompatResult>('engine:checkCompat', input)
    },
    update: {
      check: (input) => call<UpdateCheckResult>('update:check', input),
      install: (input) => call<UpdateInstallResult>('update:install', input),
      rollback: () => call<UpdateRollbackResult>('update:rollback'),
      apply: () => call<{ ok: boolean }>('update:apply')
    },
    app: {
      getInfo: () => call<AppInfo>('app:getInfo'),
      openLogs: () => call<{ ok: boolean }>('app:openLogs')
    },
    workspaces: {
      list: () => call<WorkspaceRef[]>('workspaces:list')
    },
    onEngineStateChanged: (listener) =>
      subscribe('engine:stateChanged', (payload) => listener(payload as EngineRuntimeState)),
    onUpdateProgress: (listener) =>
      subscribe('update:progress', (payload) => listener(payload as UpdateProgress)),
    onAppError: (listener) => subscribe('app:error', (payload) => listener(payload as RError)),
    onNavigateSettings: (listener) =>
      subscribe('app:navigateSettings', (payload) =>
        listener(payload as { tab: SettingsTab })
      )
  }
}
