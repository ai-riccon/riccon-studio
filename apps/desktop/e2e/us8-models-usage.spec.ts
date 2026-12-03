import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { test, expect, launchElectronApp, stopElectronApp } from './fixtures/app'
import { collectTextContrastViolations, formatContrastViolations } from './fixtures/contrast'
import { createMockModelServer, type MockModelServer } from './fixtures/mock-model-server'
import { createTempWorkspace, type TempWorkspace } from './fixtures/workspace'

/**
 * 003 US1/US2 E2E（T019/T023，SC-003/SC-004）：
 * - 真实 opencode 引擎 + 隔离 XDG_STATE_HOME（app fixture）+ 隔离 XDG_CONFIG_HOME（本文件）
 * - 预置 provider：riccon-mock / riccon-mock-b（免认证）与 openai（needs-auth，集成 key 方法）
 * - US1：Provider 状态渲染 + credential CRUD（无害值；断言 UI 零回显）
 * - US2：默认模型持久化（设置→新建→重启保持）、临时选择不写回、失效回退提示
 * 数据：隔离 home 下引擎从 models.dev 拉取集成元数据（首载可能有延迟 → 刷新轮询）。
 * OAuth 向导不进 E2E（L1 controller fake-IPC 全状态 + L2 覆盖）。
 */

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const CONFIG_ROOT = mkdtempSync(path.join(tmpdir(), 'riccon-e2e-models-config-'))
mkdirSync(path.join(CONFIG_ROOT, 'opencode'), { recursive: true })

/** 006 T009：本特性验收证据目录（截图/AA 原始值；不写入 003/004 历史证据）。 */
const EVIDENCE_ROOT = path.resolve(
  __dirname,
  '../../../.sdd/features/006-ux-debt-polish/acceptance'
)
const EVIDENCE_SHOTS = path.join(EVIDENCE_ROOT, 'screenshots')
mkdirSync(EVIDENCE_SHOTS, { recursive: true })

/** T050：超长模型名（否则隔离环境中的模型名均 < 280px，截断断言无检出能力）。 */
const LONG_MODEL_NAME =
  'Echo Long Name For Truncation Verification - Enterprise Ultra Extended Edition'

function writeEngineConfig(baseURL: string): void {
  writeFileSync(
    path.join(CONFIG_ROOT, 'opencode', 'opencode.json'),
    `${JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        providers: {
          'riccon-mock': {
            name: 'Riccon Mock',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL },
            models: {
              echo: { name: 'Echo', limit: { context: 128000, output: 4096 } },
              'echo-longname': {
                name: LONG_MODEL_NAME,
                limit: { context: 128000, output: 4096 }
              }
            }
          },
          'riccon-mock-b': {
            name: 'Riccon Mock B',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL },
            models: {
              'echo-b': { name: 'Echo B', limit: { context: 64000, output: 4096 } }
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
    )}
`,
    'utf8'
  )
}

let modelServer: MockModelServer | null = null

test.beforeAll(async () => {
  modelServer = await createMockModelServer()
  writeEngineConfig(modelServer.baseURL)
})

// T038：共享 mock-model-server 跨用例复用；每个用例开始前对齐响应队列，
// 防止前序场景残留/迟到的生成请求消费本场景 enqueue 的脚本（B8/B9 全量串扰根因）。
test.beforeEach(() => {
  modelServer?.reset()
})

test.use({ extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT } })

const workspaces: TempWorkspace[] = []

test.afterAll(async () => {
  if (modelServer !== null) {
    await modelServer.close().catch(() => undefined)
    modelServer = null
  }
  for (const workspace of workspaces.splice(0)) {
    await workspace.cleanup()
  }
  await rm(CONFIG_ROOT, { recursive: true, force: true }).catch(() => undefined)
})

const CREDENTIAL_LABEL = 'E2E 凭证'
const HARMLESS_KEY = 'sk-test-riccon-0000'
const STATUSES = new Set(['no-auth', 'connected', 'needs-auth', 'disabled'])
const MODEL_A = { providerID: 'riccon-mock', id: 'echo' }

interface SettingsViewLike {
  models?: { defaultModel?: { providerID: string; id: string } | null }
}

interface SessionPageLike {
  items: Array<{
    id: string
    model?: { providerID: string; id: string }
    agent?: string
  }>
}

function settingsButton(page: Page) {
  return page.getByRole('button', { name: '设置', exact: true })
}

/** 005 T033/T035：设置入口在侧栏底部齿轮；<1024 侧栏收起时先展开。 */
async function openSettings(page: Page): Promise<void> {
  const gear = settingsButton(page)
  if (!(await gear.isVisible().catch(() => false))) {
    const expand = page.getByRole('button', { name: '展开侧栏' })
    if (await expand.isVisible().catch(() => false)) {
      await expand.click()
    }
  }
  await settingsButton(page).click()
}

function refreshButton(page: Page) {
  return page.getByRole('button', { name: /刷\s*新/ })
}

function openaiRow(page: Page) {
  return page.getByTestId('provider-row').filter({ hasText: 'OpenAI' })
}

async function openModelsTab(page: Page): Promise<void> {
  await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await openSettings(page)
  await page.getByTestId('settings-nav').getByRole('button', { name: '模型' }).click()
  await expect(page.getByTestId('models-section')).toBeVisible({ timeout: 15_000 })
}

