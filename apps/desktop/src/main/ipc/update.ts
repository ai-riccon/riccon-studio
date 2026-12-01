import {
  isRError,
  type AppSettingsView,
  type EnginePlatform,
  type EngineRuntimeState,
  type IpcEventChannel,
  type RError,
  type UpdateCheckResult,
  type UpdateInstallResult,
  type UpdateProgress,
  type UpdateRollbackResult
} from '@riccon/shared'
import { compareSemver, decideInstallability } from '../engine/version'
import {
  findManifestEntry,
  fetchUpdateManifest,
  isAllowedRemoteUrl,
  type FetchManifestOptions
} from '../updater/manifest'
import {
  installEngineUpdate,
  rollbackEngineUpdate,
  type InstallEngineUpdateOptions,
  type RollbackEngineUpdateOptions
} from '../updater/engine-update'
import type { IpcRegistry } from './registry'

/**
 * US2 更新 IPC（T023，contracts/ipc-contract.md）：
 * - update:check：按设置解析清单 URL（official 占位 / mirror / disabled 直返禁用）
 * - update:install：异步执行，进度经 update:progress 推送；外部模式拒绝
 * - update:rollback：切换 N-1 并返回当前引擎状态
 * 依赖注入以便纯 Node 单测；安全语义（HTTPS 例外仅 localhost、SHA256、N-1）沿用 T020/T021。
 */

/** 引擎更新互斥锁（T043）：安装/回滚期间禁止切换 external 模式。 */
export interface EngineUpdateLock {
  isBusy(): boolean
  begin(): void
  end(): void
}

export function createEngineUpdateLock(): EngineUpdateLock {
  let busy = false
  return {
    isBusy: () => busy,
    begin: () => {
      busy = true
    },
    end: () => {
      busy = false
    }
  }
}

/** 进程内共享锁（main 将同一实例注入 update IPC 与 EngineModeController）。 */
export const sharedEngineUpdateLock = createEngineUpdateLock()

/** official 通道未配置时的可读提示（T041：RICCON_UPDATE_URL 注入官方基础 URL）。 */
export const OFFICIAL_UPDATE_UNCONFIGURED_NOTE =
  '官方更新源未配置（管理员可配置 RICCON_UPDATE_URL）'
export const OFFICIAL_UPDATE_INVALID_NOTE =
  '官方更新源 URL 非法（RICCON_UPDATE_URL 必须为 HTTPS 或 localhost）'

export const UPDATE_DISABLED_NOTE = '更新已禁用'
export const EXTERNAL_MODE_UPDATE_NOTE = '外部 server 模式下已禁用引擎更新与回滚'

export interface UpdateIpcDeps {
  userDataDir: () => string
  readSettings: () => Promise<AppSettingsView>
  getAppVersion: () => string
  /** 当前平台（不支持时为 null，检查直接返回不可用） */
  getPlatform: () => EnginePlatform | null
  /** runtime 安装版 activeVersion → 内置版 fallback */
  getCurrentEngineVersion: () => Promise<string | null>
  getBundledVersion: () => Promise<string>
  persistEngineVersions: (state: {
    activeVersion: string
    previousVersion: string | null
  }) => Promise<void>
  getEngineState: () => EngineRuntimeState
  /** 更新/回滚完成后自动重启引擎并等待就绪（T037） */
  restartEngine: () => Promise<EngineRuntimeState>
  /** 更新互斥锁（T043；默认共享实例） */
  updateLock?: EngineUpdateLock
  broadcast: (channel: IpcEventChannel, payload: unknown) => void
  fetchManifest?: typeof fetchUpdateManifest
  install?: typeof installEngineUpdate
  rollback?: typeof rollbackEngineUpdate
  /** 客户端自身更新检查（T027 electron-updater） */
  checkAppUpdate?: () => Promise<UpdateCheckResult>
  /** 客户端自身更新下载（T027；进度经 update:progress target=app） */
  installAppUpdate?: (version: string) => Promise<void>
  /** 用户确认安装已下载的客户端更新（T039：quitAndInstall） */
  applyAppUpdate?: () => Promise<void>
  /** 更新源环境（默认 process.env；测试可注入 RICCON_UPDATE_URL，T041） */
  getEnv?: () => Record<string, string | undefined>
}

