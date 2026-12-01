import { describe, expect, it, vi } from 'vitest'
import { isRError, type AppSettingsView, type RError } from '@riccon/shared'
import {
  APP_UPDATE_DEV_NOTICE,
  APP_UPDATE_DISABLED_NOTE,
  APP_UPDATE_NO_SOURCE_NOTE,
  APP_UPDATE_OFFICIAL_UNCONFIGURED_NOTE,
  AppUpdateManager,
  resolveMirrorFeed,
  type UpdaterLike
} from '../app-update'

function makeSettings(overrides: Partial<AppSettingsView['update']> = {}): AppSettingsView {
  return {
    schemaVersion: 1,
    update: { channel: 'mirror', sourceUrl: 'https://mirror.example.com/updates', autoCheck: true, ...overrides },
    privacy: { telemetryOptIn: false, crashReportingOptIn: false },
    engine: { mode: 'bundled', activeVersion: null, previousVersion: null },
    externalServer: {
      enabled: false,
      url: null,
      authType: 'basic',
      username: 'opencode',
      headerName: null,
      hasSecret: false
    }
  }
}

interface FakeUpdater {
  updater: UpdaterLike
  feedCalls: Array<{ provider: string; url: string }>
  checkCalls: () => number
  downloadCalls: () => number
  emit: (event: string, ...args: unknown[]) => void
}

function makeUpdater(behavior: {
  check?: () => Promise<{ updateInfo?: { version?: string } } | null | undefined>
  download?: () => Promise<unknown>
} = {}): FakeUpdater {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const feedCalls: Array<{ provider: string; url: string }> = []
  let checks = 0
  let downloads = 0
  const updater: UpdaterLike = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    setFeedURL: (options) => {
      feedCalls.push(options)
    },
    checkForUpdates: async () => {
      checks += 1
      return behavior.check !== undefined ? await behavior.check() : { updateInfo: { version: '0.2.0' } }
    },
    downloadUpdate: async () => {
      downloads += 1
      return behavior.download !== undefined ? await behavior.download() : undefined
    },
    on: (event, listener) => {
      const current = listeners.get(event) ?? []
      current.push(listener)
      listeners.set(event, current)
    }
  }
  return {
    updater,
    feedCalls,
    checkCalls: () => checks,
    downloadCalls: () => downloads,
    emit: (event, ...args) => {
      for (const listener of listeners.get(event) ?? []) {
        listener(...args)
      }
    }
  }
}

interface Harness extends FakeUpdater {
  manager: AppUpdateManager
  broadcasts: Array<{ channel: string; payload: unknown }>
  loadUpdater: ReturnType<typeof vi.fn>
}

function makeHarness(options: {
  settings?: AppSettingsView
  isPackaged?: boolean
  behavior?: Parameters<typeof makeUpdater>[0]
  loaderThrows?: boolean
} = {}): Harness {
  const fake = makeUpdater(options.behavior)
  const broadcasts: Array<{ channel: string; payload: unknown }> = []
  const loadUpdater = vi.fn(async () => {
    if (options.loaderThrows === true) {
      throw new Error('electron-updater missing')
    }
    return fake.updater
  })
  const manager = new AppUpdateManager({
    readSettings: async () => options.settings ?? makeSettings(),
    getAppVersion: () => '0.1.0',
    isPackaged: options.isPackaged ?? true,
    broadcast: (channel, payload) => {
      broadcasts.push({ channel, payload })
    },
    loadUpdater: loadUpdater as unknown as () => Promise<UpdaterLike>
  })
  return { ...fake, manager, broadcasts, loadUpdater }
}

async function asRError(promise: Promise<unknown>): Promise<RError> {
  try {
    await promise
  } catch (error) {
    expect(isRError(error)).toBe(true)
    return error as RError
  }
  throw new Error('expected rejection')
}

describe('checkForUpdates gating (disabled / dev / no feed)', () => {
  it('returns disabled note without loading the updater or any network', async () => {
    const harness = makeHarness({ settings: makeSettings({ channel: 'disabled' }) })
    const result = await harness.manager.checkForUpdates()
    expect(result).toMatchObject({ target: 'app', available: false, notes: APP_UPDATE_DISABLED_NOTE })
    expect(harness.loadUpdater).not.toHaveBeenCalled()
    expect(harness.broadcasts).toEqual([])
  })

  it('degrades to a readable notice in dev (not packaged) without loading the updater', async () => {
    const harness = makeHarness({ isPackaged: false })
    const result = await harness.manager.checkForUpdates()
    expect(result.notes).toBe(APP_UPDATE_DEV_NOTICE)
    expect(harness.loadUpdater).not.toHaveBeenCalled()
  })

  it('reports missing/invalid mirror source without network', async () => {
    const missing = makeHarness({ settings: makeSettings({ sourceUrl: null }) })
    expect((await missing.manager.checkForUpdates()).notes).toBe(APP_UPDATE_NO_SOURCE_NOTE)
    expect(missing.loadUpdater).not.toHaveBeenCalled()

    const insecure = makeHarness({
      settings: makeSettings({ sourceUrl: 'http://mirror.example.com/updates' })
    })
    const insecureResult = await insecure.manager.checkForUpdates()
    expect(insecureResult.notes).toContain('URL 非法')
    expect(insecure.loadUpdater).not.toHaveBeenCalled()
  })

  it('resolves mirror feed with trailing slash and localhost http exception', () => {
    expect(resolveMirrorFeed(makeSettings({ sourceUrl: 'https://mirror.example.com/updates' }))).toEqual({
      feed: 'https://mirror.example.com/updates/'
    })
    expect(resolveMirrorFeed(makeSettings({ sourceUrl: 'http://127.0.0.1:9000' }))).toEqual({
      feed: 'http://127.0.0.1:9000/'
    })
  })
})

