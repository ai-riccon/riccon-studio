import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, launchElectronApp, stopElectronApp, test } from '../../../../apps/desktop/e2e/fixtures/app'
import {
  createMockModelServer,
  type MockModelServer
} from '../../../../apps/desktop/e2e/fixtures/mock-model-server'
import { createTempWorkspace, type TempWorkspace } from '../../../../apps/desktop/e2e/fixtures/workspace'

/**
 * 003 终局验收脚本（spec-auditor R2；审计证据工具，非产品测试）：
 * - 真实 Electron + 真实 opencode 引擎（fixtures/app 隔离 userData/XDG/随机端口）
 * - 每检查点截图（scale:'css'，宽度 ≤1280）
 * - 覆盖 FR-014/015/017 + SC-007 检查点；补 us8 未断言项：
 *   切换后消息按新模型执行（mock 请求 model 断言）、同 provider 多凭证激活、Key 后模型可选、
 *   默认模型不可用保留标记、长名截断 tooltip、三档窗口。
 * - disabled provider 通过 config disabled_providers 尝试取证；不可得则记录（见矩阵说明）。
 */

test.describe.configure({ mode: 'serial' })
test.setTimeout(360_000)

const CONFIG_ROOT = path.join(tmpdir(), `riccon-acceptance-config-${process.pid}`)
const ACCEPTANCE_DIR = path.resolve(__dirname, '../acceptance')
const SCREENSHOT_DIR = path.join(ACCEPTANCE_DIR, 'screenshots')

const MODEL_A = { providerID: 'riccon-mock', id: 'echo' }
const MODEL_B = { providerID: 'riccon-mock-b', id: 'echo-b' }
const HARMLESS_KEY = 'sk-test-riccon-acceptance-0000'
const LONG_MODEL_NAME =
  'Riccon Ultra Long Model Name For Truncation Verification 0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ'

let modelServer: MockModelServer | null = null
const workspaces: TempWorkspace[] = []
const disabledProbe: { available: boolean; statuses: string[] } = {
  available: false,
  statuses: []
}

test.beforeAll(async () => {
  await mkdir(path.join(CONFIG_ROOT, 'opencode'), { recursive: true })
  modelServer = await createMockModelServer()
  await writeFile(
    path.join(CONFIG_ROOT, 'opencode', 'opencode.json'),
    `${JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        disabled_providers: ['riccon-disabled'],
        providers: {
          'riccon-mock': {
            name: 'Riccon Mock',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL: modelServer.baseURL },
            models: {
              echo: { name: 'Echo', limit: { context: 128000, output: 4096 } }
            }
          },
          'riccon-mock-b': {
            name: 'Riccon Mock B',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL: modelServer.baseURL },
            models: {
              'echo-b': { name: 'Echo B', limit: { context: 64000, output: 4096 } }
            }
          },
          'riccon-disabled': {
            name: 'Riccon Disabled',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL: modelServer.baseURL },
            models: {
              'echo-disabled': { name: 'Echo Disabled', limit: { context: 32000, output: 2048 } }
            }
          },
          'riccon-mock-long': {
            name: 'Riccon Mock Long Provider Name For Layout Verification',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL: modelServer.baseURL },
            models: {
              'long-model': { name: LONG_MODEL_NAME, limit: { context: 128000, output: 4096 } }
            }
          },
          openai: {
            name: 'OpenAI',
            package: '@opencode/ai/providers/openai',
            models: {
              'gpt-4o-mini': { name: 'GPT-4o mini' }
            }
          }
        }
      },
      null,
      2
    )}\n`,
    'utf8'
  )
  await mkdir(SCREENSHOT_DIR, { recursive: true })
})

test.beforeEach(() => {
  modelServer?.reset()
})

test.afterAll(async () => {
  await modelServer?.close().catch(() => undefined)
  for (const workspace of workspaces) {
    await workspace.cleanup().catch(() => undefined)
  }
  await rm(CONFIG_ROOT, { recursive: true, force: true }).catch(() => undefined)
})