async function waitForProviderRows(page: Page): Promise<void> {
  await expect(page.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
}

/** 集成元数据（models.dev）首载可能延迟：刷新直至 OpenAI 行出现 key 操作。 */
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

async function addWorkspaceViaBridge(page: Page, workspacePath: string): Promise<void> {
  await page.evaluate(async (directory) => {
    const bridge = (
      globalThis as unknown as {
        riccon: { workspaces: { add(input: { path: string }): Promise<unknown> } }
      }
    ).riccon
    await bridge.workspaces.add({ path: directory })
  }, workspacePath)
}

function workspaceItem(page: Page, workspacePath: string) {
  return page
    .getByTestId('workspace-item')
    .filter({ hasText: path.basename(workspacePath) })
}

async function ensureWorkspace(page: Page, workspacePath: string): Promise<void> {
  await addWorkspaceViaBridge(page, workspacePath)
  // renderer 工作空间列表由挂载快照加载（非事件驱动）：注入后 reload（同 002 E2E 模式）
  await page.reload()
  await expect(page.getByText(/引擎就绪/)).toBeVisible({ timeout: 45_000 })
  const item = workspaceItem(page, workspacePath)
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

async function readSettings(page: Page): Promise<SettingsViewLike> {
  return (await page.evaluate(async () => {
    const bridge = (
      globalThis as unknown as { riccon: { settings: { get(): Promise<unknown> } } }
    ).riccon
    return await bridge.settings.get()
  })) as SettingsViewLike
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

async function listSessions(page: Page, directory: string): Promise<SessionPageLike> {
  return (await page.evaluate(async (dir) => {
    const bridge = (
      globalThis as unknown as {
        riccon: {
          chat: { listSessions(input: { directory: string }): Promise<unknown> }
        }
      }
    ).riccon
    return await bridge.chat.listSessions({ directory: dir })
  }, directory)) as SessionPageLike
}

async function waitForModels(page: Page): Promise<void> {
  // 引擎启动后 models.dev/config provider 目录预热（首次可达数秒）：
  // 等到配置的默认模型 Echo（riccon-mock/echo）已出现在 enabled 列表，
  // 否则 main 的默认模型解析会回退（会话无 model）。
  await expect
    .poll(
      async () =>
        await page.evaluate(async () => {
          const bridge = (
            globalThis as unknown as {
              riccon: { models: { listModels(): Promise<unknown> } }
            }
          ).riccon
          const result = await bridge.models.listModels()
          if (!Array.isArray(result)) {
            return false
          }
          const models = result as Array<{
            id: string
            providerID: string
            enabled: boolean
          }>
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
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByLabel('会话标题').fill(title)
  await page.getByRole('button', { name: /确\s*定/ }).click()
  await expect(page.getByTestId('session-item').filter({ hasText: title })).toBeVisible({
    timeout: 20_000
  })
}

test('US1：Provider 状态渲染与凭证 CRUD（真实引擎/隔离 XDG）', async ({ window }) => {
  await openModelsTab(window)
  await waitForProviderRows(window)

  // Provider 状态：四态文案只出现在约定集合；隔离配置下至少有免认证（riccon-mock）
  const statuses = await window
    .getByTestId('provider-status')
    .evaluateAll((nodes) =>
      nodes.map((node) =>
        (node as { getAttribute(name: string): string | null }).getAttribute('data-status')
      )
    )
  expect(statuses.length).toBeGreaterThan(0)
  for (const status of statuses) {
    expect(STATUSES.has(status ?? '')).toBe(true)
  }
  await expect(
    window.locator('[data-testid="provider-row"][data-provider-id="riccon-mock"]')
  ).toHaveAttribute('data-status', 'no-auth')
  await expect(openaiRow(window)).toHaveAttribute('data-status', 'needs-auth')
  // 状态徽标含文案（不只靠颜色）
  await expect(openaiRow(window).getByTestId('provider-status')).toContainText('需认证')
  await waitForKeyMethod(window)

  // 新增 Key 凭证（无害值）：零回显 + 默认激活
  await openaiRow(window).getByRole('button', { name: /添加 Key/ }).click()
  const modal = window.locator('.ant-modal').filter({ hasText: '添加 Key 凭证' })
  await expect(modal).toBeVisible()
  await modal.getByLabel('API Key').fill(HARMLESS_KEY)
  await modal.getByLabel('凭证名称').fill(CREDENTIAL_LABEL)
  await modal.getByRole('button', { name: /保\s*存/ }).click()
  await expect(modal).toBeHidden({ timeout: 20_000 })

  await expect(openaiRow(window)).toContainText(CREDENTIAL_LABEL, { timeout: 20_000 })
  await expect(openaiRow(window).getByTestId('credential-active')).toBeVisible()
  await expect(window.locator('body')).not.toContainText(HARMLESS_KEY)
  // 配置有效凭证后 provider 聚合为已连接（connection 无 needs_auth）
  await expect
    .poll(async () => await openaiRow(window).getAttribute('data-status'), { timeout: 20_000 })
    .toBe('connected')
  await expect(openaiRow(window).getByTestId('provider-status')).toContainText('已连接')

  // 删除凭证 → 回到需认证
  await openaiRow(window)
    .getByRole('button', { name: `删除凭证 ${CREDENTIAL_LABEL}` })
    .click()
  const confirm = window.locator('.ant-modal-confirm')
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: /删\s*除/ }).click()
  await expect(openaiRow(window)).not.toContainText(CREDENTIAL_LABEL, { timeout: 20_000 })
  await expect
    .poll(async () => await openaiRow(window).getAttribute('data-status'), { timeout: 20_000 })
    .toBe('needs-auth')
  await expect(window.locator('body')).not.toContainText(HARMLESS_KEY)
})

test('US2：默认模型设置→新建会话→重启保持', async ({
  app,
  window,
  userDataDir,
  stateDir,
  enginePort
}) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await ensureWorkspace(window, workspace.path)

  await openModelsTab(window)
  await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 })
  const echoItem = window.locator('[data-testid="model-item"][data-model-id="echo"]')
  await echoItem.getByRole('button', { name: /设为默认/ }).click()
  await expect(echoItem.getByTestId('model-default')).toBeVisible({ timeout: 15_000 })
  await expect.poll(async () => (await readSettings(window)).models?.defaultModel).toEqual(MODEL_A)

  // 关闭设置模态后新建会话：新会话使用默认模型（引擎 SessionInfo.model 回读）
  await window.locator('.ric-settings-shell .ant-modal-close').click()
  await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 10_000 })
  await createSessionViaUi(window, '默认模型会话')
  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.model, {
      timeout: 20_000
    })
    .toEqual(MODEL_A)

  // 重启应用（复用同 userData/state/端口）→ 默认模型保持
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
    // 模型页签默认徽标在重启后仍可见（store 重新加载）
    await openModelsTab(page)
    await expect(
      page
        .locator('[data-testid="model-item"][data-model-id="echo"]')
        .getByTestId('model-default')
    ).toBeVisible({ timeout: 30_000 })
  } finally {
    await stopElectronApp(relaunched, stateDir)
  }
})

