/**
 * 001 领域类型（唯一来源：specs/001-desktop-shell/data-model.md）。
 * 本包为纯类型与纯函数，零运行时依赖，可被 main / preload / renderer 三方共享。
 */

export type UpdateChannel = 'official' | 'mirror' | 'disabled'
export type EngineMode = 'bundled' | 'external'
export type ExternalAuthType = 'basic' | 'bearer' | 'header'
export type EngineRuntimeStatus = 'stopped' | 'starting' | 'ready' | 'failed'
export type EnginePlatform = 'win32-x64' | 'darwin-x64' | 'darwin-arm64' | 'linux-x64'
export type UpdateTarget = 'app' | 'engine'
export type UpdatePhase = 'checking' | 'downloading' | 'verifying' | 'installing' | 'done' | 'failed'

/** IPC 错误契约（contracts/ipc-contract.md）——禁止裸异常穿进程边界。 */
export type RErrorCode =
  | 'ENGINE_START_FAILED'
  | 'ENGINE_INCOMPATIBLE'
  | 'ENGINE_MISSING'
  | 'EXTERNAL_UNREACHABLE'
  | 'EXTERNAL_AUTH_FAILED'
  | 'UPDATE_CHECK_FAILED'
  | 'UPDATE_DOWNLOAD_FAILED'
  | 'UPDATE_HASH_MISMATCH'
  | 'UPDATE_INSTALL_FAILED'
  | 'SETTINGS_INVALID'
  | 'INTERNAL'
  // 002 增量（contracts/ipc-contract.md §错误契约）
  | 'WORKSPACE_INVALID'
  | 'WORKSPACE_NOT_FOUND'
  | 'CHAT_ENGINE_UNAVAILABLE'
  | 'CHAT_SESSION_NOT_FOUND'
  | 'CHAT_PERMISSION_NOT_FOUND'
  | 'ATTACHMENT_INVALID'
  | 'CHAT_INVALID_INPUT'
  // 003 增量（specs/003-model-and-usage/contracts/ipc-contract.md §错误契约）
  | 'MODEL_INVALID_INPUT'
  | 'MODEL_PROVIDER_NOT_FOUND'
  | 'MODEL_CREDENTIAL_INVALID'
  | 'MODEL_OAUTH_FAILED'
  | 'MODEL_NOT_AVAILABLE'
  // 004 增量（specs/004-workspace-file-panel/data-model.md §2；常量清单见 files.ts）
  | 'FILE_INVALID_INPUT'
  | 'FILE_PATH_DENIED'
  | 'FILE_NOT_FOUND'
  | 'FILE_UNSUPPORTED'
  | 'FILE_ENGINE_UNAVAILABLE'
  // 005 增量（specs/005-neutral-minimal-ui/contracts/ipc-contract.md §3）
  | 'WORKSPACE_SCRATCH_FAILED'

export type RErrorAction = 'retry' | 'rollback' | 'openSettings' | 'openLogs'

export interface RError {
  code: RErrorCode
  /** 用户可读中文 */
  message: string
  /** 诊断信息（日志可见，非主界面） */
  detail?: string
  /** 建议下一步（FR-021） */
  action?: RErrorAction
}

/** userData/settings.json（原子写）。 */
export interface AppSettingsUpdate {
  channel: UpdateChannel
  sourceUrl: string | null
  autoCheck: boolean
}

export interface AppSettingsPrivacy {
  telemetryOptIn: boolean
  crashReportingOptIn: boolean
}

export interface AppSettingsEngine {
  mode: EngineMode
  activeVersion: string | null
  previousVersion: string | null
}

export interface AppSettingsExternalServer {
  enabled: boolean
  url: string | null
  authType: ExternalAuthType
  username: string | null
  headerName: string | null
  /** safeStorage 加密密文（base64），永不出主进程明文 */
  secretRef: string | null
}

/** 默认模型实体（data-model.md §DefaultModelSetting）：null = 未设置。 */
export interface DefaultModelSetting {
  defaultModel: { providerID: string; id: string } | null
}

/** settings.models 载体（003；旧配置文件缺省 → normalize 回退 null）。 */
export type AppSettingsModels = DefaultModelSetting

export interface AppSettings {
  schemaVersion: number
  update: AppSettingsUpdate
  privacy: AppSettingsPrivacy
  engine: AppSettingsEngine
  externalServer: AppSettingsExternalServer
  /** 003 增量：可选字段，不 bump schemaVersion（向后兼容旧配置文件）。 */
  models?: AppSettingsModels
}

/** 返回给 renderer 的脱敏视图：secret 仅暴露 hasSecret。 */
export interface AppSettingsView {
  schemaVersion: number
  update: AppSettingsUpdate
  privacy: AppSettingsPrivacy
  engine: AppSettingsEngine
  externalServer: Omit<AppSettingsExternalServer, 'secretRef'> & { hasSecret: boolean }
  /** 003：settings:get 透出默认模型（main 自 T005 起恒返回；旧调用方零破坏）。 */
  models?: AppSettingsModels
}

