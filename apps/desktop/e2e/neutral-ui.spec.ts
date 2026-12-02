import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import {
  test,
  expect,
  launchElectronApp,
  stopElectronApp
} from './fixtures/app'
import { allocateFreePort } from './fixtures/engine'
import { createMockModelServer, type MockModelServer } from './fixtures/mock-model-server'
import { createTempWorkspace, type TempWorkspace } from './fixtures/workspace'

/**
 * 005 neutral-ui E2E（T014 US1 + T020 US2；FR-039/FR-040/FR-041、quickstart §3-A）：
 * US1：启动回主页 / 四建议卡 / 点击填标题并聚焦 / 发送自动创建临时空间+会话 / 重启仍主页。
 * US2：真实会话视觉——权限卡（三决策）/工具卡/流式 Composer（仅停止）/user 气泡 + chat-1280 截图。
 * 真实 Electron + 真实 opencode 引擎 + 隔离 userData/XDG；mock provider 仅作模型后端。
 */

test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const CONFIG_ROOT = mkdtempSync(path.join(tmpdir(), 'riccon-e2e-neutral-config-'))
mkdirSync(path.join(CONFIG_ROOT, 'opencode'), { recursive: true })

/** 全局 opencode 配置：scratch 目录无项目配置时仍可解析 mock provider/模型。 */
function writeEngineConfig(baseURL: string): void {
  writeFileSync(
    path.join(CONFIG_ROOT, 'opencode', 'opencode.json'),
    `${JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        model: 'riccon-mock/echo',
        permissions: [
          { action: 'shell', resource: '*', effect: 'allow' },
          { action: 'read', resource: '*', effect: 'allow' },
          { action: 'edit', resource: '*', effect: 'allow' }
        ],
        providers: {
          'riccon-mock': {
            name: 'Riccon Mock',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL },
            models: {
              echo: { name: 'Echo', limit: { context: 128_000, output: 4_096 } }
            }
          }
        }
      },
      null,
      2
    )}\n`,
    'utf8'
  )
}

let mock: MockModelServer | null = null

test.beforeAll(async () => {
  mock = await createMockModelServer()
  writeEngineConfig(mock.baseURL)
})

test.afterAll(async () => {
  if (mock !== null) {
    await mock.close().catch(() => undefined)
    mock = null
  }
  await rm(CONFIG_ROOT, { recursive: true, force: true }).catch(() => undefined)
})

test.use({ extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT } })

const screenshotsDir = path.resolve(
  __dirname,
  '../../../.sdd/features/005-neutral-minimal-ui/acceptance/screenshots'
)

async function resizeWindow(
  app: ElectronApplication,
  window: Page,
  width: number,
  height: number
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.setContentSize(size.width, size.height)
  }, { width, height })
  await expect
    .poll(
      async () =>
        await window.evaluate(() => {
          const view = globalThis as unknown as { innerWidth: number }
          return view.innerWidth
        }),
      { timeout: 10_000, intervals: [100] }
    )
    .toBe(width)
  await window.waitForTimeout(120)
}

async function waitEngineReady(window: Page, timeout = 45_000): Promise<void> {
  // 引擎状态位于侧栏底部（B2 起）；仍使用 .ric-status 选择器
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout })
}

async function waitModelsLoaded(window: Page): Promise<void> {
  // 模型目录加载完成前 chip 显示「无可用模型」；加载后显示默认/引擎默认
  await expect(window.getByTestId('home-model-chip')).not.toContainText('无可用模型', {
    timeout: 20_000
  })
}

async function waitConnectionSettled(window: Page): Promise<void> {
  await expect(window.getByTestId('connection-banner')).toBeHidden({ timeout: 15_000 })
}

function workspaceItem(window: Page, name: string) {
  return window.getByTestId('workspace-item').filter({ hasText: name })
}

async function selectWorkspace(window: Page, name: string): Promise<void> {
  await expect(workspaceItem(window, name)).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(
      async () => {
        await workspaceItem(window, name).click()
        return await workspaceItem(window, name).getAttribute('aria-pressed')
      },
      { timeout: 15_000, intervals: [250] }
    )
    .toBe('true')
}