test('US2：无会话临时选择仅用于本次创建，不写回默认', async ({ window }) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)

  await window.getByRole('button', { name: '新建会话' }).click()
  const dialog = window.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await window.getByLabel('会话标题').fill('临时模型会话')
  await window.locator('[data-testid="no-session-model-picker"] .ant-select-selector').click()
  const dropdown = window.locator('.ant-select-dropdown')
  await expect(dropdown).toBeVisible({ timeout: 10_000 })
  // 模型列表较长（models.dev + 配置 provider）：选首个可用且非当前默认项的可见选项
  const options = dropdown.locator(
    '.ant-select-item-option:not(.ant-select-item-option-disabled)'
  )
  await expect(options.first()).toBeVisible({ timeout: 15_000 })
  const optionCount = await options.count()
  let chosenText = ''
  for (let index = 0; index < optionCount; index += 1) {
    const text = ((await options.nth(index).textContent()) ?? '').trim()
    if (!text.startsWith('Echo（')) {
      chosenText = text
      await options.nth(index).click()
      break
    }
  }
  expect(chosenText.length).toBeGreaterThan(0)
  // 由选项文案回读模型身份（label = `${name}（${providerName}）`）
  const expectedModel = (await window.evaluate(async (label) => {
    const bridge = (
      globalThis as unknown as {
        riccon: { models: { listModels(): Promise<unknown> } }
      }
    ).riccon
    const models = (await bridge.models.listModels()) as Array<{
      id: string
      name: string
      providerID: string
      providerName: string
    }>
    const found = models.find((model) => `${model.name}（${model.providerName}）` === label)
    return found === undefined
      ? null
      : { providerID: found.providerID, id: found.id }
  }, chosenText)) as { providerID: string; id: string } | null
  expect(expectedModel).not.toBeNull()
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.getByTestId('session-item').filter({ hasText: '临时模型会话' })).toBeVisible({
    timeout: 20_000
  })

  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.model, {
      timeout: 20_000
    })
    .toEqual(expectedModel)
  // 不写回默认设置
  expect((await readSettings(window)).models?.defaultModel).toEqual(MODEL_A)
})

test('US2：未设默认模型 → 会话显示引擎实际默认模型（T049）', async ({ window }) => {
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  // workspace opencode.json 指定引擎默认 model=riccon-mock/echo（回退路径可确定断言）
  const workspace = await createTempWorkspace({
    permissions: [],
    modelServer: { baseURL: modelServer.baseURL }
  })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  // 本用例 userData 独立：settings.models.defaultModel 初始为未设
  expect((await readSettings(window)).models?.defaultModel ?? null).toBeNull()
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '无默认会话')

  // US2 AC3：界面显示实际使用值（引擎默认 Echo），不再是「—」/占位「切换模型」
  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 20_000 })
  await expect(window.getByTestId('model-select')).not.toContainText('模型：—')
  await expect(window.getByTestId('model-select')).toContainText('Echo')

  // 首轮对话后快照刷新（chat:refresh → listSessions）仍回显引擎默认，不回落「—」
  modelServer.reset()
  modelServer.enqueue({ kind: 'text', text: '无默认回复' })
  const input = window.getByLabel('消息输入')
  await input.fill('请回复无默认场景')
  await input.press('Enter')
  await expect(
    window.locator('[data-testid="message-item"][data-role="assistant"]').last()
  ).toBeVisible({ timeout: 60_000 })
  await expect(window.getByLabel('中断生成')).toBeHidden({ timeout: 60_000 })
  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 20_000 })
})

test('US2：默认模型失效 → 回退引擎默认并提示一次', async ({ window }) => {
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  const workspace = await createTempWorkspace({
    permissions: [],
    modelServer: { baseURL: modelServer.baseURL }
  })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  const ghost = { providerID: 'ghost-provider', id: 'missing-model' }
  await updateDefaultModel(window, ghost)
  await ensureWorkspace(window, workspace.path)
  // 目录预热（头部徽标按 ModelView.name 展示；失败不影响回退断言本身）
  await waitForModels(window)

  await window.getByRole('button', { name: '新建会话' }).click()
  await expect(window.getByRole('dialog')).toBeVisible()
  // 失效默认不在可选列表 → 选择器显示占位（跟随默认）
  await expect(window.getByText('跟随默认模型')).toBeVisible()
  await window.getByLabel('会话标题').fill('回退会话')
  await window.getByRole('button', { name: /确\s*定/ }).click()

  const hint = window.getByText('默认模型不可用，已使用引擎默认模型')
  await expect(hint).toBeVisible({ timeout: 20_000 })
  expect(await hint.count()).toBe(1)
  await expect(window.getByTestId('session-item').filter({ hasText: '回退会话' })).toBeVisible({
    timeout: 20_000
  })
  // T049/US2 AC3：回退到引擎默认时头部/Composer 显示实际使用值（不再是「—」）
  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 20_000 })
  await expect(window.getByTestId('model-select')).toContainText('Echo')
  // 默认设置未被覆盖
  expect((await readSettings(window)).models?.defaultModel).toEqual(ghost)
})