export function updateError(detail: string, message = '更新操作失败'): RError {
  return { code: 'UPDATE_INSTALL_FAILED', message, detail, action: 'retry' }
}

export interface ManifestResolution {
  url: string | null
  note?: string
}

/**
 * 解析引擎清单 URL（T041）：
 * - disabled → 不可用 + 禁用提示
 * - mirror → settings.update.sourceUrl（基础 URL）+ manifest.json
 * - official → 环境变量 RICCON_UPDATE_URL（官方基础 URL）+ opencode/manifest.json；
 *   未配置/非法 → 不可用 + 可读提示（不联网）
 */
export function resolveManifestUrl(
  settings: AppSettingsView,
  env: Record<string, string | undefined> = process.env
): ManifestResolution {
  if (settings.update.channel === 'disabled') {
    return { url: null, note: UPDATE_DISABLED_NOTE }
  }
  if (settings.update.channel === 'mirror') {
    const sourceUrl = settings.update.sourceUrl
    if (sourceUrl === null || sourceUrl.length === 0) {
      throw {
        code: 'SETTINGS_INVALID',
        message: '更新源未配置',
        detail: 'mirror 通道缺少 update.sourceUrl',
        action: 'openSettings'
      } satisfies RError
    }
    const base = sourceUrl.endsWith('/') ? sourceUrl : `${sourceUrl}/`
    return { url: new URL('manifest.json', base).toString() }
  }
  const officialBase = env['RICCON_UPDATE_URL']?.trim()
  if (officialBase === undefined || officialBase.length === 0) {
    return { url: null, note: OFFICIAL_UPDATE_UNCONFIGURED_NOTE }
  }
  if (!isAllowedRemoteUrl(officialBase)) {
    return { url: null, note: OFFICIAL_UPDATE_INVALID_NOTE }
  }
  const normalized = officialBase.endsWith('/') ? officialBase : `${officialBase}/`
  return { url: new URL('opencode/manifest.json', normalized).toString() }
}

function emptyCheck(target: 'app' | 'engine', currentVersion: string | null, notes: string): UpdateCheckResult {
  return { target, available: false, currentVersion, latestVersion: null, notes }
}

/** 引擎更新检查：展示平台最高版本（含不可装标记），available = 可装 且 高于当前。 */
export async function checkEngineUpdate(
  deps: UpdateIpcDeps,
  settings: AppSettingsView,
  fetchOptions?: FetchManifestOptions
): Promise<UpdateCheckResult> {
  const currentVersion = await deps.getCurrentEngineVersion()
  // T038：external 模式后端直接不可用，不联网
  if (settings.engine.mode === 'external') {
    return emptyCheck('engine', currentVersion, EXTERNAL_MODE_UPDATE_NOTE)
  }
  const env = deps.getEnv !== undefined ? deps.getEnv() : process.env
  const resolution = resolveManifestUrl(settings, env)
  if (resolution.url === null) {
    return emptyCheck('engine', currentVersion, resolution.note ?? UPDATE_DISABLED_NOTE)
  }
  const manifestUrl = resolution.url
  const fetchManifest = deps.fetchManifest ?? fetchUpdateManifest
  const manifest = await fetchManifest(manifestUrl, fetchOptions)
  const platform = deps.getPlatform()
  if (platform === null) {
    return emptyCheck('engine', currentVersion, '当前平台不受支持')
  }
  const candidates = manifest.engine.versions
    .filter((entry) => entry.platform === platform)
    .sort((left, right) => (compareSemver(right.version, left.version) ?? 0))
  const latest = candidates[0]
  if (latest === undefined) {
    return emptyCheck('engine', currentVersion, '清单中没有当前平台的引擎版本')
  }
  const decision = decideInstallability(latest.version, {
    ...(latest.compatMin !== undefined ? { compatMin: latest.compatMin } : {}),
    ...(latest.compatMax !== undefined ? { compatMax: latest.compatMax } : {})
  })
  const isNewer =
    currentVersion === null || (compareSemver(latest.version, currentVersion) ?? 0) > 0
  const notes = [latest.notes, ...decision.warnings].filter((part) => part !== undefined && part.length > 0).join('；')
  return {
    target: 'engine',
    available: decision.installable && isNewer,
    currentVersion,
    latestVersion: latest.version,
    compatible: decision.installable,
    ...(latest.compatMin !== undefined ? { min: latest.compatMin } : {}),
    ...(latest.compatMax !== undefined ? { max: latest.compatMax } : {}),
    ...(notes.length > 0 ? { notes } : {})
  }
}

