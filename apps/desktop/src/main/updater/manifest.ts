import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  type EnginePlatform,
  type RError,
  type UpdateManifest,
  type UpdateManifestVersion
} from '@riccon/shared'
import { parseSemver } from '../engine/version'

/**
 * 引擎更新清单（T020，data-model.md UpdateManifest / research R1/R4）：
 * - 强制 HTTPS；localhost（localhost/127.0.0.1/[::1]）允许 http —— E2E mock 清单口径（quickstart）
 * - JSON schema 校验（结构 + 平台枚举 + semver + SHA256 格式 + URL 安全）
 * - SHA256 工具（下载完整性校验）
 */

export const MANIFEST_PLATFORMS: readonly EnginePlatform[] = [
  'win32-x64',
  'darwin-x64',
  'darwin-arm64',
  'linux-x64'
]

const SHA256_PATTERN = /^[0-9a-fA-F]{64}$/

export function isSha256Hex(value: string): boolean {
  return SHA256_PATTERN.test(value)
}

export function isLocalhostHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  )
}

/**
 * 远程 URL 安全策略：https 一律允许；http 仅限 localhost（E2E mock 例外）。
 * 供清单 URL 与引擎下载 URL 复用。
 */
export function isAllowedRemoteUrl(rawUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol === 'https:') {
    return parsed.hostname.length > 0
  }
  if (parsed.protocol === 'http:') {
    return isLocalhostHostname(parsed.hostname)
  }
  return false
}

export function manifestError(detail: string, message = '更新清单校验失败'): RError {
  return { code: 'UPDATE_CHECK_FAILED', message, detail }
}

export function assertAllowedRemoteUrl(
  rawUrl: string,
  errorFactory: (detail: string) => RError = manifestError
): void {
  if (!isAllowedRemoteUrl(rawUrl)) {
    throw errorFactory(`远程 URL 必须为 HTTPS（仅 localhost 允许 http）: ${rawUrl}`)
  }
}

interface ValidationIssues {
  issues: string[]
}

function validateString(
  value: unknown,
  path: string,
  issues: ValidationIssues
): string | undefined {
  if (typeof value !== 'string' || value.length === 0) {
    issues.issues.push(`${path} 必须为非空字符串`)
    return undefined
  }
  return value
}

function validateOptionalSemver(
  value: unknown,
  path: string,
  issues: ValidationIssues
): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string' || parseSemver(value) === null) {
    issues.issues.push(`${path} 必须为合法 semver`)
    return undefined
  }
  return value
}

function validateManifestVersion(raw: unknown, path: string, issues: ValidationIssues): void {
  if (typeof raw !== 'object' || raw === null) {
    issues.issues.push(`${path} 必须为对象`)
    return
  }
  const entry = raw as Record<string, unknown>
  const version = validateString(entry['version'], `${path}.version`, issues)
  if (version !== undefined && parseSemver(version) === null) {
    issues.issues.push(`${path}.version 必须为合法 semver: ${version}`)
  }
  const platform = validateString(entry['platform'], `${path}.platform`, issues)
  if (platform !== undefined && !(MANIFEST_PLATFORMS as readonly string[]).includes(platform)) {
    issues.issues.push(`${path}.platform 不受支持: ${platform}`)
  }
  const url = validateString(entry['url'], `${path}.url`, issues)
  if (url !== undefined && !isAllowedRemoteUrl(url)) {
    issues.issues.push(`${path}.url 必须为 HTTPS（仅 localhost 允许 http）: ${url}`)
  }
  const sha256 = validateString(entry['sha256'], `${path}.sha256`, issues)
  if (sha256 !== undefined && !isSha256Hex(sha256)) {
    issues.issues.push(`${path}.sha256 必须为 64 位 hex`)
  }
  validateOptionalSemver(entry['compatMin'], `${path}.compatMin`, issues)
  validateOptionalSemver(entry['compatMax'], `${path}.compatMax`, issues)
  if (entry['notes'] !== undefined && typeof entry['notes'] !== 'string') {
    issues.issues.push(`${path}.notes 必须为字符串`)
  }
}

