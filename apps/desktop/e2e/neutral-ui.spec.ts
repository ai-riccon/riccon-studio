import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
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
import { collectTextContrastViolations, formatContrastViolations } from './fixtures/contrast'
import { computeWorkbenchLayout } from '../src/renderer/app-shell/layout'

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

/** 005 B14/T064：UX backlog 迭代证据截图目录（1280 默认；1920 四栏沿用既有例外记录）。 */
const iterationDir = path.resolve(
  __dirname,
  '../../../.sdd/features/005-neutral-minimal-ui/acceptance/iteration'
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

/**
 * 005 T055：等待侧栏宽度过渡稳定（264→48 rail 的 160ms transition）。
 * 连续 2 次采样等于期望宽度才继续，避免过渡中间态参与溢出断言。
 */
async function waitForSidebarWidth(window: Page, expected: number): Promise<void> {
  let stableSamples = 0
  await expect
    .poll(
      async () => {
        const width = await window.evaluate(() => {
          interface ElementLike {
            getBoundingClientRect(): { width: number }
          }
          const view = globalThis as unknown as {
            document: { querySelector(selector: string): ElementLike | null }
          }
          const sidebar = view.document.querySelector('.ric-sidebar')
          return sidebar === null ? -1 : Math.round(sidebar.getBoundingClientRect().width)
        })
        stableSamples = width === expected ? stableSamples + 1 : 0
        return stableSamples
      },
      { timeout: 5_000, intervals: [50] }
    )
    .toBeGreaterThanOrEqual(2)
}

async function waitModelsLoaded(window: Page): Promise<void> {
  // 005 B14/T062：L2 起 chip 文案固定「Riccon Agent · 默认」，旧「不再显示无可用模型」信号失效。
  // 以「填入探针文本后发送按钮可用」判定模型目录与引擎均就绪（canSend = engineReady && modelReady）。
  const input = window.getByLabel('消息输入')
  const previous = await input.inputValue()
  await input.fill('模型就绪探针')
  try {
    await expect(window.getByTestId('composer-send')).toBeEnabled({ timeout: 20_000 })
  } finally {
    await input.fill(previous)
  }
}

async function waitConnectionSettled(window: Page): Promise<void> {
  await expect(window.getByTestId('connection-banner')).toBeHidden({ timeout: 15_000 })
}

/** 005 T048：等待 CSS 动画/过渡结束（连续 3 次 50ms 无 running 动画）。 */
async function waitForUiSettle(window: Page): Promise<void> {
  let quietSamples = 0
  await expect
    .poll(
      async () => {
        const running = await window.evaluate(() => {
          interface AnimationLike {
            playState: string
            effect: { getComputedTiming(): { endTime: number } } | null
          }
          const view = globalThis as unknown as {
            document: { getAnimations(): AnimationLike[] }
          }
          // 仅等待有限时长的过渡/动画；无限循环的 spinner/脉冲不影响文字颜色
          return view.document
            .getAnimations()
            .filter((animation) => animation.playState === 'running')
            .filter((animation) => {
              const timing = animation.effect?.getComputedTiming()
              return timing !== undefined && Number.isFinite(timing.endTime)
            }).length
        })
        quietSamples = running === 0 ? quietSamples + 1 : 0
        return quietSamples
      },
      { timeout: 5_000, intervals: [50] }
    )
    .toBeGreaterThanOrEqual(3)
}

/** 005 T048：全量可见文本 AA 扫描（排除 aria-hidden/禁用控件；违规即失败）。 */
async function assertNoTextContrastViolations(window: Page, label: string): Promise<void> {
  await waitForUiSettle(window)
  const violations = await collectTextContrastViolations(window)
  expect(
    violations,
    `${label} 可见文本 AA 违规（<4.5:1 小字 / <3:1 大字）：\n${formatContrastViolations(violations)}`
  ).toEqual([])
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

    // 005 T047：首启无工作空间 → 「新建会话」禁用且原因可读（点击不产生静默失败）
    const newSessionButton = window.getByRole('button', { name: '新建会话' })
    await expect(newSessionButton).toBeVisible()
    await expect(newSessionButton).toBeDisabled()
    await expect(newSessionButton).toHaveAttribute('title', /工作空间/)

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
    // 005 T047：临时空间激活后（workspacePath 非空）新建会话恢复可用
    await expect(newSessionButton).toBeEnabled()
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

interface RectLike {
  width: number
  left: number
  right: number
}

async function measureWorkarea(
  window: Page
): Promise<{
  chat: RectLike
  preview: RectLike | null
  tree: RectLike | null
  sidebar: RectLike | null
}> {
  return await window.evaluate(() => {
    const view = globalThis as unknown as {
      document: { querySelector(selector: string): Element | null }
    }
    const rect = (selector: string): RectLike | null => {
      const element = view.document.querySelector(selector) as unknown as {
        getBoundingClientRect(): RectLike
      } | null
      if (element === null) {
        return null
      }
      const box = element.getBoundingClientRect()
      return { width: box.width, left: box.left, right: box.right }
    }
    return {
      chat: rect('[data-testid="chat-column"]') as RectLike,
      preview: rect('[data-testid="preview-column"]'),
      tree: rect('[data-testid="file-tree-column"], [data-testid="file-tree-overlay"]'),
      sidebar: rect('.ric-sidebar')
    }
  })
}

test('US3：四栏预览/断点矩阵/覆盖树/<1000 拦截与四张截图', async ({ app, window }) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()
  const workspace: TempWorkspace = await createTempWorkspace({
    modelServer: { baseURL: mockServer?.baseURL ?? '' },
    permissions: [{ action: 'read', resource: '*', effect: 'allow' }]
  })
  await workspace.writeFile('README.md', '# US3\npreview line\n')
  await workspace.writeFile('src/app.ts', 'export const app = 1\n')
  const workspaceName = path.basename(workspace.path)
  const workarea = '.ric-workspace'

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1920, 1080)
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
    await waitModelsLoaded(window)

    // 显式新建会话（四栏截图含会话列）
    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill('文件预览')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
    await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })

    // 打开文件面板并选中文件 → 预览独立中栏
    await window.getByRole('button', { name: '打开工作区文件' }).click()
    const tree = window.locator('.ric-file-tree').first()
    await expect(tree).toBeVisible({ timeout: 15_000 })
    await tree.locator('[data-path="README.md"]').click()
    await expect(window.getByTestId('preview-column')).toBeVisible()
    await expect(window.locator('.ric-file-preview')).toContainText('preview line')

    // 1920：四栏（侧栏 264 + 会话≥640 + 预览 560 + 文件树 320）
    const layout = window.locator(workarea)
    await expect(layout).toHaveAttribute('data-preview-open', 'true')
    await expect(layout).toHaveAttribute('data-file-tree-mode', 'column')
    await expect(window.getByTestId('file-tree-column')).toBeVisible()
    await expect(window.getByTestId('chat-column')).toBeVisible()
    const fourColumn = await measureWorkarea(window)
    // SC-020 误差 ≤1px（Electron 内容缩放下为小数）
    expect(fourColumn.chat.width).toBeGreaterThanOrEqual(639)
    expect(fourColumn.preview?.width ?? 0).toBeGreaterThanOrEqual(559)
    expect(fourColumn.preview?.width ?? 0).toBeLessThanOrEqual(561)
    expect(fourColumn.tree?.width ?? 0).toBeGreaterThanOrEqual(319)
    expect(fourColumn.tree?.width ?? 0).toBeLessThanOrEqual(321)
    expect(fourColumn.sidebar?.width ?? 0).toBeGreaterThanOrEqual(263)
    expect(fourColumn.sidebar?.width ?? 0).toBeLessThanOrEqual(265)
    await window.screenshot({
      path: path.join(screenshotsDir, 'files-1920.png'),
      scale: 'css'
    })

    // 1560：收文件树（会话≥736）
    await resizeWindow(app, window, 1560, 800)
    await expect(layout).toHaveAttribute('data-file-tree-mode', 'hidden')
    const at1560 = await measureWorkarea(window)
    expect(at1560.chat.width).toBeGreaterThanOrEqual(735)
    expect(at1560.preview?.width ?? 0).toBeGreaterThanOrEqual(559)

    // 1464：会话 640–735
    await resizeWindow(app, window, 1464, 800)
    const at1464 = await measureWorkarea(window)
    expect(at1464.chat.width).toBeGreaterThanOrEqual(639)
    expect(at1464.chat.width).toBeLessThan(737)

    // 1248：侧栏 48 窄轨
    await resizeWindow(app, window, 1248, 800)
    // 005 T055：等待 264→48 的 160ms 宽度过渡结束（稳态再断言溢出）
    await waitForSidebarWidth(window, 48)
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'rail')
    // 005 T037/T046：rail 提供展开入口，但预览态宽度不足以容纳 264+640+560=1464 → 禁用
    const railExpand = window.locator('.ric-sidebar__rail').getByRole('button', { name: '展开侧栏' })
    await expect(railExpand).toBeVisible()
    await expect(railExpand).toBeDisabled()
    await expect(railExpand).toHaveAttribute('title', /关闭预览/)
    // 尝试展开（force 点击被禁用的入口）→ 仍为 rail，无横向溢出、会话 ≥640
    await railExpand.click({ force: true }).catch(() => undefined)
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'rail')
    const overflow1248 = await window.evaluate(() => {
      const view = globalThis as unknown as {
        innerWidth: number
        document: { documentElement: { scrollWidth: number } }
      }
      return {
        scrollWidth: view.document.documentElement.scrollWidth,
        innerWidth: view.innerWidth
      }
    })
    expect(overflow1248.scrollWidth).toBeLessThanOrEqual(overflow1248.innerWidth + 1)
    const at1248 = await measureWorkarea(window)
    expect(at1248.chat.width).toBeGreaterThanOrEqual(639)
    expect(at1248.preview?.width ?? 0).toBeGreaterThanOrEqual(559)

    // 1024：侧栏隐藏 + 预览 clamp(360, 1024-640, 560)=384
    await resizeWindow(app, window, 1024, 768)
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'hidden')
    await expect(layout).toHaveAttribute('data-preview-width', '384')
    // 005 T046：预览态 1024 顶栏展开入口禁用；尝试后无横向溢出、会话 ≥640
    const topbarExpand1024 = window.getByRole('button', { name: '展开侧栏' })
    await expect(topbarExpand1024).toBeVisible()
    await expect(topbarExpand1024).toBeDisabled()
    await topbarExpand1024.click({ force: true }).catch(() => undefined)
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'hidden')
    const overflow1024 = await window.evaluate(() => {
      const view = globalThis as unknown as {
        innerWidth: number
        document: { documentElement: { scrollWidth: number } }
      }
      return {
        scrollWidth: view.document.documentElement.scrollWidth,
        innerWidth: view.innerWidth
      }
    })
    expect(overflow1024.scrollWidth).toBeLessThanOrEqual(overflow1024.innerWidth + 1)
    const at1024 = await measureWorkarea(window)
    expect(at1024.chat.width).toBeGreaterThanOrEqual(640)

    // 1280：预览降级态（文件树收起）+ 截图
    await resizeWindow(app, window, 1280, 800)
    await expect(layout).toHaveAttribute('data-file-tree-mode', 'hidden')
    await window.screenshot({
      path: path.join(screenshotsDir, 'files-1280.png'),
      scale: 'css'
    })

    // 覆盖式文件树：打开 → 不遮会话 → 截图 → Esc 关闭且焦点返回触发按钮
    const toggle = window.getByRole('button', { name: '切换文件树' })
    await toggle.click()
    const overlay = window.getByTestId('file-tree-overlay')
    await expect(overlay).toBeVisible()
    const overlayRects = await measureWorkarea(window)
    expect(overlayRects.tree?.width ?? 0).toBeGreaterThanOrEqual(319)
    expect(overlayRects.tree?.width ?? 0).toBeLessThanOrEqual(321)
    expect(overlayRects.tree?.left ?? 0).toBeGreaterThanOrEqual(
      (overlayRects.chat?.right ?? 0) - 1
    )
    await window.screenshot({
      path: path.join(screenshotsDir, 'files-overlay-1280.png'),
      scale: 'css'
    })
    await window.keyboard.press('Escape')
    await expect(overlay).toHaveCount(0)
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
      .toBe('切换文件树')

    // 重开覆盖树 → 选中另一文件 → 覆盖树关闭且预览刷新
    await toggle.click()
    await expect(overlay).toBeVisible()
    await overlay.locator('[data-path="src"]').click()
    await overlay.locator('[data-path="src/app.ts"]').click()
    await expect(overlay).toHaveCount(0)
    await expect(window.locator('.ric-file-preview')).toContainText('export const app = 1')

    // <1000：预览打开时缩窗 → 自动关闭 + 提示
    await resizeWindow(app, window, 960, 640)
    await expect(window.getByText('窗口过窄，预览已关闭')).toBeVisible({ timeout: 10_000 })
    await expect(layout).toHaveAttribute('data-preview-open', 'false')
    await expect(window.getByTestId('preview-column')).toHaveCount(0)
    // 等待自动关闭提示消失，确保截图捕捉「打开被拒绝」提示
    await expect(window.getByText('窗口过窄，预览已关闭')).toBeHidden({ timeout: 8_000 })

    // <1000 打开预览被拒绝 + 提示（文件面板仍可用）
    const blockedTree = window.locator('.ric-file-tree').first()
    await expect(blockedTree).toBeVisible({ timeout: 15_000 })
    await blockedTree.locator('[data-path="README.md"]').click()
    await expect(window.getByText('窗口过窄，请扩大窗口后再打开预览')).toBeVisible({
      timeout: 10_000
    })
    await expect(window.getByTestId('preview-column')).toHaveCount(0)
    // 等待 toast 入场动画完成后再截图（避免 opacity 过渡期）
    await window.waitForTimeout(350)
    await window.screenshot({
      path: path.join(screenshotsDir, 'preview-blocked-960.png'),
      scale: 'css'
    })
  } finally {
    mock?.reset()
    await workspace.cleanup()
  }
})