// 隔离：fixtures/app 已为每次 launch 隔离 XDG_DATA_HOME/XDG_CACHE_HOME
// （T047；位于 userDataDir 下，同用例 relaunch 复用）；此处仅注入测试配置根。
test.use({ extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT } })
test.use({ trace: 'off' })

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), scale: 'css' })
}

function settingsButton(page: Page) {
  return page.getByRole('button', { name: /设\s*置/ })
}

function refreshButton(page: Page) {
  return page.getByRole('button', { name: /刷\s*新/ })
}

function openaiRow(page: Page) {
  return page.locator('[data-testid="provider-row"][data-provider-id="openai"]').first()
}

function ricconRow(page: Page) {
  return page.locator('[data-testid="provider-row"][data-provider-id="riccon-mock"]').first()
}

async function openModelsTab(page: Page): Promise<void> {
  await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await settingsButton(page).click()
  await page.getByRole('tab', { name: '模型' }).click()
  await expect(page.getByTestId('models-section')).toBeVisible({ timeout: 15_000 })
}

async function waitForProviderRows(page: Page): Promise<void> {
  await expect(page.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
}

async function waitForKeyMethod(page: Page): Promise<void> {
  await expect(async () => {
    if (await refreshButton(page).isVisible()) {
      await refreshButton(page).click()
    }
    await expect(openaiRow(page).getByRole('button', { name: /添加 Key/ })).toBeVisible({
      timeout: 2_000
    })
  }).toPass({ timeout: 60_000, intervals: [2_000] })
}

async function ensureWorkspace(page: Page, workspacePath: string): Promise<void> {
  await page.evaluate(async (directory) => {
    const bridge = (
      globalThis as unknown as {
        riccon: { workspaces: { add(input: { path: string }): Promise<unknown> } }
      }
    ).riccon
    await bridge.workspaces.add({ path: directory })
  }, workspacePath)
  await page.reload()
  await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 45_000 })
  const item = page.getByTestId('workspace-item').filter({ hasText: path.basename(workspacePath) })
  await expect(item).toBeVisible({ timeout: 20_000 })
  await expect
    .poll(
      async () => {
        await item.click()
        return await item.getAttribute('aria-pressed')
      },
      { timeout: 20_000, intervals: [250] }
    )
    .toBe('true')
}

async function readSettings(
  page: Page
): Promise<{ models?: { defaultModel?: { providerID: string; id: string } | null } }> {
  return (await page.evaluate(async () => {
    const bridge = (
      globalThis as unknown as { riccon: { settings: { get(): Promise<unknown> } } }
    ).riccon
    return await bridge.settings.get()
  })) as { models?: { defaultModel?: { providerID: string; id: string } | null } }
}

async function updateDefaultModel(
  page: Page,
  defaultModel: { providerID: string; id: string } | null
): Promise<void> {
  await page.evaluate(async (value) => {
    const bridge = (
      globalThis as unknown as {
        riccon: { settings: { update(patch: unknown): Promise<unknown> } }
      }
    ).riccon
    await bridge.settings.update({ models: { defaultModel: value } })
  }, defaultModel)
}

async function listSessions(
  page: Page,
  directory: string
): Promise<{ items: Array<{ id: string; model?: { providerID: string; id: string }; agent?: string }> }> {
  return (await page.evaluate(async (dir) => {
    const bridge = (
      globalThis as unknown as {
        riccon: { chat: { listSessions(input: { directory: string }): Promise<unknown> } }
      }
    ).riccon
    return await bridge.chat.listSessions({ directory: dir })
  }, directory)) as {
    items: Array<{ id: string; model?: { providerID: string; id: string }; agent?: string }>
  }
}

async function waitForModels(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        await page.evaluate(async () => {
          const bridge = (
            globalThis as unknown as { riccon: { models: { listModels(): Promise<unknown> } } }
          ).riccon
          const result = await bridge.models.listModels()
          if (!Array.isArray(result)) {
            return false
          }
          const models = result as Array<{ id: string; providerID: string; enabled: boolean }>
          return models.some(
            (model) => model.enabled && model.providerID === 'riccon-mock' && model.id === 'echo'
          )
        }),
      { timeout: 60_000, intervals: [1_000] }
    )
    .toBe(true)
}

