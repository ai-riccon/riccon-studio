import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type ExternalServerInput } from '@riccon/shared'
import { switchToExternal, testExternalConnection } from '../../src/main/engine/external'
import {
  allocateFreePort,
  countEngineProcesses,
  isProcessAlive,
  readEngineRegistration
} from '../../e2e/fixtures/engine'

/**
 * L2 集成（T025b）：真实 opencode 引擎扮演外部 server（独立 XDG/随机端口）。
 * - Basic 连通成功（/api/info 版本）
 * - 错误凭证 vs 不可达的失败原因区分（按引擎实际鉴权行为断言，报告说明）
 * - switchToExternal 先测后停（失败不停止内置）
 * 结束后停止引擎并断言本仓库引擎进程=0（用户自装 opencode 不计入）。
 */

const __testDir = __dirname
const desktopRoot = join(__testDir, '..', '..')
const repoRoot = join(__testDir, '..', '..', '..', '..')
const engineDir = join(desktopRoot, 'resources', 'engine', 'win32-x64')
const engineBinary = join(engineDir, 'opencode.exe')
const serviceModuleUrl = pathToFileURL(
  join(repoRoot, 'node_modules', '@opencode', 'client', 'dist', 'promise', 'service.js')
).href

const hasEngineBinary = process.platform === 'win32' && existsSync(engineBinary)

interface ServiceEndpointLike {
  url: string
  auth?: { type: 'basic'; username: string; password: string }
}

interface ServiceModuleLike {
  Service: {
    ensure(options: {
      command?: readonly string[]
      env?: Record<string, string>
      version?: string | ((version: string) => boolean)
    }): Promise<ServiceEndpointLike>
    stop(options?: { pty?: 'clear' | 'handoff' }): Promise<void>
  }
}

describe.skipIf(!hasEngineBinary)('external server integration (real opencode)', () => {
  let service: ServiceModuleLike['Service']
  let stateDir: string
  let port: number
  let endpoint: ServiceEndpointLike
  const previousXdgStateHome = process.env['XDG_STATE_HOME']

  beforeAll(async () => {
    stateDir = await mkdtemp(join(tmpdir(), 'riccon-external-it-state-'))
    port = await allocateFreePort()
    process.env['XDG_STATE_HOME'] = stateDir
    const mod = (await import(serviceModuleUrl)) as unknown as ServiceModuleLike
    service = mod.Service
    endpoint = await service.ensure({
      command: [engineBinary, 'serve', '--service', '--port', String(port)],
      env: { ...process.env, XDG_STATE_HOME: stateDir },
      version: '2.4.3'
    })
  }, 60_000)

  afterAll(async () => {
    await service?.stop({ pty: 'clear' }).catch(() => undefined)
    if (previousXdgStateHome === undefined) {
      delete process.env['XDG_STATE_HOME']
    } else {
      process.env['XDG_STATE_HOME'] = previousXdgStateHome
    }
    await rm(stateDir, { recursive: true, force: true })
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline && countEngineProcesses(engineBinary) !== 0) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 250))
    }
    expect(countEngineProcesses(engineBinary), 'residual opencode processes').toBe(0)
  }, 60_000)

  function validInput(): ExternalServerInput {
    return {
      url: endpoint.url,
      authType: 'basic',
      username: endpoint.auth?.username ?? 'opencode',
      secret: endpoint.auth?.password ?? 'no-auth-required'
    }
  }

  it('connects to the real external server with Basic credentials and reports version', async () => {
    const result = await testExternalConnection(validInput())
    expect(result.ok).toBe(true)
    expect(result.version).toBe('2.4.3')
  })

  it('distinguishes credential failure from unreachable (per actual engine auth behavior)', async () => {
    if (endpoint.auth !== undefined) {
      const badCredentials = await testExternalConnection({
        ...validInput(),
        secret: 'definitely-wrong-password'
      })
      expect(badCredentials.ok).toBe(false)
      expect(badCredentials.error?.code).toBe('EXTERNAL_AUTH_FAILED')
    } else {
      // 引擎未启用口令鉴权：任何凭证均能连通，凭证错误分支由 401 单测覆盖
      const anySecret = await testExternalConnection({ ...validInput(), secret: 'anything' })
      expect(anySecret.ok).toBe(true)
    }

    const closedPort = await allocateFreePort()
    const unreachable = await testExternalConnection({
      ...validInput(),
      url: `http://127.0.0.1:${closedPort}`
    })
    expect(unreachable.ok).toBe(false)
    expect(unreachable.error?.code).toBe('EXTERNAL_UNREACHABLE')
  })

  it('switchToExternal stops the bundled engine only after a successful connection', async () => {
    const stopBundled = vi.fn(async () => undefined)
    const closedPort = await allocateFreePort()
    const failed = await switchToExternal(
      { ...validInput(), url: `http://127.0.0.1:${closedPort}` },
      { stopBundled }
    )
    expect(failed.ok).toBe(false)
    expect(stopBundled).not.toHaveBeenCalled()

    const succeeded = await switchToExternal(validInput(), { stopBundled })
    expect(succeeded).toMatchObject({ ok: true, version: '2.4.3' })
    expect(stopBundled).toHaveBeenCalledTimes(1)
  })

  it('keeps the external engine alive during the suite (sanity: registered pid alive)', async () => {
    expect(endpoint.url).toBe(`http://127.0.0.1:${port}`)
    const registration = await readEngineRegistration(stateDir)
    expect(registration).not.toBeNull()
    expect(isProcessAlive(registration?.pid ?? -1)).toBe(true)
  })
})