async function sendFromHome(window: Page, text: string): Promise<void> {
  const input = window.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
  await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
  await expect(
    window.locator('[data-testid="message-item"][data-role="assistant"]').first()
  ).toBeVisible({ timeout: 20_000 })
}

async function renameActiveSession(window: Page, title: string): Promise<void> {
  await window.locator('.ric-session__more').first().click()
  await window.getByRole('menuitem', { name: '重命名' }).click()
  await window.getByLabel('会话标题').fill(title)
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })
  await expect(window.getByTestId('session-item').filter({ hasText: title })).toBeVisible({
    timeout: 20_000
  })
}

/** 005 T045：scratch 索引与引擎会话读取（E2E 断言一会话一目录）。 */
interface ScratchBridgeWindow {
  riccon: {
    workspaces: {
      getState(): Promise<{
        scratchWorkspaces: Array<{ path: string }>
        activeWorkspacePath: string | null
      }>
    }
    chat: {
      listSessions(input: { directory: string }): Promise<{ items: unknown[] }>
    }
  }
}

test('US4：临时空间聚合/切换器标题/移除重建/重启/真实目录分离', async ({
  app,
  window,
  userDataDir,
  stateDir
}) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()

  let currentApp: ElectronApplication = app
  const relaunch = async (): Promise<Page> => {
    currentApp = await launchElectronApp({
      userDataDir,
      stateDir,
      enginePort: await allocateFreePort(),
      extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT }
    })
    const page = await currentApp.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await waitEngineReady(page)
    return page
  }

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1280, 800)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await waitModelsLoaded(window)
    await waitConnectionSettled(window)

    // 1) 主页发送 → 临时空间 + 会话甲；重命名以便聚合断言
    await sendFromHome(window, '第一个临时会话')
    await renameActiveSession(window, '临时会话甲')

    // 2) 重启回主页；再次发送 → 会话乙
    await stopElectronApp(currentApp, stateDir)
    const second = await relaunch()
    await resizeWindow(currentApp, second, 1280, 800)
    try {
      await expect(second.getByTestId('home')).toBeVisible({ timeout: 20_000 })
      await waitModelsLoaded(second)
      await waitConnectionSettled(second)
      // 重启后「最近」仍聚合会话甲
      await expect(
        second.getByTestId('session-item').filter({ hasText: '临时会话甲' })
      ).toBeVisible({ timeout: 20_000 })
      // 切换器临时空间分组显示会话标题（不显示路径）
      await expect(second.getByTestId('scratch-workspace-group')).toBeVisible()
      await expect(
        second.getByTestId('scratch-workspace-item').filter({ hasText: '临时会话甲' })
      ).toBeVisible()

      await sendFromHome(second, '第二个临时会话')
      await renameActiveSession(second, '临时会话乙')

      // 3) 两个临时会话在侧栏「最近」聚合，按 updatedAt desc（乙在前）
      const titles = second.getByTestId('session-item')
      await expect(titles.filter({ hasText: '临时会话甲' })).toBeVisible({ timeout: 20_000 })
      await expect(titles.filter({ hasText: '临时会话乙' })).toBeVisible()
      await expect
        .poll(
          async () =>
            await titles.evaluateAll((nodes: Array<{ getAttribute(name: string): string | null }>) =>
              nodes.map((node) => node.getAttribute('data-session-title'))
            ),
          { timeout: 20_000, intervals: [250] }
        )
        .toEqual(['临时会话乙', '临时会话甲'])
      // 切换器列出两个临时空间（标题，无路径）
      await expect(second.getByTestId('scratch-workspace-item')).toHaveCount(2)
      await expect(
        second.getByTestId('scratch-workspace-item').filter({ hasText: '临时会话乙' })
      ).toBeVisible()

      // 截图：最近聚合 + 切换器标题（无 PII）
      await second.screenshot({
        path: path.join(screenshotsDir, 'scratch-recent-1280.png'),
        scale: 'css'
      })

      // 4) 选中临时空间甲 → 打开其会话
      await second
        .getByTestId('scratch-workspace-item')
        .filter({ hasText: '临时会话甲' })
        .click()
      await expect(second.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
      await expect(second.getByText('临时会话甲').first()).toBeVisible()

      // 5) 移除当前临时空间甲 → 回主页；乙仍在
      await second.getByLabel('移除临时空间 临时会话甲').click()
      await expect(second.getByTestId('home')).toBeVisible({ timeout: 20_000 })
      await expect(
        second.getByTestId('session-item').filter({ hasText: '临时会话甲' })
      ).toHaveCount(0, { timeout: 20_000 })
      await expect(
        second.getByTestId('session-item').filter({ hasText: '临时会话乙' })
      ).toBeVisible()

      // 6) 下次发送重建临时空间（新会话）
      await sendFromHome(second, '重建临时会话')
      await expect(second.getByTestId('session-item')).toHaveCount(2, { timeout: 20_000 })

      // 6b) 005 T045：scratch 会话内「新建会话」→ 创建全新临时空间（一会话一目录，不复用当前目录）
      const scratchBefore = await second.evaluate(async () => {
        const bridge = (globalThis as unknown as ScratchBridgeWindow).riccon
        const state = await bridge.workspaces.getState()
        return { count: state.scratchWorkspaces.length, active: state.activeWorkspacePath }
      })
      expect(scratchBefore.active).not.toBeNull()
      await second.getByRole('button', { name: '新建会话' }).click()
      await second.getByLabel('会话标题').fill('临时会话丙')
      await second.getByRole('button', { name: /确\s*定/ }).click()
      await expect(second.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })
      await expect(second.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
      const scratchAfter = await second.evaluate(async (previousActive) => {
        const bridge = (globalThis as unknown as ScratchBridgeWindow).riccon
        const state = await bridge.workspaces.getState()
        const oldPage =
          previousActive === null
            ? { items: [] }
            : await bridge.chat.listSessions({ directory: previousActive })
        const activePage =
          state.activeWorkspacePath === null
            ? { items: [] }
            : await bridge.chat.listSessions({ directory: state.activeWorkspacePath })
        return {
          count: state.scratchWorkspaces.length,
          active: state.activeWorkspacePath,
          oldCount: oldPage.items.length,
          activeCount: activePage.items.length
        }
      }, scratchBefore.active)
      // 索引 +1、活动目录切换为新 scratch、旧目录仍 1 会话、新目录 1 会话
      expect(scratchAfter.count).toBe(scratchBefore.count + 1)
      expect(scratchAfter.active).not.toBe(scratchBefore.active)
      expect(scratchAfter.oldCount).toBe(1)
      expect(scratchAfter.activeCount).toBe(1)
      await expect(
        second.getByTestId('session-item').filter({ hasText: '临时会话丙' })
      ).toBeVisible({ timeout: 20_000 })
      await expect(
        second.getByTestId('session-item').filter({ hasText: '临时会话乙' })
      ).toBeVisible()
      await expect(second.getByTestId('session-item')).toHaveCount(3, { timeout: 20_000 })

      // 7) 重启仍在（乙 + 重建设话 + 丙）
      await stopElectronApp(currentApp, stateDir)
      const third = await relaunch()
      try {
        await expect(third.getByTestId('home')).toBeVisible({ timeout: 20_000 })
        await expect(
          third.getByTestId('session-item').filter({ hasText: '临时会话乙' })
        ).toBeVisible({ timeout: 20_000 })
        await expect(
          third.getByTestId('session-item').filter({ hasText: '临时会话丙' })
        ).toBeVisible({ timeout: 20_000 })
        await expect(third.getByTestId('session-item')).toHaveCount(3)

        // 8) 真实目录会话不混入：添加真实工作空间 → 选择 → 侧栏仅真实目录会话
        const workspace: TempWorkspace = await createTempWorkspace({
          modelServer: { baseURL: mockServer?.baseURL ?? '' }
        })
        try {
          expect(
            await third.evaluate(
              async (targetPath) =>
                await (
                  globalThis as unknown as {
                    riccon: { workspaces: { add(input: { path: string }): Promise<unknown> } }
                  }
                ).riccon.workspaces.add({ path: targetPath }),
              workspace.path
            )
          ).not.toHaveProperty('code')
          await third.reload({ waitUntil: 'domcontentloaded' })
          await waitEngineReady(third)
          await selectWorkspace(third, path.basename(workspace.path))

          // 真实目录无会话 → 最近为空；临时会话不混入
          await expect(
            third.getByTestId('session-item').filter({ hasText: '临时会话乙' })
          ).toHaveCount(0)
          await expect(
            third.getByTestId('session-item').filter({ hasText: '临时会话丙' })
          ).toHaveCount(0)
          await third.getByRole('button', { name: '新建会话' }).click()
          await third.getByLabel('会话标题').fill('真实目录会话')
          await third.getByRole('button', { name: /确\s*定/ }).click()
          await expect(third.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
          await expect(
            third.getByTestId('session-item').filter({ hasText: '真实目录会话' })
          ).toBeVisible()
          await expect(
            third.getByTestId('session-item').filter({ hasText: '临时会话乙' })
          ).toHaveCount(0)
          // 切换器仍保留临时空间分组（真实 + 临时并存）
          await expect(third.getByTestId('scratch-workspace-group')).toBeVisible()
          // 005 T049：真实工作空间激活时，临时空间条目仍显示引擎会话标题（不退化时间戳/不泄露路径）
          const scratchItems = third.getByTestId('scratch-workspace-item')
          await expect(
            scratchItems.filter({ hasText: '临时会话乙' })
          ).toBeVisible({ timeout: 20_000 })
          await expect(scratchItems.filter({ hasText: '临时会话丙' })).toBeVisible()
          const scratchLabels = await scratchItems.evaluateAll((nodes) =>
            nodes.map(
              (node) =>
                (node as unknown as { textContent: string | null }).textContent ?? ''
            )
          )
          expect(scratchLabels.join('|')).not.toContain(userDataDir)
        } finally {
          await workspace.cleanup()
        }
      } finally {
        await stopElectronApp(currentApp, stateDir)
      }
    } finally {
      // 兜底：停止当前实例（可能已停止）
      await stopElectronApp(currentApp, stateDir)
    }
  } finally {
    mock?.reset()
  }
})

