import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  isRError,
  type EngineInstallation,
  type EngineMode,
  type EnginePlatform,
  type InstalledEngine,
  type RError,
  type UpdateManifestVersion,
  type UpdateProgress
} from '@riccon/shared'
import { assertAllowedRemoteUrl, isSha256Hex, MANIFEST_PLATFORMS, verifySha256File } from './manifest'
import { parseSemver } from '../engine/version'

/**
 * 引擎更新（T021，data-model.md EngineInstallation / 更新原子性）：
 * - userData/updates/tmp/ 下载 → SHA256 校验 → 版本化目录切换（userData/engine/versions/<version>/）
 * - Windows 文件锁：绝不替换运行中的二进制；内置版作为 fallback，activeVersion 元数据切换生效
 * - N-1 保留：installed[] ≤ 2（active + rollback），更早目录 best-effort 清理
 * - 启动清理未完成 tmp 产物；进度经 update:progress 回调
 */

export interface EngineUpdateLayout {
  engineRoot: string
  versionsDir: string
  installationPath: string
  downloadsTmpDir: string
}

export function resolveEngineUpdateLayout(userDataDir: string): EngineUpdateLayout {
  const engineRoot = join(userDataDir, 'engine')
  return {
    engineRoot,
    versionsDir: join(engineRoot, 'versions'),
    installationPath: join(engineRoot, 'installation.json'),
    downloadsTmpDir: join(userDataDir, 'updates', 'tmp')
  }
}

export function engineBinNameForPlatform(platform: EnginePlatform): string {
  return platform === 'win32-x64' ? 'opencode.exe' : 'opencode'
}

/**
 * 引擎更新磁盘空间下限（T044）：固定 2GB。
 * 理由：更新包体积未在清单中声明，无法按「包大小 × 2」动态计算；
 * 2GB ≈ 典型引擎包（~130MB 压缩 + 解包 + N-1 版本 + 下载临时）的充足余量。
 */
export const MIN_ENGINE_UPDATE_FREE_BYTES = 2 * 1024 * 1024 * 1024

export type FreeSpaceProbe = (dir: string) => Promise<number>

export async function defaultGetFreeSpaceBytes(dir: string): Promise<number> {
  const stats = await statfs(dir)
  return stats.bavail * stats.bsize
}

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function installFailed(detail: string, message = '引擎更新失败'): RError {
  return { code: 'UPDATE_INSTALL_FAILED', message, detail, action: 'retry' }
}

export function downloadFailed(detail: string): RError {
  return {
    code: 'UPDATE_DOWNLOAD_FAILED',
    message: '更新包下载失败，已保留当前版本',
    detail,
    action: 'retry'
  }
}