async function ensureContextPanelOpen(page: Page): Promise<void> {
  const expand = page.getByTestId('context-rail-toggle')
  if (await expand.isVisible().catch(() => false)) {
    await expand.click()
  }
  await expect(page.locator('.ric-context')).toHaveAttribute('data-open', 'true', {
    timeout: 10_000
  })
}

async function createSessionViaUi(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: '新建会话' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.getByLabel('会话标题').fill(title)
  await page.getByRole('button', { name: /确\s*定/ }).click()
  await expect(page.getByTestId('session-item').filter({ hasText: title })).toBeVisible({
    timeout: 20_000
  })
}

async function resizeWindow(
  app: ElectronApplication,
  page: Page,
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
        await page.evaluate(() => {
          const view = globalThis as unknown as { innerWidth: number }
          return view.innerWidth
        }),
      { timeout: 10_000, intervals: [100] }
    )
    .toBe(width)
  await page.waitForTimeout(150)
}

async function selectModelInComposer(page: Page, modelName: string): Promise<void> {
  await page.locator('[data-testid="model-select"] .ant-select-selector').click()
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
  await expect(dropdown).toBeVisible({ timeout: 10_000 })
  const option = dropdown
    .locator('.ant-select-item-option:not(.ant-select-item-option-disabled)')
    .filter({ hasText: modelName })
    .first()
  await expect(option).toBeVisible({ timeout: 15_000 })
  await option.click()
  await expect(page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')).toHaveCount(0, {
    timeout: 10_000
  })
}

async function selectAgentInComposer(page: Page, agentName: string): Promise<void> {
  await page.locator('[data-testid="agent-select"] .ant-select-selector').click()
  const dropdown = page.locator('.ant-select-dropdown').filter({ hasText: agentName }).last()
  await expect(dropdown).toBeVisible({ timeout: 10_000 })
  await dropdown
    .locator('.ant-select-item-option')
    .filter({ hasText: new RegExp(`^${agentName}$`) })
    .first()
    .click()
  await expect(page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')).toHaveCount(0, {
    timeout: 10_000
  })
}

async function sendAndWaitReply(page: Page, text: string): Promise<void> {
  const input = page.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
  // 结果导向（同 us8 T037 口径）：mock 响应可能快于 busy 按钮稳定捕获，
  // 不强制要求“中断生成”可见；以助手回复出现 + 生成结束为收敛条件。
  await expect(
    page.locator('[data-testid="message-item"][data-role="assistant"]').last()
  ).toBeVisible({ timeout: 90_000 })
  await expect(page.getByLabel('中断生成')).toBeHidden({ timeout: 90_000 })
}

/* ------------------------------------------------------------------ */
/* FR-014：Provider 四态 + 凭证 CRUD/激活 + Key 后模型可选 + 模态     */
/* ------------------------------------------------------------------ */