async function resolveModelByName(
  page: Page,
  name: string
): Promise<{ providerID: string; id: string } | null> {
  return (await page.evaluate(async (targetName) => {
    const bridge = (
      globalThis as unknown as {
        riccon: { models: { listModels(): Promise<unknown> } }
      }
    ).riccon
    const models = (await bridge.models.listModels()) as Array<{
      id: string
      name: string
      providerID: string
      enabled: boolean
    }>
    // 隔离环境下可选模型来自测试配置（Echo / Echo B）；排除默认项本身
    const found = models.find(
      (model) =>
        model.enabled &&
        model.name === targetName &&
        !(model.providerID === 'riccon-mock' && model.id === 'echo')
    )
    return found === undefined ? null : { providerID: found.providerID, id: found.id }
  }, name)) as { providerID: string; id: string } | null
}

/** 打开模型选择器并选首个非当前（非 Echo）可用项；返回其展示名。 */
async function switchToFirstOtherModel(page: Page): Promise<string> {
  await page.locator('[data-testid="model-select"] .ant-select-selector').click()
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
  await expect(dropdown).toBeVisible({ timeout: 10_000 })
  const options = dropdown.locator('.ant-select-item-option:not(.ant-select-item-option-disabled)')
  await expect(options.first()).toBeVisible({ timeout: 15_000 })
  const count = await options.count()
  for (let index = 0; index < count; index += 1) {
    const text = ((await options.nth(index).textContent()) ?? '').trim()
    if (text.length > 0 && text !== 'Echo') {
      await options.nth(index).click()
      // 等待收起动画完成，避免与下一个 Select 下拉同时存在
      await expect(
        page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
      ).toHaveCount(0, { timeout: 10_000 })
      return text
    }
  }
  throw new Error('no alternative enabled model option found')
}

async function switchAgentToPlan(page: Page): Promise<void> {
  await page.locator('[data-testid="agent-select"] .ant-select-selector').click()
  const dropdown = page
    .locator('.ant-select-dropdown')
    .filter({ hasText: 'Plan' })
    .last()
  await expect(dropdown).toBeVisible({ timeout: 10_000 })
  await dropdown
    .locator('.ant-select-item-option')
    .filter({ hasText: /^Plan$/ })
    .first()
    .click()
  await expect(page.getByTestId('agent-select')).toContainText('Plan', { timeout: 20_000 })
}

/** 006 T009：移开鼠标并清除焦点后截图（避免 tooltip/悬停态入镜），落 006 验收目录。 */
async function evidenceScreenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(8, 8)
  await page.evaluate(() => {
    const active = (
      globalThis as unknown as { document?: { activeElement?: { blur?: () => void } | null } }
    ).document?.activeElement
    active?.blur?.()
  })
  await page.waitForTimeout(150)
  // scale: 'css' → 按 CSS 像素落盘（≤1280 预算；不受 DPR 放大影响）
  await page.screenshot({ path: path.join(EVIDENCE_SHOTS, name), scale: 'css' })
}

interface NoticeVisual {
  display: string
  justifyContent: string
  lineCount: number
  lineHeights: string[]
  lineFlexGrow: string[]
  lineBackgrounds: string[]
  textFontSize: string
  textColor: string
  textWhiteSpace: string
  background: string
  textRatio: number
}

/**
 * 006 T003/T009：读取切换提示 computed style 与文本对比度（测试内计算，不新增产品逻辑）。
 * 背景沿祖先链取首个不透明底色（同 fixtures/contrast.ts 口径）。
 */
async function readNoticeVisual(notice: Locator): Promise<NoticeVisual> {
  return await notice.evaluate((node) => {
    interface StyleLike {
      display: string
      justifyContent: string
      height: string
      flexGrow: string
      backgroundColor: string
      fontSize: string
      color: string
      whiteSpace: string
    }
    interface NodeLike {
      parentElement: NodeLike | null
      querySelector(selector: string): unknown
      querySelectorAll(selector: string): ArrayLike<unknown>
    }
    const view = globalThis as unknown as {
      getComputedStyle(element: unknown): StyleLike
    }
    const scope = node as unknown as NodeLike
    const lines = Array.from(scope.querySelectorAll('.ric-switch-notice__line'))
    const text = scope.querySelector('.ric-switch-notice__text')
    if (text === null) {
      throw new Error('switch notice text missing')
    }
    const parseColor = (value: string): { rgb: [number, number, number]; alpha: number } => {
      const match = /rgba?\(([^)]+)\)/.exec(value)
      const parts = (match?.[1] ?? '0,0,0').split(',').map((item) => Number.parseFloat(item))
      return {
        rgb: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0],
        alpha: parts.length > 3 ? parts[3] ?? 1 : 1
      }
    }
    const luminance = (rgb: [number, number, number]): number => {
      const channel = (value: number): number => {
        const normalized = value / 255
        return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
    }
    let background: [number, number, number] = [255, 255, 255]
    let current: NodeLike | null = scope
    while (current !== null) {
      const parsed = parseColor(view.getComputedStyle(current).backgroundColor)
      if (parsed.alpha > 0.5) {
        background = parsed.rgb
        break
      }
      current = current.parentElement
    }
    const textStyle = view.getComputedStyle(text)
    const foreground = parseColor(textStyle.color).rgb
    const light = Math.max(luminance(foreground), luminance(background))
    const dark = Math.min(luminance(foreground), luminance(background))
    return {
      display: view.getComputedStyle(scope).display,
      justifyContent: view.getComputedStyle(scope).justifyContent,
      lineCount: lines.length,
      lineHeights: lines.map((line) => view.getComputedStyle(line).height),
      lineFlexGrow: lines.map((line) => view.getComputedStyle(line).flexGrow),
      lineBackgrounds: lines.map((line) => view.getComputedStyle(line).backgroundColor),
      textFontSize: textStyle.fontSize,
      textColor: textStyle.color,
      textWhiteSpace: textStyle.whiteSpace,
      background: `rgb(${background[0]}, ${background[1]}, ${background[2]})`,
      textRatio: (light + 0.05) / (dark + 0.05)
    }
  })
}

