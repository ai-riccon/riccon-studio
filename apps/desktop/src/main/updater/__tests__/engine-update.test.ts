import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRError, type RError, type UpdateManifestVersion, type UpdateProgress } from '@riccon/shared'
import {
  MIN_ENGINE_UPDATE_FREE_BYTES,
  cleanupIncompleteDownloads,
  installEngineUpdate,
  readInstallation,
  resolveEngineUpdateLayout,
  resolveRuntimeEngineBinary,
  rollbackEngineUpdate,
  type ArtifactDownloader,
  type ArchiveExtractor
} from '../engine-update'

const BIN = 'opencode.exe'

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

function payloadFor(version: string): string {
  return `archive-payload-${version}`
}

function makeEntry(
  version: string,
  overrides: Partial<UpdateManifestVersion> = {}
): UpdateManifestVersion {
  return {
    version,
    platform: 'win32-x64',
    url: `https://mirror.example.com/opencode-${version}.zip`,
    sha256: sha256(payloadFor(version)),
    ...overrides
  }
}

function makeDownloader(contents: Record<string, string>): ArtifactDownloader {
  return async (url, destPath) => {
    const payload = contents[url]
    if (payload === undefined) {
      throw new Error(`unexpected download URL: ${url}`)
    }
    await writeFile(destPath, payload, 'utf8')
  }
}

function makeExtractor(overrides: { fail?: boolean; nested?: boolean } = {}): ArchiveExtractor {
  return async (_archivePath, destDir) => {
    if (overrides.fail === true) {
      throw new Error('extract exploded')
    }
    const targetDir = overrides.nested === true ? join(destDir, 'bundle', 'bin') : destDir
    await mkdir(targetDir, { recursive: true })
    await writeFile(join(targetDir, BIN), 'extracted-binary', 'utf8')
  }
}

function defaultDownloader(): ArtifactDownloader {
  return makeDownloader({
    'https://mirror.example.com/opencode-2.5.0.zip': payloadFor('2.5.0'),
    'https://mirror.example.com/opencode-2.6.0.zip': payloadFor('2.6.0'),
    'https://mirror.example.com/opencode-2.4.8.zip': payloadFor('2.4.8')
  })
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

let userDataDir: string

beforeEach(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'riccon-engine-update-'))
})

afterEach(async () => {
  await rm(userDataDir, { recursive: true, force: true })
})

describe('installEngineUpdate happy path', () => {
  it('downloads, verifies, switches activeVersion and persists settings (versioned dirs)', async () => {
    const progress: UpdateProgress[] = []
    const persistSettings = vi.fn(async () => undefined)
    const result = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.5.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor(),
      onProgress: (item) => progress.push(item),
      persistSettings,
      now: () => new Date('2026-12-01T00:00:00.000Z')
    })

    expect(result.installation).toMatchObject({
      platform: 'win32-x64',
      bundledVersion: '2.4.3',
      activeVersion: '2.5.0',
      rollbackVersion: '2.4.3'
    })
    expect(result.installation.installed).toHaveLength(1)
    expect(result.installation.installed[0]).toMatchObject({
      version: '2.5.0',
      sha256: sha256(payloadFor('2.5.0')),
      installedAt: '2026-12-01T00:00:00.000Z'
    })
    expect(await readFile(result.binaryPath, 'utf8')).toBe('extracted-binary')
    expect(progress.map((item) => item.phase)).toEqual([
      'downloading',
      'verifying',
      'installing',
      'done'
    ])
    expect(persistSettings).toHaveBeenCalledWith({
      activeVersion: '2.5.0',
      previousVersion: '2.4.3'
    })

    const layout = resolveEngineUpdateLayout(userDataDir)
    expect(await readdir(layout.downloadsTmpDir)).toEqual([])
    const runtime = await resolveRuntimeEngineBinary(userDataDir, 'win32-x64')
    expect(runtime).toMatchObject({ version: '2.5.0', binaryPath: result.binaryPath })
  })

  it('flattens nested archive layouts to <version>/<bin>', async () => {
    const result = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.5.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor({ nested: true })
    })
    expect(result.binaryPath.endsWith(join('2.5.0', BIN))).toBe(true)
    expect(await readFile(result.binaryPath, 'utf8')).toBe('extracted-binary')
  })
})

