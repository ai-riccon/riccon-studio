import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import {
  allocateFreePort,
  countEngineProcesses,
  isProcessAlive,
  readEngineRegistration,
  waitForEnginePid
} from './fixtures/engine'
import { buildFakeEngine } from './fixtures/fake-engine'
import {
  buildManifest,
  createZipFromFile,
  startMockUpdateServer,
  type MockUpdateServer
} from './fixtures/mock-update-server'

/**
 * US2 E2E（quickstart 场景 5–8）：
 * 5) 更新检查：可用版本展示 + 不兼容版本不可装标记
 * 6) 安装新版本（版本化目录切换 activeVersion）→ 回滚 N-1
 * 7) SHA256 不符：拒绝安装、保留旧版本、可读错误
 * 8) 外部 server：真实引擎扮演外部 server；失败（不可达）与成功（Basic 连通并切换）
 * 隔离：每用例独立 userData/XDG/端口；更新源 mock 服务器监听 localhost（HTTP 例外口径）。
 */

test.describe.configure({ mode: 'serial' })

const desktopRoot = path.resolve(__dirname, '..')
const engineBinary = path.join(desktopRoot, 'resources', 'engine', 'win32-x64', 'opencode.exe')
const repoRoot = path.resolve(desktopRoot, '..', '..')
const serviceModuleUrl = pathToFileURL(
  path.join(repoRoot, 'node_modules', '@opencode', 'client', 'dist', 'promise', 'service.js')
).href

interface SettingsSnapshot {
  engine: { mode: string; activeVersion: string | null; previousVersion: string | null }
  externalServer: { enabled: boolean; url: string | null; hasSecret: boolean }
}

async function readSettings(page: Page): Promise<SettingsSnapshot> {
  return await page.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        riccon: { settings: { get(): Promise<SettingsSnapshot> } }
      }
    ).riccon
    return await api.settings.get()
  })
}

async function seedMirrorSettings(userDataDir: string, baseUrl: string): Promise<void> {
  const settings = {
    schemaVersion: 1,
    update: { channel: 'mirror', sourceUrl: baseUrl, autoCheck: false },
    privacy: { telemetryOptIn: false, crashReportingOptIn: false },
    engine: { mode: 'bundled', activeVersion: null, previousVersion: null },
    externalServer: {
      enabled: false,
      url: null,
      authType: 'basic',
      username: 'opencode',
      headerName: null,
      secretRef: null
    }
  }
  await mkdir(userDataDir, { recursive: true })
  await writeFile(path.join(userDataDir, 'settings.json'), JSON.stringify(settings, null, 2), 'utf8')
}

interface EngineStateSnapshot {
  status: string
  version?: string
  url?: string
  restarts: number
}

async function readEngineState(page: Page): Promise<EngineStateSnapshot> {
  return await page.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        riccon: { engine: { getState(): Promise<EngineStateSnapshot> } }
      }
    ).riccon
    return await api.engine.getState()
  })
}

async function openSettings(page: Page): Promise<void> {
  await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: /设\s*置/ }).click()
  await expect(page.getByText('引擎更新', { exact: true })).toBeVisible({ timeout: 10_000 })
}