test('US5：设置模态双入口/六项导航/Provider 行式/小窗滚动 + settings-1280', async ({
  app,
  window
}) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()

  const openByGear = async (page: Page): Promise<void> => {
    const gear = page.getByRole('button', { name: '设置', exact: true })
    if (!(await gear.isVisible().catch(() => false))) {
      const expand = page.getByRole('button', { name: '展开侧栏' })
      if (await expand.isVisible().catch(() => false)) {
        await expand.click()
      }
    }
    await page.getByRole('button', { name: '设置', exact: true }).click()
  }

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1280, 800)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })

    // 入口 1：侧栏底部齿轮
    await openByGear(window)
    const modal = window.getByTestId('settings-modal')
    await expect(modal).toBeVisible()
    // 005 T036：仅一个 dialog role，且可访问名为「设置」
    await expect(window.getByRole('dialog', { name: '设置' })).toHaveCount(1)

    // 005 T044：打开后焦点进入对话框（导航内）→ 不点击内容直接 Esc 也能关闭
    await expect
      .poll(
        async () =>
          await window.evaluate(() => {
            const view = globalThis as unknown as {
              document: { activeElement: { closest(selector: string): unknown } | null }
            }
            const element = view.document.activeElement
            return element !== null && element.closest('[data-testid="settings-nav"]') !== null
          }),
        { timeout: 5_000, intervals: [100] }
      )
      .toBe(true)
    await window.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 10_000 })
    // 关闭后焦点回到齿轮触发按钮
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
      .toBe('设置')

    // 重开（后续六项导航/Provider 行式/截图断言）
    await openByGear(window)
    await expect(modal).toBeVisible()

    const nav = window.getByTestId('settings-nav')
    const navButtons = nav.getByRole('button')
    await expect(navButtons).toHaveCount(6)
    const labels = await navButtons.evaluateAll((nodes: Array<{ textContent: string | null }>) =>
      nodes.map((node) => (node.textContent ?? '').trim())
    )
    expect(labels).toEqual(['引擎', '更新', '模型', '隐私', '权限规则', '关于'])

    // 六项逐一切换（当前项 aria-current=page）
    for (const label of ['引擎', '更新', '隐私', '权限规则', '关于', '模型']) {
      await nav.getByRole('button', { name: label }).click()
      await expect(nav.getByRole('button', { name: label })).toHaveAttribute(
        'aria-current',
        'page'
      )
    }

    // 模型页：Provider 行式——「连接方式」在 method 行仅出现一次；操作在头部
    await expect(window.getByTestId('models-section')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
    const audit = await window.evaluate(() => {
      const rows = Array.from(
        (globalThis as unknown as { document: { querySelectorAll(selector: string): ArrayLike<unknown> } })
          .document.querySelectorAll('[data-testid="provider-row"]')
      ) as Array<{
        querySelector(selector: string): unknown
        querySelectorAll(selector: string): ArrayLike<unknown>
      }>
      return rows.map((row) => {
        const methodRow = row.querySelector('[data-testid="provider-methods"]') as {
          textContent: string | null
        } | null
        const inRow = row.querySelectorAll(
          '[data-testid="provider-methods"] [data-testid="provider-method"]'
        ).length
        const total = row.querySelectorAll('[data-testid="provider-method"]').length
        const connectionLabels = (methodRow?.textContent ?? '').split('连接方式').length - 1
        const actions = row.querySelectorAll('[data-testid="provider-actions"] [data-testid="provider-method"]').length
        return { inRow, total, connectionLabels, actions }
      })
    })
    for (const row of audit) {
      expect(row.total).toBe(row.inRow)
      expect(row.actions).toBe(0)
      expect(row.connectionLabels).toBe(1)
    }

    await window.screenshot({
      path: path.join(screenshotsDir, 'settings-1280.png'),
      scale: 'css'
    })

    // Esc 关闭并释放（模态不可见）
    await window.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 10_000 })

    // 入口 2：应用菜单「设置」→ 同一模态（默认引擎页，无快捷键）
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows()[0]
      const menu = Menu.getApplicationMenu()
      const walk = (items: Array<{ label?: string; submenu?: { items: unknown[] }; click?: unknown }>): boolean => {
        for (const item of items) {
          const submenu = item.submenu as { items: Array<never> } | null | undefined
          if (submenu !== null && submenu !== undefined && walk(submenu.items)) {
            return true
          }
          if (typeof item.label === 'string' && item.label.includes('打开设置')) {
            const click = item.click as
              | ((menuItem: unknown, window: unknown, event: unknown) => void)
              | undefined
            if (typeof click === 'function') {
              click(item, target, {})
              return true
            }
          }
        }
        return false
      }
      walk((menu?.items ?? []) as never)
    })
    await expect(modal).toBeVisible({ timeout: 10_000 })
    await expect(nav.getByRole('button', { name: '引擎' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    // 005 T044：菜单入口同样在打开后把焦点移入对话框 → 直接 Esc 关闭
    await expect
      .poll(
        async () =>
          await window.evaluate(() => {
            const view = globalThis as unknown as {
              document: { activeElement: { closest(selector: string): unknown } | null }
            }
            const element = view.document.activeElement
            return element !== null && element.closest('[data-testid="settings-nav"]') !== null
          }),
        { timeout: 5_000, intervals: [100] }
      )
      .toBe(true)
    await window.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 10_000 })

    // 小窗：1024×768 / 960×640 内部滚动、无横向溢出、max-height 生效
    for (const [width, height] of [
      [1024, 768],
      [960, 640]
    ] as const) {
      await resizeWindow(app, window, width, height)
      await openByGear(window)
      await expect(modal).toBeVisible()
      await nav.getByRole('button', { name: '引擎' }).click()
      const layout = await window.evaluate(() => {
        const scope = globalThis as unknown as {
          document: { querySelector(selector: string): unknown }
          getComputedStyle(element: unknown): { overflowY: string }
          innerHeight: number
        }
        const modalEl = scope.document.querySelector('[data-testid="settings-modal"]') as {
          getBoundingClientRect(): { height: number }
        } | null
        const content = scope.document.querySelector(
          '[data-testid="settings-modal"] .ric-settings__content'
        ) as { scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number } | null
        return {
          modalHeight: modalEl?.getBoundingClientRect().height ?? 0,
          maxAllowed: scope.innerHeight - 96 + 1,
          overflowY: content === null ? '' : scope.getComputedStyle(content).overflowY,
          scrollWidth: content?.scrollWidth ?? 0,
          clientWidth: content?.clientWidth ?? 0,
          scrollable: content === null ? false : content.scrollHeight >= content.clientHeight
        }
      })
      expect(layout.modalHeight).toBeLessThanOrEqual(layout.maxAllowed)
      expect(layout.overflowY).toBe('auto')
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth)
      expect(layout.scrollable).toBe(true)
      await window.keyboard.press('Escape')
      await expect(modal).toBeHidden({ timeout: 10_000 })
    }
  } finally {
    mock?.reset()
  }
})

