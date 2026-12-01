import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  _electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import {
  allocateFreePort,
  isProcessAlive,
  readEngineRegistration,
  waitForProcessExit
} from './engine'

/**
 * E2E 隔离基座（testing-standards §4）：
 * - 每用例独立临时 userData（--user-data-dir）与独立 XDG_STATE_HOME（opencode service 注册隔离）
 * - 随机空闲端口经 RICCON_ENGINE_PORT 注入（产品 locate 读取并传 `serve --port`）
 * - teardown：关闭应用 → 仅清理本临时 state 目录注册的引擎进程（禁止误杀用户自装 opencode）
 *   → 删除临时目录
 * - launchStartedAt：应用 spawn 前的起始时间戳（SC-001 计时口径）
 */

const desktopRoot = path.resolve(__dirname, '../..')

/** Windows 临时目录/文件句柄释放存在延迟：清理失败时重试（T044）。 */
export async function retryCleanup(
  task: () => Promise<void>,
  attempts = 40,
  delayMs = 300
): Promise<void> {
  let lastError: unknown = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await task()
      return
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/**
 * 兜底清理：外部扫描器（Defender/Search）可能短暂锁定临时工作空间目录（空目录 EBUSY/EPERM）。
 * 测试体不因清理失败而失败；派发 detached Node 进程在 worker 退出后继续重试删除。
 */
export function scheduleDeferredDirectoryRemoval(
  target: string,
  options: { delayMs?: number; attempts?: number; intervalMs?: number } = {}
): void {
  const delayMs = options.delayMs ?? 5_000
  const attempts = options.attempts ?? 720
  const intervalMs = options.intervalMs ?? 500
  const script = [
    `const fs=require('fs')`,
    `const target=${JSON.stringify(target)}`,
    `let n=0`,
    `const tick=()=>{try{fs.rmSync(target,{recursive:true,force:true});return}catch(e){if(++n<${attempts})setTimeout(tick,${intervalMs})}}`,
    `setTimeout(tick,${delayMs})`
  ].join(';')
  const child = spawn(process.execPath, ['-e', script], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  })
  child.unref()
}

/** 附件注入清单（仅未打包 + RICCON_E2E_ATTACHMENT_MANIFEST；产品路径仍走原生对话框）。 */
export interface AttachmentManifestFixture {
  dir: string
  path: string
  set(paths: readonly string[]): Promise<void>
  cleanup(): Promise<void>
}

