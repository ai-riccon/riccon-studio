import { constants } from 'node:fs'
import { access, readFile } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import type { EngineInstallation, EnginePlatform, RError } from '@riccon/shared'

/**
 * 引擎定位（data-model.md EngineInstallation / research R1/R2/R5）：
 * - 打包：resources/engine/<platform>/opencode(.exe)；开发：apps/desktop/resources/engine/<platform>/
 * - OPENCODE_BIN 可覆盖二进制路径（开发联调）
 * - 注入 PATH 供 SDK 子进程解析依赖命令；SDK 侧仍以绝对 command 启动（不依赖 PATH 查找）
 * - bundledVersion 从生成的 NOTICE-opencode.md 解析（fetch-engine.mjs 产物）
 * 本模块不 import electron，便于纯 Node 测试。
 */

export const ENGINE_SERVE_ARGS = ['serve', '--service'] as const

/** 引擎托管端口覆盖（E2E/隔离环境经 RICCON_ENGINE_PORT 注入随机端口，见 e2e/fixtures/app.ts）。 */
export function parseEnginePort(raw: string | undefined): number | null {
  if (raw === undefined) {
    return null
  }
  const port = Number.parseInt(raw, 10)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : null
}

export type EngineLocationSource = 'bundled' | 'env-override' | 'runtime'

export interface EngineLocation {
  platform: EnginePlatform
  binaryPath: string
  source: EngineLocationSource
  bundledVersion: string | null
  /** SDK Service.ensure 的 command（绝对路径，避免 PATH 歧义） */
  command: readonly string[]
  /** 子进程环境：PATH 前缀为二进制所在目录 */
  spawnEnv: Record<string, string>
}

export interface LocateEngineOptions {
  /** resources/engine 根目录（不含平台子目录） */
  resourcesEngineDir: string
  platform?: EnginePlatform
  env?: Record<string, string | undefined>
  /** 显式覆盖二进制（最高优先级） */
  overrideBinaryPath?: string
  /**
   * runtime 安装版（userData/engine/versions/<active>/<bin>，T021）。
   * 优先级：overrideBinaryPath > OPENCODE_BIN > runtimeBinaryPath > bundled（内置 fallback）。
   */
  runtimeBinaryPath?: string
}

export function resolveEnginePlatform(
  platform: string = process.platform,
  arch: string = process.arch
): EnginePlatform | null {
  const key = `${platform}-${arch}`
  switch (key) {
    case 'win32-x64':
    case 'darwin-x64':
    case 'darwin-arm64':
    case 'linux-x64':
      return key
    default:
      return null
  }
}

export function engineBinNameFor(platform: EnginePlatform): string {
  return platform === 'win32-x64' ? 'opencode.exe' : 'opencode'
}

/** 打包/开发两种形态的资源根解析（electron 相关值由调用方注入）。 */
export function resolveResourcesEngineDir(input: {
  isPackaged: boolean
  resourcesPath: string
  appPath: string
}): string {
  return input.isPackaged
    ? join(input.resourcesPath, 'engine')
    : join(input.appPath, 'resources', 'engine')
}

export function engineMissingError(detail: string, message = '未找到可用的本地引擎，请检查安装完整性后重试'): RError {
  return { code: 'ENGINE_MISSING', message, detail, action: 'retry' }
}

/** NOTICE-opencode.md 解析（版本 / 归档哈希），缺失或格式不符返回 null 字段。 */
export function parseNotice(notice: string): { version: string | null; sha256: string | null } {
  const versionMatch = /^-\s*版本[：:]\s*(\S+)\s*$/m.exec(notice)
  const shaMatch = /^-\s*归档\s*SHA256[：:]\s*([0-9a-fA-F]{64})\s*$/m.exec(notice)
  return {
    version: versionMatch?.[1] ?? null,
    sha256: shaMatch?.[1]?.toLowerCase() ?? null
  }
}

export async function readBundledNotice(resourcesEngineDir: string): Promise<{
  version: string | null
  sha256: string | null
}> {
  try {
    const notice = await readFile(join(resourcesEngineDir, 'NOTICE-opencode.md'), 'utf8')
    return parseNotice(notice)
  } catch {
    return { version: null, sha256: null }
  }
}

/** 大小写不敏感地在前缀 PATH（Windows 环境可能出现 Path/PATH 混用）。 */
export function withPathPrefixed(
  env: Record<string, string | undefined>,
  dir: string
): Record<string, string> {
  const next: Record<string, string> = {}
  let pathKey: string | null = null
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      continue
    }
    if (key.toLowerCase() === 'path') {
      pathKey = key
      continue
    }
    next[key] = value
  }
  const current = pathKey === null ? undefined : env[pathKey]
  const prefix = dir.endsWith(delimiter) ? dir : `${dir}${delimiter}`
  next[pathKey ?? 'PATH'] =
    current === undefined || current.length === 0
      ? dir
      : current.startsWith(prefix)
        ? current
        : `${prefix}${current}`
  return next
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.F_OK)
    return true
  } catch {
    return false
  }
}

export async function locateEngine(options: LocateEngineOptions): Promise<EngineLocation> {
  const env = options.env ?? process.env
  const platform = options.platform ?? resolveEnginePlatform()
  if (platform === null) {
    throw engineMissingError(
      `不支持的平台: ${process.platform}-${process.arch}`,
      '当前平台暂无内置引擎，请使用受支持的平台或配置外部 server'
    )
  }
  const envOverride = env['OPENCODE_BIN']?.trim()
  const override = options.overrideBinaryPath ?? (envOverride !== undefined && envOverride.length > 0 ? envOverride : undefined)
  const runtimeBinary =
    options.runtimeBinaryPath !== undefined && options.runtimeBinaryPath.length > 0
      ? options.runtimeBinaryPath
      : undefined
  const binName = engineBinNameFor(platform)
  const bundledPath = join(options.resourcesEngineDir, platform, binName)
  const binaryPath = override ?? runtimeBinary ?? bundledPath
  if (!(await exists(binaryPath))) {
    throw engineMissingError(`未找到引擎二进制: ${binaryPath}（platform=${platform}）`)
  }
  const source: EngineLocationSource =
    override !== undefined ? 'env-override' : runtimeBinary !== undefined ? 'runtime' : 'bundled'
  const notice = await readBundledNotice(options.resourcesEngineDir)
  const port = parseEnginePort(env['RICCON_ENGINE_PORT'])
  const command = [
    binaryPath,
    ...ENGINE_SERVE_ARGS,
    ...(port === null ? [] : ['--port', String(port)])
  ]
  return {
    platform,
    binaryPath,
    source,
    bundledVersion: notice.version,
    command,
    spawnEnv: withPathPrefixed(env, dirname(binaryPath))
  }
}

/** 生成安装元数据（data-model.md EngineInstallation；持久化由引擎更新模块负责，T021）。 */
export function createInstallationRecord(
  location: EngineLocation,
  installedAt: string = new Date().toISOString()
): EngineInstallation {
  const notice = location.bundledVersion
  const installed =
    notice === null
      ? []
      : [
          {
            version: notice,
            path: location.binaryPath,
            sha256: '', // 归档哈希在 NOTICE 中记录；此处由 T021 更新为二进制完整性记录
            installedAt
          }
        ]
  return {
    platform: location.platform,
    bundledVersion: notice ?? 'unknown',
    installed,
    activeVersion: notice ?? 'unknown'
  }
}