test('T048：全量可见文本 AA 扫描（主页/会话/上下文/设置/文件）', async ({ app, window }) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()
  const workspace: TempWorkspace = await createTempWorkspace({
    modelServer: { baseURL: mockServer?.baseURL ?? '' },
    permissions: [{ action: 'shell', resource: '*', effect: 'allow' }]
  })
  await workspace.writeFile('README.md', '# AA\ncontrast line\n')
  const workspaceName = path.basename(workspace.path)

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1280, 800)
    await waitConnectionSettled(window)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await waitModelsLoaded(window)

    // 1) 主页（无工作空间：含「尚无工作空间」空态 + 主页 Composer）
    await assertNoTextContrastViolations(window, 'home')

    // 2) 真实目录 + 会话：消息 meta/用量、上下文计数/空闲 chip、工具卡省略号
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

    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill('AA 扫描')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
    await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })

    mockServer?.enqueue({
      kind: 'tool-call',
      tool: 'shell',
      input: { command: 'echo aa-sweep' }
    })
    mockServer?.enqueue({ kind: 'text', text: 'AA 扫描完成' })
    const input = window.getByLabel('消息输入')
    await input.fill('触发 AA 工具卡')
    await input.press('Enter')
    await expect(
      window
        .locator('[data-testid="message-item"][data-role="assistant"]')
        .filter({ hasText: 'AA 扫描完成' })
    ).toBeVisible({ timeout: 30_000 })
    await expect(window.getByText('已处理 · 1 个工具活动')).toBeVisible({ timeout: 30_000 })
    await window.locator('.ric-tool-activity__summary').click()
    await expect(window.locator('.ric-tool__ellipsis').first()).toBeVisible()
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'true')
    await assertNoTextContrastViolations(window, 'chat+context')

    // 3) 设置模态（引擎状态 Tag / AntD secondary 说明文本）
    await window.getByRole('button', { name: '设置', exact: true }).click()
    const modal = window.getByTestId('settings-modal')
    await expect(modal).toBeVisible()
    // Modal 入场动画（.ant-modal opacity 0 → 1）结束：连续 3 次 100ms 采样为 1 再扫描
    let stableModalOpacity = 0
    await expect
      .poll(
        async () => {
          const opacity = await window.evaluate(() => {
            const view = globalThis as unknown as {
              document: { querySelector(selector: string): unknown }
              getComputedStyle(element: unknown): { opacity: string }
            }
            const dialog = view.document.querySelector('.ant-modal')
            return dialog === null
              ? 0
              : Number.parseFloat(view.getComputedStyle(dialog).opacity || '0')
          })
          stableModalOpacity = opacity >= 0.999 ? stableModalOpacity + 1 : 0
          return stableModalOpacity
        },
        { timeout: 10_000, intervals: [100] }
      )
      .toBeGreaterThanOrEqual(3)
    await expect(
      window.getByTestId('settings-nav').getByRole('button', { name: '引擎' })
    ).toBeVisible()
    await assertNoTextContrastViolations(window, 'settings-engine')

    // 3b) 模型页：Provider 状态 Tag（gold 需认证/blue 免认证/默认）与行内文本
    await window
      .getByTestId('settings-nav')
      .getByRole('button', { name: '模型' })
      .click()
    await expect(window.getByTestId('models-section')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
    // 状态 Tag 保留「图标 + 文案」语义（不仅颜色）
    const needsAuthTag = window
      .locator('[data-testid="provider-status"][data-status="needs-auth"]')
      .first()
    await expect(needsAuthTag).toBeVisible({ timeout: 20_000 })
    await expect(needsAuthTag).toContainText('需认证')
    await expect(needsAuthTag.locator('.anticon')).toHaveCount(1)
    // 全部 Provider 行内可读文本（含所有 .ant-tag；只读行含 aria-disabled 也纳入）
    const providerViolations = await collectTextContrastViolations(window, {
      rootSelector: '[data-testid="provider-list"]',
      includeDisabledControls: true
    })
    expect(
      providerViolations,
      `provider rows（含全部 .ant-tag）AA 违规：\n${formatContrastViolations(providerViolations)}`
    ).toEqual([])
    const providerTags = await window.evaluate(() => {
      interface ElementLike {
        className: string
        textContent: string | null
      }
      const view = globalThis as unknown as {
        document: { querySelectorAll(selector: string): ArrayLike<ElementLike> }
      }
      return Array.from(
        view.document.querySelectorAll('[data-testid="provider-row"] .ant-tag')
      ).map((tag) => ({ className: tag.className, text: tag.textContent ?? '' }))
    })
    expect(providerTags.length).toBeGreaterThan(0)
    expect(providerTags.some((tag) => tag.className.includes('ant-tag-gold'))).toBe(true)
    await assertNoTextContrastViolations(window, 'settings-models')

    await window.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 10_000 })

    // 4) 文件面板（树）与预览（头部 meta/状态栏/行号）
    await window.getByRole('button', { name: '打开工作区文件' }).click()
    const tree = window.locator('.ric-file-tree').first()
    await expect(tree).toBeVisible({ timeout: 15_000 })
    await assertNoTextContrastViolations(window, 'files-panel')
    await tree.locator('[data-path="README.md"]').click()
    await expect(window.getByTestId('preview-column')).toBeVisible()
    await expect(window.getByTestId('preview-statusbar')).toBeVisible()
    await assertNoTextContrastViolations(window, 'files-preview')
  } finally {
    mock?.reset()
    await workspace.cleanup()
  }
})

