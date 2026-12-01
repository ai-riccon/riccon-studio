import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EngineLifecycle } from '../../src/main/engine/lifecycle'
import { locateEngine } from '../../src/main/engine/locate'
import {
  allocateFreePort,
  countEngineProcesses,
  isProcessAlive,
  waitForEnginePid,
  waitForProcessExit
} from '../../e2e/fixtures/engine'

/**
 * L2 集成（T017）：真实 opencode 引擎生命周期。
 * - 独立临时 XDG_STATE_HOME（service 注册隔离）+ 临时 userData + 随机 RICCON_ENGINE_PORT
 * - 启动 → 就绪（/api/info version）→ 杀进程 → 自动恢复 → stop
 * - 结束后断言本仓库引擎二进制无残留进程；不触碰用户既有 opencode 实例
 * 依赖构建期注入的引擎二进制（B3）；缺失时跳过并说明（如实标注，不伪造通过）。
 */

const desktopRoot = path.resolve(__dirname, '../..')
const resourcesEngineDir = path.join(desktopRoot, 'resources', 'engine')
const engineBinary =
  process.platform === 'win32'
    ? path.join(resourcesEngineDir, 'win32-x64', 'opencode.exe')
    : path.join(resourcesEngineDir, `${process.platform}-x64`, 'opencode')

const hasEngineBinary = process.platform === 'win32' && existsSync(engineBinary)

describe.skipIf(!hasEngineBinary)('engine lifecycle integration (real opencode)', () => {
  let stateDir: string
  let userDataDir: string
  let enginePort: number
  const previousXdgStateHome = process.env['XDG_STATE_HOME']
  const previousEnginePort = process.env['RICCON_ENGINE_PORT']

  beforeAll(async () => {
    stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-it-state-'))
    userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-it-userdata-'))
    enginePort = await allocateFreePort()
    process.env['XDG_STATE_HOME'] = stateDir
    process.env['RICCON_ENGINE_PORT'] = String(enginePort)
  })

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
    await rm(stateDir, { recursive: true, force: true })
    await rm(userDataDir, { recursive: true, force: true })
  })

  it(
    'starts, becomes ready, recovers after engine kill, and leaves no residual process',
    async () => {
      const lifecycle = new EngineLifecycle({
        locate: () => locateEngine({ resourcesEngineDir }),
        monitorIntervalMs: 500,
        monitorProbeTimeoutMs: 1000,
        startupTimeoutMs: 20000
      })
      try {
        const first = await lifecycle.start()
        expect(first.status).toBe('ready')
        expect(first.url).toBe(`http://127.0.0.1:${enginePort}`)
        expect(first.version).toMatch(/^2\./)
        expect(first.restarts).toBe(0)

        const firstPid = await waitForEnginePid(stateDir)
        if (firstPid === null) {
          throw new Error('引擎未写入 service.json（就绪但未注册）')
        }
        expect(isProcessAlive(firstPid)).toBe(true)

        // 杀引擎进程 → 生命周期监控检测 → 自动重启 1 次
        process.kill(firstPid)
        await expect.poll(() => waitForProcessExit(firstPid, 100), {
          timeout: 15000,
          interval: 100
        }).toBe(true)

        // 必须等待崩溃检测真实发生（restarts 递增），避免命中 kill 前的旧 ready 快照
        await expect
          .poll(() => lifecycle.getState().restarts, { timeout: 30000, interval: 100 })
          .toBeGreaterThanOrEqual(1)
        await expect
          .poll(() => lifecycle.getState().status, { timeout: 30000, interval: 100 })
          .toBe('ready')
        const recovered = lifecycle.getState()
        expect(recovered.restarts).toBe(1)
        expect(recovered.version).toMatch(/^2\./)

        const secondPid = await waitForEnginePid(stateDir, { excludePid: firstPid })
        if (secondPid === null) {
          throw new Error('自动重启后引擎未重新注册')
        }
        expect(secondPid).not.toBe(firstPid)
        expect(isProcessAlive(secondPid)).toBe(true)

        // 手动 stop：状态归零 + 进程退出
        await lifecycle.stop()
        expect(lifecycle.getState().status).toBe('stopped')
        await expect.poll(() => waitForProcessExit(secondPid, 100), {
          timeout: 15000,
          interval: 100
        }).toBe(true)

        // 无残留：仅统计以本仓库引擎二进制启动的进程（用户自装 opencode 不计入）
        await expect
          .poll(() => countEngineProcesses(engineBinary), { timeout: 15000, interval: 500 })
          .toBe(0)
      } finally {
        await lifecycle.stop().catch(() => undefined)
      }
    },
    90_000
  )
})

describe.skipIf(hasEngineBinary)('engine lifecycle integration (skipped)', () => {
  it('documents the missing engine binary prerequisite', () => {
    expect(hasEngineBinary).toBe(false)
    console.warn(
      `[integration] 跳过真实引擎集成测试：未找到 ${engineBinary}（B3 构建期注入缺失）`
    )
  })
})