describe('installEngineUpdate failure paths (preserve current version)', () => {
  it('rejects SHA256 mismatch and leaves no version behind', async () => {
    const progress: UpdateProgress[] = []
    const rerror = await asRError(
      installEngineUpdate({
        userDataDir,
        entry: makeEntry('2.5.0', { sha256: '0'.repeat(64) }),
        bundledVersion: '2.4.3',
        download: defaultDownloader(),
        extract: makeExtractor(),
        onProgress: (item) => progress.push(item)
      })
    )
    expect(rerror.code).toBe('UPDATE_HASH_MISMATCH')
    expect(progress.at(-1)).toMatchObject({ phase: 'failed' })
    expect(await readInstallation(userDataDir)).toBeNull()
    const layout = resolveEngineUpdateLayout(userDataDir)
    expect(await readdir(layout.downloadsTmpDir)).toEqual([])
    expect(await readdir(layout.versionsDir).catch(() => [])).toEqual([])
  })

  it('rejects extraction failures with UPDATE_INSTALL_FAILED and keeps previous installation', async () => {
    const first = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.5.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor()
    })
    const rerror = await asRError(
      installEngineUpdate({
        userDataDir,
        entry: makeEntry('2.6.0'),
        bundledVersion: '2.4.3',
        download: defaultDownloader(),
        extract: makeExtractor({ fail: true })
      })
    )
    expect(rerror.code).toBe('UPDATE_INSTALL_FAILED')
    const installation = await readInstallation(userDataDir)
    expect(installation?.activeVersion).toBe('2.5.0')
    expect(await readFile(first.binaryPath, 'utf8')).toBe('extracted-binary')
  })

  it('rejects insecure download URLs before invoking the downloader', async () => {
    const downloader = vi.fn()
    const rerror = await asRError(
      installEngineUpdate({
        userDataDir,
        entry: makeEntry('2.5.0', {
          url: 'http://mirror.example.com/opencode-2.5.0.zip'
        }),
        bundledVersion: '2.4.3',
        download: downloader as unknown as ArtifactDownloader,
        extract: makeExtractor()
      })
    )
    expect(rerror.code).toBe('UPDATE_INSTALL_FAILED')
    expect(downloader).not.toHaveBeenCalled()
  })

  it('rejects updates and rollbacks in external server mode', async () => {
    const install = await asRError(
      installEngineUpdate({
        userDataDir,
        entry: makeEntry('2.5.0'),
        bundledVersion: '2.4.3',
        mode: 'external',
        download: defaultDownloader(),
        extract: makeExtractor()
      })
    )
    expect(install.code).toBe('UPDATE_INSTALL_FAILED')
    expect(install.message).toContain('外部 server')

    const rollback = await asRError(rollbackEngineUpdate({ userDataDir, mode: 'external' }))
    expect(rollback.code).toBe('UPDATE_INSTALL_FAILED')
  })
})

