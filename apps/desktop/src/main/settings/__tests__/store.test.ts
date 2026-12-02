import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_SCHEMA_VERSION,
  isRError,
  type AppSettingsPatch,
  type RError
} from '@riccon/shared'
import { SettingsStore } from '../store'
import type { SecureStorage } from '../secure'

let userDataDir: string
let store: SettingsStore

function availableStorage(): SecureStorage {
  return {
    isAvailable: () => true,
    encrypt: (plainText) => Buffer.from(`enc:${plainText}`, 'utf8').toString('base64'),
    decrypt: (cipherText) => {
      const text = Buffer.from(cipherText, 'base64').toString('utf8')
      if (!text.startsWith('enc:')) {
        throw new Error('bad ciphertext')
      }
      return text.slice('enc:'.length)
    }
  }
}

function unavailableStorage(): SecureStorage {
  return {
    isAvailable: () => false,
    encrypt: () => {
      throw new Error('must not be called when unavailable')
    },
    decrypt: () => {
      throw new Error('must not be called when unavailable')
    }
  }
}

async function expectSettingsInvalid(action: () => Promise<unknown>): Promise<RError> {
  try {
    await action()
  } catch (error) {
    expect(isRError(error)).toBe(true)
    const rerror = error as RError
    expect(rerror.code).toBe('SETTINGS_INVALID')
    return rerror
  }
  throw new Error('expected SETTINGS_INVALID to be thrown')
}

beforeEach(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'riccon-settings-'))
  store = new SettingsStore({ userDataDir, secureStorage: availableStorage() })
})

afterEach(async () => {
  await rm(userDataDir, { recursive: true, force: true })
})