export async function createAttachmentManifest(): Promise<AttachmentManifestFixture> {
  const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-attachment-'))
  const manifestPath = path.join(dir, 'attachments.json')
  await writeFile(manifestPath, '[]', 'utf8')
  process.env['RICCON_E2E_ATTACHMENT_MANIFEST'] = manifestPath
  return {
    dir,
    path: manifestPath,
    set: async (paths) => {
      await writeFile(manifestPath, JSON.stringify(paths), 'utf8')
    },
    cleanup: async () => {
      delete process.env['RICCON_E2E_ATTACHMENT_MANIFEST']
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  }
}

export type AppFixtures = {
  userDataDir: string
  stateDir: string
  enginePort: number
  /** 应用进程 spawn 前的时间戳（约等于 spawn 时刻） */
  launchStartedAt: number
  /** 用例级附加环境变量（test.use({ extraEnv: {...} })） */
  extraEnv: Record<string, string>
  app: ElectronApplication
  window: Page
}

export interface LaunchAppOptions {
  userDataDir: string
  stateDir: string
  enginePort: number
  extraEnv?: Record<string, string>
}

/** 以隔离环境启动 Electron（app fixture 与"重启恢复"用例共用）。 */
export async function launchElectronApp(
  options: LaunchAppOptions
): Promise<ElectronApplication> {
  const electronApp = await _electron.launch({
    args: ['.', `--user-data-dir=${options.userDataDir}`],
    cwd: desktopRoot,
    env: {
      ...process.env,
      XDG_STATE_HOME: options.stateDir,
      RICCON_ENGINE_PORT: String(options.enginePort),
      RICCON_E2E_LAUNCH_STARTED_AT: String(Date.now()),
      ELECTRON_ENABLE_LOGGING: '1',
      ...options.extraEnv
    }
  })
  if (process.env['RICCON_E2E_DEBUG_MAIN'] !== undefined) {
    electronApp.process().stderr?.on('data', (chunk: Buffer) => {
      console.log('[electron-main]', chunk.toString().trim())
    })
  }
  return electronApp
}

/**
 * 兜底终止本临时 state 目录注册的引擎（禁止误杀用户进程）。
 * 引擎可能在应用关闭过程中被自动重启并改写 service.json → 最多复核 3 轮。
 */
export async function terminateRegisteredEngine(stateDir: string): Promise<void> {
  let lastPid: number | null = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const registration = await readEngineRegistration(stateDir)
    if (registration === null) {
      return
    }
    if (registration.pid === lastPid && !isProcessAlive(registration.pid)) {
      return
    }
    lastPid = registration.pid
    if (isProcessAlive(registration.pid)) {
      try {
        process.kill(registration.pid)
      } catch {
        // 进程可能已退出
      }
      await waitForProcessExit(registration.pid, 3_000)
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

/** 关闭应用并兜底清理本临时 state 目录注册的引擎（禁止误杀用户进程）。 */
export async function stopElectronApp(
  electronApp: ElectronApplication,
  stateDir: string
): Promise<void> {
  // 关闭前先捕获注册 PID：应用退出可能删除 service.json 但引擎子进程短暂存活，
  // 仅靠 close 后读取会漏杀并导致临时工作空间 EBUSY（B13/T052 同源 flake）。
  const beforeClose = await readEngineRegistration(stateDir)
  let electronProcess: ReturnType<ElectronApplication['process']> | null = null
  try {
    electronProcess = electronApp.process()
  } catch {
    // 应用已关闭时 process() 不可用；仍执行引擎兜底清理
  }
  const electronPid = electronProcess?.pid
  if (process.env['RICCON_E2E_DEBUG_CLEANUP'] !== undefined) {
    console.log('[cleanup] before close', { enginePid: beforeClose?.pid, electronPid })
  }
  await electronApp.close().catch(() => undefined)
  // 等待 Electron 主进程真正退出：close() resolve 时子进程/文件句柄可能尚未释放
  if (electronProcess !== null && electronPid !== undefined) {
    if (electronProcess.exitCode === null && electronProcess.signalCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5_000)
        electronProcess?.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
    await waitForProcessExit(electronPid, 5_000)
  }
  if (beforeClose !== null && isProcessAlive(beforeClose.pid)) {
    if (process.env['RICCON_E2E_DEBUG_CLEANUP'] !== undefined) {
      console.log('[cleanup] killing pre-close engine', beforeClose.pid)
    }
    try {
      process.kill(beforeClose.pid)
    } catch {
      // 进程可能已退出
    }
    await waitForProcessExit(beforeClose.pid, 5_000)
  }
  if (process.env['RICCON_E2E_DEBUG_CLEANUP'] !== undefined) {
    console.log('[cleanup] before terminateRegistered', {
      electronAlive: electronPid !== undefined && isProcessAlive(electronPid),
      engineAlive: beforeClose !== null && isProcessAlive(beforeClose.pid)
    })
  }
  await terminateRegisteredEngine(stateDir)
}

export const test = base.extend<AppFixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  userDataDir: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-userdata-'))
    try {
      await use(dir)
    } finally {
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  stateDir: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-state-'))
    try {
      await use(dir)
    } finally {
      // 兜底：删除目录前再确认临时 state 注册的引擎已退出（正常路径由 app teardown 处理）
      await terminateRegisteredEngine(dir)
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  enginePort: async ({}, use) => {
    await use(await allocateFreePort())
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  launchStartedAt: async ({}, use) => {
    await use(Date.now())
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  extraEnv: async ({}, use) => {
    await use({})
  },

  app: async (
    { userDataDir, stateDir, enginePort, launchStartedAt, extraEnv },
    use
  ) => {
    const electronApp = await launchElectronApp({
      userDataDir,
      stateDir,
      enginePort,
      extraEnv: { ...extraEnv, RICCON_E2E_LAUNCH_STARTED_AT: String(launchStartedAt) }
    })
    try {
      await use(electronApp)
    } finally {
      await stopElectronApp(electronApp, stateDir)
    }
  },

  window: async ({ app }, use) => {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await use(page)
  }
})

export const expect = test.expect
