import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  APP_SETTINGS_SCHEMA_VERSION,
  createDefaultAppSettings,
  isHttpUrl,
  isHttpsUrl,
  type AppSettings,
  type AppSettingsModels,
  type AppSettingsPatch,
  type AppSettingsView,
  type ExternalAuthType,
  type UpdateChannel,
  type WorkspaceRef
} from '@riccon/shared'
import { settingsInvalid, type SecureStorage } from './secure'

/**
 * 设置持久化（data-model.md）：
 * - userData/settings.json：schemaVersion 迁移骨架 + 原子写
 * - userData/workspaces.json：最近工作空间（≤10）
 * - 凭证仅以 safeStorage 密文（secretRef, base64）落盘；严禁明文
 */

const UPDATE_CHANNELS: readonly UpdateChannel[] = ['official', 'mirror', 'disabled']
const ENGINE_MODES = ['bundled', 'external'] as const
const AUTH_TYPES: readonly ExternalAuthType[] = ['basic', 'bearer', 'header']
const DEFAULT_MAX_WORKSPACES = 10

export interface SettingsStoreOptions {
  userDataDir: string
  secureStorage?: SecureStorage
  maxWorkspaces?: number
}

type JsonObject = Record<string, unknown>

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickString(value: unknown, fallback: string | null): string | null {
  return typeof value === 'string' ? value : fallback
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T
  }
  return fallback
}

function sectionOf(raw: JsonObject, key: string): JsonObject {
  const section = raw[key]
  return isPlainObject(section) ? section : {}
}

/**
 * 默认模型结构校验（data-model §校验规则）：{providerID,id} 均须为非空字符串，
 * 否则回退 null（旧配置/损坏数据不阻断启动）。
 */
function normalizeDefaultModel(value: unknown): { providerID: string; id: string } | null {
  if (!isPlainObject(value)) {
    return null
  }
  const providerID = value['providerID']
  const id = value['id']
  if (typeof providerID !== 'string' || providerID.trim().length === 0) {
    return null
  }
  if (typeof id !== 'string' || id.trim().length === 0) {
    return null
  }
  return { providerID: providerID.trim(), id: id.trim() }
}

/** 以默认值为基线合法规整配置（未知字段丢弃、非法枚举回退默认）。 */
export function normalizeSettings(raw: unknown): AppSettings {
  const defaults = createDefaultAppSettings()
  if (!isPlainObject(raw)) {
    return defaults
  }
  const update = sectionOf(raw, 'update')
  const privacy = sectionOf(raw, 'privacy')
  const engine = sectionOf(raw, 'engine')
  const externalServer = sectionOf(raw, 'externalServer')
  const models = sectionOf(raw, 'models')

  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    update: {
      channel: pickEnum(update['channel'], UPDATE_CHANNELS, defaults.update.channel),
      sourceUrl: pickString(update['sourceUrl'], defaults.update.sourceUrl),
      autoCheck: pickBoolean(update['autoCheck'], defaults.update.autoCheck)
    },
    privacy: {
      telemetryOptIn: pickBoolean(privacy['telemetryOptIn'], defaults.privacy.telemetryOptIn),
      crashReportingOptIn: pickBoolean(
        privacy['crashReportingOptIn'],
        defaults.privacy.crashReportingOptIn
      )
    },
    engine: {
      mode: pickEnum(engine['mode'], ENGINE_MODES, defaults.engine.mode),
      activeVersion: pickString(engine['activeVersion'], defaults.engine.activeVersion),
      previousVersion: pickString(engine['previousVersion'], defaults.engine.previousVersion)
    },
    externalServer: {
      enabled: pickBoolean(externalServer['enabled'], defaults.externalServer.enabled),
      url: pickString(externalServer['url'], defaults.externalServer.url),
      authType: pickEnum(externalServer['authType'], AUTH_TYPES, defaults.externalServer.authType),
      username: pickString(externalServer['username'], defaults.externalServer.username),
      headerName: pickString(externalServer['headerName'], defaults.externalServer.headerName),
      secretRef: pickString(externalServer['secretRef'], defaults.externalServer.secretRef)
    },
    // 003：旧配置文件缺省 models → { defaultModel: null }（不 bump schemaVersion）
    models: {
      defaultModel: normalizeDefaultModel(models['defaultModel'])
    }
  }
}

/**
 * schemaVersion 迁移骨架：当前仅 v1。
 * - 版本高于当前 → SETTINGS_INVALID（禁止降级覆盖用户数据）
 * - 版本缺失/更低 → 顺序执行迁移链后规整为当前版本
 */
const SETTINGS_MIGRATIONS: ReadonlyArray<{
  to: number
  apply: (raw: JsonObject) => JsonObject
}> = []