test('US2：会话视觉（权限卡/工具卡/流式 Composer）与 chat-1280 截图', async ({
  app,
  window
}) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()
  const workspace: TempWorkspace = await createTempWorkspace({
    modelServer: { baseURL: mockServer?.baseURL ?? '' },
    permissions: [{ action: 'shell', resource: '*', effect: 'ask' }]
  })
  const workspaceName = path.basename(workspace.path)

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1280, 800)
    expect(
      await window.evaluate(
        async (targetPath) =>
          await (
            globalThis as unknown as {
              riccon: { workspaces: { add(input: { path: string }): Promise<unknown> } }
            }
          ).riccon.workspaces.add({ path: targetPath }),
        workspace.path
      )
    ).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)
    await waitConnectionSettled(window)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await waitModelsLoaded(window)

    // 先显式新建会话（带标题），避免首条消息的引擎自动命名请求抢占 mock 脚本队列
    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill('US2 视觉')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
    await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })

    // 真实工具调用 → 权限请求（ask）；权限挂起时流式态 Composer 仅停止
    mockServer?.enqueue({
      kind: 'tool-call',
      tool: 'shell',
      input: { command: 'echo us2-visual' }
    })
    mockServer?.enqueue({ kind: 'text', text: 'US2 工具完成' })
    const input = window.getByLabel('消息输入')
    await input.fill('触发权限卡')
    await input.press('Enter')

    await expect(window.getByTestId('permission-card')).toBeVisible({ timeout: 30_000 })
    await expect(window.getByTestId('composer-stop')).toBeVisible()
    await expect(window.getByTestId('composer-send')).toHaveCount(0)
    await expect(window.getByLabel('队列投递')).toBeVisible()
    await expect(window.getByLabel('插话投递')).toBeVisible()
    await expect(window.locator('.ric-message--user').first()).toBeVisible()
    // 工具卡在权限前置已出现（状态以文字+符号表达）
    await expect(window.locator('[data-part="tool"]').first()).toBeVisible({ timeout: 20_000 })

    // 收起上下文面板（真实工作空间绝对路径不入截图；PII 约束）
    await window.getByRole('button', { name: '收起上下文面板' }).click()
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'false')

    await window.screenshot({
      path: path.join(screenshotsDir, 'chat-1280.png'),
      scale: 'css'
    })

    // 允许一次 → 工具完成（工具活动折叠摘要可见）+ 助手回复
    await window.getByLabel('权限允许一次').click()
    await expect(window.locator('[data-part="tool"]')).toHaveCount(1)
    await expect(window.getByText('已处理 · 1 个工具活动')).toBeVisible({
      timeout: 30_000
    })
    await expect(
      window
        .locator('[data-testid="message-item"][data-role="assistant"]')
        .filter({ hasText: 'US2 工具完成' })
    ).toBeVisible({ timeout: 30_000 })
  } finally {
    mock?.reset()
    await workspace.cleanup()
  }
})

test('US1：启动回主页/建议卡填标题/发送创建临时会话/重启仍主页', async ({
  app,
  window,
  userDataDir,
  stateDir
}) => {
  await mkdir(screenshotsDir, { recursive: true })
  const mockServer = mock
  expect(mockServer).not.toBeNull()

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1280, 800)
    await waitConnectionSettled(window)

    // 1) 启动即主页：问候 + 四建议卡 + 居中 Composer
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByText('今天想让 Agent 做什么？')).toBeVisible()
    await expect(window.getByTestId('suggestion-card')).toHaveCount(4)

    await waitModelsLoaded(window)
    await window.screenshot({
      path: path.join(screenshotsDir, 'home-1280.png'),
      scale: 'css'
    })

    // 2) 点击建议卡：填入标题并聚焦，不自动发送
    await window.getByTestId('suggestion-card').filter({ hasText: '解释这个代码库' }).click()
    const input = window.getByLabel('消息输入')
    await expect(input).toHaveValue('解释这个代码库')
    await expect
      .poll(
        async () =>
          await window.evaluate(() => {
            const view = globalThis as unknown as {
              document: { activeElement: { getAttribute(name: string): string | null } | null }
            }
            return view.document.activeElement?.getAttribute('aria-label') ?? null
          }),
        { timeout: 5_000, intervals: [100] }
      )
      .toBe('消息输入')
    // 未自动发送：仍停留在主页
    await expect(window.getByTestId('home')).toBeVisible()

    // 3) 发送：自动创建临时空间+会话，出现在侧栏「最近」
    // mock 默认回显 "echo: <用户文本>"（脚本队列可能被引擎自动命名请求消费，不用队列断言）
    await input.fill('你好，主页')
    await input.press('Enter')
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
    const userMessage = window.locator('[data-testid="message-item"][data-role="user"]')
    const assistantMessage = window.locator(
      '[data-testid="message-item"][data-role="assistant"]'
    )
    await expect(userMessage.filter({ hasText: '你好，主页' })).toBeVisible({ timeout: 20_000 })
    await expect(assistantMessage.filter({ hasText: '你好，主页' })).toBeVisible({
      timeout: 20_000
    })
    await expect(window.getByTestId('session-item').first()).toBeVisible({ timeout: 20_000 })
    // 临时空间激活后不再显示主页
    await expect(window.getByTestId('home')).toHaveCount(0)

    // 4) 重启：仍回主页；会话仍在侧栏「最近」且可手动打开
    await stopElectronApp(app, stateDir)
    const relaunched = await launchElectronApp({
      userDataDir,
      stateDir,
      enginePort: await allocateFreePort(),
      extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT }
    })
    try {
      const restarted = await relaunched.firstWindow()
      await restarted.waitForLoadState('domcontentloaded')
      await waitEngineReady(restarted)
      await expect(restarted.getByTestId('home')).toBeVisible({ timeout: 20_000 })

      const sessionItem = restarted.getByTestId('session-item').first()
      await expect(sessionItem).toBeVisible({ timeout: 20_000 })
      await sessionItem.click()
      await expect(restarted.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
      await expect(
        restarted
          .locator('[data-testid="message-item"][data-role="assistant"]')
          .filter({ hasText: '你好，主页' })
      ).toBeVisible({ timeout: 20_000 })
    } finally {
      await stopElectronApp(relaunched, stateDir)
    }
  } finally {
    // app fixture 会停止首实例；这里确保 mock 队列不残留到后续用例
    mock?.reset()
  }
})
