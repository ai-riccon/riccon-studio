import {
  isHttpUrl,
  type ConnectionTestResult,
  type EngineMode,
  type EngineRuntimeState,
  type ExternalAuthType,
  type ExternalServerInput,
  type RError
} from '@riccon/shared'
import { isEngineVersionCompatible, SDK_ENGINE_COMPAT } from './version'

/**
 * 外部 opencode server（T022，data-model.md AppSettings.externalServer / FR-004）：
 * - 凭证类型：Basic（默认用户名 opencode）/ Bearer / 自定义 Header
 * - 连通测试：GET /api/info；401/403 → EXTERNAL_AUTH_FAILED；网络/5xx → EXTERNAL_UNREACHABLE
 * - 切换外部模式：先做连通测试，成功后才停止内置引擎（顺序：先测后停）
 * - 外部模式禁用更新/回滚（resolveModePolicy）
 * - secret 仅内存传输/编码，绝不落盘或输出（持久化经 SettingsStore safeStorage → secretRef）
 */

export const AUTH_TYPES: readonly ExternalAuthType[] = ['basic', 'bearer', 'header']
export const DEFAULT_BASIC_USERNAME = 'opencode'

export function settingsInvalid(detail: string, message = '外部 server 配置无效'): RError {
  return { code: 'SETTINGS_INVALID', message, detail }
}

/** 校验外部 server 输入（URL/authType/headerName/secret）；合法返回 null。 */
export function validateExternalServerInput(input: ExternalServerInput): RError | null {
  if (typeof input !== 'object' || input === null) {
    return settingsInvalid('输入必须为对象')
  }
  if (typeof input.url !== 'string' || !isHttpUrl(input.url)) {
    return settingsInvalid('url 必须为合法的 http(s)://host:port 地址')
  }
  let parsed: URL
  try {
    parsed = new URL(input.url)
  } catch {
    return settingsInvalid('url 解析失败')
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return settingsInvalid('url 中不得内嵌凭证，请使用独立的用户名/口令字段')
  }
  if (!AUTH_TYPES.includes(input.authType)) {
    return settingsInvalid(`authType 非法: ${String(input.authType)}`)
  }
  if (typeof input.secret !== 'string' || input.secret.length === 0) {
    return settingsInvalid('secret 必须为非空字符串')
  }
  if (input.authType === 'header') {
    if (typeof input.headerName !== 'string' || input.headerName.trim().length === 0) {
      return settingsInvalid('authType=header 时必须提供 headerName')
    }
    if (!/^[A-Za-z0-9-]+$/.test(input.headerName)) {
      return settingsInvalid('headerName 仅允许字母、数字与连字符')
    }
  }
  if (input.username !== undefined && typeof input.username !== 'string') {
    return settingsInvalid('username 必须为字符串')
  }
  return null
}

/** 构建认证头（secret 仅在内存中使用；返回值不得写入日志）。 */
export function buildExternalAuthHeaders(input: ExternalServerInput): Record<string, string> {
  const invalid = validateExternalServerInput(input)
  if (invalid !== null) {
    throw invalid
  }
  switch (input.authType) {
    case 'basic': {
      const username = input.username ?? DEFAULT_BASIC_USERNAME
      const token = Buffer.from(`${username}:${input.secret}`, 'utf8').toString('base64')
      return { authorization: `Basic ${token}` }
    }
    case 'bearer':
      return { authorization: `Bearer ${input.secret}` }
    case 'header':
      return { [input.headerName as string]: input.secret }
    default:
      throw settingsInvalid(`authType 非法: ${String(input.authType)}`)
  }
}

export interface ExternalConnectionOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

function unreachable(detail: string): RError {
  return {
    code: 'EXTERNAL_UNREACHABLE',
    message: '无法连接外部 server，请检查地址与网络',
    detail,
    action: 'openSettings'
  }
}

function authFailed(detail: string): RError {
  return {
    code: 'EXTERNAL_AUTH_FAILED',
    message: '外部 server 拒绝了凭证，请检查用户名/口令或 Header 配置',
    detail,
    action: 'openSettings'
  }
}

/** T040：响应不具 opencode 服务特征（/api/info 需含 version + pid）。 */
function notOpencodeError(detail: string): RError {
  return {
    code: 'EXTERNAL_UNREACHABLE',
    message: '目标不是可用的 opencode 服务',
    detail,
    action: 'openSettings'
  }
}