/** 注册更新相关通道（update:check / update:install / update:rollback）。 */
export function registerUpdateIpc(registry: IpcRegistry, deps: UpdateIpcDeps): void {
  registry.register('update:check', async ({ target }) => {
    if (target === 'app') {
      const settings = await deps.readSettings()
      if (settings.update.channel === 'disabled') {
        return emptyCheck('app', deps.getAppVersion(), UPDATE_DISABLED_NOTE)
      }
      if (deps.checkAppUpdate !== undefined) {
        return await deps.checkAppUpdate()
      }
      return emptyCheck(
        'app',
        deps.getAppVersion(),
        '客户端更新检查将在后续版本提供'
      )
    }
    const settings = await deps.readSettings()
    return await checkEngineUpdate(deps, settings)
  })

  registry.register('update:install', async ({ target, version }): Promise<UpdateInstallResult> => {
    const settings = await deps.readSettings()
    const failProgress = (error: RError, progressTarget: 'app' | 'engine' = 'engine'): UpdateInstallResult => {
      deps.broadcast('update:progress', {
        target: progressTarget,
        phase: 'failed',
        error
      } satisfies UpdateProgress)
      return { accepted: false }
    }
    if (target === 'app') {
      if (settings.update.channel === 'disabled') {
        return failProgress(updateError(UPDATE_DISABLED_NOTE, UPDATE_DISABLED_NOTE), 'app')
      }
      if (deps.installAppUpdate === undefined) {
        throw updateError('客户端更新安装尚未提供', '客户端更新尚未开放')
      }
      void deps.installAppUpdate(version).catch((error: unknown) => {
        console.error(
          '[update] 客户端更新失败:',
          isRError(error) ? `${error.code} | ${error.detail ?? error.message}` : error
        )
      })
      return { accepted: true }
    }
    if (settings.engine.mode === 'external') {
      return failProgress(
        updateError('外部 server 模式下已禁用引擎更新', '外部 server 模式不支持引擎更新')
      )
    }
    if (settings.update.channel === 'disabled') {
      return failProgress(updateError(UPDATE_DISABLED_NOTE, UPDATE_DISABLED_NOTE))
    }
    const env = deps.getEnv !== undefined ? deps.getEnv() : process.env
    const resolution = resolveManifestUrl(settings, env)
    if (resolution.url === null) {
      const note = resolution.note ?? UPDATE_DISABLED_NOTE
      return failProgress(updateError(note, note))
    }
    const manifestUrl = resolution.url
    const fetchManifest = deps.fetchManifest ?? fetchUpdateManifest
    const manifest = await fetchManifest(manifestUrl)
    const platform = deps.getPlatform()
    if (platform === null) {
      throw updateError('当前平台不受支持')
    }
    const entry = findManifestEntry(manifest, platform, version)
    if (entry === null) {
      throw updateError(`清单中不存在版本 ${version}`)
    }
    const decision = decideInstallability(entry.version, {
      ...(entry.compatMin !== undefined ? { compatMin: entry.compatMin } : {}),
      ...(entry.compatMax !== undefined ? { compatMax: entry.compatMax } : {})
    })
    if (!decision.installable) {
      throw updateError(decision.warnings.join('；') || '该版本不可安装')
    }
    const bundledVersion = await deps.getBundledVersion()
    const installOptions: InstallEngineUpdateOptions = {
      userDataDir: deps.userDataDir(),
      entry,
      bundledVersion,
      mode: settings.engine.mode,
      onProgress: (progress) => deps.broadcast('update:progress', progress),
      persistSettings: deps.persistEngineVersions
    }
    const install = deps.install ?? installEngineUpdate
    const lock = deps.updateLock ?? sharedEngineUpdateLock
    lock.begin()
    // T037：done 延迟到引擎重启就绪后再发（失败发 failed 并给出可读原因）
    const installProgress = (progress: UpdateProgress): void => {
      if (progress.phase === 'done') {
        return
      }
      deps.broadcast('update:progress', progress)
    }
    void install({ ...installOptions, onProgress: installProgress })
      .then(async () => {
        try {
          const state = await deps.restartEngine()
          if (state.status === 'ready') {
            deps.broadcast('update:progress', { target: 'engine', phase: 'done' })
          } else {
            deps.broadcast('update:progress', {
              target: 'engine',
              phase: 'failed',
              error: {
                code: 'ENGINE_START_FAILED',
                message: '更新已安装，但引擎重启失败，请手动重试',
                ...(state.error?.message !== undefined ? { detail: state.error.message } : {}),
                action: 'retry'
              }
            })
          }
        } catch (error) {
          deps.broadcast('update:progress', {
            target: 'engine',
            phase: 'failed',
            error: {
              code: 'ENGINE_START_FAILED',
              message: '更新已安装，但引擎重启失败，请手动重试',
              detail: error instanceof Error ? error.message : String(error),
              action: 'retry'
            }
          })
        }
      })
      .catch((error: unknown) => {
        // 安装失败已在 installProgress 中转发 failed；此处仅诊断日志（不含凭证）
        console.error(
          '[update] 引擎更新失败:',
          isRError(error) ? `${error.code} | ${error.detail ?? error.message}` : error
        )
      })
      .finally(() => {
        lock.end()
      })
    return { accepted: true }
  })

  registry.register('update:rollback', async (): Promise<UpdateRollbackResult> => {
    const settings = await deps.readSettings()
    if (settings.engine.mode === 'external') {
      throw updateError('外部 server 模式下已禁用引擎回滚', '外部 server 模式不支持引擎回滚')
    }
    const rollbackOptions: RollbackEngineUpdateOptions = {
      userDataDir: deps.userDataDir(),
      mode: settings.engine.mode,
      persistSettings: deps.persistEngineVersions,
      onProgress: (progress) => deps.broadcast('update:progress', progress)
    }
    const rollback = deps.rollback ?? rollbackEngineUpdate
    const lock = deps.updateLock ?? sharedEngineUpdateLock
    lock.begin()
    try {
      const rollbackProgress = (progress: UpdateProgress): void => {
        if (progress.phase === 'done') {
          return
        }
        deps.broadcast('update:progress', progress)
      }
      const result = await rollback({ ...rollbackOptions, onProgress: rollbackProgress })
      if (!result.ok) {
        return { ok: false, state: deps.getEngineState() }
      }
      const state = await deps.restartEngine()
      if (state.status !== 'ready') {
        throw {
          code: 'UPDATE_INSTALL_FAILED',
          message: '引擎回滚完成，但重启失败，请手动重试',
          detail: state.error?.message,
          action: 'retry'
        } satisfies RError
      }
      deps.broadcast('update:progress', { target: 'engine', phase: 'done' })
      return { ok: true, state }
    } finally {
      lock.end()
    }
  })

  // T039：用户确认安装已下载的客户端更新（quitAndInstall，应用将重启）
  registry.register('update:apply', async () => {
    if (deps.applyAppUpdate === undefined) {
      throw updateError('客户端更新尚无已下载内容', '客户端更新尚未下载完成')
    }
    await deps.applyAppUpdate()
    return { ok: true }
  })
}