test('FR-014：Provider 四态、凭证 CRUD/多凭证激活、Key 后模型可选、模态与长名', async ({
  app,
  window
}) => {
  await openModelsTab(window)
  await waitForProviderRows(window)
  await waitForKeyMethod(window)

  // 四态：riccon-mock 免认证；openai 需认证（Key 前）；disabled 尝试（config disabled_providers）
  await expect(ricconRow(window)).toHaveAttribute('data-status', 'no-auth')
  await expect(openaiRow(window)).toHaveAttribute('data-status', 'needs-auth')
  const statuses = await window
    .getByTestId('provider-status')
    .evaluateAll((nodes) =>
      nodes.map((node) => (node as { getAttribute(name: string): string | null }).getAttribute('data-status'))
    )
  disabledProbe.statuses = statuses.filter((status): status is string => status !== null)
  disabledProbe.available = disabledProbe.statuses.includes('disabled')
  await shot(window, 'FR-014-1.png')
  if (disabledProbe.available) {
    const disabledRow = window
      .locator('[data-testid="provider-row"][data-status="disabled"]')
      .first()
    await disabledRow.scrollIntoViewIfNeeded()
    await shot(window, 'FR-014-2.png')
  }

  // 模型列表：模态展示 + 未认证置灰（openai）
  await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 })
  const echoItem = window.locator('[data-testid="model-item"][data-model-id="echo"]').first()
  await echoItem.scrollIntoViewIfNeeded()
  await expect(echoItem.getByTestId('model-modalities')).toContainText('输入')
  await expect(echoItem.getByTestId('model-modalities')).toContainText('文本')
  const openaiModel = window
    .locator('[data-testid="model-item"][data-provider-id="openai"][data-model-id="gpt-4o-mini"]')
    .first()
  if ((await openaiModel.count()) > 0) {
    await expect(openaiModel).toHaveAttribute('data-enabled', 'false')
  }
  // 长名截断 + title（T046）
  const longItem = window.locator('[data-testid="model-item"][data-model-id="long-model"]').first()
  if ((await longItem.count()) > 0) {
    const nameNode = longItem.locator('.ric-truncate').first()
    await expect(nameNode).toHaveAttribute('title', LONG_MODEL_NAME)
  }
  await shot(window, 'FR-014-3.png')

  // 三档窗口：设置模型页签 960 宽
  await resizeWindow(app, window, 960, 640)
  await shot(window, 'FR-014-4.png')
  await resizeWindow(app, window, 1280, 800)

  // Key 凭证新增（无害值）→ 已连接 + 零回显
  await openaiRow(window).getByRole('button', { name: /添加 Key/ }).click()
  const modal = window.locator('.ant-modal').filter({ hasText: '添加 Key 凭证' })
  await expect(modal).toBeVisible()
  await modal.getByLabel('API Key').fill(HARMLESS_KEY)
  await modal.getByLabel('凭证名称').fill('验收凭证 A')
  // 等待 Modal 入场动画结束（~200ms），避免截图呈半透明
  await window.waitForTimeout(400)
  await shot(window, 'FR-014-5.png')
  await modal.getByRole('button', { name: /保\s*存/ }).click()
  await expect(modal).toBeHidden({ timeout: 20_000 })
  await expect(openaiRow(window)).toContainText('验收凭证 A', { timeout: 20_000 })
  await expect(openaiRow(window).getByTestId('credential-active')).toBeVisible()
  await expect(window.locator('body')).not.toContainText(HARMLESS_KEY)
  await expect
    .poll(async () => await openaiRow(window).getAttribute('data-status'), { timeout: 20_000 })
    .toBe('connected')
  // Key 后模型可选（openai 模型 enabled 叠加）
  if ((await openaiModel.count()) > 0) {
    await expect
      .poll(async () => await openaiModel.getAttribute('data-enabled'), { timeout: 20_000 })
      .toBe('true')
  }
  await shot(window, 'FR-014-6.png')

  // 多凭证：新增 B（默认激活）→ 激活 A → 仅 A 激活
  await openaiRow(window).getByRole('button', { name: /添加 Key/ }).click()
  const modal2 = window.locator('.ant-modal').filter({ hasText: '添加 Key 凭证' })
  await expect(modal2).toBeVisible()
  await modal2.getByLabel('API Key').fill(`${HARMLESS_KEY}-b`)
  await modal2.getByLabel('凭证名称').fill('验收凭证 B')
  await modal2.getByRole('button', { name: /保\s*存/ }).click()
  await expect(modal2).toBeHidden({ timeout: 20_000 })
  await expect(openaiRow(window).getByTestId('credential-item')).toHaveCount(2, { timeout: 20_000 })
  await openaiRow(window).getByRole('button', { name: '激活凭证 验收凭证 A' }).click()
  await expect
    .poll(async () => {
      const active = await openaiRow(window)
        .getByTestId('credential-item')
        .filter({ hasText: '验收凭证 A' })
        .getAttribute('data-active')
      return active
    }, { timeout: 20_000 })
    .toBe('true')
  await shot(window, 'FR-014-7.png')

  // 删除凭证：B 删除；A 删除 → needs-auth；列表零回显
  await openaiRow(window).getByRole('button', { name: '删除凭证 验收凭证 B' }).click()
  const confirmB = window.locator('.ant-modal-confirm')
  await expect(confirmB).toBeVisible()
  await confirmB.getByRole('button', { name: /删\s*除/ }).click()
  await expect(openaiRow(window)).not.toContainText('验收凭证 B', { timeout: 20_000 })
  await openaiRow(window).getByRole('button', { name: '删除凭证 验收凭证 A' }).click()
  const confirmA = window.locator('.ant-modal-confirm')
  await expect(confirmA).toBeVisible()
  await confirmA.getByRole('button', { name: /删\s*除/ }).click()
  await expect
    .poll(async () => await openaiRow(window).getAttribute('data-status'), { timeout: 20_000 })
    .toBe('needs-auth')
  await expect(window.locator('body')).not.toContainText(HARMLESS_KEY)
  await shot(window, 'FR-014-8.png')
})