export function migrateSettings(raw: unknown): AppSettings {
  if (!isPlainObject(raw)) {
    return createDefaultAppSettings()
  }
  const version = typeof raw['schemaVersion'] === 'number' ? raw['schemaVersion'] : 0
  if (version > APP_SETTINGS_SCHEMA_VERSION) {
    throw settingsInvalid(
      `settings.json schemaVersion=${version} 高于当前支持 ${APP_SETTINGS_SCHEMA_VERSION}`,
      '配置文件版本不受支持，请升级客户端'
    )
  }
  let working: JsonObject = { ...raw }
  let currentVersion = version
  for (const migration of SETTINGS_MIGRATIONS) {
    if (currentVersion < migration.to) {
      working = migration.apply(working)
      currentVersion = migration.to
    }
  }
  return normalizeSettings(working)
}

/** 返回脱敏视图：secretRef 永不出主进程，仅暴露 hasSecret。 */
export function toSettingsView(settings: AppSettings): AppSettingsView {
  const { secretRef, ...externalServer } = settings.externalServer
  return {
    schemaVersion: settings.schemaVersion,
    update: { ...settings.update },
    privacy: { ...settings.privacy },
    engine: { ...settings.engine },
    externalServer: {
      ...externalServer,
      hasSecret: secretRef !== null && secretRef.length > 0
    },
    // 003：视图恒透出 models（旧配置 normalize 后为 { defaultModel: null }）
    models: settings.models ?? { defaultModel: null }
  }
}

/**
 * 白名单字段合并 + 校验（data-model.md 校验规则）。
 * - update.sourceUrl 强制 HTTPS
 * - externalServer.url 须为合法 http(s) URL；enabled=true 时必须有 url
 * - authType='header' 时 headerName 必填
 * - secret 为一次性明文，由 SettingsStore 负责加密落盘（此处不落盘）
 */
export function applySettingsPatch(current: AppSettings, patch: AppSettingsPatch): AppSettings {
  const models: AppSettingsModels = {
    defaultModel:
      patch.models?.defaultModel !== undefined
        ? normalizeDefaultModel(patch.models.defaultModel)
        : current.models?.defaultModel ?? null
  }
  const next: AppSettings = {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    update: { ...current.update, ...patch.update },
    privacy: { ...current.privacy, ...patch.privacy },
    engine: { ...current.engine, ...patch.engine },
    externalServer: { ...current.externalServer, ...patch.externalServer },
    models
  }
  // secret 是明文输入，绝不进入 next.externalServer
  delete (next.externalServer as { secret?: unknown }).secret

  // 校验按 patch 作用域执行：仅校验本次修改涉及的字段（未触碰的既有值不重验，
  // 避免内部持久化（如引擎版本）被本地 mock/localhost 配置阻断；用户修改时仍强制安全约束）
  if (patch.update?.channel !== undefined && !UPDATE_CHANNELS.includes(next.update.channel)) {
    throw settingsInvalid(`update.channel 非法: ${String(next.update.channel)}`)
  }
  if (patch.update?.autoCheck !== undefined && typeof patch.update.autoCheck !== 'boolean') {
    throw settingsInvalid('update.autoCheck 必须为布尔值')
  }
  if (patch.update?.sourceUrl !== undefined && next.update.sourceUrl !== null) {
    if (typeof next.update.sourceUrl !== 'string' || !isHttpsUrl(next.update.sourceUrl)) {
      throw settingsInvalid('update.sourceUrl 必须为 HTTPS URL')
    }
  }
  for (const key of ['telemetryOptIn', 'crashReportingOptIn'] as const) {
    const value = patch.privacy?.[key]
    if (value !== undefined && typeof value !== 'boolean') {
      throw settingsInvalid(`privacy.${key} 必须为布尔值`)
    }
  }
  if (patch.engine?.mode !== undefined && !ENGINE_MODES.includes(next.engine.mode)) {
    throw settingsInvalid(`engine.mode 非法: ${String(next.engine.mode)}`)
  }
  if (patch.externalServer?.enabled !== undefined && typeof patch.externalServer.enabled !== 'boolean') {
    throw settingsInvalid('externalServer.enabled 必须为布尔值')
  }
  if (patch.externalServer?.url !== undefined && next.externalServer.url !== null) {
    if (typeof next.externalServer.url !== 'string' || !isHttpUrl(next.externalServer.url)) {
      throw settingsInvalid('externalServer.url 必须为合法的 http(s)://host:port URL')
    }
  }
  if (
    patch.externalServer?.authType !== undefined &&
    !AUTH_TYPES.includes(next.externalServer.authType)
  ) {
    throw settingsInvalid(`externalServer.authType 非法: ${String(next.externalServer.authType)}`)
  }
  const patchTouchesAuth =
    patch.externalServer?.authType !== undefined || patch.externalServer?.headerName !== undefined
  if (
    patchTouchesAuth &&
    next.externalServer.authType === 'header' &&
    (next.externalServer.headerName === null || next.externalServer.headerName.trim().length === 0)
  ) {
    throw settingsInvalid('authType=header 时 externalServer.headerName 必填')
  }
  const patchTouchesEnabledOrUrl =
    patch.externalServer?.enabled !== undefined || patch.externalServer?.url !== undefined
  if (patchTouchesEnabledOrUrl && next.externalServer.enabled && next.externalServer.url === null) {
    throw settingsInvalid('启用外部 server 前必须配置 url 并完成连通测试')
  }
  const secret = patch.externalServer?.secret
  if (secret !== undefined && secret !== null) {
    if (typeof secret !== 'string' || secret.length === 0) {
      throw settingsInvalid('externalServer.secret 必须为非空字符串或 null')
    }
  }
  return next
}

