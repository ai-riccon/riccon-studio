import type {
  AppSettingsView,
  RError,
  UpdateCheckResult,
  UpdateProgress
} from '@riccon/shared'
import { isAllowedRemoteUrl } from './manifest'

/**
 * 客户端自身更新（T027，research R4）：
 * - electron-updater generic provider（按设置注入 feed；未配置不联网）
 * - AppSettings.update.channel=disabled → 不检查、不加载 updater
 * - AppSettings.update.autoCheck 控制启动静默检查
 * - dev/未打包模式降级：返回可读提示「仅安装包版本支持自动更新」，不加载 updater、不联网
 * - 进度复用 update:progress（target=app）
 * 依赖注入（UpdaterLike / loadUpdater）以便纯 Node 单测，避免真实网络与打包环境。
 */

export const APP_UPDATE_DEV_NOTICE = '仅安装包版本支持自动更新'
export const APP_UPDATE_DISABLED_NOTE = '更新已禁用'
export const APP_UPDATE_NO_SOURCE_NOTE = '未配置更新源'
export const APP_UPDATE_OFFICIAL_UNCONFIGURED_NOTE =
  '官方更新源未配置（管理员可配置 RICCON_UPDATE_URL）'
export const APP_UPDATE_OFFICIAL_INVALID_NOTE =
  '官方更新源 URL 非法（RICCON_UPDATE_URL 必须为 HTTPS 或 localhost）'

export interface UpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  setFeedURL(options: { provider: string; url: string }): void
  checkForUpdates(): Promise<{ updateInfo?: { version?: string } } | null | undefined>
  downloadUpdate(): Promise<unknown>
  /** 用户确认后安装并重启（T039；isSilent=false, isForceRunAfter=true） */
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
  on(event: string, listener: (...args: unknown[]) => void): void
}

export type UpdaterLoader = () => Promise<UpdaterLike>

export interface AppUpdateOptions {
  readSettings: () => Promise<AppSettingsView>
  getAppVersion: () => string
  /** app.isPackaged；false → dev 降级（不联网） */
  isPackaged: boolean
  broadcast: (channel: 'update:progress', payload: UpdateProgress) => void
  loadUpdater?: UpdaterLoader
  /** 更新源环境（默认 process.env；测试可注入 RICCON_UPDATE_URL，T041） */
  getEnv?: () => Record<string, string | undefined>
}

async function defaultLoadUpdater(): Promise<UpdaterLike> {
  const mod = (await import('electron-updater')) as unknown as { autoUpdater: UpdaterLike }
  return mod.autoUpdater
}

function toRerror(error: unknown): RError {
  const message = error instanceof Error ? error.message : String(error)
  return { code: 'INTERNAL', message: '客户端更新发生错误', detail: message }
}

function checkFailed(error: unknown): RError {
  const message = error instanceof Error ? error.message : String(error)
  return { code: 'UPDATE_CHECK_FAILED', message: '检查客户端更新失败', detail: message, action: 'retry' }
}

function downloadFailed(error: unknown): RError {
  const message = error instanceof Error ? error.message : String(error)
  return {
    code: 'UPDATE_DOWNLOAD_FAILED',
    message: '客户端更新下载失败',
    detail: message,
    action: 'retry'
  }
}

export function resolveMirrorFeed(settings: AppSettingsView): { feed: string | null; note?: string } {
  const sourceUrl = settings.update.sourceUrl
  if (sourceUrl === null || sourceUrl.length === 0) {
    return { feed: null, note: APP_UPDATE_NO_SOURCE_NOTE }
  }
  if (!isAllowedRemoteUrl(sourceUrl)) {
    return { feed: null, note: '更新源 URL 非法（必须为 HTTPS）' }
  }
  return { feed: sourceUrl.endsWith('/') ? sourceUrl : `${sourceUrl}/` }
}

export class AppUpdateManager {
  private updater: UpdaterLike | null = null
  private listenersAttached = false
  private updateDownloaded = false

  constructor(private readonly options: AppUpdateOptions) {}

  private async getUpdater(): Promise<UpdaterLike> {
    if (this.updater !== null) {
      return this.updater
    }
    const loader = this.options.loadUpdater ?? defaultLoadUpdater
    this.updater = await loader()
    this.attachListeners(this.updater)
    return this.updater
  }

  private attachListeners(updater: UpdaterLike): void {
    if (this.listenersAttached) {
      return
    }
    this.listenersAttached = true
    updater.on('download-progress', (info) => {
      const percentRaw = (info as { percent?: unknown } | undefined)?.percent
      const percent = typeof percentRaw === 'number' && Number.isFinite(percentRaw) ? percentRaw : undefined
      this.options.broadcast('update:progress', {
        target: 'app',
        phase: 'downloading',
        ...(percent !== undefined ? { percent } : {})
      })
    })
    updater.on('update-downloaded', () => {
      this.updateDownloaded = true
      this.options.broadcast('update:progress', { target: 'app', phase: 'done' })
    })
    updater.on('error', (error) => {
      this.options.broadcast('update:progress', {
        target: 'app',
        phase: 'failed',
        error: toRerror(error)
      })
    })
  }