function emitProgress(
  onProgress: ((progress: UpdateProgress) => void) | undefined,
  progress: UpdateProgress
): void {
  onProgress?.(progress)
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${randomUUID()}.tmp`
  try {
    await writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await rename(tmpPath, filePath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw error
  }
}

function normalizeInstallation(raw: unknown): EngineInstallation | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const record = raw as Record<string, unknown>
  if (typeof record['platform'] !== 'string' || typeof record['activeVersion'] !== 'string') {
    return null
  }
  if (typeof record['bundledVersion'] !== 'string' || !Array.isArray(record['installed'])) {
    return null
  }
  const installed: InstalledEngine[] = []
  for (const item of record['installed']) {
    if (typeof item !== 'object' || item === null) {
      return null
    }
    const entry = item as Record<string, unknown>
    if (
      typeof entry['version'] !== 'string' ||
      typeof entry['path'] !== 'string' ||
      typeof entry['sha256'] !== 'string' ||
      typeof entry['installedAt'] !== 'string'
    ) {
      return null
    }
    installed.push({
      version: entry['version'],
      path: entry['path'],
      sha256: entry['sha256'],
      installedAt: entry['installedAt']
    })
  }
  const installation: EngineInstallation = {
    platform: record['platform'] as EngineInstallation['platform'],
    bundledVersion: record['bundledVersion'],
    installed,
    activeVersion: record['activeVersion']
  }
  if (typeof record['rollbackVersion'] === 'string') {
    installation.rollbackVersion = record['rollbackVersion']
  }
  return installation
}

/** 读取安装元数据；缺失/损坏返回 null（按未安装更新处理）。 */
export async function readInstallation(userDataDir: string): Promise<EngineInstallation | null> {
  const layout = resolveEngineUpdateLayout(userDataDir)
  try {
    const raw = JSON.parse(await readFile(layout.installationPath, 'utf8')) as unknown
    return normalizeInstallation(raw)
  } catch {
    return null
  }
}

export async function cleanupIncompleteDownloads(userDataDir: string): Promise<string[]> {
  const layout = resolveEngineUpdateLayout(userDataDir)
  let entries: string[]
  try {
    entries = await readdir(layout.downloadsTmpDir)
  } catch {
    return []
  }
  const removed: string[] = []
  for (const name of entries) {
    try {
      await rm(join(layout.downloadsTmpDir, name), { recursive: true, force: true })
      removed.push(name)
    } catch {
      // 忽略单个清理失败
    }
  }
  return removed
}

/** runtime 安装版解析（locate 优先级的接线由 B6/T023 完成；此处提供纯查询）。 */
export async function resolveRuntimeEngineBinary(
  userDataDir: string,
  platform: EnginePlatform
): Promise<{ version: string; binaryPath: string } | null> {
  const installation = await readInstallation(userDataDir)
  if (installation === null || installation.platform !== platform) {
    return null
  }
  const entry = installation.installed.find(
    (item) => item.version === installation.activeVersion
  )
  if (entry === undefined) {
    return null
  }
  return (await pathExists(entry.path)) ? { version: entry.version, binaryPath: entry.path } : null
}

export type ArtifactDownloader = (url: string, destPath: string) => Promise<void>

export async function defaultDownloadArtifact(url: string, destPath: string): Promise<void> {
  assertAllowedRemoteUrl(url, (detail) => downloadFailed(detail))
  let response: Response
  try {
    response = await fetch(url, { redirect: 'follow' })
  } catch (error) {
    throw downloadFailed(
      `下载请求失败: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (!response.ok || response.body === null) {
    throw downloadFailed(`下载失败 HTTP ${response.status}: ${url}`)
  }
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(destPath))
  } catch (error) {
    throw downloadFailed(
      `写入下载文件失败: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

export type ArchiveExtractor = (archivePath: string, destDir: string) => Promise<void>

/**
 * 默认解包（zip）：Windows 优先 PowerShell Expand-Archive（系统自带），
 * 其余 tar/unzip 兜底。生产路径使用；单测注入 extractor 避免真实归档。
 */
export async function defaultExtractArchive(archivePath: string, destDir: string): Promise<void> {
  await mkdir(destDir, { recursive: true })
  const escape = (value: string): string => value.replace(/'/g, "''")
  const attempts: Array<{ command: string; args: string[] }> =
    process.platform === 'win32'
      ? [
          {
            command: 'powershell',
            args: [
              '-NoProfile',
              '-ExecutionPolicy',
              'Bypass',
              '-Command',
              `Expand-Archive -LiteralPath '${escape(archivePath)}' -DestinationPath '${escape(destDir)}' -Force`
            ]
          },
          { command: 'tar', args: ['-xf', archivePath, '-C', destDir] }
        ]
      : [
          { command: 'tar', args: ['-xf', archivePath, '-C', destDir] },
          { command: 'unzip', args: ['-o', archivePath, '-d', destDir] }
        ]
  for (const attempt of attempts) {
    const result = spawnSync(attempt.command, attempt.args, { stdio: 'ignore' })
    if (!result.error && result.status === 0) {
      return
    }
  }
  throw installFailed(`更新包解压失败: ${archivePath}`)
}

async function findFileRecursive(dir: string, fileName: string): Promise<string | null> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = await findFileRecursive(fullPath, fileName)
      if (found !== null) {
        return found
      }
    } else if (entry.isFile() && entry.name === fileName) {
      return fullPath
    }
  }
  return null
}

export interface EngineVersionPersistence {
  activeVersion: string
  previousVersion: string | null
}

export type PersistEngineVersions = (state: EngineVersionPersistence) => Promise<void>

export interface InstallEngineUpdateOptions {
  userDataDir: string
  entry: UpdateManifestVersion
  /** 内置引擎版本（来自 resources NOTICE；作为 rollback fallback 与 metadata 基线） */
  bundledVersion: string
  /** 外部 server 模式禁用更新 */
  mode?: EngineMode
  download?: ArtifactDownloader
  extract?: ArchiveExtractor
  onProgress?: (progress: UpdateProgress) => void
  persistSettings?: PersistEngineVersions
  now?: () => Date
  /** 可用空间探测（默认 fs.statfs(userDataDir)；测试可注入） */
  getFreeSpaceBytes?: FreeSpaceProbe
  /** 空间阈值覆盖（测试用；默认 MIN_ENGINE_UPDATE_FREE_BYTES=2GB） */
  minFreeBytes?: number
}

export interface InstallEngineUpdateResult {
  installation: EngineInstallation
  binaryPath: string
  settings: EngineVersionPersistence
}

function validateEntry(entry: UpdateManifestVersion): void {
  if (parseSemver(entry.version) === null) {
    throw installFailed(`版本号非法: ${String(entry.version)}`)
  }
  if (!(MANIFEST_PLATFORMS as readonly string[]).includes(entry.platform)) {
    throw installFailed(`平台不受支持: ${String(entry.platform)}`)
  }
  if (!isSha256Hex(entry.sha256)) {
    throw installFailed('清单 sha256 格式非法')
  }
  assertAllowedRemoteUrl(entry.url, (detail) => installFailed(detail))
}

export async function installEngineUpdate(
  options: InstallEngineUpdateOptions
): Promise<InstallEngineUpdateResult> {
  const mode = options.mode ?? 'bundled'
  if (mode === 'external') {
    throw installFailed('外部 server 模式下已禁用引擎更新', '外部 server 模式不支持引擎更新')
  }
  validateEntry(options.entry)
  // T044：下载前磁盘空间预检（不足则拒绝，不破坏现有引擎）
  const minFreeBytes = options.minFreeBytes ?? MIN_ENGINE_UPDATE_FREE_BYTES
  const probe = options.getFreeSpaceBytes ?? defaultGetFreeSpaceBytes
  try {
    const freeBytes = await probe(options.userDataDir)
    if (freeBytes < minFreeBytes) {
      throw installFailed(
        `磁盘空间不足：至少需要 ${formatGb(minFreeBytes)}，当前可用 ${formatGb(freeBytes)}`,
        '磁盘空间不足，无法安装引擎更新，请清理磁盘后重试'
      )
    }
  } catch (error) {
    if (isRError(error)) {
      throw error
    }
    // 探测失败不阻塞安装（诊断日志）
    console.warn(
      '[update] 磁盘空间探测失败，跳过预检:',
      error instanceof Error ? error.message : String(error)
    )
  }
  const layout = resolveEngineUpdateLayout(options.userDataDir)
  const binName = engineBinNameForPlatform(options.entry.platform)
  const tmpPath = join(layout.downloadsTmpDir, `${options.entry.version}-${randomUUID()}.zip`)
  const stagingDir = join(layout.versionsDir, `.staging-${randomUUID()}`)
  const targetDir = join(layout.versionsDir, options.entry.version)
  let renamed = false
  let metadataWritten = false

  await mkdir(layout.downloadsTmpDir, { recursive: true })
  try {
    emitProgress(options.onProgress, { target: 'engine', phase: 'downloading' })
    await (options.download ?? defaultDownloadArtifact)(options.entry.url, tmpPath)

    emitProgress(options.onProgress, { target: 'engine', phase: 'verifying' })
    await verifySha256File(tmpPath, options.entry.sha256)

    emitProgress(options.onProgress, { target: 'engine', phase: 'installing' })
    await mkdir(stagingDir, { recursive: true })
    await mkdir(layout.versionsDir, { recursive: true })
    await (options.extract ?? defaultExtractArchive)(tmpPath, stagingDir)
    const found = await findFileRecursive(stagingDir, binName)
    if (found === null) {
      throw installFailed(`更新包内缺少引擎二进制 ${binName}`)
    }
    const rootBinary = join(stagingDir, binName)
    if (found !== rootBinary) {
      await copyFile(found, rootBinary)
    }

    if (await pathExists(targetDir)) {
      // Windows 文件锁：目标版本可能在运行中；删除失败即拒绝（不替换运行中二进制）
      try {
        await rm(targetDir, { recursive: true, force: true })
      } catch {
        throw installFailed('目标版本目录被占用（引擎可能正在运行该版本），请停止引擎后重试')
      }
    }
    await rename(stagingDir, targetDir)
    renamed = true

    const previous = await readInstallation(options.userDataDir)
    const previousActive = previous?.activeVersion ?? options.bundledVersion
    const entryRecord: InstalledEngine = {
      version: options.entry.version,
      path: join(targetDir, binName),
      sha256: options.entry.sha256.toLowerCase(),
      installedAt: (options.now?.() ?? new Date()).toISOString()
    }
    const merged = [
      entryRecord,
      ...(previous?.installed ?? []).filter((item) => item.version !== entryRecord.version)
    ].slice(0, 2)
    const installation: EngineInstallation = {
      platform: options.entry.platform,
      bundledVersion: previous?.bundledVersion ?? options.bundledVersion,
      installed: merged,
      activeVersion: entryRecord.version
    }
    if (previousActive !== entryRecord.version) {
      installation.rollbackVersion = previousActive
    }
    const settings: EngineVersionPersistence = {
      activeVersion: entryRecord.version,
      previousVersion: previousActive === entryRecord.version ? null : previousActive
    }

    if (options.persistSettings !== undefined) {
      await options.persistSettings(settings)
    }
    await writeJsonAtomic(layout.installationPath, installation)
    metadataWritten = true

    // N-1 保留：清理超出 installed[] 的版本目录（best-effort；被占用时保留）
    const keep = new Set(merged.map((item) => item.version))
    const versionEntries = await readdir(layout.versionsDir, { withFileTypes: true }).catch(
      () => []
    )
    for (const entry of versionEntries) {
      if (entry.isDirectory() && !entry.name.startsWith('.staging-') && !keep.has(entry.name)) {
        await rm(join(layout.versionsDir, entry.name), { recursive: true, force: true }).catch(
          () => undefined
        )
      }
    }

    emitProgress(options.onProgress, { target: 'engine', phase: 'done' })
    return { installation, binaryPath: entryRecord.path, settings }
  } catch (error) {
    const rerror: RError = isRError(error)
      ? error
      : installFailed(error instanceof Error ? error.message : String(error))
    emitProgress(options.onProgress, { target: 'engine', phase: 'failed', error: rerror })
    if (renamed && !metadataWritten) {
      await rm(targetDir, { recursive: true, force: true }).catch(() => undefined)
    }
    throw rerror
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
    await rm(tmpPath, { force: true }).catch(() => undefined)
  }
}

export interface RollbackEngineUpdateOptions {
  userDataDir: string
  mode?: EngineMode
  persistSettings?: PersistEngineVersions
  onProgress?: (progress: UpdateProgress) => void
}

export interface RollbackEngineUpdateResult {
  ok: boolean
  installation: EngineInstallation
  /** 回滚目标为内置版时为 null（由 locate 回落 resources 内置二进制） */
  binaryPath: string | null
}

export async function rollbackEngineUpdate(
  options: RollbackEngineUpdateOptions
): Promise<RollbackEngineUpdateResult> {
  const mode = options.mode ?? 'bundled'
  if (mode === 'external') {
    throw installFailed('外部 server 模式下已禁用引擎回滚', '外部 server 模式不支持引擎回滚')
  }
  const installation = await readInstallation(options.userDataDir)
  if (installation === null || installation.rollbackVersion === undefined) {
    throw installFailed('没有可回滚的引擎版本', '引擎回滚失败')
  }
  const targetVersion = installation.rollbackVersion
  const targetEntry = installation.installed.find((item) => item.version === targetVersion)
  if (targetEntry !== undefined && !(await pathExists(targetEntry.path))) {
    throw installFailed(`回滚目标版本文件缺失: ${targetVersion}`, '引擎回滚失败')
  }
  const next: EngineInstallation = {
    ...installation,
    activeVersion: targetVersion,
    rollbackVersion: installation.activeVersion
  }
  const settings: EngineVersionPersistence = {
    activeVersion: targetVersion,
    previousVersion: installation.activeVersion
  }
  if (options.persistSettings !== undefined) {
    await options.persistSettings(settings)
  }
  const layout = resolveEngineUpdateLayout(options.userDataDir)
  await writeJsonAtomic(layout.installationPath, next)
  emitProgress(options.onProgress, { target: 'engine', phase: 'done' })
  return { ok: true, installation: next, binaryPath: targetEntry?.path ?? null }
}