/* ------------------------------------------------------------------ */
/* FR-015：默认模型 / 临时选择 / 失效标记 / 重启保持                   */
/* ------------------------------------------------------------------ */

test('FR-015：默认模型持久化、临时选择不写回、失效保留标记与重启保持', async ({
  app,
  window,
  userDataDir,
  stateDir,
  enginePort
}) => {
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  // 工作区 opencode.json 指定引擎默认 model（T049 回退显示可确定断言）
  const workspace = await createTempWorkspace({ permissions: [], modelServer })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)

  // 设置默认模型 echo
  await openModelsTab(window)
  await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 })
  const echoItem = window.locator('[data-testid="model-item"][data-model-id="echo"]').first()
  await echoItem.getByRole('button', { name: /设为默认/ }).click()
  await expect(echoItem.getByTestId('model-default')).toBeVisible({ timeout: 15_000 })
  await expect.poll(async () => (await readSettings(window)).models?.defaultModel).toEqual(MODEL_A)
  await shot(window, 'FR-015-1.png')

  // 关闭设置 → 新建会话弹窗显示默认模型（无会话临时选择入口）
  await window.locator('.ant-drawer-close').click()
  await expect(window.locator('.ant-drawer-open')).toHaveCount(0, { timeout: 10_000 })
  await window.getByRole('button', { name: '新建会话' }).click()
  const dialog = window.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('模型（仅本次新建）')
  await shot(window, 'FR-015-2.png')
  await window.getByLabel('会话标题').fill('默认模型会话')
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.getByTestId('session-item').filter({ hasText: '默认模型会话' })).toBeVisible({
    timeout: 20_000
  })
  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.model, {
      timeout: 20_000
    })
    .toEqual(MODEL_A)
  await expect(window.getByTestId('header-model')).toContainText('Echo')

  // 默认模型失效（deleted）→ 设置页保留并标记不可用
  // 注：经桥注入 settings 后需 reload 重新挂载 ModelsSection（其默认模型状态在挂载时读取；
  // 真实用户路径为模型被删除/禁用后目录 invalidate 重拉，列表变化触发同一标记）。
  await updateDefaultModel(window, { providerID: 'ghost-provider', id: 'missing-model' })
  await window.reload()
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 45_000 })
  await openModelsTab(window)
  await expect(window.getByTestId('default-model-unavailable')).toBeVisible({ timeout: 20_000 })
  await expect(window.getByTestId('default-model-unavailable')).toHaveAttribute(
    'data-reason',
    'deleted'
  )
  await window.getByTestId('default-model-unavailable').scrollIntoViewIfNeeded()
  await shot(window, 'FR-015-3.png')
  await window.locator('.ant-drawer-close').click()
  await window.getByRole('button', { name: '新建会话' }).click()
  await window.getByLabel('会话标题').fill('回退会话')
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.getByText('默认模型不可用，已使用引擎默认模型')).toBeVisible({
    timeout: 20_000
  })
  // T049：回退到引擎默认时头部/Composer 显示实际使用值（不再是「—」）
  await expect(window.getByTestId('session-item').filter({ hasText: '回退会话' })).toBeVisible({
    timeout: 20_000
  })
  await expect(window.getByTestId('header-model')).toContainText('Echo', { timeout: 20_000 })
  await expect(window.getByTestId('header-model')).not.toContainText('模型：—')
  await expect(window.getByTestId('model-select')).toContainText('Echo')
  // 等弹窗关闭动画结束、toast 稳定呈现后取证
  await window.waitForTimeout(400)
  await expect(window.getByText('默认模型不可用，已使用引擎默认模型')).toBeVisible()
  await shot(window, 'FR-015-4.png')
  expect((await readSettings(window)).models?.defaultModel).toEqual({
    providerID: 'ghost-provider',
    id: 'missing-model'
  })

  // 临时选择：默认恢复 echo；新会话选 Echo B → 会话用 Echo B，默认不写回
  await updateDefaultModel(window, MODEL_A)
  await window.getByRole('button', { name: '新建会话' }).click()
  await expect(window.getByRole('dialog')).toBeVisible()
  await window.getByLabel('会话标题').fill('临时模型会话')
  await window.locator('[data-testid="no-session-model-picker"] .ant-select-selector').click()
  const dropdown = window.locator('.ant-select-dropdown')
  await expect(dropdown).toBeVisible({ timeout: 10_000 })
  const optionB = dropdown
    .locator('.ant-select-item-option:not(.ant-select-item-option-disabled)')
    .filter({ hasText: 'Echo B（Riccon Mock B）' })
    .first()
  await expect(optionB).toBeVisible({ timeout: 15_000 })
  await optionB.click()
  await shot(window, 'FR-015-5.png')
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.getByTestId('session-item').filter({ hasText: '临时模型会话' })).toBeVisible({
    timeout: 20_000
  })
  await expect
    .poll(async () => {
      const sessions = await listSessions(window, workspace.path)
      return sessions.items.find((item) => item.model?.id === 'echo-b')?.model ?? null
    }, { timeout: 20_000 })
    .toEqual(MODEL_B)
  expect((await readSettings(window)).models?.defaultModel).toEqual(MODEL_A)

  // 重启：默认模型保持（客户端 settings）
  await stopElectronApp(app, stateDir)
  const relaunched = await launchElectronApp({
    userDataDir,
    stateDir,
    enginePort,
    extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT }
  })
  try {
    const page = await relaunched.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 45_000 })
    expect((await readSettings(page)).models?.defaultModel).toEqual(MODEL_A)
    await openModelsTab(page)
    const echoDefault = page.locator('[data-testid="model-item"][data-model-id="echo"]').first()
    await expect(echoDefault.getByTestId('model-default')).toBeVisible({ timeout: 30_000 })
    await echoDefault.scrollIntoViewIfNeeded()
    await shot(page, 'FR-015-6.png')
  } finally {
    await stopElectronApp(relaunched, stateDir)
  }
})

