import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  _electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { allocateFreePort, isProcessAlive, readEngineRegistration } from './engine'

/**
 * E2E 隔离基座（testing-standards §4）：
 * - 每用例独立临时 userData（--user-data-dir）与独立 XDG_STATE_HOME（opencode service 注册隔离）
 * - 随机空闲端口经 RICCON_ENGINE_PORT 注入（产品 locate 读取并传 `serve --port`）
 * - teardown：关闭应用 → 仅清理本临时 state 目录注册的引擎进程（禁止误杀用户自装 opencode）
 *   → 删除临时目录
 * - launchStartedAt：应用 spawn 前的起始时间戳（SC-001 计时口径）
 */

const desktopRoot = path.resolve(__dirname, '../..')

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

export const test = base.extend<AppFixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  userDataDir: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-userdata-'))
    try {
      await use(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  stateDir: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-state-'))
    try {
      await use(dir)
    } finally {
      // 兜底：删除目录前再确认临时 state 注册的引擎已退出（正常路径由 app teardown 处理）
      const registration = await readEngineRegistration(dir)
      if (registration !== null && isProcessAlive(registration.pid)) {
        try {
          process.kill(registration.pid)
        } catch {
          // 进程可能已退出
        }
      }
      await rm(dir, { recursive: true, force: true })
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
    const electronApp = await _electron.launch({
      args: ['.', `--user-data-dir=${userDataDir}`],
      cwd: desktopRoot,
      env: {
        ...process.env,
        XDG_STATE_HOME: stateDir,
        RICCON_ENGINE_PORT: String(enginePort),
        RICCON_E2E_LAUNCH_STARTED_AT: String(launchStartedAt),
        ELECTRON_ENABLE_LOGGING: '1',
        ...extraEnv
      }
    })
    if (process.env['RICCON_E2E_DEBUG_MAIN'] !== undefined) {
      electronApp.process().stderr?.on('data', (chunk: Buffer) => {
        console.log('[electron-main]', chunk.toString().trim())
      })
    }
    try {
      await use(electronApp)
    } finally {
      await electronApp.close().catch(() => undefined)
      // 优雅退出已触发 before-quit → Service.stop；此处兜底清理本临时 state 的残留引擎
      const registration = await readEngineRegistration(stateDir)
      if (registration !== null && isProcessAlive(registration.pid)) {
        try {
          process.kill(registration.pid)
        } catch {
          // 已退出
        }
      }
    }
  },

  window: async ({ app }, use) => {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await use(page)
  }
})

export const expect = test.expect