describe('N-1 retention and rollback', () => {
  it('keeps only active + rollback versions and switches back on rollback', async () => {
    const persistSettings = vi.fn(async () => undefined)
    await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.5.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor()
    })
    const second = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.6.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor()
    })
    expect(second.installation.activeVersion).toBe('2.6.0')
    expect(second.installation.rollbackVersion).toBe('2.5.0')
    expect(second.installation.installed.map((item) => item.version)).toEqual(['2.6.0', '2.5.0'])

    const third = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.4.8'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor()
    })
    expect(third.installation.installed).toHaveLength(2)
    const layout = resolveEngineUpdateLayout(userDataDir)
    const dirs = (await readdir(layout.versionsDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    expect(dirs).toEqual(['2.4.8', '2.6.0'])

    const rolledBack = await rollbackEngineUpdate({ userDataDir, persistSettings })
    expect(rolledBack.ok).toBe(true)
    expect(rolledBack.installation.activeVersion).toBe('2.6.0')
    expect(rolledBack.installation.rollbackVersion).toBe('2.4.8')
    expect(rolledBack.binaryPath).not.toBeNull()
    expect(persistSettings).toHaveBeenCalledWith({
      activeVersion: '2.6.0',
      previousVersion: '2.4.8'
    })
    expect((await resolveRuntimeEngineBinary(userDataDir, 'win32-x64'))?.version).toBe('2.6.0')
  })

  it('rejects rollback when no previous version exists', async () => {
    const rerror = await asRError(rollbackEngineUpdate({ userDataDir }))
    expect(rerror.code).toBe('UPDATE_INSTALL_FAILED')
    expect(rerror.message).toContain('回滚')
  })
})

describe('disk space precheck (T044)', () => {
  it('rejects before download when free space is below the threshold', async () => {
    expect(MIN_ENGINE_UPDATE_FREE_BYTES).toBe(2 * 1024 * 1024 * 1024)
    const download = vi.fn()
    const rerror = await asRError(
      installEngineUpdate({
        userDataDir,
        entry: makeEntry('2.5.0'),
        bundledVersion: '2.4.3',
        download: download as unknown as ArtifactDownloader,
        extract: makeExtractor(),
        getFreeSpaceBytes: async () => 1024,
        minFreeBytes: 2 * 1024 * 1024
      })
    )
    expect(rerror.code).toBe('UPDATE_INSTALL_FAILED')
    expect(rerror.message).toContain('磁盘空间不足')
    expect(rerror.detail).toContain('至少需要')
    expect(download).not.toHaveBeenCalled()
  })

  it('proceeds when space is sufficient and tolerates probe failures (non-blocking)', async () => {
    const sufficient = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.5.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor(),
      getFreeSpaceBytes: async () => 10 * 1024 * 1024 * 1024,
      minFreeBytes: 1024
    })
    expect(sufficient.installation.activeVersion).toBe('2.5.0')

    await expect(
      installEngineUpdate({
        userDataDir,
        entry: makeEntry('2.6.0'),
        bundledVersion: '2.4.3',
        download: defaultDownloader(),
        extract: makeExtractor(),
        getFreeSpaceBytes: async () => {
          throw new Error('statfs unsupported')
        },
        minFreeBytes: 1024
      })
    ).resolves.toMatchObject({ installation: { activeVersion: '2.6.0' } })
  })
})

describe('startup cleanup', () => {
  it('removes incomplete downloads and keeps the installation intact', async () => {
    const installed = await installEngineUpdate({
      userDataDir,
      entry: makeEntry('2.5.0'),
      bundledVersion: '2.4.3',
      download: defaultDownloader(),
      extract: makeExtractor()
    })
    const layout = resolveEngineUpdateLayout(userDataDir)
    await writeFile(join(layout.downloadsTmpDir, '2.6.0-stale.download'), 'partial', 'utf8')
    await writeFile(join(layout.downloadsTmpDir, 'leftover.tmp'), 'partial', 'utf8')

    const removed = await cleanupIncompleteDownloads(userDataDir)
    expect(removed.sort()).toEqual(['2.6.0-stale.download', 'leftover.tmp'])
    expect(await readdir(layout.downloadsTmpDir)).toEqual([])
    expect((await readInstallation(userDataDir))?.activeVersion).toBe('2.5.0')
    expect(await readFile(installed.binaryPath, 'utf8')).toBe('extracted-binary')
  })

  it('treats corrupt metadata as not installed', async () => {
    const layout = resolveEngineUpdateLayout(userDataDir)
    await mkdir(layout.engineRoot, { recursive: true })
    await writeFile(layout.installationPath, '{broken-json', 'utf8')
    expect(await readInstallation(userDataDir)).toBeNull()
    expect(await resolveRuntimeEngineBinary(userDataDir, 'win32-x64')).toBeNull()
  })
})
