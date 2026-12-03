import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { test, expect } from '../../../../../apps/desktop/e2e/fixtures/app'
import {
  collectTextContrastViolations,
  formatContrastViolations
} from '../../../../../apps/desktop/e2e/fixtures/contrast'
import {
  createMockModelServer,
  type MockModelServer
} from '../../../../../apps/desktop/e2e/fixtures/mock-model-server'
import {
  createTempWorkspace,
  type TempWorkspace
} from '../../../../../apps/desktop/e2e/fixtures/workspace'
import { seedFilesWorkspace } from '../../../../../apps/desktop/e2e/fixtures/files'

/**
 * spec-auditor 006 独立 E2E 验收（L5b 智能体验收替代实现）：
 * - 真实 Electron + 真实 opencode 引擎（隔离 userData/XDG/端口；禁 mock 被测对象）
 * - 逐检查点覆盖 LOCAL-DEBT-001..006 / SC-001..004，截图与原始值落 acceptance/audit/
 * - 不改产品/测试树；本文件与配置仅作审计证据工具
 */

test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const AUDIT_ROOT = __dirname
const SHOTS = path.join(AUDIT_ROOT, 'screenshots')
mkdirSync(SHOTS, { recursive: true })

const CONFIG_ROOT = mkdtempSync(path.join(tmpdir(), 'riccon-audit-models-config-'))
mkdirSync(path.join(CONFIG_ROOT, 'opencode'), { recursive: true })

const HARMLESS_KEY = 'sk-audit-riccon-0001'
const CREDENTIAL_COPY = '凭证已保存并激活'
const MODEL_A = { providerID: 'riccon-mock', id: 'echo' }

interface EngineConfigLike {
  providers: Record<string, unknown>
}

function writeEngineConfig(baseURL: string): void {
  const config: EngineConfigLike = {
    providers: {
      'riccon-mock': {
        name: 'Riccon Mock',
        package: '@opencode/ai/providers/openai-compatible',
        settings: { baseURL },
        models: {
          echo: { name: 'Echo', limit: { context: 128000, output: 4096 } }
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
  }
  writeFileSync(
    path.join(CONFIG_ROOT, 'opencode', 'opencode.json'),
    `${JSON.stringify({ $schema: 'https://opencode.ai/config.json', ...config }, null, 2)}\n`,
    'utf8'
  )
}

let modelServer: MockModelServer | null = null

test.beforeAll(async () => {
  modelServer = await createMockModelServer()
  writeEngineConfig(modelServer.baseURL)
})

test.afterAll(async () => {
  if (modelServer !== null) {
    await modelServer.close().catch(() => undefined)
    modelServer = null
  }
  await rm(CONFIG_ROOT, { recursive: true, force: true }).catch(() => undefined)
})

test.use({ extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT } })

const workspaces: TempWorkspace[] = []
test.afterEach(async () => {
  for (const workspace of workspaces.splice(0)) {
    await workspace.cleanup().catch(() => undefined)
  }
})

/* ------------------------------- helpers ------------------------------- */

async function waitEngineReady(page: Page): Promise<void> {
  await expect(page.locator('.ric-status')).toContainText('引擎就绪', { timeout: 45_000 })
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
          const view = globalThis as unknown as { innerWidth: number; innerHeight: number }
          return { width: view.innerWidth, height: view.innerHeight }
        }),
      { timeout: 10_000, intervals: [100] }
    )
    .toMatchObject({ width })
  await page.waitForTimeout(150)
}

/** 移开鼠标/清焦点后截图（避免 tooltip/悬停态入镜）；scale=css 保证宽度 ≤1280。 */
async function screenshot(page: Page, name: string): Promise<void> {
  await page.mouse.move(8, 8)
  await page.evaluate(() => {
    const active = (
      globalThis as unknown as { document?: { activeElement?: { blur?: () => void } | null } }
    ).document?.activeElement
    active?.blur?.()
  })
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(SHOTS, name), scale: 'css' })
}

