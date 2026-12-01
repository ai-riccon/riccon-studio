import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDefaultAppSettings, type AppSettingsView } from '@riccon/shared'
import {
  CRASH_LOG_LIMITS,
  canCollectCrashReports,
  canCollectTelemetry,
  crashLogsDir,
  evaluatePrivacyPolicy,
  rotateCrashLogs,
  writeCrashLog
} from '../privacy'

function makeView(privacy: Partial<AppSettingsView['privacy']> = {}): AppSettingsView {
  const defaults = createDefaultAppSettings()
  return {
    schemaVersion: defaults.schemaVersion,
    update: defaults.update,
    privacy: { ...defaults.privacy, ...privacy },
    engine: defaults.engine,
    externalServer: {
      enabled: defaults.externalServer.enabled,
      url: defaults.externalServer.url,
      authType: defaults.externalServer.authType,
      username: defaults.externalServer.username,
      headerName: defaults.externalServer.headerName,
      hasSecret: false
    }
  }
}

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'riccon-privacy-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('privacy defaults and consent gating', () => {
  it('defaults to telemetry/crashReporting off and upload always off', () => {
    const view = makeView()
    expect(view.privacy).toEqual({ telemetryOptIn: false, crashReportingOptIn: false })
    expect(evaluatePrivacyPolicy(view)).toEqual({
      telemetryEnabled: false,
      crashReportingEnabled: false,
      crashUploadEnabled: false
    })
    expect(canCollectTelemetry(view)).toBe(false)
    expect(canCollectCrashReports(view)).toBe(false)
  })

  it('gates each consent independently and never enables upload', () => {
    const telemetryOnly = makeView({ telemetryOptIn: true })
    expect(canCollectTelemetry(telemetryOnly)).toBe(true)
    expect(canCollectCrashReports(telemetryOnly)).toBe(false)

    const crashOnly = makeView({ crashReportingOptIn: true })
    expect(canCollectTelemetry(crashOnly)).toBe(false)
    expect(canCollectCrashReports(crashOnly)).toBe(true)
    expect(evaluatePrivacyPolicy(crashOnly).crashUploadEnabled).toBe(false)
  })
})

describe('crash log rotation', () => {
  it('writes crash logs into userData/logs without creating files elsewhere', async () => {
    const filePath = await writeCrashLog(root, 'boom: stack trace', { name: 'main' })
    expect(filePath.startsWith(crashLogsDir(root))).toBe(true)
    expect(filePath.endsWith('.log')).toBe(true)
    expect(await readFile(filePath, 'utf8')).toBe('boom: stack trace')
    const files = await readdir(root)
    expect(files).toEqual(['logs'])
  })

  it('removes logs older than the retention window', async () => {
    const dir = crashLogsDir(root)
    await mkdir(dir, { recursive: true })
    const now = Date.now()
    const oldPath = join(dir, 'old.log')
    const freshPath = join(dir, 'fresh.log')
    await writeFile(oldPath, 'old', 'utf8')
    await writeFile(freshPath, 'fresh', 'utf8')
    const eightDaysAgo = (now - 8 * 24 * 60 * 60 * 1000) / 1000
    await utimes(oldPath, eightDaysAgo, eightDaysAgo)

    const result = await rotateCrashLogs(root, {}, now)
    expect(result.removed).toContain('old.log')
    expect(await readdir(dir)).toEqual(['fresh.log'])
    expect(CRASH_LOG_LIMITS.maxAgeDays).toBe(7)
    expect(CRASH_LOG_LIMITS.maxTotalBytes).toBe(100 * 1024 * 1024)
  })

  it('evicts oldest logs when the total size exceeds the cap', async () => {
    const dir = crashLogsDir(root)
    await mkdir(dir, { recursive: true })
    const now = Date.now()
    const newest = join(dir, 'newest.log')
    const middle = join(dir, 'middle.log')
    const smallest = join(dir, 'smallest.log')
    await writeFile(newest, 'x'.repeat(6), 'utf8')
    await writeFile(middle, 'y'.repeat(6), 'utf8')
    await writeFile(smallest, 'z'.repeat(3), 'utf8')
    const seconds = (offsetMs: number): number =>
      (now - offsetMs) / 1000
    await utimes(newest, seconds(1000), seconds(1000))
    await utimes(middle, seconds(2000), seconds(2000))
    await utimes(smallest, seconds(3000), seconds(3000))

    const result = await rotateCrashLogs(root, { maxTotalBytes: 10 }, now)
    const remaining = (await readdir(dir)).sort()
    expect(result.removed).toContain('middle.log')
    expect(remaining).toEqual(['newest.log', 'smallest.log'])
    expect(result.keptBytes).toBe(9)
  })

  it('rotates after each crash log write (old files cleaned automatically)', async () => {
    const dir = crashLogsDir(root)
    await mkdir(dir, { recursive: true })
    const stalePath = join(dir, 'stale.log')
    await writeFile(stalePath, 'stale', 'utf8')
    const tenDaysAgo = (Date.now() - 10 * 24 * 60 * 60 * 1000) / 1000
    await utimes(stalePath, tenDaysAgo, tenDaysAgo)

    await writeCrashLog(root, 'new crash', { name: 'renderer' })
    const remaining = await readdir(dir)
    expect(remaining).not.toContain('stale.log')
    expect(remaining).toHaveLength(1)
    const info = await stat(join(dir, remaining[0] ?? ''))
    expect(info.size).toBeGreaterThan(0)
  })
})
