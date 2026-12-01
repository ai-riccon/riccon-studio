import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isRError, type RError, type UpdateManifest } from '@riccon/shared'
import { fetchUpdateManifest } from '../../src/main/updater/manifest'
import {
  cleanupIncompleteDownloads,
  installEngineUpdate,
  readInstallation,
  resolveEngineUpdateLayout,
  rollbackEngineUpdate
} from '../../src/main/updater/engine-update'
import {
  buildManifest,
  createZipFixture,
  startMockUpdateServer,
  type MockUpdateServer
} from '../../e2e/fixtures/mock-update-server'

/**
 * L2 集成（T025a）：本地 mock HTTP 服务器（localhost）→ 真实下载/校验/解包/安装/回滚。
 * 独立临时 userData；zip 为假引擎包（不真跑）；默认 downloader + 默认 extractor（真实文件系统路径）。
 */

async function installOrThrow(
  options: Parameters<typeof installEngineUpdate>[0]
): Promise<Awaited<ReturnType<typeof installEngineUpdate>>> {
  try {
    return await installEngineUpdate(options)
  } catch (error) {
    if (isRError(error)) {
      throw new Error(`install failed: ${error.code} | ${error.message} | ${error.detail ?? ''}`)
    }
    throw error
  }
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

describe.skipIf(process.platform !== 'win32')('engine update integration (mock manifest server)', () => {
  let workDir: string
  let userDataDir: string
  let server: MockUpdateServer
  let manifest: UpdateManifest

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'riccon-update-it-'))
    userDataDir = await mkdtemp(join(tmpdir(), 'riccon-update-it-ud-'))
    server = await startMockUpdateServer()

    const zip248 = await createZipFixture({ workDir, version: '2.4.8' })
    const zip250 = await createZipFixture({ workDir, version: '2.5.0' })
    const zip248Bad = await createZipFixture({ workDir, version: '2.4.9' })
    for (const fixture of [zip248, zip250, zip248Bad]) {
      server.addZip(fixture.version, await readFile(fixture.zipPath))
    }
    server.setManifest(
      buildManifest(server.baseUrl, [
        { version: '2.4.8', sha256: zip248.sha256, compatMin: '2.4.0', compatMax: '2.4.9', notes: '修复 1' },
        { version: '2.5.0', sha256: zip250.sha256, compatMin: '2.5.0', compatMax: '2.5.9', notes: '新特性' },
        { version: '2.4.9', sha256: 'f'.repeat(64), notes: '哈希错误样本' }
      ])
    )
    manifest = await fetchUpdateManifest(`${server.baseUrl}/manifest.json`)
  })

  afterAll(async () => {
    await server.close()
    await rm(workDir, { recursive: true, force: true })
    await rm(userDataDir, { recursive: true, force: true })
  })

  function entryOf(version: string): UpdateManifest['engine']['versions'][number] {
    const entry = manifest.engine.versions.find((item) => item.version === version && item.platform === 'win32-x64')
    if (entry === undefined) {
      throw new Error(`manifest missing ${version}`)
    }
    return entry
  }

  it('downloads, verifies, installs versioned dirs, switches activeVersion and rolls back N-1', async () => {
    const first = await installOrThrow({
      userDataDir,
      entry: entryOf('2.4.8'),
      bundledVersion: '2.4.3'
    })
    expect(first.installation).toMatchObject({
      activeVersion: '2.4.8',
      rollbackVersion: '2.4.3'
    })
    expect(await readFile(first.binaryPath, 'utf8')).toBe('fake-engine-2.4.8')

    const second = await installOrThrow({
      userDataDir,
      entry: entryOf('2.5.0'),
      bundledVersion: '2.4.3'
    })
    expect(second.installation).toMatchObject({
      activeVersion: '2.5.0',
      rollbackVersion: '2.4.8'
    })
    expect(second.installation.installed.map((item) => item.version)).toEqual(['2.5.0', '2.4.8'])

    const layout = resolveEngineUpdateLayout(userDataDir)
    expect(await readdir(layout.downloadsTmpDir)).toEqual([])
    const versionDirs = (await readdir(layout.versionsDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    expect(versionDirs).toEqual(['2.4.8', '2.5.0'])

    const rollback = await rollbackEngineUpdate({ userDataDir })
    expect(rollback.ok).toBe(true)
    expect(rollback.installation).toMatchObject({
      activeVersion: '2.4.8',
      rollbackVersion: '2.5.0'
    })
    expect(rollback.binaryPath).not.toBeNull()
  })

  it('rejects SHA256 mismatch (bad manifest hash) and preserves the active version', async () => {
    const before = await readInstallation(userDataDir)
    expect(before?.activeVersion).toBe('2.4.8')

    const rerror = await asRError(
      installEngineUpdate({
        userDataDir,
        entry: entryOf('2.4.9'),
        bundledVersion: '2.4.3'
      })
    )
    expect(rerror.code).toBe('UPDATE_HASH_MISMATCH')

    const after = await readInstallation(userDataDir)
    expect(after?.activeVersion).toBe('2.4.8')
    const layout = resolveEngineUpdateLayout(userDataDir)
    expect(await readdir(layout.downloadsTmpDir)).toEqual([])
  })

  it('cleans incomplete tmp downloads without touching the installation', async () => {
    const layout = resolveEngineUpdateLayout(userDataDir)
    await writeFile(join(layout.downloadsTmpDir, 'stale.download'), 'partial', 'utf8')
    const removed = await cleanupIncompleteDownloads(userDataDir)
    expect(removed).toContain('stale.download')
    expect(await readdir(layout.downloadsTmpDir)).toEqual([])
    expect((await readInstallation(userDataDir))?.activeVersion).toBe('2.4.8')
  })
})