async function readJson(filePath: string): Promise<unknown> {
  try {
    const content = await readFile(filePath, 'utf8')
    return JSON.parse(content) as unknown
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined
    }
    // 损坏的文件：回退默认值（不覆盖原文件，待用户下一次保存时再修复）
    return undefined
  }
}

/** 原子写：临时文件 + rename 替换，失败时清理临时产物。 */
async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${randomUUID()}.tmp`
  try {
    await writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await rename(tmpPath, filePath)
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined)
    throw error
  }
}

function normalizeWorkspaces(raw: unknown): WorkspaceRef[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const seen = new Set<string>()
  const workspaces: WorkspaceRef[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) {
      continue
    }
    const { path, name, lastOpenedAt } = entry
    if (typeof path !== 'string' || path.length === 0) {
      continue
    }
    if (typeof name !== 'string' || typeof lastOpenedAt !== 'string') {
      continue
    }
    if (Number.isNaN(Date.parse(lastOpenedAt)) || seen.has(path)) {
      continue
    }
    seen.add(path)
    workspaces.push({ path, name, lastOpenedAt })
  }
  return workspaces.sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt))
}

export class SettingsStore {
  private readonly settingsPath: string
  private readonly workspacesPath: string
  private readonly secureStorage: SecureStorage | undefined
  private readonly maxWorkspaces: number
  private queue: Promise<unknown> = Promise.resolve()

  constructor(options: SettingsStoreOptions) {
    this.settingsPath = join(options.userDataDir, 'settings.json')
    this.workspacesPath = join(options.userDataDir, 'workspaces.json')
    this.secureStorage = options.secureStorage
    this.maxWorkspaces = options.maxWorkspaces ?? DEFAULT_MAX_WORKSPACES
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }

  async load(): Promise<AppSettings> {
    const raw = await readJson(this.settingsPath)
    return migrateSettings(raw)
  }

  async getView(): Promise<AppSettingsView> {
    return toSettingsView(await this.load())
  }

  /** 明文凭证仅供主进程内使用（如外部 server 连通测试）。 */
  async getSecret(): Promise<string | null> {
    const settings = await this.load()
    if (settings.externalServer.secretRef === null) {
      return null
    }
    if (!this.secureStorage || !this.secureStorage.isAvailable()) {
      throw settingsInvalid('安全存储不可用，无法读取凭证', '系统安全存储不可用，无法读取凭证')
    }
    return this.secureStorage.decrypt(settings.externalServer.secretRef)
  }

  async update(patch: AppSettingsPatch): Promise<AppSettingsView> {
    return this.enqueue(async () => {
      const current = await this.load()
      const next = applySettingsPatch(current, patch)
      const secret = patch.externalServer?.secret
      if (secret !== undefined) {
        if (secret === null) {
          next.externalServer.secretRef = null
        } else {
          if (!this.secureStorage || !this.secureStorage.isAvailable()) {
            throw settingsInvalid('安全存储不可用，拒绝保存凭证', '系统安全存储不可用，无法保存凭证')
          }
          next.externalServer.secretRef = this.secureStorage.encrypt(secret)
        }
      }
      await writeJsonAtomic(this.settingsPath, next)
      return toSettingsView(next)
    })
  }

  async listWorkspaces(): Promise<WorkspaceRef[]> {
    return normalizeWorkspaces(await readJson(this.workspacesPath))
  }

  /** 记录工作空间（去重 + lastOpenedAt 更新 + 最近优先 + 上限截断），供 002 使用。 */
  async recordWorkspace(workspacePath: string): Promise<WorkspaceRef[]> {
    return this.enqueue(async () => {
      const existing = await this.listWorkspaces()
      const entry: WorkspaceRef = {
        path: workspacePath,
        name: basename(workspacePath),
        lastOpenedAt: new Date().toISOString()
      }
      const next = [entry, ...existing.filter((item) => item.path !== workspacePath)].slice(
        0,
        this.maxWorkspaces
      )
      await writeJsonAtomic(this.workspacesPath, next)
      return normalizeWorkspaces(next)
    })
  }
}
