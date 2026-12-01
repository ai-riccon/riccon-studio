import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AppSettingsView } from '@riccon/shared'

/**
 * 隐私基线（T028，data-model.md AppSettings.privacy / NFR-009）：
 * - telemetryOptIn / crashReportingOptIn 默认 false（默认由 createDefaultAppSettings 保证）
 * - 同意门控：未显式同意不得上报
 * - 崩溃日志仅本地留存：userData/logs/，上限 100MB / 保留 7 天滚动清理；默认不上传
 */

export const CRASH_LOG_LIMITS = {
  maxTotalBytes: 100 * 1024 * 1024,
  maxAgeDays: 7
} as const

export interface PrivacyPolicy {
  telemetryEnabled: boolean
  crashReportingEnabled: boolean
  /** 本特性不实现崩溃日志上传：恒为 false（留待后续版本明示开通） */
  crashUploadEnabled: false
}

export function crashLogsDir(userDataDir: string): string {
  return join(userDataDir, 'logs')
}

export function evaluatePrivacyPolicy(settings: AppSettingsView): PrivacyPolicy {
  return {
    telemetryEnabled: settings.privacy.telemetryOptIn === true,
    crashReportingEnabled: settings.privacy.crashReportingOptIn === true,
    crashUploadEnabled: false
  }
}

/** 同意门控：遥测仅在显式 opt-in 时允许；未同意一律拒绝。 */
export function canCollectTelemetry(settings: AppSettingsView): boolean {
  return evaluatePrivacyPolicy(settings).telemetryEnabled
}

/** 同意门控：崩溃诊断采集仅在显式 opt-in 时允许（上传始终关闭）。 */
export function canCollectCrashReports(settings: AppSettingsView): boolean {
  return evaluatePrivacyPolicy(settings).crashReportingEnabled
}

export interface WriteCrashLogOptions {
  now?: Date
  name?: string
  limits?: Partial<typeof CRASH_LOG_LIMITS>
}

export interface LogRotationResult {
  removed: string[]
  keptBytes: number
}

function logFileName(now: Date, name?: string): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const safeSuffix = name === undefined ? 'crash' : name.replace(/[^A-Za-z0-9._-]/g, '_')
  return `${stamp}-${safeSuffix}.log`
}

interface LogEntry {
  name: string
  path: string
  size: number
  mtimeMs: number
}

async function listLogs(dir: string): Promise<LogEntry[]> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const entries: LogEntry[] = []
  for (const name of names) {
    const filePath = join(dir, name)
    try {
      const info = await stat(filePath)
      if (info.isFile()) {
        entries.push({ name, path: filePath, size: info.size, mtimeMs: info.mtimeMs })
      }
    } catch {
      // 忽略不可读条目
    }
  }
  return entries
}

/** 日志滚动：先按保留期删除过期文件，再按总量上限从最旧开始删除。 */
export async function rotateCrashLogs(
  userDataDir: string,
  limits: Partial<typeof CRASH_LOG_LIMITS> = {},
  nowMs: number = Date.now()
): Promise<LogRotationResult> {
  const maxTotalBytes = limits.maxTotalBytes ?? CRASH_LOG_LIMITS.maxTotalBytes
  const maxAgeDays = limits.maxAgeDays ?? CRASH_LOG_LIMITS.maxAgeDays
  const dir = crashLogsDir(userDataDir)
  const removed: string[] = []
  const entries = await listLogs(dir)

  const ageLimitMs = maxAgeDays * 24 * 60 * 60 * 1000
  const fresh: LogEntry[] = []
  for (const entry of entries) {
    if (nowMs - entry.mtimeMs > ageLimitMs) {
      try {
        await rm(entry.path, { force: true })
        removed.push(entry.name)
      } catch {
        fresh.push(entry)
      }
    } else {
      fresh.push(entry)
    }
  }

  fresh.sort((left, right) => right.mtimeMs - left.mtimeMs)
  let keptBytes = 0
  const kept: LogEntry[] = []
  for (const entry of fresh) {
    if (keptBytes + entry.size > maxTotalBytes && kept.length > 0) {
      try {
        await rm(entry.path, { force: true })
        removed.push(entry.name)
      } catch {
        kept.push(entry)
        keptBytes += entry.size
      }
      continue
    }
    kept.push(entry)
    keptBytes += entry.size
  }
  return { removed, keptBytes }
}

/** 写入本地崩溃/诊断日志（不包含凭证；写入后按上限滚动清理）。 */
export async function writeCrashLog(
  userDataDir: string,
  content: string,
  options: WriteCrashLogOptions = {}
): Promise<string> {
  const dir = crashLogsDir(userDataDir)
  await mkdir(dir, { recursive: true })
  const fileName = logFileName(options.now ?? new Date(), options.name)
  const filePath = join(dir, fileName)
  await writeFile(filePath, content, 'utf8')
  await rotateCrashLogs(userDataDir, options.limits, (options.now ?? new Date()).getTime())
  return filePath
}