/* ------------------------------------------------------------------ */
/* FR-015：会话内切换（展示名/后续消息生效/生成中禁用/重启持久）       */
/* ------------------------------------------------------------------ */

test('FR-015：会话内模型/Agent 切换、展示名提示、后续消息按新模型、生成中禁用', async ({
  app,
  window,
  userDataDir,
  stateDir,
  enginePort
}) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '验收切换会话')
  await expect(window.getByTestId('header-model')).toContainText('Echo', { timeout: 20_000 })

  // 切换模型 Echo B → 头部/Composer/系统提示展示名
  await selectModelInComposer(window, 'Echo B')
  await expect(window.getByTestId('header-model')).toContainText('Echo B', { timeout: 20_000 })
  await expect(
    window.getByTestId('switch-notice').filter({ hasText: '已切换模型至 Echo B' }).first()
  ).toBeVisible({ timeout: 20_000 })
  await shot(window, 'FR-015-7.png')
  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.model, {
      timeout: 20_000
    })
    .toEqual(MODEL_B)

  // 切换 Agent → Plan（排除 subagent/hidden）
  await selectAgentInComposer(window, 'Plan')
  await expect(window.getByTestId('header-agent')).toContainText('Plan', { timeout: 20_000 })
  await expect(
    window.getByTestId('switch-notice').filter({ hasText: '已切换 Agent 至 Plan' }).first()
  ).toBeVisible({ timeout: 20_000 })
  await shot(window, 'FR-015-8.png')

  // 后续消息按新模型执行：mock 请求 model 断言
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  modelServer.reset()
  modelServer.enqueue({ kind: 'text', text: '验收切换回复' })
  await sendAndWaitReply(window, '切换后消息')
  await expect(window.getByTestId('message-usage').last()).toBeVisible({ timeout: 30_000 })
  const lastRequest = modelServer.requests.at(-1)
  expect(lastRequest?.model).toBe('echo-b')
  await shot(window, 'FR-015-9.png')

  // 生成中禁用切换（hang 制造可控 busy）
  modelServer.reset()
  modelServer.enqueue({ kind: 'hang', durationMs: 20_000 })
  const input = window.getByLabel('消息输入')
  await input.fill('hold')
  await input.press('Enter')
  await expect(window.getByLabel('中断生成')).toBeVisible({ timeout: 30_000 })
  await expect(window.getByTestId('model-select').locator('.ant-select')).toHaveClass(
    /ant-select-disabled/
  )
  await expect(window.getByTestId('model-select')).toContainText('生成中，暂不可切换')
  await expect(window.getByTestId('agent-select').locator('.ant-select')).toHaveClass(
    /ant-select-disabled/
  )
  await shot(window, 'FR-015-10.png')
  await resizeWindow(app, window, 1024, 768)
  await shot(window, 'FR-015-11.png')
  await resizeWindow(app, window, 960, 640)
  await shot(window, 'FR-015-12.png')
  await window.getByLabel('中断生成').click()
  await expect(window.getByLabel('中断生成')).toBeHidden({ timeout: 20_000 })
  await resizeWindow(app, window, 1280, 800)

  // 重启后模型/Agent 持久（引擎 durable）
  await stopElectronApp(app, stateDir)
  const relaunched = await launchElectronApp({
    userDataDir,
    stateDir,
    enginePort,
    extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT }
  })
  try {
    const page = await relaunched.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 45_000 })
    const item = page.getByTestId('session-item').filter({ hasText: '验收切换会话' })
    await expect(item).toBeVisible({ timeout: 20_000 })
    await item.click()
    await expect(page.getByTestId('header-model')).toContainText('Echo B', { timeout: 20_000 })
    await expect(page.getByTestId('header-agent')).toContainText('Plan')
    await resizeWindow(relaunched, page, 960, 640)
    await shot(page, 'FR-015-13.png')
  } finally {
    await stopElectronApp(relaunched, stateDir)
  }
})

