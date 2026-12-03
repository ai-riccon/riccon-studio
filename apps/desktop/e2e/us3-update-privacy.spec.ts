import { mkdir, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import { countEngineProcesses } from './fixtures/engine'

/**
 * US3 E2E（quickstart 场景 9–10）：
 * 9) update.channel=disabled → 检查提示「更新已禁用」且无网络请求（用计数服务器实证 0 请求）；
 *    dev/未打包模式（mirror 源）→ 可读降级提示，同样无网络请求
 * 10) 全新 userData 隐私默认 false（telemetry/crash 均关闭），开关可改并持久化
 *
 * T053 修改声明（非削弱）：设置 Drawer/Tabs 已由 005 统一 Modal 取代；
 * `openSettingsTab` 与 T036「关于」入口改为 `settings-nav` 按钮 + `aria-current="page"`，
 * 更新/隐私/关于/日志目录等原断言全部保留。
 */

test.describe.configure({ mode: 'serial' })

const desktopRoot = path.resolve(__dirname, '..')
const engineBinary = path.join(desktopRoot, 'resources', 'engine', 'win32-x64', 'opencode.exe')

interface SettingsSnapshot {
  update: { channel: string; sourceUrl: string | null; autoCheck: boolean }
  privacy: { telemetryOptIn: boolean; crashReportingOptIn: boolean }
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

async function seedSettings(
  userDataDir: string,
  update: { channel: string; sourceUrl: string | null; autoCheck: boolean }
): Promise<void> {
  const settings = {
    schemaVersion: 1,
    update,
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

async function openSettingsTab(page: Page, tab: '更新' | '隐私'): Promise<void> {
  await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: /设\s*置/ }).click()
  // 005 T053：设置 Drawer/Tabs → Modal 左导航按钮（settings-nav + aria-current）
  const nav = page.getByTestId('settings-nav')
  await expect(nav).toBeVisible({ timeout: 10_000 })
  const navItem = nav.getByRole('button', { name: tab })
  await navItem.click()
  await expect(navItem).toHaveAttribute('aria-current', 'page')
}

interface CountingServer {
  url: string
  requests: () => number
  close: () => Promise<void>
}

/** 计数服务器：任何请求 +1；用于实证「禁用/降级不联网」。 */
async function startCountingServer(): Promise<CountingServer> {
  let count = 0
  const server: Server = createServer((_request, response) => {
    count += 1
    response.writeHead(404)
    response.end('not found')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    server.close()
    throw new Error('counting server 端口获取失败')
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests: () => count,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    }
  }
}

test('T036：应用菜单「关于」打开设置-关于页签', async ({ app, window }) => {
  test.setTimeout(120_000)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  const clicked = await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('app-menu-about')
    if (!item) {
      return false
    }
    const click = item.click as unknown as (() => void) | undefined
    click?.()
    return true
  })
  expect(clicked).toBe(true)
  // 005 T053：设置模态左导航（原 Drawer Tabs 已移除），「关于」页签以 aria-current 标记
  await expect(window.getByTestId('settings-modal')).toBeVisible({ timeout: 10_000 })
  const nav = window.getByTestId('settings-nav')
  await expect(nav.getByRole('button', { name: '关于' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  await expect(window.getByText('打开日志目录')).toBeVisible({ timeout: 10_000 })
})

test('场景9：禁用后检查提示「更新已禁用」且无网络请求（dev 降级同样不联网）', async ({
  window,
  userDataDir
}) => {
  test.setTimeout(120_000)
  const counting = await startCountingServer()
  try {
    await seedSettings(userDataDir, { channel: 'disabled', sourceUrl: counting.url, autoCheck: false })
    await openSettingsTab(window, '更新')
    await window.getByRole('button', { name: /检查更新/ }).click()
    await expect(
      window.locator('.ant-alert:visible').filter({ hasText: '更新已禁用' })
    ).toBeVisible({ timeout: 20_000 })
    expect(counting.requests(), 'disabled 检查不应产生任何网络请求').toBe(0)

    // dev/未打包降级：mirror 源指向计数服务器，仍提示「仅安装包版本支持自动更新」且不联网
    await seedSettings(userDataDir, { channel: 'mirror', sourceUrl: counting.url, autoCheck: false })
    await window.getByRole('button', { name: /检查更新/ }).click()
    await expect(
      window.locator('.ant-alert:visible').filter({ hasText: '仅安装包版本支持自动更新' })
    ).toBeVisible({ timeout: 20_000 })
    expect(counting.requests(), 'dev 降级检查不应产生任何网络请求').toBe(0)
  } finally {
    await counting.close()
  }
})

test('场景10：全新 userData 隐私默认 false、开关可见可改且持久化', async ({ window }) => {
  test.setTimeout(120_000)
  await openSettingsTab(window, '隐私')

  const telemetrySwitch = window.getByRole('switch', { name: '匿名使用统计' })
  const crashSwitch = window.getByRole('switch', { name: '崩溃诊断采集' })
  await expect(telemetrySwitch).toBeVisible({ timeout: 15_000 })
  await expect(telemetrySwitch).not.toBeChecked()
  await expect(crashSwitch).not.toBeChecked()

  const initial = await readSettings(window)
  expect(initial.privacy).toEqual({ telemetryOptIn: false, crashReportingOptIn: false })

  await telemetrySwitch.click()
  await expect(telemetrySwitch).toBeChecked()
  await expect
    .poll(async () => (await readSettings(window)).privacy.telemetryOptIn, { timeout: 15_000 })
    .toBe(true)

  await crashSwitch.click()
  await expect(crashSwitch).toBeChecked()
  await expect
    .poll(async () => (await readSettings(window)).privacy.crashReportingOptIn, { timeout: 15_000 })
    .toBe(true)

  // 关闭遥测：写回 false（同意可撤销）
  await telemetrySwitch.click()
  await expect(telemetrySwitch).not.toBeChecked()
  await expect
    .poll(async () => (await readSettings(window)).privacy.telemetryOptIn, { timeout: 15_000 })
    .toBe(false)
  const finalSettings = await readSettings(window)
  expect(finalSettings.privacy.crashReportingOptIn).toBe(true)
})

test('资源清理：本仓库引擎进程为 0（用户既有 opencode 基线不受影响）', () => {
  expect(countEngineProcesses(engineBinary)).toBe(0)
})