/** 白名单字段合并；secret 为一次性明文输入（main 加密后落盘，不回传）。 */
export interface AppSettingsPatch {
  update?: Partial<AppSettingsUpdate>
  privacy?: Partial<AppSettingsPrivacy>
  /**
   * mode 供 renderer 切换；activeVersion/previousVersion 仅供 main 内部
   * （引擎更新持久化，renderer 入口会被 IPC 层剥离）。
   */
  engine?: Partial<Pick<AppSettingsEngine, 'mode' | 'activeVersion' | 'previousVersion'>>
  externalServer?: Partial<Omit<AppSettingsExternalServer, 'secretRef'>> & {
    secret?: string | null
  }
  /** 003：设置默认模型（结构与 normalize 校验由 main 负责）。 */
  models?: Partial<AppSettingsModels>
}

/** 主进程内存态，IPC 推送。 */
export interface EngineRuntimeState {
  status: EngineRuntimeStatus
  mode: EngineMode
  url?: string
  version?: string
  error?: Pick<RError, 'code' | 'message' | 'action'>
  restarts: number
}

/** 引擎安装元数据（userData/engine/ 目录 + 元数据）。 */
export interface InstalledEngine {
  version: string
  path: string
  sha256: string
  installedAt: string
}

export interface EngineInstallation {
  platform: EnginePlatform
  bundledVersion: string
  installed: InstalledEngine[]
  activeVersion: string
  rollbackVersion?: string
}

/** 远程静态清单（仅引擎更新通道，强制 HTTPS + SHA256）。 */
export interface UpdateManifestVersion {
  version: string
  platform: EnginePlatform
  url: string
  sha256: string
  compatMin?: string
  compatMax?: string
  notes?: string
}

export interface UpdateManifest {
  channel: string
  engine: {
    versions: UpdateManifestVersion[]
  }
}

/** 最近工作空间（userData/workspaces.json，002 特性使用）。 */
export interface WorkspaceRef {
  path: string
  name: string
  lastOpenedAt: string
}

/** update:check 响应（契约仅给出类型名；字段为 001 最小实现口径，待 converge 复核）。 */
export interface UpdateCheckResult {
  target: UpdateTarget
  available: boolean
  currentVersion: string | null
  latestVersion: string | null
  compatible?: boolean
  min?: string
  max?: string
  notes?: string
}

/** 外部 server 输入（secret 为明文，仅 renderer→main 单向传输）。 */
export interface ExternalServerInput {
  url: string
  authType: ExternalAuthType
  username?: string
  headerName?: string
  secret: string
}

export interface EngineCompatResult {
  compatible: boolean
  current: string
  min?: string
  max?: string
}

export interface AppInfo {
  appVersion: string
  platform: string
  arch: string
  engine?: { version: string; url: string }
}

export interface EngineModeSwitchResult {
  ok: boolean
  state: EngineRuntimeState
  error?: RError
}

export interface ConnectionTestResult {
  ok: boolean
  version?: string
  error?: RError
}

export interface UpdateProgress {
  target: UpdateTarget
  phase: UpdatePhase
  percent?: number
  error?: RError
}

export interface UpdateInstallResult {
  accepted: boolean
}

export interface UpdateRollbackResult {
  ok: boolean
  state: EngineRuntimeState
}

/** 配置结构版本（迁移用，data-model.md AppSettings.schemaVersion）。 */
export const APP_SETTINGS_SCHEMA_VERSION = 1

/** data-model.md 默认值：update.autoCheck=true；隐私默认 false；engine.mode=bundled。 */
export function createDefaultAppSettings(): AppSettings {
  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    update: {
      channel: 'official',
      sourceUrl: null,
      autoCheck: true
    },
    privacy: {
      telemetryOptIn: false,
      crashReportingOptIn: false
    },
    engine: {
      mode: 'bundled',
      activeVersion: null,
      previousVersion: null
    },
    externalServer: {
      enabled: false,
      url: null,
      authType: 'basic',
      username: 'opencode',
      headerName: null,
      secretRef: null
    },
    models: {
      defaultModel: null
    }
  }
}

/** HTTPS 强制（data-model.md UpdateManifest/AppSettings.update.sourceUrl 校验规则）。 */
export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.length > 0
  } catch {
    return false
  }
}

/** http(s) URL 校验（externalServer.url 允许本地 http）。 */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0
  } catch {
    return false
  }
}

export function isRError(value: unknown): value is RError {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as { code?: unknown; message?: unknown }
  return typeof candidate.code === 'string' && typeof candidate.message === 'string'
}