/* ------------------------------------------------------------------ */
/* FR-017：用量卡 / 消息级 / 空态 / 重启一致 / 三档窗口                */
/* ------------------------------------------------------------------ */

test('FR-017：用量卡实时增长、消息级小字、空态、重启一致与三档窗口', async ({
  app,
  window,
  userDataDir,
  stateDir,
  enginePort
}) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '验收用量会话')
  await ensureContextPanelOpen(window)
  await resizeWindow(app, window, 1280, 800)

  // 新会话空态 0 值
  const card = window.getByTestId('usage-card')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card.getByTestId('usage-cost')).toContainText('$0.0000')
  await shot(window, 'FR-017-1.png')

  // 发送消息 → 用量卡增长 + 消息级小字
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  modelServer.reset()
  modelServer.enqueue({ kind: 'text', text: '验收用量回复' })
  await sendAndWaitReply(window, '用量验收')
  const readToken = async (): Promise<number> => {
    const text =
      (await card.getByTestId('usage-token-input').locator('.ric-context__row-value').textContent()) ??
      '0'
    return Number(text.replace(/,/g, '').trim())
  }
  await expect.poll(readToken, { timeout: 30_000, intervals: [300] }).toBeGreaterThan(0)
  await expect(card.getByTestId('usage-cost')).toContainText(/\$\d[\d,]*\.\d{4}/)
  await expect(window.getByTestId('message-usage').last()).toBeVisible({ timeout: 20_000 })
  await shot(window, 'FR-017-2.png')
  const beforeRestart = (await readToken()).toString()

  await resizeWindow(app, window, 1024, 768)
  await ensureContextPanelOpen(window)
  await shot(window, 'FR-017-3.png')
  await resizeWindow(app, window, 960, 640)
  await ensureContextPanelOpen(window)
  await shot(window, 'FR-017-4.png')

  // 重启后与会话累计一致（快照兜底）
  await stopElectronApp(app, stateDir)
  const relaunched = await launchElectronApp({
    userDataDir,
    stateDir,
    enginePort,
    extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT }
  })
  try {
    const page = await relaunched.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 45_000 })
    const item = page.getByTestId('session-item').filter({ hasText: '验收用量会话' })
    await expect(item).toBeVisible({ timeout: 20_000 })
    await item.click()
    await ensureContextPanelOpen(page)
    const after = page.getByTestId('usage-card').getByTestId('usage-token-input')
    await expect
      .poll(
        async () =>
          (((await after.locator('.ric-context__row-value').textContent()) ?? '0')
            .replace(/,/g, '')
            .trim()),
        { timeout: 30_000, intervals: [500] }
      )
      .toBe(beforeRestart)
    await expect(page.getByTestId('message-usage').last()).toBeVisible({ timeout: 20_000 })
    await resizeWindow(relaunched, page, 960, 640)
    // 瞬时（模型目录加载中）状态取证；随后等待目录加载完成（FR-017-6）
    await shot(page, 'FR-017-5.png')
    await expect(page.getByTestId('header-model')).toContainText('Echo', { timeout: 30_000 })
    await expect(page.getByTestId('model-select')).toContainText('Echo')
    await shot(page, 'FR-017-6.png')
  } finally {
    await stopElectronApp(relaunched, stateDir)
  }
})