describe('checkForUpdates with mocked updater', () => {
  it('configures the generic provider feed and reports available version', async () => {
    const harness = makeHarness()
    const result = await harness.manager.checkForUpdates()
    expect(harness.feedCalls).toEqual([
      { provider: 'generic', url: 'https://mirror.example.com/updates/' }
    ])
    expect(harness.checkCalls()).toBe(1)
    expect(result).toMatchObject({
      target: 'app',
      available: true,
      currentVersion: '0.1.0',
      latestVersion: '0.2.0'
    })
    expect(harness.broadcasts.at(0)).toMatchObject({
      channel: 'update:progress',
      payload: { target: 'app', phase: 'checking' }
    })
  })

  it('reports not-available when latest equals current version', async () => {
    const harness = makeHarness({ behavior: { check: async () => ({ updateInfo: { version: '0.1.0' } }) } })
    const result = await harness.manager.checkForUpdates()
    expect(result.available).toBe(false)
    expect(result.latestVersion).toBe('0.1.0')
  })

  it('maps check failures to UPDATE_CHECK_FAILED', async () => {
    const harness = makeHarness({
      behavior: {
        check: async () => {
          throw new Error('network down')
        }
      }
    })
    const rerror = await asRError(harness.manager.checkForUpdates())
    expect(rerror.code).toBe('UPDATE_CHECK_FAILED')
    expect(rerror.detail).toContain('network down')
  })

  it('maps missing embedded feed config (app-update.yml) to a readable notice', async () => {
    const harness = makeHarness({
      settings: makeSettings({ channel: 'official', sourceUrl: null }),
      behavior: {
        check: async () => {
          throw new Error("Cannot find module 'app-update.yml'")
        }
      }
    })
    const result = await harness.manager.checkForUpdates()
    expect(result.notes).toBe(APP_UPDATE_OFFICIAL_UNCONFIGURED_NOTE)
  })
})

describe('installUpdate', () => {
  it('rejects in disabled/dev modes with progress failed events', async () => {
    const disabled = makeHarness({ settings: makeSettings({ channel: 'disabled' }) })
    const disabledError = await asRError(disabled.manager.installUpdate())
    expect(disabledError.code).toBe('UPDATE_INSTALL_FAILED')
    expect(disabled.broadcasts.at(-1)).toMatchObject({
      payload: { target: 'app', phase: 'failed' }
    })

    const dev = makeHarness({ isPackaged: false })
    const devError = await asRError(dev.manager.installUpdate())
    expect(devError.message).toBe(APP_UPDATE_DEV_NOTICE)
    expect(dev.downloadCalls()).toBe(0)
  })

  it('downloads and forwards progress events (percent / done)', async () => {
    const harness = makeHarness()
    await harness.manager.installUpdate()
    expect(harness.downloadCalls()).toBe(1)

    harness.emit('download-progress', { percent: 42.5 })
    harness.emit('download-progress', { percent: 'bad' })
    harness.emit('update-downloaded')

    const appProgress = harness.broadcasts
      .filter((item) => item.channel === 'update:progress')
      .map((item) => item.payload as { phase: string; percent?: number })
    expect(appProgress.at(0)).toMatchObject({ phase: 'downloading', percent: 42.5 })
    expect(appProgress.at(1)).toMatchObject({ phase: 'downloading' })
    expect(appProgress.at(1)?.percent).toBeUndefined()
    expect(appProgress.at(2)).toMatchObject({ phase: 'done' })
  })

  it('maps download failures to UPDATE_DOWNLOAD_FAILED', async () => {
    const harness = makeHarness({
      behavior: {
        download: async () => {
          throw new Error('disk full')
        }
      }
    })
    const rerror = await asRError(harness.manager.installUpdate())
    expect(rerror.code).toBe('UPDATE_DOWNLOAD_FAILED')
    expect(rerror.detail).toContain('disk full')
    expect(harness.broadcasts.at(-1)).toMatchObject({
      payload: { target: 'app', phase: 'failed' }
    })
  })
})

describe('maybeAutoCheck (startup silent check)', () => {
  it('skips when autoCheck=false or channel=disabled', async () => {
    const off = makeHarness({ settings: makeSettings({ autoCheck: false }) })
    await off.manager.maybeAutoCheck()
    expect(off.loadUpdater).not.toHaveBeenCalled()

    const disabled = makeHarness({ settings: makeSettings({ channel: 'disabled' }) })
    await disabled.manager.maybeAutoCheck()
    expect(disabled.loadUpdater).not.toHaveBeenCalled()
  })

  it('runs a silent check when enabled and swallows failures', async () => {
    const harness = makeHarness()
    await harness.manager.maybeAutoCheck()
    expect(harness.loadUpdater).toHaveBeenCalledTimes(1)
    expect(harness.checkCalls()).toBe(1)

    const failing = makeHarness({
      behavior: {
        check: async () => {
          throw new Error('offline')
        }
      }
    })
    await expect(failing.manager.maybeAutoCheck()).resolves.toBeUndefined()
  })
})
