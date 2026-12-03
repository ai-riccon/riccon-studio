import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/app'
import { countEngineProcesses, isProcessAlive, waitForEnginePid } from './fixtures/engine'

/**
 * US1 E2E（quickstart 场景 1–4；T049 适配 002 新三栏壳）：
 * 1) 首启 SC-001 计时（口径：应用进程 spawn → 工作空间入口渲染且引擎非 starting）
 * 2) 单实例 10/10 聚焦已有窗口（SC-004）
 * 3) 杀引擎进程 → 一次操作恢复就绪（SC-002；产品自动重启路径）
 * 4) 缺二进制 → 明确错误 + 重试按钮，无白屏（Edge）
 * 隔离：每用例独立临时 userData + XDG_STATE_HOME + 随机端口（fixtures/app.ts）
 *
 * T049 修改声明（非削弱）：
 * - 选择器同步 002：`.app-shell__header` → `.ric-topbar`、`.app-shell__home` → `.ric-empty-state`；
 *   引擎状态统一 `.ric-status`（ConnectionBanner 亦为 role=status，避免 strict-mode）。
 * - 场景3 旧壳 `.app-shell__footer` 重启计数不再存在；改为「新引擎 PID（excludePid）≠ 旧 PID
 *   且进程存活 + UI 回到引擎就绪」——比诊断计数更强的功能证据，覆盖自动重启路径。
 * - 场景4 错误卡/重试/无白屏断言保持，仅同步壳选择器。
 *
 * T052 修改声明（非削弱）：
 * - 005 起启动即主页（FR-039(c)），旧断言 `.ric-chat .ric-empty-state` 已不再出现；
 *   改为断言 `[data-testid="home"]` 可见 + 问候文案，并保留 SC-001 首启 ≤3s、引擎就绪与顶栏断言。
 */

test.describe.configure({ mode: 'serial' })

const desktopRoot = path.resolve(__dirname, '..')
const engineBinary = path.join(desktopRoot, 'resources', 'engine', 'win32-x64', 'opencode.exe')
const electronExecutable = createRequire(__filename)('electron') as string

interface SecondInstanceOptions {
  userDataDir: string
  stateDir: string
  enginePort: number
}

/** 以同一 userData 启动第二实例，返回其退出码（单实例锁失败应立即退出）。 */
async function launchSecondInstance(options: SecondInstanceOptions): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const child = spawn(electronExecutable, ['.', `--user-data-dir=${options.userDataDir}`], {
      cwd: desktopRoot,
      env: {
        ...process.env,
        XDG_STATE_HOME: options.stateDir,
        RICCON_ENGINE_PORT: String(options.enginePort)
      },
      stdio: 'ignore'
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('second instance did not exit within 15s'))
    }, 15_000)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code ?? -1)
    })
  })
}

async function waitForFocusedWindow(
  app: ElectronApplication,
  timeoutMs: number
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const focused = await app.evaluate(({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows()
      return windows.length === 1 && windows[0]?.isFocused() === true
    })
    if (focused) {
      return true
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250))
  }
  return false
}

test.afterAll(() => {
  // 残留断言：仅统计以本仓库引擎二进制启动的进程（用户自装 opencode 不计入）
  const residual = countEngineProcesses(engineBinary)
  expect(residual, 'residual opencode processes using repo engine binary').toBe(0)
})

test('场景1：首启 ≤3s 进入可交互且引擎就绪（SC-001）', async ({ window, launchStartedAt }) => {
  await expect(window.locator('.ric-topbar')).toBeVisible({ timeout: 30_000 })
  // 005 T052：启动即主页（FR-039(c)）；旧 `.ric-chat .ric-empty-state` 已被主页取代
  await expect(window.getByTestId('home')).toBeVisible({ timeout: 30_000 })
  await expect(window.getByTestId('home')).toContainText('今天想让 Agent 做什么？')
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 30_000 })

  const elapsedMs = Date.now() - launchStartedAt
  console.log(
    `[SC-001] cold-start elapsed (app spawn → workspace entry visible + engine not starting): ${elapsedMs} ms`
  )
  expect(elapsedMs).toBeLessThanOrEqual(3000)
})

test('场景2：重复启动 10 次均聚焦已有窗口且无第二实例（SC-004）', async ({
  app,
  window,
  userDataDir,
  stateDir,
  enginePort
}) => {
  test.setTimeout(180_000)
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 30_000 })

  for (let index = 1; index <= 10; index += 1) {
    const exitCode = await launchSecondInstance({ userDataDir, stateDir, enginePort })
    expect(exitCode, `second instance #${index} exit code`).toBe(0)
    const focusedAfter = await waitForFocusedWindow(app, 5000)
    expect(focusedAfter, `existing window focused after second instance #${index}`).toBe(true)
  }

  const windowCount = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().length
  )
  expect(windowCount).toBe(1)
})

test('场景3：杀引擎进程后自动重启并恢复就绪（SC-002）', async ({ window, stateDir }) => {
  test.setTimeout(120_000)
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 30_000 })

  const firstPid = await waitForEnginePid(stateDir)
  if (firstPid === null) {
    throw new Error('引擎未写入 service.json（就绪但未注册）')
  }
  process.kill(firstPid)

  // 异常退出 → 生命周期自动重启 1 次；等待新 PID 注册（002 新壳不展示旧诊断计数）
  const secondPid = await waitForEnginePid(stateDir, {
    excludePid: firstPid,
    timeoutMs: 30_000
  })
  expect(secondPid, 'restarted engine pid').not.toBeNull()
  expect(secondPid).not.toBe(firstPid)
  expect(isProcessAlive(secondPid as number), 'restarted engine process alive').toBe(true)

  // UI 回到引擎就绪，壳结构正常（无白屏）
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 30_000 })
  await expect(window.locator('.ric-topbar')).toBeVisible()
})

test.describe('场景4：缺二进制（Edge）', () => {
  test.use({ extraEnv: { OPENCODE_BIN: path.join(desktopRoot, 'missing-engine', 'opencode.exe') } })

  test('显示明确错误与重试按钮，无白屏', async ({ window }) => {
    test.setTimeout(120_000)
    await expect(window.locator('.ric-topbar')).toBeVisible({ timeout: 30_000 })

    const alert = window.locator('.ant-alert-error')
    await expect(alert).toBeVisible({ timeout: 30_000 })
    await expect(alert).toContainText('未找到可用的本地引擎')
    await expect(window.locator('.ric-status')).toContainText('引擎启动失败')

    const retryButton = alert.getByRole('button', { name: /重\s*试/ })
    await expect(retryButton).toBeVisible()
    await retryButton.click()

    // 重试仍失败（二进制缺失为确定性失败），但 UI 保持错误卡与壳结构（无白屏）
    await expect(alert).toBeVisible({ timeout: 30_000 })
    await expect(window.locator('.ric-topbar')).toBeVisible()
  })
})