test.afterAll(async () => {
  // 供验收矩阵引用：disabled provider 取证结果
  await writeFile(
    path.join(ACCEPTANCE_DIR, 'converge-probe.json'),
    `${JSON.stringify({ disabledProviderProbe: disabledProbe }, null, 2)}\n`,
    'utf8'
  )
})

/* ------------------------------------------------------------------ */
/* FR-015：US2 AC3「未设默认模型 → 引擎默认，界面显示实际使用值」（T049） */
/* ------------------------------------------------------------------ */

test('FR-015：无默认模型 → 引擎默认模型在头部/Composer 回显（T049）', async ({ window }) => {
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  const workspace = await createTempWorkspace({ permissions: [], modelServer })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  expect((await readSettings(window)).models?.defaultModel ?? null).toBeNull()
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '引擎默认会话')
  // 创建响应对未持久化 model 的会话回填引擎默认（workspace opencode.json model=Echo）
  await expect(window.getByTestId('header-model')).toContainText('Echo', { timeout: 20_000 })
  await expect(window.getByTestId('header-model')).not.toContainText('模型：—')
  await expect(window.getByTestId('model-select')).toContainText('Echo')
  // 等新建弹窗关闭动画结束再取证
  await window.waitForTimeout(400)
  await shot(window, 'FR-015-14.png')
  const headerBefore = (await window.getByTestId('header-model').textContent())?.trim() ?? ''
  modelServer.reset()
  modelServer.enqueue({ kind: 'text', text: '引擎默认探针回复' })
  await sendAndWaitReply(window, '探针消息')
  // 首轮对话后快照刷新（listSessions 回填）仍显示实际模型
  const headerAfter = (await window.getByTestId('header-model').textContent())?.trim() ?? ''
  await expect(window.getByTestId('header-model')).toContainText('Echo', { timeout: 20_000 })
  const sessions = await listSessions(window, workspace.path)
  expect(sessions.items[0]?.model).toEqual(MODEL_A)
  const lastRequestModel = modelServer.requests.at(-1)?.model
  expect(lastRequestModel).toBe('echo')
  console.log(
    `[FR-015 T049] headerBefore=${JSON.stringify(headerBefore)} headerAfter=${JSON.stringify(headerAfter)} sessionModel=${JSON.stringify(sessions.items[0]?.model)} lastRequestModel=${JSON.stringify(lastRequestModel)}`
  )
  await shot(window, 'FR-015-15.png')
})