function settingsButton(page: Page) {
  return page.getByRole('button', { name: '设置', exact: true })
}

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
  await waitEngineReady(page)
  await openSettings(page)
  await page.getByTestId('settings-nav').getByRole('button', { name: '模型' }).click()
  await expect(page.getByTestId('models-section')).toBeVisible({ timeout: 15_000 })
}

async function waitForProviderRows(page: Page): Promise<void> {
  await expect(page.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
}

async function waitForKeyMethod(page: Page): Promise<void> {
  await expect(async () => {
    if (await refreshButton(page).isVisible().catch(() => false)) {
      await refreshButton(page).click()
    }
    await expect(openaiRow(page).getByRole('button', { name: /添加 Key/ })).toBeVisible({
      timeout: 2_000
    })
  }).toPass({ timeout: 90_000, intervals: [2_000] })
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
  return page.getByTestId('workspace-item').filter({ hasText: path.basename(workspacePath) })
}

async function ensureWorkspace(page: Page, workspacePath: string): Promise<void> {
  await addWorkspaceViaBridge(page, workspacePath)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitEngineReady(page)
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

async function ensureWorkspaceSelected(page: Page, workspacePath: string): Promise<void> {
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

async function waitForModels(page: Page): Promise<void> {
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
          return (result as Array<{ id: string; providerID: string; enabled: boolean }>).some(
            (model) =>
              model.enabled && model.providerID === 'riccon-mock' && model.id === 'echo'
          )
        }),
      { timeout: 90_000, intervals: [1_000] }
    )
    .toBe(true)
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

async function readModelSelectorText(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const el = document.querySelector(
      '[data-testid="model-select"] .ant-select-selection-item'
    )
    return el?.textContent?.trim() ?? ''
  })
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

async function measurePageOverflow(page: Page): Promise<{ scrollWidth: number; innerWidth: number }> {
  return await page.evaluate(() => {
    const view = globalThis as unknown as {
      innerWidth: number
      document: { documentElement: { scrollWidth: number } }
    }
    return {
      scrollWidth: view.document.documentElement.scrollWidth,
      innerWidth: view.innerWidth
    }
  })
}

async function addWorkspaceFiles(page: Page, workspacePath: string): Promise<void> {
  await addWorkspaceViaBridge(page, workspacePath)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitEngineReady(page)
  await ensureWorkspaceSelected(page, workspacePath)
}

/* ------------------------------- tests ------------------------------- */