  private empty(currentVersion: string, note: string): UpdateCheckResult {
    return { target: 'app', available: false, currentVersion, latestVersion: null, notes: note }
  }

  /** 检查客户端更新（disabled/dev/无源 → 可读提示，不加载 updater、不联网）。 */
  async checkForUpdates(): Promise<UpdateCheckResult> {
    const settings = await this.options.readSettings()
    const currentVersion = this.options.getAppVersion()
    if (settings.update.channel === 'disabled') {
      return this.empty(currentVersion, APP_UPDATE_DISABLED_NOTE)
    }
    if (!this.options.isPackaged) {
      return this.empty(currentVersion, APP_UPDATE_DEV_NOTICE)
    }
    let feed: string | null = null
    if (settings.update.channel === 'mirror') {
      const resolved = resolveMirrorFeed(settings)
      if (resolved.feed === null) {
        return this.empty(currentVersion, resolved.note ?? APP_UPDATE_NO_SOURCE_NOTE)
      }
      feed = resolved.feed
    } else {
      // T041：official 通道支持 RICCON_UPDATE_URL 覆盖（未配置则回退构建期 app-update.yml）
      const envBase = (this.options.getEnv !== undefined ? this.options.getEnv() : process.env)[
        'RICCON_UPDATE_URL'
      ]?.trim()
      if (envBase !== undefined && envBase.length > 0) {
        if (!isAllowedRemoteUrl(envBase)) {
          return this.empty(currentVersion, APP_UPDATE_OFFICIAL_INVALID_NOTE)
        }
        feed = envBase.endsWith('/') ? envBase : `${envBase}/`
      }
    }

    let updater: UpdaterLike
    try {
      updater = await this.getUpdater()
    } catch (error) {
      throw checkFailed(error)
    }
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    if (feed !== null) {
      updater.setFeedURL({ provider: 'generic', url: feed })
    }

    this.options.broadcast('update:progress', { target: 'app', phase: 'checking' })
    let result: Awaited<ReturnType<UpdaterLike['checkForUpdates']>>
    try {
      result = await updater.checkForUpdates()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('app-update.yml')) {
        return this.empty(currentVersion, APP_UPDATE_OFFICIAL_UNCONFIGURED_NOTE)
      }
      throw checkFailed(error)
    }
    const latest =
      typeof result?.updateInfo?.version === 'string' && result.updateInfo.version.length > 0
        ? result.updateInfo.version
        : null
    const available = latest !== null && latest !== currentVersion
    return {
      target: 'app',
      available,
      currentVersion,
      latestVersion: latest,
      ...(latest === null ? { notes: '已是最新版本' } : {})
    }
  }

  /** 下载客户端更新（安装包模式；进度经 update:progress 推送，重启安装由用户触发）。 */
  async installUpdate(): Promise<void> {
    const settings = await this.options.readSettings()
    if (settings.update.channel === 'disabled') {
      const error: RError = { code: 'UPDATE_INSTALL_FAILED', message: APP_UPDATE_DISABLED_NOTE }
      this.options.broadcast('update:progress', { target: 'app', phase: 'failed', error })
      throw error
    }
    if (!this.options.isPackaged) {
      const error: RError = { code: 'UPDATE_INSTALL_FAILED', message: APP_UPDATE_DEV_NOTICE }
      this.options.broadcast('update:progress', { target: 'app', phase: 'failed', error })
      throw error
    }
    const updater = await this.getUpdater()
    updater.autoDownload = false
    this.updateDownloaded = false
    try {
      await updater.downloadUpdate()
    } catch (error) {
      this.updateDownloaded = false
      const rerror = downloadFailed(error)
      this.options.broadcast('update:progress', { target: 'app', phase: 'failed', error: rerror })
      throw rerror
    }
  }

  /** T039：用户确认安装已下载的客户端更新（quitAndInstall 会重启应用）。 */
  async applyDownloadedUpdate(): Promise<void> {
    const settings = await this.options.readSettings()
    if (settings.update.channel === 'disabled') {
      throw {
        code: 'UPDATE_INSTALL_FAILED',
        message: APP_UPDATE_DISABLED_NOTE
      } satisfies RError
    }
    if (!this.options.isPackaged) {
      throw {
        code: 'UPDATE_INSTALL_FAILED',
        message: APP_UPDATE_DEV_NOTICE
      } satisfies RError
    }
    if (!this.updateDownloaded) {
      throw {
        code: 'UPDATE_INSTALL_FAILED',
        message: '客户端更新尚未下载完成，无法安装'
      } satisfies RError
    }
    const updater = await this.getUpdater()
    if (typeof updater.quitAndInstall !== 'function') {
      throw {
        code: 'UPDATE_INSTALL_FAILED',
        message: '当前更新器不支持安装操作'
      } satisfies RError
    }
    updater.quitAndInstall(false, true)
  }

  /** 启动静默检查（autoCheck=false 或 disabled → 不执行；失败静默）。 */
  async maybeAutoCheck(): Promise<void> {
    const settings = await this.options.readSettings()
    if (!settings.update.autoCheck || settings.update.channel === 'disabled') {
      return
    }
    try {
      await this.checkForUpdates()
    } catch {
      // 启动检查失败不打扰用户（NFR-009 隐私与体验基线）
    }
  }
}