test('T037：1024/960 三栏与折叠态/省略/无横向溢出', async ({ app, window }) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()
  const workspace: TempWorkspace = await createTempWorkspace({
    modelServer: { baseURL: mockServer?.baseURL ?? '' }
  })
  await workspace.writeFile('README.md', '# Layout\nresponsive\n')
  const workspaceName = path.basename(workspace.path)

  try {
    await waitEngineReady(window)
    await resizeWindow(app, window, 1024, 768)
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

    const longTitle =
      '这是一个非常非常长的会话标题用于验证省略号不会撑破侧栏布局并且保持单行显示'
    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill(longTitle)
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })

    // 1024：侧栏 full；长标题/面包屑省略（不撑破布局）
    const layout = window.locator('.ric-workspace')
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'full')
    const ellipsis = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): unknown }
        getComputedStyle(element: unknown): {
          overflow: string
          textOverflow: string
          whiteSpace: string
        }
      }
      const title = view.document.querySelector('.ric-session__title')
      const sessionTitle = view.document.querySelector('.ric-topbar__breadcrumb-session')
      const style = title === null ? null : view.getComputedStyle(title)
      const crumbStyle = sessionTitle === null ? null : view.getComputedStyle(sessionTitle)
      return {
        titleOverflow: style?.textOverflow ?? '',
        titleHidden: style?.overflow ?? '',
        crumbOverflow: crumbStyle?.textOverflow ?? '',
        crumbHidden: crumbStyle?.overflow ?? ''
      }
    })
    expect(ellipsis.titleOverflow).toBe('ellipsis')
    expect(ellipsis.titleHidden).toBe('hidden')
    expect(ellipsis.crumbOverflow).toBe('ellipsis')
    expect(ellipsis.crumbHidden).toBe('hidden')

    // 打开文件面板并截图 1024 三栏
    await window.getByRole('button', { name: '打开工作区文件' }).click()
    const tree = window.locator('.ric-file-tree').first()
    await expect(tree).toBeVisible({ timeout: 15_000 })

    // 005 T050：1024 文件面板打开（聊天 440）→ Composer 工具栏无叠压/无横向溢出
    const composerToolbar = await window.evaluate(() => {
      interface Box {
        left: number
        right: number
        top: number
        bottom: number
      }
      interface ElementLike {
        getBoundingClientRect(): Box
        getClientRects(): ArrayLike<unknown>
        scrollWidth: number
        clientWidth: number
      }
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): ElementLike | null }
        getComputedStyle(element: unknown): { display: string; visibility: string }
      }
      const query = (selector: string): ElementLike | null =>
        view.document.querySelector(selector)
      const visible = (element: ElementLike | null): boolean => {
        if (element === null || element.getClientRects().length === 0) {
          return false
        }
        const style = view.getComputedStyle(element)
        return style.display !== 'none' && style.visibility !== 'hidden'
      }
      const box = (element: ElementLike | null): Box | null => {
        if (element === null || !visible(element)) {
          return null
        }
        return element.getBoundingClientRect()
      }
      const intersects = (a: Box | null, b: Box | null): boolean => {
        if (a === null || b === null) {
          return false
        }
        return (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )
      }
      const selectors = query('.ric-composer__selectors')
      const hint = query('.ric-composer__hint')
      const actions = query('.ric-composer__actions')
      const selectorsBox = box(selectors)
      const hintBox = box(hint)
      const actionsBox = box(actions)
      const overlaps: string[] = []
      if (intersects(selectorsBox, hintBox)) {
        overlaps.push('selectors-hint')
      }
      if (intersects(selectorsBox, actionsBox)) {
        overlaps.push('selectors-actions')
      }
      if (intersects(hintBox, actionsBox)) {
        overlaps.push('hint-actions')
      }
      return {
        selectorsScrollWidth: selectors?.scrollWidth ?? 0,
        selectorsClientWidth: selectors?.clientWidth ?? 0,
        overlaps,
        hintVisible: hintBox !== null
      }
    })
    expect(composerToolbar.overlaps, 'composer toolbar overlap').toEqual([])
    expect(composerToolbar.selectorsScrollWidth).toBeLessThanOrEqual(
      composerToolbar.selectorsClientWidth + 1
    )

    const overflow1024 = await window.evaluate(() => {
      const view = globalThis as unknown as {
        innerWidth: number
        document: { documentElement: { scrollWidth: number } }
      }
      return { scrollWidth: view.document.documentElement.scrollWidth, innerWidth: view.innerWidth }
    })
    expect(overflow1024.scrollWidth).toBeLessThanOrEqual(overflow1024.innerWidth + 1)
    await window.mouse.move(2, 2)
    await window.screenshot({
      path: path.join(screenshotsDir, 'files-1024.png'),
      scale: 'css'
    })

    // 预览态：状态栏省略、预览宽 384；关闭预览
    await tree.locator('[data-path="README.md"]').click()
    await expect(window.getByTestId('preview-column')).toBeVisible()
    const statusStyle = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): unknown }
        getComputedStyle(element: unknown): { overflow: string; textOverflow: string }
      }
      const status = view.document.querySelector('[data-testid="preview-statusbar"]')
      const style = status === null ? null : view.getComputedStyle(status)
      return { overflow: style?.overflow ?? '', textOverflow: style?.textOverflow ?? '' }
    })
    expect(statusStyle.overflow).toBe('hidden')
    expect(statusStyle.textOverflow).toBe('ellipsis')
    await expect(layout).toHaveAttribute('data-preview-width', '384')
    await window.getByLabel('关闭预览').click()

    // 960：侧栏隐藏（顶栏展开入口可见）+ 文件面板 320；无横向溢出
    await resizeWindow(app, window, 960, 640)
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'hidden')
    await expect(window.getByRole('button', { name: '展开侧栏' })).toBeVisible()
    await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
    const overflow960 = await window.evaluate(() => {
      const view = globalThis as unknown as {
        innerWidth: number
        document: { documentElement: { scrollWidth: number } }
      }
      return { scrollWidth: view.document.documentElement.scrollWidth, innerWidth: view.innerWidth }
    })
    expect(overflow960.scrollWidth).toBeLessThanOrEqual(overflow960.innerWidth + 1)
    await window.mouse.move(2, 2)
    await window.screenshot({
      path: path.join(screenshotsDir, 'files-960.png'),
      scale: 'css'
    })

    // 005 T046：画布态 960 展开侧栏（非预览态不受限）→ 无横向溢出
    await window.getByRole('button', { name: '展开侧栏' }).click()
    await expect(layout).toHaveAttribute('data-layout-sidebar', 'full')
    const overflowExpanded960 = await window.evaluate(() => {
      const view = globalThis as unknown as {
        innerWidth: number
        document: { documentElement: { scrollWidth: number } }
      }
      return {
        scrollWidth: view.document.documentElement.scrollWidth,
        innerWidth: view.innerWidth
      }
    })
    expect(overflowExpanded960.scrollWidth).toBeLessThanOrEqual(
      overflowExpanded960.innerWidth + 1
    )
  } finally {
    mock?.reset()
    await workspace.cleanup()
  }
})