test('LOCAL-DEBT-002 / SC-002：选择器加载回退 id → 加载后展示名（真实 Electron 两态）', async ({
  app,
  window
}) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await waitEngineReady(window)
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await createSessionViaUi(window, '审计-选择器两态')
  await resizeWindow(app, window, 1024, 768)

  // 采样器：addInitScript 跨 reload 生效，记录选择器可见文本的每次变化（React 首帧回退也要捕获）
  await window.addInitScript(() => {
    interface Sample {
      t: number
      text: string
    }
    const g = globalThis as unknown as { __auditModelSamples?: Sample[] }
    g.__auditModelSamples = []
    const record = (): void => {
      const el = document.querySelector(
        '[data-testid="model-select"] .ant-select-selection-item'
      )
      const text = el?.textContent?.trim() ?? ''
      if (text.length === 0) {
        return
      }
      const samples = g.__auditModelSamples ?? []
      if (samples.length === 0 || samples[samples.length - 1]?.text !== text) {
        samples.push({ t: Date.now(), text })
        g.__auditModelSamples = samples
      }
    }
    const start = (): void => {
      new MutationObserver(record).observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true
      })
      record()
    }
    if (document.documentElement !== null) {
      start()
    } else {
      document.addEventListener('DOMContentLoaded', start)
    }
  })

  let fallbackText: string | null = null
  let fallbackShot = false
  for (let attempt = 0; attempt < 3 && !fallbackShot; attempt += 1) {
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await ensureWorkspaceSelected(window, workspace.path)
    const sessionItem = window.getByTestId('session-item').filter({ hasText: '审计-选择器两态' })
    await expect(sessionItem).toBeVisible({ timeout: 30_000 })
    await sessionItem.click()
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      const text = await readModelSelectorText(window)
      if (text === 'echo') {
        fallbackText = text
        fallbackShot = true
        break
      }
      if (text === 'Echo') {
        break
      }
      await window.waitForTimeout(10)
    }
  }

  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 90_000 })
  await screenshot(window, 'LOCAL-DEBT-002-loaded-1024.png')

  const samples = (await window.evaluate(
    () => (globalThis as unknown as { __auditModelSamples?: Array<{ t: number; text: string }> }).__auditModelSamples ?? []
  )) as Array<{ t: number; text: string }>

  expect(fallbackText).toBe('echo')
  expect(samples.some((sample) => sample.text === 'echo')).toBe(true)
  expect(samples.every((sample) => !sample.text.includes('::'))).toBe(true)
  const loaded = await readModelSelectorText(window)
  expect(loaded).toBe('Echo')
  const fallbackFrameMs =
    samples.length >= 2 && samples[0] !== undefined && samples[1] !== undefined
      ? samples[1].t - samples[0].t
      : null

  writeFileSync(
    path.join(AUDIT_ROOT, 'selector-two-states.json'),
    `${JSON.stringify(
      {
        feature: '006-ux-debt-polish',
        checkpoint: 'LOCAL-DEBT-002 / SC-002',
        generatedAt: new Date().toISOString(),
        method: '真实 Electron：ChatPane 重新挂载首帧（目录未返回）→ 目录返回后展示名；MutationObserver 采样',
        samples,
        fallbackFrameMs,
        screenshotNote:
          '回退帧仅持续约 18ms，截图（含等待去 tooltip 的 150ms）无法捕获；截图展示加载完成态。两态断言由 MutationObserver 原始采样 + L1（model-select.test.tsx 空目录/已加载）覆盖，未夸大截图证据。',
        loadedScreenshot: 'screenshots/LOCAL-DEBT-002-loaded-1024.png',
        assertions: {
          fallbackIsRawId: fallbackText === 'echo',
          noCombinedIdentifier: samples.every((sample) => !sample.text.includes('::')),
          loadedShowsDisplayName: loaded === 'Echo'
        }
      },
      null,
      2
    )}\n`,
    'utf8'
  )
})

