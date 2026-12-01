import type {
  AppSettingsPatch,
  AppSettingsView,
  EngineMode,
  EngineModeSwitchResult,
  EngineRuntimeState,
  ExternalServerInput,
  IpcEventChannel,
  RError
} from '@riccon/shared'
import { isEngineVersionCompatible } from '../engine/version'
import { switchToExternal, testExternalConnection } from '../engine/external'
import type { IpcRegistry } from './registry'

/**
 * 引擎状态 IPC（contracts/ipc-contract.md T014/T023）：
 * - engine:getState / engine:restart 经 registerEngineIpc（T014，source 由 EngineModeController 充当）
 * - engine:setMode / engine:testConnection / engine:checkCompat（T023）
 * - 状态转换经 engine:stateChanged 广播
 */

export interface EngineStateSource {
  getState(): EngineRuntimeState
  restart(): Promise<EngineRuntimeState>
  subscribe(listener: (state: EngineRuntimeState) => void): () => void
}

export type IpcEventBroadcast = (channel: IpcEventChannel, payload: unknown) => void

/** 注册引擎基础 IPC 与事件广播；返回取消订阅函数（应用退出时释放）。 */
export function registerEngineIpc(
  registry: IpcRegistry,
  source: EngineStateSource,
  broadcast: IpcEventBroadcast
): () => void {
  registry.register('engine:getState', () => source.getState())
  registry.register('engine:restart', async () => await source.restart())
  return source.subscribe((state) => {
    broadcast('engine:stateChanged', state)
  })
}

interface LifecycleLike {
  getState(): EngineRuntimeState
  start(): Promise<EngineRuntimeState>
  restart(): Promise<EngineRuntimeState>
  stop(): Promise<void>
  subscribe(listener: (state: EngineRuntimeState) => void): () => void
}

export interface EngineModeControllerOptions {
  lifecycle: LifecycleLike
  readSettings: () => Promise<AppSettingsView>
  saveSettings: (patch: AppSettingsPatch) => Promise<AppSettingsView>
  connect?: typeof testExternalConnection
  /** 外部模式重测时读取明文凭证（SettingsStore.getSecret；仅在主进程内存中使用） */
  getSecret?: () => Promise<string | null>
  /** T043：引擎更新（安装/回滚）进行中时禁止切换 external 模式 */
  isEngineUpdateInProgress?: () => boolean
}

/**
 * 引擎模式控制器（bundled ⇄ external）：
 * - external：连通测试成功 → 先停内置 → 持久化设置 → 运行态切为 external
 * - bundled：持久化设置 → 启动内置引擎
 * - 对 renderer 暴露的 EngineRuntimeState.mode 与 settings.engine.mode 保持一致
 */
export class EngineModeController implements EngineStateSource {
  private mode: EngineMode = 'bundled'
  private externalState: EngineRuntimeState | null = null
  private readonly listeners = new Set<(state: EngineRuntimeState) => void>()
  private readonly unsubscribeLifecycle: () => void

  constructor(private readonly options: EngineModeControllerOptions) {
    this.unsubscribeLifecycle = options.lifecycle.subscribe((state) => {
      if (this.mode === 'bundled') {
        this.emit(state)
      }
    })
  }

  /** 启动时按持久化设置恢复模式（external 时不再拉起内置引擎）。 */
  async initialize(): Promise<void> {
    const settings = await this.options.readSettings()
    this.mode = settings.engine.mode
    if (this.mode === 'external') {
      const external = settings.externalServer
      this.externalState = {
        status: external.enabled && external.url !== null ? 'ready' : 'stopped',
        mode: 'external',
        ...(external.url !== null ? { url: external.url } : {}),
        restarts: 0
      }
      this.emit(this.getState())
    }
  }

  getState(): EngineRuntimeState {
    if (this.mode === 'external') {
      return this.externalState ?? { status: 'stopped', mode: 'external', restarts: 0 }
    }
    return this.options.lifecycle.getState()
  }

  async restart(): Promise<EngineRuntimeState> {
    if (this.mode !== 'external') {
      return await this.options.lifecycle.restart()
    }
    return await this.retestExternal()
  }