test('T038：性能证据（布局重算 ≤16ms / scratch 聚合 ≤2s）', async ({ window }) => {
  const widths = [1000, 1248, 1464, 1560, 1784, 1920]
  const iterations = 1000
  for (let index = 0; index < 100; index += 1) {
    computeWorkbenchLayout(widths[index % widths.length] ?? 1280, {
      previewActive: index % 2 === 0,
      isHome: index % 3 === 0
    })
  }
  const startedAt = process.hrtime.bigint()
  for (let index = 0; index < iterations; index += 1) {
    computeWorkbenchLayout(widths[index % widths.length] ?? 1280, {
      previewActive: index % 2 === 0,
      isHome: index % 3 === 0
    })
  }
  const layoutTotalMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
  const layoutAvgMs = layoutTotalMs / iterations
  expect(layoutTotalMs).toBeGreaterThan(0)
  expect(layoutAvgMs).toBeLessThanOrEqual(16)

  const scratch = await window.evaluate(async () => {
    const bridge = (
      globalThis as unknown as {
        riccon: {
          workspaces: {
            createScratch(): Promise<unknown>
            getState(): Promise<{ scratchWorkspaces: Array<{ path: string }> }>
          }
          chat: {
            listSessions(input: { directory: string }): Promise<unknown>
          }
        }
      }
    ).riccon
    for (let index = 0; index < 20; index += 1) {
      await bridge.workspaces.createScratch()
    }
    const state = await bridge.workspaces.getState()
    const entries = state.scratchWorkspaces.slice(0, 20)
    const started = performance.now()
    await Promise.all(entries.map((entry) => bridge.chat.listSessions({ directory: entry.path })))
    const parallelMs = performance.now() - started
    return { entries: entries.length, parallelMs: Math.round(parallelMs * 100) / 100 }
  })
  expect(scratch.entries).toBe(20)
  expect(scratch.parallelMs).toBeLessThanOrEqual(2000)

  const performanceJson = {
    feature: '005-neutral-minimal-ui',
    generatedAt: new Date().toISOString(),
    environment: `electron=${process.versions.electron ?? 'n/a'} node=${process.version} platform=${process.platform}`,
    layout: {
      operation: 'computeWorkbenchLayout',
      iterations,
      widths,
      totalMs: Math.round(layoutTotalMs * 10000) / 10000,
      avgMs: Math.round(layoutAvgMs * 10000) / 10000,
      targetMs: 16,
      pass: layoutAvgMs <= 16
    },
    scratchAggregation: {
      operation: '20x chat.listSessions (Promise.all, local bundled engine)',
      entries: scratch.entries,
      parallelMs: scratch.parallelMs,
      targetMs: 2000,
      pass: scratch.parallelMs <= 2000
    }
  }
  await writeFile(
    path.resolve(
      __dirname,
      '../../../.sdd/features/005-neutral-minimal-ui/acceptance/performance.json'
    ),
    `${JSON.stringify(performanceJson, null, 2)}\n`,
    'utf8'
  )
})

test('T039：chat 上下文展开版截图（非用户目录）', async ({ app, window }) => {
  const mockServer = mock
  expect(mockServer).not.toBeNull()
  const acceptanceRoot = path.join('D:\\', 'riccon-acceptance-tmp', `run-${Date.now()}`)
  await mkdir(acceptanceRoot, { recursive: true })
  const workspaceName = path.basename(acceptanceRoot)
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
        acceptanceRoot
      )
    ).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)
    await waitConnectionSettled(window)
    await waitModelsLoaded(window)

    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill('上下文截图')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })

    const input = window.getByLabel('消息输入')
    await input.fill('上下文展开截图')
    await input.press('Enter')
    await expect(
      window.locator('[data-testid="message-item"][data-role="assistant"]').first()
    ).toBeVisible({ timeout: 20_000 })

    // 1280 对话态上下文默认展开（会话画布 + 右栏 320）
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'true')
    await expect(window.getByTestId('context-panel')).toBeVisible()
    await window.screenshot({
      path: path.join(screenshotsDir, 'chat-context-1280.png'),
      scale: 'css'
    })
  } finally {
    mock?.reset()
    await rm(acceptanceRoot, { recursive: true, force: true })
  }
})