test('LOCAL-DEBT-001 / SC-001：切换提示 1280/1024/960 computed style + AA', async ({
  app,
  window
}) => {
  const workspace = await createTempWorkspace({ permissions: [] })
  workspaces.push(workspace)
  await waitEngineReady(window)
  await updateDefaultModel(window, MODEL_A)
  await ensureWorkspace(window, workspace.path)
  await waitForModels(window)
  await resizeWindow(app, window, 1280, 800)
  await createSessionViaUi(window, '审计-切换提示')
  await expect(window.getByTestId('model-select')).toContainText('Echo', { timeout: 30_000 })

  const chosenName = await switchToFirstOtherModel(window)
  const notice = window
    .getByTestId('switch-notice')
    .filter({ hasText: '已切换模型至' })
    .first()
  await expect(notice).toContainText(chosenName, { timeout: 20_000 })
  const visual1280 = await readNoticeVisual(notice)
  await screenshot(window, 'LOCAL-DEBT-001-notice-1280.png')

  await resizeWindow(app, window, 1024, 768)
  await expect(notice).toBeVisible()
  const visual1024 = await readNoticeVisual(notice)
  const overflow1024 = await measurePageOverflow(window)
  const box1024 = await notice.boundingBox()
  expect(box1024).not.toBeNull()
  if (box1024 !== null) {
    expect(box1024.x).toBeGreaterThanOrEqual(0)
    expect(box1024.x + box1024.width).toBeLessThanOrEqual(overflow1024.innerWidth + 1)
  }
  await screenshot(window, 'LOCAL-DEBT-001-notice-1024.png')

  await resizeWindow(app, window, 960, 720)
  await expect(notice).toBeVisible()
  const overflow960 = await measurePageOverflow(window)
  const visual960 = await readNoticeVisual(notice)
  await screenshot(window, 'LOCAL-DEBT-001-notice-960.png')

  // Agent 切换提示复用同一组件/样式（真实操作）
  await switchAgentToPlan(window)
  const agentNotice = window
    .getByTestId('switch-notice')
    .filter({ hasText: '已切换 Agent 至' })
    .first()
  await expect(agentNotice).toBeVisible({ timeout: 20_000 })
  const agentLines = await agentNotice.locator('.ric-switch-notice__line').count()
  expect(agentLines).toBe(2)

  for (const visual of [visual1280, visual1024, visual960]) {
    expect(visual.display).toBe('flex')
    expect(visual.justifyContent).toBe('center')
    expect(visual.lineCount).toBe(2)
    expect(visual.lineHeights).toEqual(['1px', '1px'])
    expect(visual.lineFlexGrow).toEqual(['1', '1'])
    expect(visual.lineBackgrounds).toEqual(['rgb(239, 239, 241)', 'rgb(239, 239, 241)'])
    expect(visual.textFontSize).toBe('12px')
    expect(visual.textColor).toBe('rgb(95, 96, 102)')
    expect(visual.textWhiteSpace).toBe('nowrap')
    expect(visual.textRatio).toBeGreaterThanOrEqual(4.5)
  }
  expect(overflow1024.scrollWidth).toBeLessThanOrEqual(overflow1024.innerWidth + 1)
  expect(overflow960.scrollWidth).toBeLessThanOrEqual(overflow960.innerWidth + 1)

  const violations = await collectTextContrastViolations(window, {
    rootSelector: '[data-testid="switch-notice"]'
  })
  expect(violations, formatContrastViolations(violations)).toHaveLength(0)

  writeFileSync(
    path.join(AUDIT_ROOT, 'notice-visual.json'),
    `${JSON.stringify(
      {
        feature: '006-ux-debt-polish',
        checkpoint: 'LOCAL-DEBT-001 / SC-001',
        generatedAt: new Date().toISOString(),
        method:
          '真实 Electron + 真实引擎；切换模型/Agent 后读取 computed style 与 WCAG 相对亮度比；AA 全扫描 root=switch-notice',
        viewports: [
          { width: 1280, height: 800, notice: visual1280 },
          { width: 1024, height: 768, notice: visual1024, pageScrollWidth: overflow1024.scrollWidth },
          { width: 960, height: 720, notice: visual960, pageScrollWidth: overflow960.scrollWidth }
        ],
        agentNoticeLineCount: agentLines,
        textContrastViolations: violations.length,
        pass:
          [visual1280, visual1024, visual960].every(
            (visual) => visual.textRatio >= 4.5 && visual.display === 'flex' && visual.lineCount === 2
          ) && violations.length === 0
      },
      null,
      2
    )}\n`,
    'utf8'
  )
})