  subscribe(listener: (state: EngineRuntimeState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    this.unsubscribeLifecycle()
    this.listeners.clear()
  }

  /** 切换模式（engine:setMode）；失败时保持当前模式。 */
  async setMode(input: { mode: EngineMode; external?: ExternalServerInput }): Promise<EngineModeSwitchResult> {
    if (input.mode === 'external') {
      if (this.options.isEngineUpdateInProgress?.() === true) {
        return {
          ok: false,
          state: this.getState(),
          error: {
            code: 'UPDATE_INSTALL_FAILED',
            message: '引擎更新进行中，暂不能切换到外部 server 模式，请等待完成',
            action: 'retry'
          }
        }
      }
      if (input.external === undefined) {
        return {
          ok: false,
          state: this.getState(),
          error: { code: 'SETTINGS_INVALID', message: '缺少外部 server 配置', action: 'openSettings' }
        }
      }
      const result = await switchToExternal(input.external, {
        stopBundled: () => this.options.lifecycle.stop(),
        ...(this.options.connect !== undefined ? { connect: this.options.connect } : {})
      })
      if (!result.ok) {
        return {
          ok: false,
          state: this.getState(),
          ...(result.error !== undefined ? { error: result.error } : {})
        }
      }
      await this.options.saveSettings({
        engine: { mode: 'external' },
        externalServer: {
          enabled: true,
          url: input.external.url,
          authType: input.external.authType,
          username: input.external.username ?? 'opencode',
          headerName: input.external.headerName ?? null,
          secret: input.external.secret
        }
      })
      this.mode = 'external'
      this.externalState = {
        status: 'ready',
        mode: 'external',
        url: input.external.url,
        ...(result.version !== undefined ? { version: result.version } : {}),
        restarts: 0
      }
      this.emit(this.getState())
      return { ok: true, state: this.getState() }
    }

    await this.options.saveSettings({ engine: { mode: 'bundled' }, externalServer: { enabled: false } })
    this.mode = 'bundled'
    this.externalState = null
    const state = await this.options.lifecycle.start()
    this.emit(state)
    if (state.status === 'ready') {
      return { ok: true, state }
    }
    const error: RError = {
      code: state.error?.code ?? 'ENGINE_START_FAILED',
      message: state.error?.message ?? '引擎启动失败',
      ...(state.error?.action !== undefined ? { action: state.error.action } : {})
    }
    return { ok: false, state, error }
  }

  private async retestExternal(): Promise<EngineRuntimeState> {
    const settings = await this.options.readSettings()
    const external = settings.externalServer
    let error: RError | null = null
    if (external.url === null) {
      error = { code: 'EXTERNAL_UNREACHABLE', message: '外部 server 未配置', action: 'openSettings' }
    } else {
      let secret = ''
      try {
        secret = (await this.options.getSecret?.()) ?? ''
      } catch {
        error = {
          code: 'SETTINGS_INVALID',
          message: '无法读取外部 server 凭证',
          action: 'openSettings'
        }
      }
      if (error === null) {
        const input: ExternalServerInput = {
          url: external.url,
          authType: external.authType,
          ...(external.username !== null ? { username: external.username } : {}),
          ...(external.headerName !== null ? { headerName: external.headerName } : {}),
          secret
        }
        const result = await (this.options.connect ?? testExternalConnection)(input)
        if (!result.ok) {
          error = result.error ?? {
            code: 'EXTERNAL_UNREACHABLE',
            message: '无法连接外部 server',
            action: 'openSettings'
          }
        } else {
          this.externalState = {
            status: 'ready',
            mode: 'external',
            url: external.url,
            ...(result.version !== undefined ? { version: result.version } : {}),
            restarts: this.externalState?.restarts ?? 0
          }
        }
      }
    }
    if (error !== null) {
      this.externalState = {
        status: 'failed',
        mode: 'external',
        error: {
          code: error.code,
          message: error.message,
          ...(error.action !== undefined ? { action: error.action } : {})
        },
        restarts: this.externalState?.restarts ?? 0
      }
    }
    this.emit(this.getState())
    return this.getState()
  }

  private emit(state: EngineRuntimeState): void {
    const snapshot: EngineRuntimeState = { ...state, ...(state.error !== undefined ? { error: { ...state.error } } : {}) }
    for (const listener of [...this.listeners]) {
      listener(snapshot)
    }
  }
}

export interface EngineModeIpcDeps {
  controller: Pick<EngineModeController, 'setMode'>
  connect?: typeof testExternalConnection
  /** 当前生效引擎版本（runtime 安装版优先，内置 fallback） */
  getCurrentEngineVersion: () => Promise<string | null>
}

/** 注册 engine:setMode / engine:testConnection / engine:checkCompat。 */
export function registerEngineModeIpc(registry: IpcRegistry, deps: EngineModeIpcDeps): void {
  registry.register('engine:setMode', async (input) => await deps.controller.setMode(input))
  registry.register(
    'engine:testConnection',
    async (input) => await (deps.connect ?? testExternalConnection)(input)
  )
  registry.register('engine:checkCompat', async ({ version }) => {
    const current = (await deps.getCurrentEngineVersion()) ?? 'unknown'
    const candidate = version ?? current
    return { compatible: isEngineVersionCompatible(candidate), current }
  })
}