describe('SettingsStore defaults (data-model.md)', () => {
  it('returns data-model defaults without creating settings.json', async () => {
    const view = await store.getView()
    expect(view.schemaVersion).toBe(1)
    expect(view.update).toEqual({ channel: 'official', sourceUrl: null, autoCheck: true })
    expect(view.privacy).toEqual({ telemetryOptIn: false, crashReportingOptIn: false })
    expect(view.engine).toEqual({ mode: 'bundled', activeVersion: null, previousVersion: null })
    expect(view.externalServer).toEqual({
      enabled: false,
      url: null,
      authType: 'basic',
      username: 'opencode',
      headerName: null,
      hasSecret: false
    })
    await expect(readFile(join(userDataDir, 'settings.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })
})

describe('SettingsStore atomic persistence', () => {
  it('persists patches atomically (no tmp residue) and reloads from disk', async () => {
    const view = await store.update({ update: { autoCheck: false, channel: 'mirror', sourceUrl: 'https://mirror.example.com/engine' } })
    expect(view.update.autoCheck).toBe(false)
    expect(view.update.channel).toBe('mirror')

    const files = await readdir(userDataDir)
    expect(files).toContain('settings.json')
    expect(files.filter((name) => name.includes('.tmp'))).toEqual([])

    const raw = JSON.parse(await readFile(join(userDataDir, 'settings.json'), 'utf8')) as {
      schemaVersion: number
      update: { autoCheck: boolean }
    }
    expect(raw.schemaVersion).toBe(1)
    expect(raw.update.autoCheck).toBe(false)

    const reloaded = await new SettingsStore({ userDataDir }).load()
    expect(reloaded.update.channel).toBe('mirror')
    expect(reloaded.update.sourceUrl).toBe('https://mirror.example.com/engine')
  })

  it('serializes concurrent updates without losing writes', async () => {
    await Promise.all([
      store.update({ privacy: { telemetryOptIn: true } }),
      store.update({ update: { autoCheck: false } })
    ])
    const reloaded = await store.load()
    expect(reloaded.privacy.telemetryOptIn).toBe(true)
    expect(reloaded.update.autoCheck).toBe(false)
  })
})

describe('SettingsStore validation (HTTPS / enums / external server)', () => {
  it('rejects non-HTTPS update.sourceUrl and does not write the file', async () => {
    await expectSettingsInvalid(() => store.update({ update: { sourceUrl: 'http://mirror.example.com' } }))
    await expect(readFile(join(userDataDir, 'settings.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  it('accepts HTTPS update.sourceUrl', async () => {
    const view = await store.update({ update: { channel: 'mirror', sourceUrl: 'https://mirror.example.com/engine' } })
    expect(view.update.sourceUrl).toBe('https://mirror.example.com/engine')
  })

  it('rejects invalid update.channel enum', async () => {
    const patch = { update: { channel: 'bogus' } } as unknown as AppSettingsPatch
    await expectSettingsInvalid(() => store.update(patch))
  })

  it('requires url before enabling external server and validates url scheme', async () => {
    await expectSettingsInvalid(() => store.update({ externalServer: { enabled: true } }))
    await expectSettingsInvalid(() =>
      store.update({ externalServer: { enabled: true, url: 'ftp://127.0.0.1:4096' } })
    )
    const view = await store.update({
      externalServer: { enabled: true, url: 'http://127.0.0.1:4096', authType: 'basic' },
      engine: { mode: 'external' }
    })
    expect(view.externalServer.enabled).toBe(true)
    expect(view.externalServer.url).toBe('http://127.0.0.1:4096')
    expect(view.engine.mode).toBe('external')
  })

  it('requires headerName when authType is header', async () => {
    await expectSettingsInvalid(() => store.update({ externalServer: { authType: 'header' } }))
    const view = await store.update({
      externalServer: { authType: 'header', headerName: 'X-Api-Key' }
    })
    expect(view.externalServer.authType).toBe('header')
    expect(view.externalServer.headerName).toBe('X-Api-Key')
  })
})

describe('SettingsStore schemaVersion migration skeleton', () => {
  it('migrates legacy files (schemaVersion=0) to current version with defaults merged', async () => {
    await writeFile(
      join(userDataDir, 'settings.json'),
      JSON.stringify({ schemaVersion: 0, update: { autoCheck: false } }),
      'utf8'
    )
    const settings = await store.load()
    expect(settings.schemaVersion).toBe(1)
    expect(settings.update.autoCheck).toBe(false)
    expect(settings.update.channel).toBe('official')
    expect(settings.privacy.telemetryOptIn).toBe(false)
  })

  it('rejects future schemaVersion instead of overwriting user data', async () => {
    await writeFile(join(userDataDir, 'settings.json'), JSON.stringify({ schemaVersion: 99 }), 'utf8')
    await expectSettingsInvalid(() => store.getView())
  })

  it('falls back to defaults on corrupt JSON', async () => {
    await writeFile(join(userDataDir, 'settings.json'), '{not-json', 'utf8')
    const view = await store.getView()
    expect(view.schemaVersion).toBe(1)
    expect(view.update.channel).toBe('official')
  })
})

describe('SettingsStore credential handling (safeStorage only, no plaintext)', () => {
  it('stores secrets as ciphertext and never exposes them in views', async () => {
    const view = await store.update({ externalServer: { secret: 'sk-test-abc' } })
    expect(view.externalServer.hasSecret).toBe(true)
    expect('secretRef' in view.externalServer).toBe(false)
    expect(JSON.stringify(view)).not.toContain('sk-test-abc')

    const raw = await readFile(join(userDataDir, 'settings.json'), 'utf8')
    expect(raw).not.toContain('sk-test-abc')
    expect(JSON.parse(raw).externalServer.secretRef).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)

    expect(await store.getSecret()).toBe('sk-test-abc')
    const reloaded = await new SettingsStore({ userDataDir, secureStorage: availableStorage() }).getView()
    expect(reloaded.externalServer.hasSecret).toBe(true)
  })

  it('rejects saving secrets when secure storage is unavailable', async () => {
    const insecure = new SettingsStore({ userDataDir, secureStorage: unavailableStorage() })
    await expectSettingsInvalid(() => insecure.update({ externalServer: { secret: 'sk-test-abc' } }))
    const files = await readdir(userDataDir)
    expect(files).toEqual([])
  })

  it('clears stored secret with explicit null', async () => {
    await store.update({ externalServer: { secret: 'sk-test-abc' } })
    const view = await store.update({ externalServer: { secret: null } })
    expect(view.externalServer.hasSecret).toBe(false)
    expect(await store.getSecret()).toBeNull()
  })
})

describe('SettingsStore workspaces (WorkspaceRef)', () => {
  it('records workspaces with basename, dedupes by path, caps at 10 and orders by recency', async () => {
    const paths = Array.from({ length: 12 }, (_, index) => join(userDataDir, `ws-${index}`))
    for (const workspacePath of paths) {
      await store.recordWorkspace(workspacePath)
    }
    let list = await store.listWorkspaces()
    expect(list).toHaveLength(10)
    expect(list[0]?.path).toBe(paths[11])
    expect(list[0]?.name).toBe('ws-11')
    expect(Number.isNaN(Date.parse(list[0]?.lastOpenedAt ?? ''))).toBe(false)

    await store.recordWorkspace(paths[1] ?? '')
    list = await store.listWorkspaces()
    expect(list.filter((item) => item.path === paths[1])).toHaveLength(1)
    expect(list[0]?.path).toBe(paths[1])

    const raw = JSON.parse(await readFile(join(userDataDir, 'workspaces.json'), 'utf8')) as unknown[]
    expect(raw).toHaveLength(10)
  })
})

describe('SettingsStore models.defaultModel (003 data-model §DefaultModelSetting)', () => {
  it('defaults to null and always exposes models in the view without writing a file', async () => {
    const view = await store.getView()
    expect(view.models).toEqual({ defaultModel: null })
    await expect(readFile(join(userDataDir, 'settings.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  it('persists and reloads the default model without bumping schemaVersion', async () => {
    const target = { providerID: 'riccon-mock', id: 'mock-1' }
    const view = await store.update({ models: { defaultModel: target } })
    expect(view.models?.defaultModel).toEqual(target)

    const raw = JSON.parse(await readFile(join(userDataDir, 'settings.json'), 'utf8')) as {
      schemaVersion: number
      models: { defaultModel: unknown }
    }
    expect(raw.schemaVersion).toBe(APP_SETTINGS_SCHEMA_VERSION)
    expect(raw.models.defaultModel).toEqual(target)

    const reloaded = await new SettingsStore({ userDataDir }).getView()
    expect(reloaded.models?.defaultModel).toEqual(target)
  })

  it('clears the default model with explicit null', async () => {
    await store.update({ models: { defaultModel: { providerID: 'p', id: 'm' } } })
    const view = await store.update({ models: { defaultModel: null } })
    expect(view.models?.defaultModel).toBeNull()
  })

  it('falls back to null for malformed default models (disk and patch)', async () => {
    await writeFile(
      join(userDataDir, 'settings.json'),
      JSON.stringify({
        schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
        models: { defaultModel: { providerID: '', id: 42 } }
      }),
      'utf8'
    )
    const loaded = await store.getView()
    expect(loaded.models).toEqual({ defaultModel: null })

    const malformedPatch = {
      models: { defaultModel: { providerID: 'p' } }
    } as unknown as AppSettingsPatch
    const view = await store.update(malformedPatch)
    expect(view.models?.defaultModel).toBeNull()
  })

  it('normalizes legacy files without models to { defaultModel: null }', async () => {
    await writeFile(
      join(userDataDir, 'settings.json'),
      JSON.stringify({ schemaVersion: 0, update: { autoCheck: false } }),
      'utf8'
    )
    const settings = await store.load()
    expect(settings.schemaVersion).toBe(APP_SETTINGS_SCHEMA_VERSION)
    expect(settings.models).toEqual({ defaultModel: null })
  })
})