test('LOCAL-DEBT-003 / LOCAL-DEBT-004：设置文案与凭证提示合并（真实 Electron）', async ({
  app,
  window
}) => {
  await resizeWindow(app, window, 1280, 800)
  await openModelsTab(window)
  await waitForProviderRows(window)

  // LOCAL-DEBT-003：模型页说明准确（无过时句）
  const sectionHint = (await window
    .getByTestId('models-section')
    .evaluate((node) => node.textContent ?? '')) as string
  expect(sectionHint).not.toContain('后续提供')
  expect(sectionHint).toContain('模型列表')
  expect(sectionHint).toContain('默认模型')
  await screenshot(window, 'LOCAL-DEBT-003-settings-1280.png')

  // LOCAL-DEBT-004：连续两次保存同文案凭证 → 提示节点 = 1
  await waitForKeyMethod(window)

  async function saveCredential(label: string): Promise<void> {
    await openaiRow(window).getByRole('button', { name: /添加 Key/ }).click()
    const modal = window.locator('.ant-modal').filter({ hasText: '添加 Key 凭证' })
    await expect(modal).toBeVisible()
    await modal.getByLabel('API Key').fill(HARMLESS_KEY)
    await modal.getByLabel('凭证名称').fill(label)
    await modal.getByRole('button', { name: /保\s*存/ }).click()
    await expect(modal).toBeHidden({ timeout: 20_000 })
  }

  const credentialNotices = window
    .locator('.ant-message-notice')
    .filter({ hasText: CREDENTIAL_COPY })

  await saveCredential('审计凭证一')
  await expect(credentialNotices.first()).toBeVisible({ timeout: 10_000 })
  const firstVisibleAt = Date.now()
  await saveCredential('审计凭证二')
  const secondSavedAt = Date.now()
  await expect(credentialNotices).toHaveCount(1, { timeout: 10_000 })
  const countAtSecondSave = await credentialNotices.count()
  await screenshot(window, 'LOCAL-DEBT-004-toast-merge-1280.png')
  expect(countAtSecondSave).toBe(1)

  // 不同文案互不吞没（可选探针）：凭证提示仍在时触发「已设为默认模型」提示
  let differentCopyObserved = false
  let differentCopyDeltaMs: number | null = null
  const setDefaultButton = window.getByRole('button', { name: /设为默认/ }).first()
  if (await setDefaultButton.isVisible().catch(() => false)) {
    try {
      await setDefaultButton.click()
      await expect(
        window.locator('.ant-message-notice').filter({ hasText: '已设为默认模型' }).first()
      ).toBeVisible({ timeout: Math.max(500, 3_500 - (Date.now() - secondSavedAt)) })
      differentCopyDeltaMs = Date.now() - secondSavedAt
      differentCopyObserved =
        (await credentialNotices.count()) === 1 &&
        (await window
          .locator('.ant-message-notice')
          .filter({ hasText: '已设为默认模型' })
          .count()) === 1 &&
        differentCopyDeltaMs <= 3_500
      if (differentCopyObserved) {
        await screenshot(window, 'LOCAL-DEBT-004-toast-different-copy-1280.png')
      }
    } catch {
      differentCopyObserved = false
    }
  }

  // 无害 Key 零回显（PII/安全 + 提示文案正确性）
  await expect(window.locator('body')).not.toContainText(HARMLESS_KEY)

  writeFileSync(
    path.join(AUDIT_ROOT, 'toast-merge.json'),
    `${JSON.stringify(
      {
        feature: '006-ux-debt-polish',
        checkpoint: 'LOCAL-DEBT-003 / LOCAL-DEBT-004',
        generatedAt: new Date().toISOString(),
        method:
          '真实 Electron + 真实引擎（隔离 XDG_CONFIG_HOME）；连续两次保存同文案凭证，统计 .ant-message-notice 节点数；可选：同窗期触发另一文案提示',
        sectionHint,
        staleCopyAbsent: !sectionHint.includes('后续提供'),
        sameCopyNoticeCountAfterSecondSave: countAtSecondSave,
        secondSaveWithinFirstToastLifetimeMs: secondSavedAt - firstVisibleAt,
        differentCopyProbe: {
          observed: differentCopyObserved,
          deltaAfterSecondSaveMs: differentCopyDeltaMs
        },
        pass: !sectionHint.includes('后续提供') && countAtSecondSave === 1
      },
      null,
      2
    )}\n`,
    'utf8'
  )
})

