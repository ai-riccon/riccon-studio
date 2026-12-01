import { describe, expect, it, vi } from 'vitest'
import {
  isRError,
  type AppSettingsView,
  type RError,
  type UpdateManifest,
  type UpdateManifestVersion
} from '@riccon/shared'
import { IpcRegistry, type IpcTransport } from '../registry'
import {
  EXTERNAL_MODE_UPDATE_NOTE,
  OFFICIAL_UPDATE_INVALID_NOTE,
  OFFICIAL_UPDATE_UNCONFIGURED_NOTE,
  UPDATE_DISABLED_NOTE,
  checkEngineUpdate,
  createEngineUpdateLock,
  registerUpdateIpc,
  resolveManifestUrl,
  type UpdateIpcDeps
} from '../update'

function makeSettings(overrides: Partial<AppSettingsView> = {}): AppSettingsView {
  const base: AppSettingsView = {
    schemaVersion: 1,
    update: { channel: 'mirror', sourceUrl: 'http://127.0.0.1:9444', autoCheck: false },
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
  return { ...base, ...overrides }
}

function entry(version: string, overrides: Partial<UpdateManifestVersion> = {}): UpdateManifestVersion {
  return {
    version,
    platform: 'win32-x64',
    url: `https://mirror.example.com/opencode-${version}.zip`,
    sha256: 'a'.repeat(64),
    ...overrides
  }
}

function makeManifest(entries: UpdateManifestVersion[]): UpdateManifest {
  return { channel: 'stable', engine: { versions: entries } }
}

interface Harness {
  deps: UpdateIpcDeps
  broadcasts: Array<{ channel: string; payload: unknown }>
  restartEngine: ReturnType<typeof vi.fn>
}

function makeHarness(overrides: Partial<UpdateIpcDeps> = {}): Harness {
  const broadcasts: Array<{ channel: string; payload: unknown }> = []
  const restartEngine = vi.fn(async () => ({
    status: 'ready' as const,
    mode: 'bundled' as const,
    restarts: 1,
    version: '2.4.8',
    url: 'http://127.0.0.1:4096'
  }))
  const deps: UpdateIpcDeps = {
    userDataDir: () => 'C:/tmp/userData',
    readSettings: async () => makeSettings(),
    getAppVersion: () => '0.1.0',
    getPlatform: () => 'win32-x64',
    getCurrentEngineVersion: async () => '2.4.3',
    getBundledVersion: async () => '2.4.3',
    persistEngineVersions: vi.fn(async () => undefined),
    getEngineState: () => ({ status: 'ready', mode: 'bundled', restarts: 0 }),
    restartEngine: restartEngine as unknown as UpdateIpcDeps['restartEngine'],
    broadcast: (channel, payload) => {
      broadcasts.push({ channel, payload })
    },
    ...overrides
  }
  return { deps, broadcasts, restartEngine }
}

function makeRegistry(): { registry: IpcRegistry; handled: string[] } {
  const handled: string[] = []
  const transport: IpcTransport = {
    handle: (channel) => {
      handled.push(channel)
    }
  }
  return { registry: new IpcRegistry(transport), handled }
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

describe('resolveManifestUrl', () => {
  it('maps mirror / disabled and official via RICCON_UPDATE_URL (T041)', () => {
    const official = makeSettings({
      update: { channel: 'official', sourceUrl: null, autoCheck: true }
    })
    expect(resolveManifestUrl(official, {})).toEqual({
      url: null,
      note: OFFICIAL_UPDATE_UNCONFIGURED_NOTE
    })
    expect(resolveManifestUrl(official, { RICCON_UPDATE_URL: 'https://updates.example.com' })).toEqual({
      url: 'https://updates.example.com/opencode/manifest.json'
    })
    expect(resolveManifestUrl(official, { RICCON_UPDATE_URL: 'http://updates.example.com' })).toEqual({
      url: null,
      note: OFFICIAL_UPDATE_INVALID_NOTE
    })
    expect(resolveManifestUrl(makeSettings(), {})).toEqual({
      url: 'http://127.0.0.1:9444/manifest.json'
    })
    expect(
      resolveManifestUrl(
        makeSettings({ update: { channel: 'mirror', sourceUrl: 'http://127.0.0.1:9444/', autoCheck: false } }),
        {}
      )
    ).toEqual({ url: 'http://127.0.0.1:9444/manifest.json' })
    expect(
      resolveManifestUrl(
        makeSettings({ update: { channel: 'disabled', sourceUrl: null, autoCheck: false } }),
        {}
      )
    ).toEqual({ url: null, note: UPDATE_DISABLED_NOTE })
  })

  it('rejects mirror without sourceUrl as SETTINGS_INVALID', async () => {
    const rerror = await asRError(
      Promise.resolve().then(() =>
        resolveManifestUrl(
          makeSettings({ update: { channel: 'mirror', sourceUrl: null, autoCheck: false } })
        )
      )
    )
    expect(rerror.code).toBe('SETTINGS_INVALID')
  })
})

describe('checkEngineUpdate', () => {
  it('returns disabled note without any network call', async () => {
    const fetchManifest = vi.fn()
    const { deps } = makeHarness({ fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'] })
    const result = await checkEngineUpdate(
      deps,
      makeSettings({ update: { channel: 'disabled', sourceUrl: null, autoCheck: false } })
    )
    expect(result.available).toBe(false)
    expect(result.latestVersion).toBeNull()
    expect(result.notes).toBe(UPDATE_DISABLED_NOTE)
    expect(fetchManifest).not.toHaveBeenCalled()
  })

  it('reports latest compatible version as available when newer', async () => {
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.4.8', { compatMin: '2.4.0', compatMax: '2.4.9', notes: '修复若干问题' })]))
    const { deps } = makeHarness({ fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'] })
    const result = await checkEngineUpdate(deps, makeSettings())
    expect(result).toMatchObject({
      target: 'engine',
      available: true,
      compatible: true,
      currentVersion: '2.4.3',
      latestVersion: '2.4.8',
      min: '2.4.0',
      max: '2.4.9'
    })
    expect(result.notes).toContain('修复若干问题')
  })

  it('marks incompatible highest version as not installable with readable notes', async () => {
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.9.0'), entry('2.4.8')]))
    const { deps } = makeHarness({ fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'] })
    const result = await checkEngineUpdate(deps, makeSettings())
    expect(result.latestVersion).toBe('2.9.0')
    expect(result.available).toBe(false)
    expect(result.compatible).toBe(false)
    expect(result.notes).toContain('协议不兼容')
  })

  it('reports not-available when latest equals current, and when platform has no entries', async () => {
    const same = vi.fn(async () => makeManifest([entry('2.4.3')]))
    const harness = makeHarness({ fetchManifest: same as unknown as UpdateIpcDeps['fetchManifest'] })
    const sameResult = await checkEngineUpdate(harness.deps, makeSettings())
    expect(sameResult.available).toBe(false)
    expect(sameResult.latestVersion).toBe('2.4.3')

    const otherPlatform = vi.fn(async () => makeManifest([entry('2.4.8', { platform: 'darwin-arm64' })]))
    const harness2 = makeHarness({ fetchManifest: otherPlatform as unknown as UpdateIpcDeps['fetchManifest'] })
    const noPlatform = await checkEngineUpdate(harness2.deps, makeSettings())
    expect(noPlatform.latestVersion).toBeNull()
    expect(noPlatform.notes).toContain('没有当前平台')
  })
})

describe('update IPC handlers', () => {
  it('registers exactly the update channels', () => {
    const { registry } = makeRegistry()
    const { deps } = makeHarness()
    registerUpdateIpc(registry, deps)
    expect(registry.registeredChannels().sort()).toEqual([
      'update:apply',
      'update:check',
      'update:install',
      'update:rollback'
    ])
  })

  it('update:check app target respects disabled channel and placeholder otherwise', async () => {
    const { registry } = makeRegistry()
    const disabled = makeHarness({ readSettings: async () => makeSettings({ update: { channel: 'disabled', sourceUrl: null, autoCheck: false } }) })
    registerUpdateIpc(registry, disabled.deps)
    const disabledResult = await registry.dispatch('update:check', { target: 'app' })
    expect(disabledResult).toMatchObject({ target: 'app', available: false, notes: UPDATE_DISABLED_NOTE })

    const enabled = makeHarness()
    const { registry: registry2 } = makeRegistry()
    registerUpdateIpc(registry2, enabled.deps)
    const placeholder = await registry2.dispatch('update:check', { target: 'app' })
    expect(placeholder).toMatchObject({ target: 'app', available: false })
  })

  it('checkEngineUpdate uses RICCON_UPDATE_URL for official channel (T041)', async () => {
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.4.8')]))
    const harness = makeHarness({
      fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'],
      getEnv: () => ({ RICCON_UPDATE_URL: 'https://updates.example.com' })
    })
    const result = await checkEngineUpdate(
      harness.deps,
      makeSettings({ update: { channel: 'official', sourceUrl: null, autoCheck: true } })
    )
    expect(fetchManifest).toHaveBeenCalledWith(
      'https://updates.example.com/opencode/manifest.json',
      undefined
    )
    expect(result.available).toBe(true)
  })

  it('checkEngineUpdate official without RICCON_UPDATE_URL returns readable note without network (T041)', async () => {
    const fetchManifest = vi.fn()
    const harness = makeHarness({
      fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'],
      getEnv: () => ({})
    })
    const result = await checkEngineUpdate(
      harness.deps,
      makeSettings({ update: { channel: 'official', sourceUrl: null, autoCheck: true } })
    )
    expect(result).toMatchObject({ available: false, notes: OFFICIAL_UPDATE_UNCONFIGURED_NOTE })
    expect(fetchManifest).not.toHaveBeenCalled()
  })

  it('update:apply delegates to applyAppUpdate and reports ok (T039)', async () => {
    const applyAppUpdate = vi.fn(async () => undefined)
    const harness = makeHarness({ applyAppUpdate })
    const { registry } = makeRegistry()
    registerUpdateIpc(registry, harness.deps)
    expect(await registry.dispatch('update:apply', undefined)).toEqual({ ok: true })
    expect(applyAppUpdate).toHaveBeenCalledTimes(1)
  })

  it('update:apply without handler returns a readable RError', async () => {
    const harness = makeHarness()
    const { registry } = makeRegistry()
    registerUpdateIpc(registry, harness.deps)
    const result = await registry.dispatch('update:apply', undefined)
    expect(isRError(result)).toBe(true)
    expect((result as RError).code).toBe('UPDATE_INSTALL_FAILED')
  })

  it('update:install rejects external mode with failed progress event', async () => {
    const { registry } = makeRegistry()
    const harness = makeHarness({
      readSettings: async () =>
        makeSettings({ engine: { mode: 'external', activeVersion: null, previousVersion: null } })
    })
    registerUpdateIpc(registry, harness.deps)
    const result = await registry.dispatch('update:install', { target: 'engine', version: '2.4.8' })
    expect(result).toEqual({ accepted: false })
    expect(harness.broadcasts.at(-1)).toMatchObject({
      channel: 'update:progress',
      payload: { target: 'engine', phase: 'failed' }
    })
  })

  it('update:install rejects unknown/incompatible versions as RError', async () => {
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.4.8'), entry('2.9.0')]))
    const { registry } = makeRegistry()
    const harness = makeHarness({ fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'] })
    registerUpdateIpc(registry, harness.deps)

    const unknown = await registry.dispatch('update:install', { target: 'engine', version: '9.9.9' })
    expect(isRError(unknown)).toBe(true)
    expect((unknown as RError).code).toBe('UPDATE_INSTALL_FAILED')

    const incompatible = await registry.dispatch('update:install', {
      target: 'engine',
      version: '2.9.0'
    })
    expect(isRError(incompatible)).toBe(true)
    expect((incompatible as RError).code).toBe('UPDATE_INSTALL_FAILED')
    expect((incompatible as RError).detail).toContain('协议不兼容')
  })

  it('update:install accepts a compatible version and starts async install with progress relay', async () => {
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.4.8')]))
    const install = vi.fn(async (options: { onProgress?: (progress: unknown) => void }) => {
      options.onProgress?.({ target: 'engine', phase: 'done' })
      return {}
    })
    const harness = makeHarness({
      fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'],
      install: install as unknown as UpdateIpcDeps['install']
    })
    const { registry } = makeRegistry()
    registerUpdateIpc(registry, harness.deps)

    const result = await registry.dispatch('update:install', { target: 'engine', version: '2.4.8' })
    expect(result).toEqual({ accepted: true })
    await vi.waitFor(() => {
      expect(install).toHaveBeenCalledTimes(1)
    })
    const call = install.mock.calls[0]?.[0] as {
      entry: { version: string }
      bundledVersion: string
      persistSettings: unknown
      onProgress?: (progress: { target: string; phase: string }) => void
    }
    expect(call.entry.version).toBe('2.4.8')
    expect(call.bundledVersion).toBe('2.4.3')
    expect(call.persistSettings).toBe(harness.deps.persistEngineVersions)
    await vi.waitFor(() => {
      expect(harness.restartEngine).toHaveBeenCalledTimes(1)
    })
    await vi.waitFor(() => {
      expect(
        harness.broadcasts.some(
          (item) =>
            item.channel === 'update:progress' &&
            (item.payload as { phase?: string }).phase === 'done'
        )
      ).toBe(true)
    })
  })

  it('update:check returns external-mode unavailability without network (T038)', async () => {
    const fetchManifest = vi.fn()
    const harness = makeHarness({
      readSettings: async () =>
        makeSettings({ engine: { mode: 'external', activeVersion: null, previousVersion: null } }),
      fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest']
    })
    const { registry } = makeRegistry()
    registerUpdateIpc(registry, harness.deps)
    const result = await registry.dispatch('update:check', { target: 'engine' })
    expect(result).toMatchObject({
      target: 'engine',
      available: false,
      notes: EXTERNAL_MODE_UPDATE_NOTE
    })
    expect(fetchManifest).not.toHaveBeenCalled()
  })

  it('install emits failed when engine restart fails after install (T037)', async () => {
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.4.8')]))
    const install = vi.fn(async () => ({}))
    const restartEngine = vi.fn(async () => ({
      status: 'failed' as const,
      mode: 'bundled' as const,
      restarts: 1,
      error: { code: 'ENGINE_START_FAILED' as const, message: 'spawn failed' }
    }))
    const harness = makeHarness({
      fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'],
      install: install as unknown as UpdateIpcDeps['install'],
      restartEngine: restartEngine as unknown as UpdateIpcDeps['restartEngine']
    })
    const { registry } = makeRegistry()
    registerUpdateIpc(registry, harness.deps)
    await registry.dispatch('update:install', { target: 'engine', version: '2.4.8' })
    await vi.waitFor(() => {
      expect(
        harness.broadcasts.some(
          (item) =>
            item.channel === 'update:progress' &&
            (item.payload as { phase?: string }).phase === 'failed'
        )
      ).toBe(true)
    })
    const failed = harness.broadcasts.find(
      (item) => (item.payload as { phase?: string }).phase === 'failed'
    )?.payload as { error?: { message?: string } }
    expect(failed.error?.message).toContain('重启失败')
  })

  it('holds the update lock during install and releases after completion (T043)', async () => {
    let resolveInstall: (() => void) | undefined
    const install = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve
        })
    )
    const lock = createEngineUpdateLock()
    const fetchManifest = vi.fn(async () => makeManifest([entry('2.4.8')]))
    const harness = makeHarness({
      fetchManifest: fetchManifest as unknown as UpdateIpcDeps['fetchManifest'],
      install: install as unknown as UpdateIpcDeps['install'],
      updateLock: lock
    })
    const { registry } = makeRegistry()
    registerUpdateIpc(registry, harness.deps)
    await registry.dispatch('update:install', { target: 'engine', version: '2.4.8' })
    expect(lock.isBusy()).toBe(true)
    resolveInstall?.()
    await vi.waitFor(() => {
      expect(lock.isBusy()).toBe(false)
    })
  })

  it('update:rollback rejects external mode and returns engine state on success', async () => {
    const externalHarness = makeHarness({
      readSettings: async () =>
        makeSettings({ engine: { mode: 'external', activeVersion: null, previousVersion: null } })
    })
    const { registry: registry1 } = makeRegistry()
    registerUpdateIpc(registry1, externalHarness.deps)
    const rejected = await registry1.dispatch('update:rollback', undefined)
    expect(isRError(rejected)).toBe(true)
    expect((rejected as RError).code).toBe('UPDATE_INSTALL_FAILED')

    const rollback = vi.fn(async () => ({ ok: true, installation: {}, binaryPath: null }))
    const harness = makeHarness({ rollback: rollback as unknown as UpdateIpcDeps['rollback'] })
    const { registry: registry2 } = makeRegistry()
    registerUpdateIpc(registry2, harness.deps)
    const result = await registry2.dispatch('update:rollback', undefined)
    expect(result).toMatchObject({ ok: true, state: { status: 'ready', version: '2.4.8' } })
    expect(rollback).toHaveBeenCalledTimes(1)
    expect(harness.restartEngine).toHaveBeenCalledTimes(1)
  })
})