test('US3：会话内切换模型/Agent 生效、系统提示与重启持久', async ({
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
  await createSessionViaUi(window, '切换会话')
  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 20_000 })
  const chosenName = await switchToFirstOtherModel(window)
  const expected = await resolveModelByName(window, chosenName)
  expect(expected).not.toBeNull()

  // 头部徽标由 store 事件收敛；消息刷新后出现切换系统提示
  await expect(window.getByTestId('model-select')).toContainText(chosenName, {
    timeout: 20_000
  })
  await expect(
    window.getByTestId('switch-notice').filter({ hasText: '已切换模型至' }).first()
  ).toContainText(chosenName, { timeout: 20_000 })
  // 006 T003（LOCAL-DEBT-001 / 契约 C1）：居中细线提示 computed style + WCAG AA ≥4.5:1
  const switchNotice = window
    .getByTestId('switch-notice')
    .filter({ hasText: '已切换模型至' })
    .first()
  const noticeVisual = await readNoticeVisual(switchNotice)
  expect(noticeVisual.display).toBe('flex')
  expect(noticeVisual.justifyContent).toBe('center')
  expect(noticeVisual.lineCount).toBe(2)
  expect(noticeVisual.lineHeights).toEqual(['1px', '1px'])
  expect(noticeVisual.lineFlexGrow).toEqual(['1', '1'])
  expect(noticeVisual.lineBackgrounds).toEqual(['rgb(239, 239, 241)', 'rgb(239, 239, 241)'])
  expect(noticeVisual.textFontSize).toBe('12px')
  expect(noticeVisual.textColor).toBe('rgb(95, 96, 102)')
  expect(noticeVisual.textWhiteSpace).toBe('nowrap')
  expect(noticeVisual.textRatio).toBeGreaterThanOrEqual(4.5)
  const noticeViolations = await collectTextContrastViolations(window, {
    rootSelector: '[data-testid="switch-notice"]'
  })
  expect(noticeViolations, formatContrastViolations(noticeViolations)).toHaveLength(0)
  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.model, {
      timeout: 20_000
    })
    .toEqual(expected)

  // Agent 切换（排除 subagent/hidden 后可选 Plan）
  await switchAgentToPlan(window)
  await expect(window.getByTestId('agent-select')).toContainText('Plan', { timeout: 20_000 })
  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.agent, {
      timeout: 20_000
    })
    .toBe('plan')

  // 重启后会话模型/Agent 持久（引擎持久状态）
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
    const item = page.getByTestId('session-item').filter({ hasText: '切换会话' })
    await expect(item).toBeVisible({ timeout: 20_000 })
    await item.click()
    await expect(page.getByTestId('model-select')).toContainText(chosenName, {
      timeout: 20_000
    })
    await expect(page.getByTestId('agent-select')).toContainText('Plan')
    await expect
      .poll(async () => (await listSessions(page, workspace.path)).items[0]?.model, {
        timeout: 20_000
      })
      .toEqual(expected)
  } finally {
    await stopElectronApp(relaunched, stateDir)
  }
})

/**
 * 006 T009（LOCAL-DEBT-SC-001/SC-003）：验收截图与 AA 证据。
 * - 设置-模型页（Provider 凭证/模型列表/默认模型说明）@1280
 * - 切换提示 @1280 / @1024：computed style + 文本对比度原始值 → acceptance/aa-contrast.json
 * 截图前移开鼠标；仅写 006 验收目录，不触碰 003/004 历史证据。
 */
test('006 T009：验收截图与 AA 证据（切换提示 1280/1024、设置-模型页）', async ({
  app,
  window
}) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '收债证据会话')
  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 20_000 })

  await resizeWindow(app, window, 1280, 800)

  // 设置-模型页：说明文案取证（LOCAL-DEBT-003）
  await openModelsTab(window)
  await waitForProviderRows(window)
  await evidenceScreenshot(window, 'settings-models-1280.png')
  await window.locator('.ric-settings-shell .ant-modal-close').click()
  await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 10_000 })

  // 切换模型 → 居中细线提示 @1280
  const chosenName = await switchToFirstOtherModel(window)
  const notice = window.getByTestId('switch-notice').filter({ hasText: '已切换模型至' }).first()
  await expect(notice).toContainText(chosenName, { timeout: 20_000 })
  const visual1280 = await readNoticeVisual(notice)
  await evidenceScreenshot(window, 'switch-notice-1280.png')

  // @1024：同一提示保持居中细线；页面无横向溢出
  await resizeWindow(app, window, 1024, 768)
  await expect(notice).toBeVisible()
  const visual1024 = await readNoticeVisual(notice)
  const overflow = await window.evaluate(() => {
    const view = globalThis as unknown as {
      innerWidth: number
      document: { documentElement: { scrollWidth: number } }
    }
    return {
      scrollWidth: view.document.documentElement.scrollWidth,
      innerWidth: view.innerWidth
    }
  })
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1)
  const box = await notice.boundingBox()
  expect(box).not.toBeNull()
  if (box !== null) {
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(overflow.innerWidth + 1)
  }
  await evidenceScreenshot(window, 'switch-notice-1024.png')

  // AA：两个视口均 ≥4.5:1（原始值落盘供验收矩阵引用）
  expect(visual1280.textRatio).toBeGreaterThanOrEqual(4.5)
  expect(visual1024.textRatio).toBeGreaterThanOrEqual(4.5)
  expect(visual1024.display).toBe('flex')
  expect(visual1024.lineCount).toBe(2)
  writeFileSync(
    path.join(EVIDENCE_ROOT, 'aa-contrast.json'),
    `${JSON.stringify(
      {
        feature: '006-ux-debt-polish',
        task: 'T003/T009',
        generatedAt: new Date().toISOString(),
        method:
          'Playwright 驱动真实 Electron + 真实引擎；computed style 读取 + WCAG 相对亮度比（前景 vs 祖先链首个不透明底色）',
        threshold: 4.5,
        viewports: [
          { width: 1280, height: 800, switchNotice: visual1280 },
          { width: 1024, height: 768, switchNotice: visual1024 }
        ],
        pass: visual1280.textRatio >= 4.5 && visual1024.textRatio >= 4.5
      },
      null,
      2
    )}\n`,
    'utf8'
  )
})