/** 005 B14/T064：PNG IHDR 宽高读取（证据尺寸校验）。 */
function pngSize(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error('not a PNG buffer')
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

/**
 * 005 B14：UX backlog 迭代断言与证据（T062/T063/T064；LOCAL-UI-001..006）。
 * - M1 建议卡 computed style（icon 30×30 / column-gap 11 / padding 14×15，误差 ≤1px）
 * - L1 顶栏胶囊在面包屑后、右侧操作区不含胶囊
 * - L2 提示位于输入卡下方（卡外、wrap 内居中）、模型 chip 固定「Riccon Agent · 默认」
 * - L3 设置导航六项线性图标（aria-hidden）+ nav 底部版本 footer + 模型页/列表标题
 * - L5 覆盖层与常驻列标题「工作区文件」
 * - L4/L6 防回归：会话行无新增时间/状态文案；1024 非预览聊天 440 与 T050 无叠压
 * - T064：迭代截图 7 张 → acceptance/iteration/（PNG 宽高校验 + PII 检查 + manifest）
 */
test('US6：迭代视觉断言与证据截图（T062/T063/T064）', async ({ app, window }) => {
  test.setTimeout(300_000)
  const mockServer = mock
  expect(mockServer).not.toBeNull()
  const acceptanceRoot = path.join('D:\\', 'riccon-acceptance-tmp', `iteration-${Date.now()}`)
  const workspaceName = path.basename(acceptanceRoot)
  const screenshots: Array<{ file: string; scenario: string }> = []
  const shot = async (file: string, scenario: string): Promise<void> => {
    // 躲开悬停态并等待过渡结束，保证截图稳定
    await window.mouse.move(2, 2)
    await window.waitForTimeout(150)
    await window.screenshot({ path: path.join(iterationDir, file), scale: 'css' })
    screenshots.push({ file, scenario })
  }

  try {
    await mkdir(acceptanceRoot, { recursive: true })
    const baseURL = (mockServer?.baseURL ?? '').replace(/\/+$/, '')
    await writeFile(
      path.join(acceptanceRoot, 'opencode.json'),
      `${JSON.stringify(
        {
          $schema: 'https://opencode.ai/config.json',
          model: 'riccon-mock/echo',
          permissions: [
            { action: 'read', resource: '*', effect: 'allow' },
            { action: 'edit', resource: '*', effect: 'allow' }
          ],
          providers: {
            'riccon-mock': {
              name: 'Riccon Mock',
              package: '@opencode/ai/providers/openai-compatible',
              settings: { baseURL: baseURL.endsWith('/v1') ? baseURL : `${baseURL}/v1` },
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
    await writeFile(path.join(acceptanceRoot, 'README.md'), '# iteration\npreview line\n', 'utf8')
    await mkdir(path.join(acceptanceRoot, 'src'), { recursive: true })
    await writeFile(path.join(acceptanceRoot, 'src/app.ts'), 'export const app = 1\n', 'utf8')

    await mkdir(iterationDir, { recursive: true })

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
        acceptanceRoot
      )
    ).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)
    await waitConnectionSettled(window)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await waitModelsLoaded(window)

    // ---- M1（LOCAL-UI-001）：建议卡两列 grid + icon 30×30（误差 ≤1px） ----
    const suggestion = await window.evaluate(() => {
      interface ElementLike {
        getBoundingClientRect(): { width: number; height: number; left: number; top: number }
        querySelector(selector: string): ElementLike | null
      }
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): ElementLike | null }
        getComputedStyle(element: unknown): {
          display: string
          columnGap: string
          paddingTop: string
          paddingLeft: string
          gridRowStart: string
          gridRowEnd: string
        }
      }
      const card = view.document.querySelector('[data-testid="suggestion-card"]')
      if (card === null) {
        return null
      }
      const icon = card.querySelector('.ric-home__suggestion-icon')
      const title = card.querySelector('.ric-home__suggestion-title')
      const description = card.querySelector('.ric-home__suggestion-description')
      if (icon === null || title === null || description === null) {
        return null
      }
      const cardStyle = view.getComputedStyle(card)
      const iconStyle = view.getComputedStyle(icon)
      return {
        display: cardStyle.display,
        columnGap: Number.parseFloat(cardStyle.columnGap),
        paddingTop: Number.parseFloat(cardStyle.paddingTop),
        paddingLeft: Number.parseFloat(cardStyle.paddingLeft),
        iconWidth: icon.getBoundingClientRect().width,
        iconHeight: icon.getBoundingClientRect().height,
        gridRowStart: iconStyle.gridRowStart,
        gridRowEnd: iconStyle.gridRowEnd,
        iconLeft: icon.getBoundingClientRect().left,
        titleLeft: title.getBoundingClientRect().left,
        descriptionLeft: description.getBoundingClientRect().left,
        iconTop: icon.getBoundingClientRect().top,
        titleTop: title.getBoundingClientRect().top
      }
    })
    expect(suggestion).not.toBeNull()
    expect(suggestion?.display).toBe('grid')
    expect(Math.abs((suggestion?.columnGap ?? 0) - 11)).toBeLessThanOrEqual(1)
    expect(Math.abs((suggestion?.paddingTop ?? 0) - 14)).toBeLessThanOrEqual(1)
    expect(Math.abs((suggestion?.paddingLeft ?? 0) - 15)).toBeLessThanOrEqual(1)
    expect(Math.abs((suggestion?.iconWidth ?? 0) - 30)).toBeLessThanOrEqual(1)
    expect(Math.abs((suggestion?.iconHeight ?? 0) - 30)).toBeLessThanOrEqual(1)
    expect(suggestion?.gridRowStart).toBe('1')
    expect(suggestion?.gridRowEnd).toBe('span 2')
    expect(suggestion?.iconLeft ?? 0).toBeLessThan(suggestion?.titleLeft ?? 0)
    expect(
      Math.abs((suggestion?.titleLeft ?? 0) - (suggestion?.descriptionLeft ?? 0))
    ).toBeLessThanOrEqual(1)
    expect(suggestion?.iconTop ?? 0).toBeLessThanOrEqual((suggestion?.titleTop ?? 0) + 1)

    // ---- L2（LOCAL-UI-003）：chip 固定文案；提示在卡外下方且相对卡片居中（T065） ----
    await expect(window.getByTestId('home-model-chip')).toHaveText('Riccon Agent · 默认')
    const homeHint = await window.evaluate(() => {
      interface ElementLike {
        contains(node: unknown): boolean
        getBoundingClientRect(): {
          top: number
          bottom: number
          left: number
          right: number
          width: number
        }
      }
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): ElementLike | null }
      }
      const card = view.document.querySelector('.ric-composer')
      const hint = view.document.querySelector('.ric-composer__hint')
      const wrap = view.document.querySelector('.ric-composer-wrap')
      if (card === null || hint === null || wrap === null) {
        return null
      }
      const cardBox = card.getBoundingClientRect()
      const hintBox = hint.getBoundingClientRect()
      const wrapBox = wrap.getBoundingClientRect()
      return {
        insideCard: card.contains(hint),
        gap: hintBox.top - cardBox.bottom,
        hintCenter: (hintBox.left + hintBox.right) / 2,
        cardCenter: (cardBox.left + cardBox.right) / 2,
        cardWidth: cardBox.width,
        wrapWidth: wrapBox.width
      }
    })
    expect(homeHint).not.toBeNull()
    expect(homeHint?.insideCard).toBe(false)
    expect(homeHint?.gap ?? 0).toBeGreaterThanOrEqual(6)
    // T065：提示相对「卡片」居中（不是相对 wrap）；卡片外宽不得超过 wrap（否则越出 720 内容列）
    expect(
      Math.abs((homeHint?.hintCenter ?? 0) - (homeHint?.cardCenter ?? 0)),
      'hint↔card center delta'
    ).toBeLessThanOrEqual(2)
    expect(homeHint?.cardWidth ?? 0).toBeLessThanOrEqual((homeHint?.wrapWidth ?? 0) + 1)

    // 建议卡点击行为不回归（填入标题不发送）
    await window.getByTestId('suggestion-card').filter({ hasText: '解释这个代码库' }).click()
    await expect(window.getByLabel('消息输入')).toHaveValue('解释这个代码库')
    await window.getByLabel('消息输入').fill('')

    await window.mouse.move(2, 2)
    await shot('home-1280.png', '主页（M1 建议卡 / L2 提示与 chip，1280×800）')

    // ---- 会话：L1 胶囊顺序 + L2 会话内提示 ----
    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill('迭代验收')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
    await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })
    // 模型目录就绪后再发送（chip 文案固定后 waitModelsLoaded 不再能反映加载完成）
    await expect(window.getByTestId('model-select')).not.toContainText('模型：—', {
      timeout: 20_000
    })

    mockServer?.enqueue({ kind: 'text', text: '迭代证据回复' })
    const chatInput = window.getByLabel('消息输入')
    await chatInput.fill('迭代证据消息')
    await chatInput.press('Enter')
    await expect(
      window
        .locator('[data-testid="message-item"][data-role="assistant"]')
        .filter({ hasText: '迭代证据回复' })
    ).toBeVisible({ timeout: 30_000 })
    await expect(window.locator('.ric-composer__hint')).toBeVisible()

    const topbar = await window.evaluate(() => {
      interface ElementLike {
        contains(node: unknown): boolean
        getBoundingClientRect(): { left: number; right: number }
        querySelectorAll(selector: string): ArrayLike<unknown>
      }
      const view = globalThis as unknown as {
        document: {
          querySelector(selector: string): ElementLike | null
          querySelectorAll(selector: string): ArrayLike<unknown>
        }
      }
      const bar = view.document.querySelector('[data-testid="workbench-topbar"]')
      const left = view.document.querySelector('.ric-topbar__left')
      const actions = view.document.querySelector('.ric-topbar__actions')
      const pill = view.document.querySelector('[data-testid="session-status-pill"]')
      const crumbs = view.document.querySelector('.ric-topbar__breadcrumb')
      if (bar === null || left === null || actions === null || pill === null || crumbs === null) {
        return null
      }
      return {
        pillInLeft: left.contains(pill),
        pillInActions: actions.contains(pill),
        crumbRight: crumbs.getBoundingClientRect().right,
        pillLeft: pill.getBoundingClientRect().left,
        pillRight: pill.getBoundingClientRect().right,
        actionsLeft: actions.getBoundingClientRect().left,
        actionButtons: actions.querySelectorAll('button').length
      }
    })
    expect(topbar).not.toBeNull()
    expect(topbar?.pillInLeft).toBe(true)
    expect(topbar?.pillInActions).toBe(false)
    expect(topbar?.pillLeft ?? 0).toBeGreaterThanOrEqual((topbar?.crumbRight ?? 0) - 1)
    expect(topbar?.actionsLeft ?? 0).toBeGreaterThanOrEqual((topbar?.pillRight ?? 0) - 1)
    expect(topbar?.actionButtons ?? 0).toBeGreaterThanOrEqual(1)

    const chatHint = await window.evaluate(() => {
      interface ElementLike {
        contains(node: unknown): boolean
        getBoundingClientRect(): {
          top: number
          bottom: number
          left: number
          right: number
          width: number
        }
      }
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): ElementLike | null }
      }
      const card = view.document.querySelector('.ric-composer')
      const hint = view.document.querySelector('.ric-composer__hint')
      const wrap = view.document.querySelector('.ric-composer-wrap')
      if (card === null || hint === null || wrap === null) {
        return null
      }
      const cardBox = card.getBoundingClientRect()
      const hintBox = hint.getBoundingClientRect()
      return {
        insideCard: card.contains(hint),
        gap: hintBox.top - cardBox.bottom,
        hintCenter: (hintBox.left + hintBox.right) / 2,
        cardCenter: (cardBox.left + cardBox.right) / 2,
        cardWidth: cardBox.width,
        wrapWidth: wrap.getBoundingClientRect().width
      }
    })
    expect(chatHint?.insideCard).toBe(false)
    expect(chatHint?.gap ?? 0).toBeGreaterThanOrEqual(6)
    // T065：聊天态同样卡外宽 = wrap、hint 相对卡片居中（防止越入上下文列）
    expect(
      Math.abs((chatHint?.hintCenter ?? 0) - (chatHint?.cardCenter ?? 0)),
      'chat hint↔card center delta'
    ).toBeLessThanOrEqual(2)
    expect(chatHint?.cardWidth ?? 0).toBeLessThanOrEqual((chatHint?.wrapWidth ?? 0) + 1)

    await shot('chat-1280.png', '会话（L1 胶囊顺序 / L2 卡外提示，1280×800）')

    // ---- L3（LOCAL-UI-004）：设置导航图标 / 版本 footer / 模型页标题 ----
    await window.getByRole('button', { name: '设置', exact: true }).click()
    const modal = window.getByTestId('settings-modal')
    await expect(modal).toBeVisible()
    await expect(window.getByTestId('settings-version')).toBeVisible({ timeout: 10_000 })
    const navProbe = await window.evaluate(() => {
      interface NavButton {
        textContent: string | null
        querySelector(selector: string): {
          getAttribute(name: string): string | null
          querySelector(selector: string): unknown
        } | null
      }
      const view = globalThis as unknown as {
        document: {
          querySelector(selector: string): {
            lastElementChild: unknown
            querySelectorAll(selector: string): ArrayLike<NavButton>
          } | null
        }
      }
      const nav = view.document.querySelector('[data-testid="settings-nav"]')
      if (nav === null) {
        return null
      }
      const buttons = Array.from(nav.querySelectorAll('button[data-settings-nav-item]')).map(
        (button) => {
          const icon = button.querySelector('.ric-settings__nav-icon')
          return {
            text: (button.textContent ?? '').trim(),
            hasIcon: icon !== null,
            iconHidden: icon?.getAttribute('aria-hidden') ?? null,
            hasSvg: (icon?.querySelector('svg') ?? null) !== null
          }
        }
      )
      const foot = nav.lastElementChild as { textContent: string | null } | null
      return { buttons, footText: (foot?.textContent ?? '').trim() }
    })
    expect(navProbe).not.toBeNull()
    expect(navProbe?.buttons.map((button) => button.text)).toEqual([
      '引擎',
      '更新',
      '模型',
      '隐私',
      '权限规则',
      '关于'
    ])
    for (const button of navProbe?.buttons ?? []) {
      expect(button.hasIcon).toBe(true)
      expect(button.iconHidden).toBe('true')
      expect(button.hasSvg).toBe(true)
    }
    expect(navProbe?.footText).toMatch(/^Riccon Studio v\d+\.\d+\.\d+/)

    await window.getByTestId('settings-nav').getByRole('button', { name: '模型' }).click()
    await expect(window.getByTestId('models-section')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
    await expect(
      window.getByTestId('models-section').locator('h5').filter({ hasText: /^模型$/ })
    ).toBeVisible()
    await expect(
      window.getByTestId('model-list').locator('h5').filter({ hasText: '可用模型' })
    ).toBeVisible()
    await expect(
      window.getByTestId('settings-modal').getByText('查看模型', { exact: true })
    ).toHaveCount(0)
    await shot('settings-1280.png', '设置（L3 导航图标/版本 footer/模型页标题，1280×800）')
    await window.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 10_000 })

    // ---- L5（LOCAL-UI-005）：常驻列与覆盖层标题「工作区文件」；T064 文件截图 ----
    await resizeWindow(app, window, 1920, 1080)
    await window.getByRole('button', { name: '打开工作区文件' }).click()
    const tree = window.locator('.ric-file-tree').first()
    await expect(tree).toBeVisible({ timeout: 15_000 })
    await tree.locator('[data-path="README.md"]').click()
    const preview = window.getByTestId('preview-column')
    await expect(preview).toBeVisible()
    await expect(preview.locator('.ric-file-preview')).toContainText('preview line')
    const treeColumn = window.getByTestId('file-tree-column')
    await expect(treeColumn).toHaveAttribute('aria-label', '工作区文件')
    await expect(treeColumn.locator('.ric-context__title')).toHaveText('工作区文件')
    await shot('files-1920.png', '四栏文件预览（L5 常驻列标题，1920×1080 例外）')

    await resizeWindow(app, window, 1280, 800)
    await expect(window.locator('.ric-workspace')).toHaveAttribute('data-file-tree-mode', 'hidden')
    await shot('files-1280.png', '预览降级态（文件树收起，1280×800）')

    const toggle = window.getByRole('button', { name: '切换文件树' })
    await toggle.click()
    const overlay = window.getByTestId('file-tree-overlay')
    await expect(overlay).toBeVisible()
    await expect(overlay).toHaveAttribute('aria-label', '工作区文件')
    await expect(
      overlay.locator('.ric-file-tree-overlay__header > span:first-child')
    ).toHaveText('工作区文件')
    await shot('files-overlay-1280.png', '覆盖式文件树（L5 覆盖层标题，1280×800）')
    await window.keyboard.press('Escape')
    await expect(overlay).toHaveCount(0)

    await resizeWindow(app, window, 960, 640)
    await expect(window.getByText('窗口过窄，预览已关闭')).toBeVisible({ timeout: 10_000 })
    await expect(window.getByText('窗口过窄，预览已关闭')).toBeHidden({ timeout: 8_000 })
    const blockedTree = window.locator('.ric-file-tree').first()
    await expect(blockedTree).toBeVisible({ timeout: 15_000 })
    await blockedTree.locator('[data-path="README.md"]').click()
    await expect(window.getByText('窗口过窄，请扩大窗口后再打开预览')).toBeVisible({
      timeout: 10_000
    })
    await expect(window.getByTestId('preview-column')).toHaveCount(0)
    await window.waitForTimeout(350)
    await shot('preview-blocked-960.png', '960 预览拦截提示（<1000，960×640）')

    // ---- L4/L6 防回归（LOCAL-UI-006）：1024 非预览聊天 440、无叠压、会话行无新增文案 ----
    await resizeWindow(app, window, 1024, 768)
    await expect(window.locator('.ric-workspace')).toHaveAttribute('data-layout-sidebar', 'full')
    // 960→1024：侧栏 from hidden 的 160ms 宽度过渡结束前测宽会偏大（T055 同类）→ 等稳态 264
    await waitForSidebarWidth(window, 264)
    await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
    const regression = await window.evaluate(() => {
      interface RectLike {
        width: number
        left: number
        right: number
        top: number
        bottom: number
      }
      interface ElementLike {
        getBoundingClientRect(): RectLike
        scrollWidth: number
        clientWidth: number
      }
      const view = globalThis as unknown as {
        document: {
          querySelector(selector: string): ElementLike | null
          querySelectorAll(selector: string): ArrayLike<ElementLike>
        }
      }
      const chat = view.document.querySelector('[data-testid="chat-column"]')
      const selectors = view.document.querySelector('.ric-composer__selectors')
      const actions = view.document.querySelector('.ric-composer__actions')
      const sessionRows = Array.from(
        view.document.querySelectorAll('[data-testid="session-item"]')
      )
      const intersects = (a: RectLike | null, b: RectLike | null): boolean =>
        a !== null &&
        b !== null &&
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
      return {
        chatWidth: chat?.getBoundingClientRect().width ?? 0,
        selectorsOverflow:
          (selectors?.scrollWidth ?? 0) > (selectors?.clientWidth ?? 0) + 1,
        toolbarOverlap: intersects(
          selectors?.getBoundingClientRect() ?? null,
          actions?.getBoundingClientRect() ?? null
        ),
        sessionTexts: sessionRows.map((row) =>
          (row as unknown as { textContent: string | null }).textContent?.trim() ?? ''
        ),
        timeNodes: view.document.querySelectorAll('.ric-session__time, .ric-session__status')
          .length
      }
    })
    expect(Math.abs(regression.chatWidth - 440)).toBeLessThanOrEqual(1)
    expect(regression.selectorsOverflow).toBe(false)
    expect(regression.toolbarOverlap).toBe(false)
    expect(regression.timeNodes).toBe(0)
    expect(regression.sessionTexts).toContain('迭代验收')
    for (const text of regression.sessionTexts) {
      expect(text).not.toMatch(/\d{1,2}:\d{2}/)
      expect(text).not.toContain('空闲')
    }

    // ---- PII：DOM 不含 home 路径/用户名/邮箱（工作区为非用户目录） ----
    const domHtml = await window.evaluate(
      () =>
        (
          globalThis as unknown as {
            document: { documentElement: { outerHTML: string } }
          }
        ).document.documentElement.outerHTML
    )
    expect(domHtml).not.toContain(homedir())
    expect(domHtml).not.toMatch(/C:\\Users\\/i)
    expect(domHtml).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)

    // ---- T064：PNG 宽高校验 + sha256 + manifest ----
    const expectedSize: Record<string, [number, number]> = {
      'home-1280.png': [1280, 800],
      'chat-1280.png': [1280, 800],
      'settings-1280.png': [1280, 800],
      'files-1920.png': [1920, 1080],
      'files-1280.png': [1280, 800],
      'files-overlay-1280.png': [1280, 800],
      'preview-blocked-960.png': [960, 640]
    }
    const manifest = []
    for (const entry of screenshots) {
      const buffer = await readFile(path.join(iterationDir, entry.file))
      const size = pngSize(buffer)
      const expected = expectedSize[entry.file]
      expect(expected, `unexpected screenshot ${entry.file}`).not.toBeUndefined()
      expect(size.width, `${entry.file} width`).toBe(expected?.[0])
      expect(size.height, `${entry.file} height`).toBe(expected?.[1])
      manifest.push({
        file: entry.file,
        scenario: entry.scenario,
        width: size.width,
        height: size.height,
        sha256: createHash('sha256').update(buffer).digest('hex')
      })
    }
    await writeFile(
      path.join(iterationDir, 'manifest.json'),
      `${JSON.stringify(
        {
          feature: '005-neutral-minimal-ui',
          generator: 'builder B14 (T064)',
          generatedAt: new Date().toISOString(),
          scale: 'css',
          screenshots: manifest
        },
        null,
        2
      )}\n`,
      'utf8'
    )
  } finally {
    mock?.reset()
    await rm(acceptanceRoot, { recursive: true, force: true }).catch(() => undefined)
  }
})