test.describe('场景 5–7：引擎更新通道（localhost mock 清单）', () => {
  let workDir: string
  let server: MockUpdateServer
  let zipSha: string

  test.beforeAll(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'riccon-us2-e2e-'))
    server = await startMockUpdateServer()
    // T037：安装包为可运行「假引擎」（报告版本 2.4.8），以验证安装后自动重启与运行版本切换
    const fakeEngine = await buildFakeEngine(workDir, '2.4.8')
    const zip = await createZipFromFile({ workDir, version: '2.4.8', sourceFile: fakeEngine })
    zipSha = zip.sha256
    server.addZip(zip.version, await readFile(zip.zipPath))
  })

  test.afterAll(async () => {
    await server.close()
    await rm(workDir, { recursive: true, force: true })
  })

  test('场景5：检查更新展示可用版本；不兼容版本标记不可装', async ({ window, userDataDir }) => {
    test.setTimeout(120_000)
    await seedMirrorSettings(userDataDir, server.baseUrl)
    server.setManifest(
      buildManifest(server.baseUrl, [
        { version: '2.4.8', sha256: zipSha, compatMin: '2.4.0', compatMax: '2.4.9', notes: '修复若干问题' }
      ])
    )
    await openSettings(window)
    await window.getByRole('button', { name: /检查更新/ }).click()

    await expect(window.getByText('最新版本：')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByText('2.4.8', { exact: true })).toBeVisible()
    await expect(window.getByText('可安装', { exact: true })).toBeVisible()
    await expect(window.getByRole('button', { name: /安装更新/ })).toBeEnabled()

    // 不兼容更高版本：展示但不可装（ensure 谓词主判据）
    server.setManifest(
      buildManifest(server.baseUrl, [
        { version: '2.4.8', sha256: zipSha, compatMin: '2.4.0', compatMax: '2.4.9' },
        { version: '2.9.0', sha256: 'a'.repeat(64), compatMin: '2.9.0', compatMax: '2.9.9' }
      ])
    )
    await window.getByRole('button', { name: /检查更新/ }).click()
    await expect(window.getByText('2.9.0', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(window.getByText('不可安装', { exact: true })).toBeVisible()
    await expect(window.getByRole('button', { name: /安装更新/ })).toBeDisabled()

    test.info().annotations.push({ type: 'evidence', description: '场景5 更新检查与不可装标记已断言' })
  })

  test('场景6：安装后自动重启至新版本，回滚后恢复上一版本（T037）', async ({
    window,
    userDataDir,
    stateDir
  }) => {
    test.setTimeout(240_000)
    await seedMirrorSettings(userDataDir, server.baseUrl)
    server.setManifest(
      buildManifest(server.baseUrl, [
        { version: '2.4.8', sha256: zipSha, compatMin: '2.4.0', compatMax: '2.4.9' }
      ])
    )
    await openSettings(window)
    const before = await readEngineState(window)
    const pidBefore = (await readEngineRegistration(stateDir))?.pid
    expect(before.status).toBe('ready')
    expect(before.version).toBe('2.4.3')
    expect(pidBefore).toBeDefined()

    await window.getByRole('button', { name: /检查更新/ }).click()
    await expect(window.getByText('可安装', { exact: true })).toBeVisible({ timeout: 20_000 })

    await window.getByRole('button', { name: /安装更新/ }).click()
    await expect(window.getByText(/更新进度：完成/)).toBeVisible({ timeout: 90_000 })
    await expect
      .poll(async () => (await readSettings(window)).engine.activeVersion, { timeout: 30_000 })
      .toBe('2.4.8')
    // T037：自动重启后的运行版本与 PID 变化
    await expect(window.getByText(/引擎就绪（v2\.4\.8）/)).toBeVisible({ timeout: 60_000 })
    await expect
      .poll(async () => (await readEngineState(window)).version, { timeout: 30_000 })
      .toBe('2.4.8')
    const pidAfterInstall = await waitForEnginePid(stateDir, {
      excludePid: pidBefore,
      timeoutMs: 20_000
    })
    expect(pidAfterInstall).not.toBeNull()
    expect(pidAfterInstall).not.toBe(pidBefore)

    const rollbackButton = window.getByRole('button', { name: /回滚到上一版本/ })
    await expect(rollbackButton).toBeEnabled({ timeout: 30_000 })
    await rollbackButton.click()
    await expect(window.getByText(/已回滚到上一版本/)).toBeVisible({ timeout: 30_000 })
    await expect
      .poll(async () => (await readSettings(window)).engine.activeVersion, { timeout: 30_000 })
      .toBe('2.4.3')
    // 回滚后自动重启回内置 2.4.3，PID 再次变化
    await expect(window.getByText(/引擎就绪（v2\.4\.3）/)).toBeVisible({ timeout: 60_000 })
    const pidAfterRollback = await waitForEnginePid(stateDir, {
      excludePid: pidAfterInstall ?? -1,
      timeoutMs: 20_000
    })
    expect(pidAfterRollback).not.toBeNull()
    expect(pidAfterRollback).not.toBe(pidAfterInstall)
  })

  test('场景7：SHA256 不符拒绝安装并保留旧版本', async ({ window, userDataDir }) => {
    test.setTimeout(120_000)
    await seedMirrorSettings(userDataDir, server.baseUrl)
    server.setManifest(
      buildManifest(server.baseUrl, [{ version: '2.4.8', sha256: 'f'.repeat(64), notes: '错误哈希样本' }])
    )
    await openSettings(window)
    await window.getByRole('button', { name: /检查更新/ }).click()
    await expect(window.getByText('可安装', { exact: true })).toBeVisible({ timeout: 20_000 })

    const settingsBefore = await readSettings(window)
    await window.getByRole('button', { name: /安装更新/ }).click()
    await expect(window.getByText(/更新进度：失败/)).toBeVisible({ timeout: 60_000 })
    await expect(window.getByText(/完整性校验失败/)).toBeVisible({ timeout: 20_000 })

    const settingsAfter = await readSettings(window)
    expect(settingsAfter.engine.activeVersion).toBe(settingsBefore.engine.activeVersion)
    await expect(window.getByText(/引擎就绪/)).toBeVisible()
  })
})

