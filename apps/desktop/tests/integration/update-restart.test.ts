import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { UpdateManifestVersion } from '@riccon/shared'
import { EngineLifecycle } from '../../src/main/engine/lifecycle'
import { locateEngine } from '../../src/main/engine/locate'
import { installEngineUpdate, rollbackEngineUpdate, resolveRuntimeEngineBinary } from '../../src/main/updater/engine-update'
import { buildFakeEngine, isFakeEngineSupported } from '../../e2e/fixtures/fake-engine'
import {
  allocateFreePort,
  countEngineProcesses,
  isProcessAlive,
  waitForEnginePid,
  waitForProcessExit
} from '../../e2e/fixtures/engine'

/**
 * L2 集成（T037）：引擎更新安装/回滚后自动重启并切换运行版本（真实生命周期 + 可运行假引擎包）。
 * - 初态：内置真实引擎 2.4.3
 * - 安装「假引擎 2.4.8」→ lifecycle.restart → 运行版本 2.4.8、PID 变化
 * - 回滚 → lifecycle.restart → 回内置 2.4.3、PID 再次变化
 * - 结束后无残留进程（仅统计本仓库引擎二进制）
 */

const desktopRoot = join(__dirname, '..', '..')
const resourcesEngineDir = join(desktopRoot, 'resources', 'engine')
const engineBinary = join(resourcesEngineDir, 'win32-x64', 'opencode.exe')
const hasEngineBinary = process.platform === 'win32' && existsSync(engineBinary)
const supported = hasEngineBinary && isFakeEngineSupported()

describe.skipIf(!supported)('engine update auto-restart integration (T037)', () => {
  let userDataDir: string
  let stateDir: string
  let enginePort: number
  let fakeEnginePath: string
  const previousXdgStateHome = process.env['XDG_STATE_HOME']
  const previousEnginePort = process.env['RICCON_ENGINE_PORT']

  beforeAll(async () => {
    userDataDir = await mkdtemp(join(tmpdir(), 'riccon-restart-ud-'))
    stateDir = await mkdtemp(join(tmpdir(), 'riccon-restart-state-'))
    enginePort = await allocateFreePort()
    process.env['XDG_STATE_HOME'] = stateDir
    process.env['RICCON_ENGINE_PORT'] = String(enginePort)
    fakeEnginePath = await buildFakeEngine(userDataDir, '2.4.8')
  }, 120_000)

  afterAll(async () => {
    if (previousXdgStateHome === undefined) {
      delete process.env['XDG_STATE_HOME']
    } else {
      process.env['XDG_STATE_HOME'] = previousXdgStateHome
    }
    if (previousEnginePort === undefined) {
      delete process.env['RICCON_ENGINE_PORT']
    } else {
      process.env['RICCON_ENGINE_PORT'] = previousEnginePort
    }
    await rm(userDataDir, { recursive: true, force: true })
    await rm(stateDir, { recursive: true, force: true })
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline && countEngineProcesses(engineBinary) !== 0) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 250))
    }
    expect(countEngineProcesses(engineBinary), 'residual opencode processes').toBe(0)
  }, 60_000)

  async function sha256File(filePath: string): Promise<string> {
    return createHash('sha256').update(await readFile(filePath)).digest('hex')
  }

  it(
    'installs a new engine version, restarts into it, rolls back and restarts again',
    async () => {
      const lifecycle = new EngineLifecycle({
        locate: async () => {
          const runtime = await resolveRuntimeEngineBinary(userDataDir, 'win32-x64')
          return await locateEngine({
            resourcesEngineDir,
            ...(runtime !== null ? { runtimeBinaryPath: runtime.binaryPath } : {})
          })
        },
        monitorIntervalMs: 500,
        monitorProbeTimeoutMs: 1000,
        startupTimeoutMs: 20000
      })
      try {
        const initial = await lifecycle.start()
        expect(initial.status).toBe('ready')
        expect(initial.version).toBe('2.4.3')
        const initialPid = await waitForEnginePid(stateDir)
        expect(initialPid).not.toBeNull()

        // 安装可运行「假引擎 2.4.8」（注入 downloader/extractor，避免真实压缩包依赖）
        const fakeBytes = await readFile(fakeEnginePath)
        const entry: UpdateManifestVersion = {
          version: '2.4.8',
          platform: 'win32-x64',
          url: 'https://mirror.example.com/opencode-2.4.8.zip',
          sha256: await sha256File(fakeEnginePath)
        }
        const downloadPayload: Buffer = fakeBytes
        await installEngineUpdate({
          userDataDir,
          entry,
          bundledVersion: '2.4.3',
          download: async (_url, destPath) => {
            await writeFile(destPath, downloadPayload)
          },
          extract: async (_archivePath, destDir) => {
            await mkdir(destDir, { recursive: true })
            await copyFile(fakeEnginePath, join(destDir, 'opencode.exe'))
          }
        })

        // T037：重启后运行新版本、PID 变化（lifecycle.restart 必须真正重拉，而非返回旧 ready 快照）
        const upgraded = await lifecycle.restart()
        expect(upgraded.status).toBe('ready')
        expect(upgraded.version).toBe('2.4.8')
        const upgradedPid = await waitForEnginePid(stateDir, {
          excludePid: initialPid ?? -1,
          timeoutMs: 20000
        })
        expect(upgradedPid).not.toBeNull()
        expect(upgradedPid).not.toBe(initialPid)

        // 回滚 → 重启回内置 2.4.3
        await rollbackEngineUpdate({ userDataDir })
        const rolledBack = await lifecycle.restart()
        expect(rolledBack.status).toBe('ready')
        expect(rolledBack.version).toBe('2.4.3')
        const rolledBackPid = await waitForEnginePid(stateDir, {
          excludePid: upgradedPid ?? -1,
          timeoutMs: 20000
        })
        expect(rolledBackPid).not.toBeNull()
        expect(rolledBackPid).not.toBe(upgradedPid)
        expect(isProcessAlive(rolledBackPid ?? -1)).toBe(true)

        await lifecycle.stop()
        expect(lifecycle.getState().status).toBe('stopped')
        await expect.poll(() => waitForProcessExit(rolledBackPid ?? 0, 100), {
          timeout: 15000,
          interval: 100
        }).toBe(true)
      } finally {
        await lifecycle.stop().catch(() => undefined)
      }
    },
    180_000
  )
})
