import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isRError, type RError } from '@riccon/shared'
import {
  createInstallationRecord,
  engineBinNameFor,
  locateEngine,
  parseNotice,
  resolveEnginePlatform,
  resolveResourcesEngineDir,
  withPathPrefixed
} from '../locate'

let root: string
let resourcesDir: string

const NOTICE = [
  '# NOTICE：第三方组件 opencode',
  '',
  '- 组件：opencode（OpenCode CLI）',
  '- 版本：2.4.3',
  '- 平台：win32-x64',
  '- 来源：https://github.com/anomalyco/opencode/releases/download/v2.4.3/opencode-windows-x64.zip',
  '- 归档 SHA256：4b78df40b66b70bb1f7c02690294d4a0467c38f4563b2f35309b402bc77ad92d',
  '- 许可证：MIT（npm registry 元数据，research R1）',
  '',
  '本文件由 scripts/fetch-engine.mjs 生成。',
  ''
].join('\n')

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'riccon-locate-'))
  resourcesDir = join(root, 'resources', 'engine')
  await mkdir(join(resourcesDir, 'win32-x64'), { recursive: true })
  await writeFile(join(resourcesDir, 'win32-x64', 'opencode.exe'), 'fake-binary', 'utf8')
  await writeFile(join(resourcesDir, 'NOTICE-opencode.md'), NOTICE, 'utf8')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function asRError(promise: Promise<unknown>): Promise<RError> {
  try {
    await promise
  } catch (error) {
    expect(isRError(error)).toBe(true)
    return error as RError
  }
  throw new Error('expected rejection')
}

describe('platform and resources resolution', () => {
  it('maps supported platform/arch pairs', () => {
    expect(resolveEnginePlatform('win32', 'x64')).toBe('win32-x64')
    expect(resolveEnginePlatform('darwin', 'arm64')).toBe('darwin-arm64')
    expect(resolveEnginePlatform('darwin', 'x64')).toBe('darwin-x64')
    expect(resolveEnginePlatform('linux', 'x64')).toBe('linux-x64')
    expect(resolveEnginePlatform('aix', 'ppc64')).toBeNull()
  })

  it('resolves resources dir for packaged vs dev layouts', () => {
    expect(
      resolveResourcesEngineDir({ isPackaged: true, resourcesPath: 'C:/app/resources', appPath: 'C:/app' })
    ).toBe(join('C:/app/resources', 'engine'))
    expect(
      resolveResourcesEngineDir({ isPackaged: false, resourcesPath: 'ignored', appPath: 'C:/repo/apps/desktop' })
    ).toBe(join('C:/repo/apps/desktop', 'resources', 'engine'))
  })

  it('picks binary name by platform', () => {
    expect(engineBinNameFor('win32-x64')).toBe('opencode.exe')
    expect(engineBinNameFor('darwin-arm64')).toBe('opencode')
    expect(engineBinNameFor('linux-x64')).toBe('opencode')
  })
})