test('US3：生成中禁止切换（禁用 + 文案提示，不改变会话模型）', async ({ window }) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '生成中会话')

  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  modelServer.reset()
  modelServer.enqueue({ kind: 'hang' })
  const input = window.getByLabel('消息输入')
  await input.fill('hold please')
  await input.press('Enter')
  await expect(window.getByLabel('中断生成')).toBeVisible({ timeout: 30_000 })

  await expect(
    window.getByTestId('model-select').locator('.ant-select')
  ).toHaveClass(/ant-select-disabled/)
  await expect(window.getByTestId('model-select')).toContainText('生成中，暂不可切换')
  await expect(
    window.getByTestId('agent-select').locator('.ant-select')
  ).toHaveClass(/ant-select-disabled/)
  await expect(window.getByTestId('agent-select')).toContainText('生成中，暂不可切换')
  await expect(window.getByTestId('model-select')).toContainText('Echo')

  await window.getByLabel('中断生成').click()
  await expect(window.getByLabel('中断生成')).toBeHidden({ timeout: 20_000 })
  await expect
    .poll(async () => (await listSessions(window, workspace.path)).items[0]?.model, {
      timeout: 20_000
    })
    .toEqual(MODEL_A)
})

test('US4：会话用量卡随对话增长、消息级小字、重开后快照一致与新会话空态', async ({ window }) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await expect(window.getByText(/引擎就绪/)).toBeVisible({ timeout: 30_000 })
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '用量会话')
  await ensureContextPanelOpen(window)

  // 新会话空态（0 值）
  const card = window.getByTestId('usage-card')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card.getByTestId('usage-cost')).toContainText('$0.0000')

  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  modelServer.reset()
  modelServer.enqueue({ kind: 'text', text: '用量测试回复' })
  const input = window.getByLabel('消息输入')
  await input.fill('请回复用量')
  await input.press('Enter')
  // T047 附带：隔离后 mock 响应更快，瞬时 busy 断言易错过；改为结果导向（同 T037 口径）

  // 会话累计 tokens > 0（mock usage: prompt 16 / completion 12）；cost 格式固定 4 位
  const tokenValue = async (): Promise<number> => {
    const text =
      (await card.getByTestId('usage-token-input').locator('.ric-context__row-value').textContent()) ??
      '0'
    return Number(text.replace(/,/g, '').trim())
  }
  await expect.poll(tokenValue, { timeout: 30_000, intervals: [500] }).toBeGreaterThan(0)
  await expect(card.getByTestId('usage-cost')).toContainText(/\$\d[\d,]*\.\d{4}/)

  // assistant 消息级用量小字（tokens 分项 + USD）
  const usageLine = window.getByTestId('message-usage').last()
  await expect(usageLine).toBeVisible({ timeout: 30_000 })
  await expect(usageLine).toContainText('输入')
  await expect(usageLine).toContainText('$')
  // 生成结束（稳定态）后再切换会话
  await expect(window.getByLabel('中断生成')).toBeHidden({ timeout: 60_000 })

  // 重开（切换会话再切回）：快照校正后数值一致
  const inputBefore = await tokenValue()
  await createSessionViaUi(window, '空用量会话')
  await expect(card.getByTestId('usage-cost')).toContainText('$0.0000')
  await window.locator('[data-testid="session-item"][data-session-title="用量会话"]').click()
  await expect
    .poll(tokenValue, { timeout: 30_000, intervals: [500] })
    .toBe(inputBefore)
  await expect(window.getByTestId('message-usage').last()).toBeVisible({ timeout: 20_000 })
})

const ACCEPTANCE_DIR = path.resolve(
  __dirname,
  '../../../.sdd/features/003-model-and-usage/acceptance'
)
const SCREENSHOT_DIR = path.join(ACCEPTANCE_DIR, 'screenshots')
mkdirSync(SCREENSHOT_DIR, { recursive: true })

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
          const view = globalThis as unknown as { innerWidth: number; innerHeight: number }
          return { width: view.innerWidth }
        }),
      { timeout: 10_000, intervals: [100] }
    )
    .toMatchObject({ width })
  await page.waitForTimeout(150)
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name) })
}

/** T050：设置模态模型页签无横向滚动（scrollWidth ≤ clientWidth）。 */
async function expectNoDrawerHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const scope = globalThis as unknown as {
      document: {
        querySelector(selector: string): { scrollWidth: number; clientWidth: number } | null
      }
    }
    const body = scope.document.querySelector(
      '[data-testid="settings-modal"] .ric-settings__content'
    )
    if (body === null) {
      return null
    }
    return { scrollWidth: body.scrollWidth, clientWidth: body.clientWidth }
  })
  expect(overflow).not.toBeNull()
  expect(overflow?.scrollWidth ?? 0).toBeLessThanOrEqual(overflow?.clientWidth ?? 0)
}