test('LOCAL-DEBT-005 / LOCAL-DEBT-006 / SC-004：1024 预览 header title 与 32×32 图片', async ({
  app,
  window
}) => {
  await waitEngineReady(window)
  const workspace = await createTempWorkspace({})
  workspaces.push(workspace)
  await seedFilesWorkspace(workspace)
  await addWorkspaceFiles(window, workspace.path)

  await resizeWindow(app, window, 1024, 768)
  await window.getByLabel('打开工作区文件').click()
  await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
  await expect(window.getByPlaceholder('筛选文件…')).toBeVisible()

  const preview = window.locator('.ric-file-preview')
  await window.locator('.ric-file-tree [data-path="README.md"]').click()
  await expect(preview).toHaveAttribute('data-kind', 'text')
  await expect(preview.locator('.ric-file-preview__meta')).toBeHidden()
  const header = preview.locator('.ric-file-preview__header')
  const textTitle = await header.getAttribute('title')
  expect(textTitle).toMatch(/\d+(?:\.\d+)? (?:B|KB) · 修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  await screenshot(window, 'LOCAL-DEBT-005-preview-title-1024.png')

  // 32×32 图片：既有 naturalWidth>0 保持 + 尺寸契约
  await window.getByRole('button', { name: '切换文件树' }).click()
  const treeOverlay = window.getByTestId('file-tree-overlay')
  await expect(treeOverlay).toBeVisible()
  await treeOverlay.locator('[data-path="image.png"]').click()
  await expect(treeOverlay).toHaveCount(0)
  await expect(preview).toHaveAttribute('data-kind', 'image')
  const image = preview.locator('img.ric-file-preview__image')
  await expect(image).toBeVisible()
  await expect
    .poll(async () =>
      await image.evaluate((node) => (node as unknown as { naturalWidth: number }).naturalWidth)
    )
    .toBeGreaterThan(0)
  const natural = await image.evaluate((node) => {
    const img = node as unknown as { naturalWidth: number; naturalHeight: number }
    return { width: img.naturalWidth, height: img.naturalHeight }
  })
  expect(natural).toEqual({ width: 32, height: 32 })
  const imageTitle = await header.getAttribute('title')
  expect(imageTitle).toMatch(/· 修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  await screenshot(window, 'LOCAL-DEBT-006-image-1024.png')

  // ≥560px：实测受容器查询约束（1280/1920 均测量；容器最大宽度见 layout.ts）
  const wideProbe: Array<{ windowWidth: number; containerWidth: number; metaVisible: boolean }> = []
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 }
  ]) {
    await resizeWindow(app, window, size.width, size.height)
    const containerWidth = await window
      .locator('.ric-chat__preview')
      .evaluate((node) => node.getBoundingClientRect().width)
    const metaVisible = await preview.locator('.ric-file-preview__meta').isVisible()
    wideProbe.push({ windowWidth: size.width, containerWidth, metaVisible })
  }
  // 诊断（非用户可达态）：强制容器 >560 验证 CSS 断点语义
  const forcedProbe = await window.evaluate(() => {
    const scope = document.querySelector('.ric-chat__preview') as HTMLElement | null
    const meta = document.querySelector('.ric-file-preview__meta') as HTMLElement | null
    if (scope === null || meta === null) {
      return null
    }
    const original = scope.style.width
    scope.style.width = '700px'
    const visible = getComputedStyle(meta).display !== 'none'
    scope.style.width = original
    return { forcedWidth: 700, metaVisible: visible }
  })
  writeFileSync(
    path.join(AUDIT_ROOT, 'preview-wide-probe.json'),
    `${JSON.stringify(
      {
        feature: '006-ux-debt-polish',
        checkpoint: 'LOCAL-DEBT-005 宽档 meta 可见性探针',
        generatedAt: new Date().toISOString(),
        note:
          '真实 Electron 实测 1280/1920 容器宽度与 meta 可见性；forcedProbe 仅用于验证 @container 断点语义（非用户可达态）',
        wideProbe,
        forcedProbe
      },
      null,
      2
    )}\n`,
    'utf8'
  )

  writeFileSync(
    path.join(AUDIT_ROOT, 'preview-audit.json'),
    `${JSON.stringify(
      {
        feature: '006-ux-debt-polish',
        checkpoint: 'LOCAL-DEBT-005 / LOCAL-DEBT-006 / SC-004',
        generatedAt: new Date().toISOString(),
        viewport: { narrow: '1024x768', wideProbe: '1280x800 / 1920x1080' },
        previewHeaderTitle: { text: textTitle, image: imageTitle },
        narrowMetaHidden: true,
        wideMetaVisible: wideProbe.every((entry) => entry.metaVisible),
        wideProbe,
        forcedProbe,
        image: { naturalWidth: natural.width, naturalHeight: natural.height, fixture: 'PNG_32X32_BYTES' },
        pass:
          textTitle !== null &&
          /\d+(?:\.\d+)? (?:B|KB) · 修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(textTitle) &&
          natural.width === 32 &&
          natural.height === 32
      },
      null,
      2
    )}\n`,
    'utf8'
  )
})