test.describe('场景8：外部 server（真实引擎扮演）', () => {
  let serviceModule: {
    Service: {
      ensure(options: {
        command?: readonly string[]
        env?: Record<string, string>
        version?: string | ((version: string) => boolean)
      }): Promise<{ url: string; auth?: { username: string; password: string } }>
      stop(options?: { pty?: 'clear' | 'handoff' }): Promise<void>
    }
  }
  let externalStateDir: string
  let endpoint: { url: string; auth?: { username: string; password: string } }
  const previousXdgStateHome = process.env['XDG_STATE_HOME']

  test.beforeAll(async () => {
    externalStateDir = await mkdtemp(path.join(tmpdir(), 'riccon-us2-external-state-'))
    const port = await allocateFreePort()
    process.env['XDG_STATE_HOME'] = externalStateDir
    serviceModule = (await import(serviceModuleUrl)) as unknown as typeof serviceModule
    endpoint = await serviceModule.Service.ensure({
      command: [engineBinary, 'serve', '--service', '--port', String(port)],
      env: { ...process.env, XDG_STATE_HOME: externalStateDir },
      version: '2.4.3'
    })
  })

  test.afterAll(async () => {
    await serviceModule?.Service.stop({ pty: 'clear' }).catch(() => undefined)
    if (previousXdgStateHome === undefined) {
      delete process.env['XDG_STATE_HOME']
    } else {
      process.env['XDG_STATE_HOME'] = previousXdgStateHome
    }
    await rm(externalStateDir, { recursive: true, force: true })
  })

  test('失败（不可达）给出可读原因；Basic 连通后切换成功', async ({ window }) => {
    test.setTimeout(180_000)
    await openSettings(window)
    await window.getByText('外部 server', { exact: true }).click()

    const urlInput = window.getByLabel('外部 server URL')
    const secretInput = window.getByLabel('凭证', { exact: true })
    const closedPort = await allocateFreePort()

    // 失败路径：不可达端口
    await urlInput.fill(`http://127.0.0.1:${closedPort}`)
    await secretInput.fill('whatever-secret')
    await window.getByRole('button', { name: /测试连接/ }).click()
    await expect(window.getByText(/无法连接外部 server/)).toBeVisible({ timeout: 20_000 })

    // 成功路径：真实外部引擎 + Basic 凭证
    await urlInput.fill(endpoint.url)
    await window.getByLabel('用户名').fill(endpoint.auth?.username ?? 'opencode')
    await secretInput.fill(endpoint.auth?.password ?? 'no-auth')
    await window.getByRole('button', { name: /测试连接/ }).click()
    await expect(window.getByText(/连接成功/)).toBeVisible({ timeout: 20_000 })

    await window.getByRole('button', { name: /保存并切换/ }).click()
    await expect(window.getByText(/已切换到外部 server 模式/)).toBeVisible({ timeout: 30_000 })

    const settings = await readSettings(window)
    expect(settings.engine.mode).toBe('external')
    expect(settings.externalServer.enabled).toBe(true)
    expect(settings.externalServer.url).toBe(endpoint.url)
    expect(settings.externalServer.hasSecret).toBe(true)
    expect('secretRef' in settings.externalServer).toBe(false)

    // T038：external 模式下更新入口灰置 + 后端不可用（不联网）
    await expect(window.getByRole('button', { name: /检查更新/ })).toBeDisabled({ timeout: 15_000 })
    await expect(window.getByRole('button', { name: /安装更新/ })).toBeDisabled()
    await expect(window.getByRole('button', { name: /回滚到上一版本/ })).toBeDisabled()
    await expect(
      window.getByText(/外部 server 模式下已禁用引擎更新与回滚/)
    ).toBeVisible()
    const externalCheck = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          riccon: { update: { check(input: { target: 'engine' }): Promise<{ available: boolean; notes?: string }> } }
        }
      ).riccon
      return await api.update.check({ target: 'engine' })
    })
    expect(externalCheck.available).toBe(false)
    expect(externalCheck.notes ?? '').toContain('外部 server')

    const registration = await readEngineRegistration(externalStateDir)
    expect(registration).not.toBeNull()
    expect(isProcessAlive(registration?.pid ?? -1)).toBe(true)

    test.info().annotations.push({
      type: 'evidence',
      description: `外部 server Basic 鉴权实测：${endpoint.auth ? '启用（basic）' : '未启用'}`
    })
  })
})

test('资源清理：本仓库引擎进程为 0（用户既有 opencode 基线不受影响）', () => {
  expect(countEngineProcesses(engineBinary)).toBe(0)
})