/**
 * 解析并校验清单（data-model.md UpdateManifest）。
 * 非法 → RError(UPDATE_CHECK_FAILED)，detail 汇总所有问题。
 */
export function parseUpdateManifest(raw: unknown): UpdateManifest {
  const issues: ValidationIssues = { issues: [] }
  if (typeof raw !== 'object' || raw === null) {
    throw manifestError('清单根节点必须为对象')
  }
  const root = raw as Record<string, unknown>
  validateString(root['channel'], 'channel', issues)
  const engine = root['engine']
  if (typeof engine !== 'object' || engine === null) {
    issues.issues.push('engine 必须为对象')
  } else {
    const versions = (engine as Record<string, unknown>)['versions']
    if (!Array.isArray(versions) || versions.length === 0) {
      issues.issues.push('engine.versions 必须为非空数组')
    } else {
      versions.forEach((entry, index) => {
        validateManifestVersion(entry, `engine.versions[${index}]`, issues)
      })
      const seen = new Set<string>()
      for (const entry of versions) {
        if (typeof entry !== 'object' || entry === null) {
          continue
        }
        const version = (entry as Record<string, unknown>)['version']
        const platform = (entry as Record<string, unknown>)['platform']
        if (typeof version === 'string' && typeof platform === 'string') {
          const key = `${platform}@${version}`
          if (seen.has(key)) {
            issues.issues.push(`engine.versions 存在重复条目: ${key}`)
          }
          seen.add(key)
        }
      }
    }
  }
  if (issues.issues.length > 0) {
    throw manifestError(issues.issues.join('; '))
  }
  return raw as UpdateManifest
}

export interface FetchManifestOptions {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/** 拉取并校验清单（强制 HTTPS/localhost 例外；超时可注入）。 */
export async function fetchUpdateManifest(
  manifestUrl: string,
  options: FetchManifestOptions = {}
): Promise<UpdateManifest> {
  assertAllowedRemoteUrl(manifestUrl)
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 10_000
  let response: Response
  try {
    response = await fetchImpl(manifestUrl, {
      headers: { accept: 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    throw manifestError(
      `拉取清单失败: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (!response.ok) {
    throw manifestError(`拉取清单失败 HTTP ${response.status}`)
  }
  let body: unknown
  try {
    body = (await response.json()) as unknown
  } catch {
    throw manifestError('清单不是合法 JSON')
  }
  return parseUpdateManifest(body)
}

/** 计算文件 SHA256（hex 小写）。 */
export async function computeSha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256')
  hash.update(await readFile(filePath))
  return hash.digest('hex')
}

export function hashMismatchError(expected: string, actual: string): RError {
  return {
    code: 'UPDATE_HASH_MISMATCH',
    message: '更新包完整性校验失败，已拒绝安装',
    detail: `SHA256 不匹配: 期望 ${expected} 实际 ${actual}`,
    action: 'retry'
  }
}

/** 校验文件 SHA256；不符抛 RError(UPDATE_HASH_MISMATCH)。返回实际哈希。 */
export async function verifySha256File(filePath: string, expected: string): Promise<string> {
  if (!isSha256Hex(expected)) {
    throw hashMismatchError(expected, '(期望值格式非法)')
  }
  const actual = await computeSha256File(filePath)
  if (actual.toLowerCase() !== expected.toLowerCase()) {
    throw hashMismatchError(expected.toLowerCase(), actual)
  }
  return actual
}

export function findManifestEntry(
  manifest: UpdateManifest,
  platform: EnginePlatform,
  version: string
): UpdateManifestVersion | null {
  return (
    manifest.engine.versions.find(
      (entry) => entry.platform === platform && entry.version === version
    ) ?? null
  )
}