/** T040：版本不满足当前 SDK 兼容谓词。 */
function incompatibleVersionError(version: string): RError {
  return {
    code: 'ENGINE_INCOMPATIBLE',
    message: '外部 server 版本与当前客户端不兼容',
    detail: `需 ${SDK_ENGINE_COMPAT.major}.${SDK_ENGINE_COMPAT.minor}.x，实际 ${version}，请升级客户端或更换 server 版本`,
    action: 'openSettings'
  }
}

/** 连通测试（GET /api/info；不改变当前模式）。 */
export async function testExternalConnection(
  input: ExternalServerInput,
  options: ExternalConnectionOptions = {}
): Promise<ConnectionTestResult> {
  const invalid = validateExternalServerInput(input)
  if (invalid !== null) {
    return { ok: false, error: invalid }
  }
  let headers: Record<string, string>
  try {
    headers = buildExternalAuthHeaders(input)
  } catch (error) {
    return { ok: false, error: error as RError }
  }
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 5000
  let response: Response
  try {
    response = await fetchImpl(new URL('/api/info', input.url), {
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    return {
      ok: false,
      error: unreachable(error instanceof Error ? error.message : String(error))
    }
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: authFailed(`HTTP ${response.status}`) }
  }
  if (!response.ok) {
    return { ok: false, error: unreachable(`HTTP ${response.status}`) }
  }
  // T040：校验 opencode 服务身份（version+pid）与 SDK 版本兼容
  let body: unknown
  try {
    body = (await response.json()) as unknown
  } catch {
    return { ok: false, error: notOpencodeError('/api/info 响应不是合法 JSON') }
  }
  if (typeof body !== 'object' || body === null) {
    return { ok: false, error: notOpencodeError('/api/info 响应不是对象') }
  }
  const candidate = body as { version?: unknown; pid?: unknown }
  const version =
    typeof candidate.version === 'string' && candidate.version.length > 0
      ? candidate.version
      : undefined
  const pidOk = typeof candidate.pid === 'number' && Number.isInteger(candidate.pid)
  if (version === undefined || !pidOk) {
    return {
      ok: false,
      error: notOpencodeError('/api/info 响应缺少 opencode 服务特征（version/pid）')
    }
  }
  if (!isEngineVersionCompatible(version)) {
    return { ok: false, error: incompatibleVersionError(version) }
  }
  return { ok: true, version }
}

export interface ModePolicy {
  updatesEnabled: boolean
  rollbackEnabled: boolean
  /** 切换到该模式前是否需要先停止内置引擎 */
  requiresStopBundled: boolean
}

/** 模式策略：外部模式禁用更新/回滚（data-model 校验规则）。 */
export function resolveModePolicy(mode: EngineMode): ModePolicy {
  if (mode === 'external') {
    return { updatesEnabled: false, rollbackEnabled: false, requiresStopBundled: true }
  }
  return { updatesEnabled: true, rollbackEnabled: true, requiresStopBundled: false }
}

export interface SwitchToExternalDeps {
  /** 停止内置引擎（Service.stop）；仅在连通测试成功后调用 */
  stopBundled: () => Promise<void>
  connect?: typeof testExternalConnection
}

export interface SwitchToExternalResult {
  ok: boolean
  version?: string
  error?: RError
}

/** 切换到外部 server：先连通测试，成功后再停内置（先测后停，失败不留半态）。 */
export async function switchToExternal(
  input: ExternalServerInput,
  deps: SwitchToExternalDeps
): Promise<SwitchToExternalResult> {
  const connect = deps.connect ?? testExternalConnection
  const connection = await connect(input)
  if (!connection.ok) {
    return { ok: false, ...(connection.error !== undefined ? { error: connection.error } : {}) }
  }
  await deps.stopBundled()
  return connection.version === undefined
    ? { ok: true }
    : { ok: true, version: connection.version }
}

export interface SwitchToBundledDeps {
  /** 启动内置引擎（EngineLifecycle.start）；外部模式下是唯一合法入口 */
  startBundled: () => Promise<EngineRuntimeState>
}

/** 切回内置模式：直接启动内置引擎（外部模式期间内置已停止）。 */
export async function switchToBundled(
  deps: SwitchToBundledDeps
): Promise<EngineRuntimeState> {
  return await deps.startBundled()
}