test('Polish：三档截图/状态取证/性能原始值/重启用量一致（T032）', async ({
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
  await resizeWindow(app, window, 1280, 800)

  // 空态（新会话 0 用量）
  await createSessionViaUi(window, '空态会话')
  await ensureContextPanelOpen(window)
  await expect(window.getByTestId('usage-card').getByTestId('usage-cost')).toContainText('$0.0000')
  await screenshot(window, 'state-empty-1280.png')

  // 模型页签首载计时 + 截图（disabled 置灰）
  const loadStartedAt = Date.now()
  await openSettings(window)
  await window.getByTestId('settings-nav').getByRole('button', { name: '模型' }).click()
  await waitForProviderRows(window)
  await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 })
  // 005 T060（L3/FR-038(b)）：区块标题「模型」、列表标题「可用模型」；不新增「查看模型」入口
  await expect(
    window.getByTestId('models-section').locator('h5').filter({ hasText: /^模型$/ })
  ).toBeVisible()
  await expect(
    window.getByTestId('model-list').locator('h5').filter({ hasText: '可用模型' })
  ).toBeVisible()
  await expect(window.getByText('查看模型', { exact: true })).toHaveCount(0)
  const modelsLoadMs = Date.now() - loadStartedAt
  // T047：隔离环境仅含 mock/openai 配置 provider，无真实凭证/邮箱（PII 断言）
  const bodyText = await window.locator('body').innerText()
  expect(bodyText).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/)
  const providerIDs = await window
    .locator('[data-testid="provider-row"]')
    .evaluateAll((nodes) =>
      nodes.map((node) =>
        (node as { getAttribute(name: string): string | null }).getAttribute('data-provider-id')
      )
    )
  // 内置 opencode provider（models.dev 元数据，无凭证）同样存在；不得出现真实账户 provider
  expect(new Set(providerIDs)).toEqual(
    new Set(['opencode', 'riccon-mock', 'riccon-mock-b', 'openai'])
  )
  // T050：模型页签无横向滚动（.ric-truncate 生效），长名/价格保留 title 全文
  await expectNoDrawerHorizontalOverflow(window)
  await expect
    .poll(async () =>
      await window.evaluate(() => {
        const scope = globalThis as unknown as {
          document: {
            querySelectorAll(selector: string): ArrayLike<{
              getAttribute(name: string): string | null
              textContent: string | null
            }>
          }
        }
        const nodes = Array.from(
          scope.document.querySelectorAll('[data-testid="model-item"] .ric-truncate')
        )
        return (
          nodes.length > 0 &&
          nodes.every(
            (node) => (node.getAttribute('title') ?? '') === (node.textContent ?? '')
          )
        )
      }),
      { timeout: 10_000, intervals: [250] }
    )
    .toBe(true)
  // T050：超长模型名真实省略（inline-block 生效：scrollWidth > clientWidth），title 保留全文
  await expect
    .poll(
      async () =>
        await window.evaluate(() => {
          const scope = globalThis as unknown as {
            document: {
              querySelector(selector: string): {
                scrollWidth: number
                clientWidth: number
                getAttribute(name: string): string | null
              } | null
            }
          }
          const node = scope.document.querySelector(
            '[data-testid="model-item"][data-model-id="echo-longname"] .ric-truncate'
          )
          return node === null
            ? null
            : { truncated: node.scrollWidth > node.clientWidth, title: node.getAttribute('title') }
        }),
      { timeout: 10_000, intervals: [250] }
    )
    .toMatchObject({ truncated: true, title: LONG_MODEL_NAME })
  await screenshot(window, 'models-1280.png')
  await window.getByTestId('model-list').scrollIntoViewIfNeeded()
  await expect(window.locator('[data-testid="model-item"][data-enabled="false"]').first()).toBeVisible()
  await screenshot(window, 'state-disabled-1280.png')

  // loading 取证（刷新瞬间）
  await refreshButton(window).click()
  await screenshot(window, 'state-loading-1280.png')

  // error 取证（凭证表单校验错误）
  await waitForKeyMethod(window)
  await openaiRow(window).getByRole('button', { name: /添加 Key/ }).click()
  const modal = window.locator('.ant-modal').filter({ hasText: '添加 Key 凭证' })
  await expect(modal).toBeVisible()
  await modal.getByLabel('API Key').fill('short')
  await modal.getByRole('button', { name: /保\s*存/ }).click()
  await expect(modal).toContainText('至少 8')
  await screenshot(window, 'state-error-1280.png')
  await modal.getByRole('button', { name: /取\s*消/ }).click()

  // 关闭设置，回到会话（切换至有消息的会话）
  await window.locator('.ric-settings-shell .ant-modal-close').click()
  await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 10_000 })
  await window.locator('[data-testid="session-item"][data-session-title="空态会话"]').click()
  await ensureContextPanelOpen(window)

  // usage 事件 → 右栏呈现时延探针
  await window.evaluate(() => {
    const scope = globalThis as unknown as {
      __usageProbe?: { eventAt: number | null; renderAt: number | null }
      performance: { now(): number }
      document: {
        querySelector(selector: string): { textContent: string | null } | null
      }
      MutationObserver: new (callback: () => void) => {
        observe(target: unknown, options: unknown): void
      }
      riccon: {
        onChatEvents(listener: (batch: { events: Array<{ type: string }> }) => void): () => void
      }
    }
    scope.__usageProbe = { eventAt: null, renderAt: null }
    scope.riccon.onChatEvents((batch) => {
      if (
        scope.__usageProbe !== undefined &&
        scope.__usageProbe.eventAt === null &&
        batch.events.some((event) => event.type === 'usage')
      ) {
        scope.__usageProbe.eventAt = scope.performance.now()
      }
    })
    const row = scope.document.querySelector(
      '[data-testid="usage-token-input"] .ric-context__row-value'
    )
    if (row !== null) {
      const observer = new scope.MutationObserver(() => {
        if (scope.__usageProbe === undefined || scope.__usageProbe.renderAt !== null) {
          return
        }
        const text = (row.textContent ?? '0').replace(/,/g, '')
        if (Number(text) > 0) {
          scope.__usageProbe.renderAt = scope.performance.now()
        }
      })
      observer.observe(row, { subtree: true, childList: true, characterData: true })
    }
  })
  if (modelServer === null) {
    throw new Error('mock model server unavailable')
  }
  modelServer.reset()
  modelServer.enqueue({ kind: 'text', text: 'Polish 用量回复' })
  const composer = window.getByLabel('消息输入')
  await composer.fill('请回复 Polished')
  await composer.press('Enter')
  // T037/T038：结果导向断言，不依赖 mock 队列文本（共享 server 跨用例，已 reset 对齐）；
  // 等待 assistant 回复出现 + 用量增长 + 消息级用量；中断按钮覆盖由 US3 hang 场景承担。
  await expect(
    window.locator('[data-testid="message-item"][data-role="assistant"]').last()
  ).toBeVisible({ timeout: 60_000 })
  const card = window.getByTestId('usage-card')
  const readUsageToken = async (): Promise<number> => {
    const text =
      (await card.getByTestId('usage-token-input').locator('.ric-context__row-value').textContent()) ??
      '0'
    return Number(text.replace(/,/g, '').trim())
  }
  await expect.poll(readUsageToken, { timeout: 30_000, intervals: [500] }).toBeGreaterThan(0)
  const usageProbe = (await window.evaluate(() => {
    const scope = globalThis as unknown as {
      __usageProbe?: { eventAt: number | null; renderAt: number | null }
    }
    return scope.__usageProbe ?? { eventAt: null, renderAt: null }
  })) as { eventAt: number | null; renderAt: number | null }
  const usageEventToRenderMs =
    usageProbe.eventAt !== null && usageProbe.renderAt !== null
      ? Math.round(usageProbe.renderAt - usageProbe.eventAt)
      : null
  await expect(window.getByTestId('message-usage').last()).toBeVisible({ timeout: 20_000 })
  // 生成结束（稳定态）后再进行切换/截图（隐藏态断言为稳定等待，非瞬时可见性）
  await expect(window.getByLabel('中断生成')).toBeHidden({ timeout: 60_000 })

  // 1024×768：Composer 选择器/头部徽标/切换提示 + 切换往返时延
  await resizeWindow(app, window, 1024, 768)
  // T050：三档窗口——1024 档设置模态模型页签不撑破
  await openSettings(window)
  await window.getByTestId('settings-nav').getByRole('button', { name: '模型' }).click()
  await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 })
  await expectNoDrawerHorizontalOverflow(window)
  await screenshot(window, 'models-1024.png')
  await window.locator('.ric-settings-shell .ant-modal-close').click()
  await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 10_000 })
  await ensureContextPanelOpen(window)
  const switchStartedAt = Date.now()
  const chosenName = await switchToFirstOtherModel(window)
  await expect(window.getByTestId('model-select')).toContainText(chosenName, { timeout: 20_000 })
  const switchRoundTripMs = Date.now() - switchStartedAt
  await expect(
    window.getByTestId('switch-notice').filter({ hasText: '已切换模型至' }).first()
  ).toBeVisible({ timeout: 20_000 })
  await screenshot(window, 'chat-1024.png')

  // 960×640：右栏用量卡 + 消息级用量
  await resizeWindow(app, window, 960, 640)
  await ensureContextPanelOpen(window)
  await expect(card).toBeVisible()
  await screenshot(window, 'chat-960.png')
  // T050：三档窗口——960 档设置模态模型页签不撑破
  await openSettings(window)
  await window.getByTestId('settings-nav').getByRole('button', { name: '模型' }).click()
  await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 })
  await expectNoDrawerHorizontalOverflow(window)
  await screenshot(window, 'models-960.png')
  await window.locator('.ric-settings-shell .ant-modal-close').click()
  await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 10_000 })

  // 重启后用量一致（B7 R1）
  const inputBeforeRestart = (
    (await card.getByTestId('usage-token-input').locator('.ric-context__row-value').textContent()) ??
    ''
  ).trim()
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
    const item = page.locator('[data-testid="session-item"][data-session-title="空态会话"]')
    await expect(item).toBeVisible({ timeout: 20_000 })
    await item.click()
    await ensureContextPanelOpen(page)
    const after = page.getByTestId('usage-card').getByTestId('usage-token-input')
    await expect
      .poll(
        async () =>
          ((await after.locator('.ric-context__row-value').textContent()) ?? '').trim(),
        { timeout: 30_000, intervals: [500] }
      )
      .toBe(inputBeforeRestart)
    await screenshot(page, 'chat-restart-usage-960.png')
  } finally {
    await stopElectronApp(relaunched, stateDir)
  }

  const measurements = {
    capturedAt: new Date().toISOString(),
    modelsTabFirstLoadMs: modelsLoadMs,
    switchRoundTripMs,
    usageEventToRenderMs,
    thresholds: { modelsTabFirstLoadMs: 2000, switchRoundTripMs: 1000, usageEventToRenderMs: 500 },
    usageProbe
  }
  writeFileSync(
    path.join(ACCEPTANCE_DIR, 'performance.json'),
    `${JSON.stringify(measurements, null, 2)}\n`,
    'utf8'
  )
  // E2E 内硬断言（超阈即失败，同时保留原始值）
  expect(modelsLoadMs).toBeLessThanOrEqual(2000)
  expect(switchRoundTripMs).toBeLessThanOrEqual(1000)
  expect(usageEventToRenderMs).not.toBeNull()
  expect(usageEventToRenderMs as number).toBeLessThanOrEqual(500)
})