describe('locateEngine', () => {
  it('resolves the bundled binary, command and PATH-injected env', async () => {
    const location = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: { PATH: 'C:/windows', HOME: 'C:/Users/dev' }
    })
    expect(location.source).toBe('bundled')
    expect(location.platform).toBe('win32-x64')
    expect(location.binaryPath).toBe(join(resourcesDir, 'win32-x64', 'opencode.exe'))
    expect(location.command).toEqual([location.binaryPath, 'serve', '--service'])
    expect(location.bundledVersion).toBe('2.4.3')
    expect(location.spawnEnv['PATH']).toBe(`${join(resourcesDir, 'win32-x64')}${delimiter}C:/windows`)
    expect(location.spawnEnv['HOME']).toBe('C:/Users/dev')
  })

  it('prefers the runtime installation over the bundled binary', async () => {
    const runtimeBinary = join(root, 'runtime', 'opencode.exe')
    await mkdir(join(root, 'runtime'), { recursive: true })
    await writeFile(runtimeBinary, 'runtime-binary', 'utf8')
    const location = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: {},
      runtimeBinaryPath: runtimeBinary
    })
    expect(location.source).toBe('runtime')
    expect(location.binaryPath).toBe(runtimeBinary)
    expect(location.command[0]).toBe(runtimeBinary)
  })

  it('priority: OPENCODE_BIN > runtimeBinaryPath > bundled', async () => {
    const runtimeBinary = join(root, 'runtime', 'opencode.exe')
    await mkdir(join(root, 'runtime'), { recursive: true })
    await writeFile(runtimeBinary, 'x', 'utf8')
    const envBinary = join(root, 'env.exe')
    await writeFile(envBinary, 'x', 'utf8')

    const viaEnv = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: { OPENCODE_BIN: envBinary },
      runtimeBinaryPath: runtimeBinary
    })
    expect(viaEnv.source).toBe('env-override')
    expect(viaEnv.binaryPath).toBe(envBinary)

    const viaRuntime = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: {},
      runtimeBinaryPath: runtimeBinary
    })
    expect(viaRuntime.source).toBe('runtime')

    const viaBundled = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: {}
    })
    expect(viaBundled.source).toBe('bundled')
  })

  it('fails with ENGINE_MISSING when the runtime binary path is stale', async () => {
    const rerror = await asRError(
      locateEngine({
        resourcesEngineDir: resourcesDir,
        platform: 'win32-x64',
        env: {},
        runtimeBinaryPath: join(root, 'missing-runtime', 'opencode.exe')
      })
    )
    expect(rerror.code).toBe('ENGINE_MISSING')
  })

  it('honors OPENCODE_BIN env override for development', async () => {
    const overrideBin = join(root, 'dev-opencode.exe')
    await writeFile(overrideBin, 'dev-binary', 'utf8')
    const location = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: { OPENCODE_BIN: overrideBin, PATH: 'C:/windows' }
    })
    expect(location.source).toBe('env-override')
    expect(location.binaryPath).toBe(overrideBin)
    expect(location.command[0]).toBe(overrideBin)
  })

  it('appends --port from RICCON_ENGINE_PORT for isolated instances', async () => {
    const location = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: { RICCON_ENGINE_PORT: '45123' }
    })
    expect(location.command).toEqual([
      location.binaryPath,
      'serve',
      '--service',
      '--port',
      '45123'
    ])

    const invalid = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: { RICCON_ENGINE_PORT: 'not-a-port' }
    })
    expect(invalid.command).not.toContain('--port')
  })

  it('prefers explicit overrideBinaryPath over env', async () => {
    const explicit = join(root, 'explicit.exe')
    const envBin = join(root, 'env.exe')
    await writeFile(explicit, 'x', 'utf8')
    await writeFile(envBin, 'x', 'utf8')
    const location = await locateEngine({
      resourcesEngineDir: resourcesDir,
      platform: 'win32-x64',
      env: { OPENCODE_BIN: envBin },
      overrideBinaryPath: explicit
    })
    expect(location.binaryPath).toBe(explicit)
  })

  it('fails with ENGINE_MISSING when the binary is absent', async () => {
    const rerror = await asRError(
      locateEngine({ resourcesEngineDir: join(root, 'nope'), platform: 'win32-x64', env: {} })
    )
    expect(rerror.code).toBe('ENGINE_MISSING')
    expect(rerror.action).toBe('retry')
    expect(rerror.detail).toContain('opencode.exe')
  })

  it('fails with ENGINE_MISSING for unsupported platforms', async () => {
    const rerror = await asRError(
      locateEngine({
        resourcesEngineDir: resourcesDir,
        platform: 'aix-ppc64' as never,
        env: {}
      })
    )
    expect(rerror.code).toBe('ENGINE_MISSING')
  })
})

describe('NOTICE parsing and installation metadata', () => {
  it('parses version and archive sha256 from the generated NOTICE', () => {
    expect(parseNotice(NOTICE)).toEqual({
      version: '2.4.3',
      sha256: '4b78df40b66b70bb1f7c02690294d4a0467c38f4563b2f35309b402bc77ad92d'
    })
    expect(parseNotice('no fields here')).toEqual({ version: null, sha256: null })
  })

  it('creates EngineInstallation metadata per data-model fields', async () => {
    const location = await locateEngine({ resourcesEngineDir: resourcesDir, platform: 'win32-x64', env: {} })
    const record = createInstallationRecord(location, '2026-12-01T00:00:00.000Z')
    expect(record.platform).toBe('win32-x64')
    expect(record.bundledVersion).toBe('2.4.3')
    expect(record.activeVersion).toBe('2.4.3')
    expect(record.installed).toHaveLength(1)
    expect(record.installed[0]?.path).toBe(location.binaryPath)
    expect(record.installed[0]?.installedAt).toBe('2026-12-01T00:00:00.000Z')
  })
})

describe('withPathPrefixed', () => {
  it('prefixes existing PATH case-insensitively without duplicating', () => {
    const env = withPathPrefixed({ Path: 'C:/windows', FOO: 'bar' }, 'C:/engine')
    expect(env['Path']).toBe(`C:/engine${delimiter}C:/windows`)
    expect(env['PATH']).toBeUndefined()
    expect(env['FOO']).toBe('bar')

    const again = withPathPrefixed(env, 'C:/engine')
    expect(again['Path']).toBe(`C:/engine${delimiter}C:/windows`)
  })

  it('sets PATH when absent and drops undefined values', () => {
    const env = withPathPrefixed({ HOME: 'h', MISSING: undefined }, 'C:/engine')
    expect(env['PATH']).toBe('C:/engine')
    expect(env['HOME']).toBe('h')
    expect('MISSING' in env).toBe(false)
  })
})
