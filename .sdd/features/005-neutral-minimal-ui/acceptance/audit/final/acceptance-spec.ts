import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, statSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect, launchElectronApp, stopElectronApp } from '../e2e/fixtures/app'
import { allocateFreePort } from '../e2e/fixtures/engine'
import { createMockModelServer, type MockModelServer } from '../e2e/fixtures/mock-model-server'
import { computeWorkbenchLayout } from '../src/renderer/app-shell/layout'

test.describe.configure({ mode: 'serial' })
test.setTimeout(900_000)

const CONFIG_ROOT = mkdtempSync(path.join(tmpdir(), 'riccon-final-config-'))
mkdirSync(path.join(CONFIG_ROOT, 'opencode'), { recursive: true })
function writeEngineConfig(baseURL: string): void {
  writeFileSync(path.join(CONFIG_ROOT, 'opencode', 'opencode.json'), `${JSON.stringify({
    $schema: 'https://opencode.ai/config.json', model: 'riccon-mock/echo',
    permissions: [{ action: 'read', resource: '*', effect: 'allow' }],
    providers: { 'riccon-mock': { name: 'Riccon Mock', package: '@opencode/ai/providers/openai-compatible', settings: { baseURL }, models: { echo: { name: 'Echo', limit: { context: 128000, output: 4096 } } } } }
  }, null, 2)}\n`, 'utf8')
}
let mock: MockModelServer | null = null
test.beforeAll(async () => { mock = await createMockModelServer(); writeEngineConfig(mock.baseURL) })
test.afterAll(async () => { if (mock) await mock.close().catch(() => undefined); await rm(CONFIG_ROOT, { recursive: true, force: true }).catch(() => undefined) })
test.use({ extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT } })

const repoRoot = path.resolve(__dirname, '../../..')
const finalDir = path.join(repoRoot, '.sdd/features/005-neutral-minimal-ui/acceptance/audit/final')

async function waitEngineReady(window: Page): Promise<void> {
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 60_000 })
}
async function resize(app: ElectronApplication, window: Page, width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => { BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height) }, { width, height })
  await expect.poll(async () => await window.evaluate(() => (globalThis as unknown as { innerWidth: number }).innerWidth), { timeout: 10_000 }).toBe(width)
  await window.waitForTimeout(200)
}
async function waitConnectionSettled(window: Page): Promise<void> {
  await expect(window.getByTestId('connection-banner')).toBeHidden({ timeout: 20_000 })
}
async function waitModelsLoaded(window: Page): Promise<void> {
  await expect(window.getByTestId('home-model-chip')).not.toContainText('无可用模型', { timeout: 20_000 })
}
async function shot(window: Page, name: string): Promise<string> {
  const target = path.join(finalDir, name)
  await window.screenshot({ path: target, scale: 'css' })
  return target
}
async function renameActive(window: Page, title: string): Promise<void> {
  await window.locator('.ric-session__more').first().click()
  await window.getByRole('menuitem', { name: '重命名' }).click()
  await window.getByLabel('会话标题').fill(title)
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })
  await expect(window.getByTestId('session-item').filter({ hasText: title })).toBeVisible({ timeout: 20_000 })
}
async function sendFromHome(window: Page, text: string): Promise<void> {
  const input = window.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
  await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 30_000 })
  await expect(window.locator('[data-testid="message-item"][data-role="assistant"]').first()).toBeVisible({ timeout: 30_000 })
}
async function activeInfo(window: Page): Promise<Record<string, unknown>> {
  return await window.evaluate(() => {
    const doc = (globalThis as unknown as { document: Document }).document
    const el = doc.activeElement
    return { label: el?.getAttribute('aria-label') ?? null, inSettings: el?.closest('[data-testid="settings-modal"]') !== null }
  })
}

async function scanAA(window: Page, rootSelector: string, includeDisabled: boolean): Promise<Record<string, unknown>> {
  await window.waitForTimeout(400)
  return await window.evaluate((input) => {
    const doc = (globalThis as unknown as { document: Document }).document
    type RGBA = { r: number; g: number; b: number; a: number }
    const parse = (v: string): RGBA => { const m = v.match(/rgba?\(([^)]+)\)/); const p = (m?.[1] ?? '0,0,0').split(',').map(Number); return { r: p[0] ?? 0, g: p[1] ?? 0, b: p[2] ?? 0, a: p.length > 3 ? (p[3] ?? 1) : 1 } }
    const over = (fg: RGBA, bg: RGBA): RGBA => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 })
    const lum = (c: RGBA): number => { const f = (v: number): number => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
    const ratio = (a: RGBA, b: RGBA): number => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const bgOf = (el: Element): { bg: RGBA; image: boolean } => {
      let acc: RGBA = { r: 255, g: 255, b: 255, a: 1 }; let image = false
      const stack: Element[] = []; let cur: Element | null = el
      while (cur !== null) { stack.push(cur); cur = cur.parentElement }
      for (let i = stack.length - 1; i >= 0; i -= 1) { const st = getComputedStyle(stack[i] as Element); if (st.backgroundImage !== 'none') image = true; const c = parse(st.backgroundColor); if (c.a > 0) acc = over(c, acc) }
      return { bg: acc, image }
    }
    const opacityOf = (el: Element): number => { let o = 1; let cur: Element | null = el; while (cur !== null) { o *= Number.parseFloat(getComputedStyle(cur).opacity || '1'); cur = cur.parentElement } return o }
    const baseExclude = '[aria-hidden="true"], .ric-visually-hidden'
    const disabledExclude = '[disabled], [aria-disabled="true"], .ant-btn-disabled, .ant-select-disabled, .ant-input-disabled, .ant-checkbox-disabled, .ant-radio-disabled, .ant-switch-disabled, .ant-typography-disabled'
    const exclude = input.includeDisabled ? baseExclude : `${baseExclude}, ${disabledExclude}`
    const root = doc.querySelector(input.rootSelector)
    if (root === null) return { error: `root not found: ${input.rootSelector}` }
    const violations: Array<Record<string, unknown>> = []
    const unverifiable: Array<Record<string, unknown>> = []
    let scanned = 0
    const walk = (node: Node): void => {
      for (let cur: Node | null = node; cur !== null; cur = cur.nextSibling) {
        if (cur.nodeType === Node.TEXT_NODE) {
          const text = (cur.nodeValue ?? '').trim(); const el = cur.parentElement
          if (text.length > 0 && el !== null) {
            const tag = el.tagName.toUpperCase()
            if (tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'TEMPLATE' && tag !== 'NOSCRIPT') {
              const style = getComputedStyle(el)
              if (el.closest(exclude) === null && style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0) {
                const { bg, image } = bgOf(el)
                if (image) unverifiable.push({ text: text.slice(0, 32), cls: typeof el.className === 'string' ? el.className : '' })
                else {
                  const fg = parse(style.color); const blended = over({ ...fg, a: fg.a * opacityOf(el) }, bg)
                  const rr = ratio(blended, bg); const size = Number.parseFloat(style.fontSize); const weight = Number.parseFloat(style.fontWeight)
                  const large = size >= 24 || (size >= 18.66 && weight >= 700)
                  scanned += 1
                  if (rr < (large ? 3 : 4.5) - 0.005) violations.push({ text: text.slice(0, 40), cls: typeof el.className === 'string' ? el.className : '', ratio: Math.round(rr * 100) / 100, size, weight, color: style.color, bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})` })
                }
              }
            }
          }
        }
        if (cur.firstChild !== null) walk(cur.firstChild)
      }
    }
    walk(root.firstChild)
    return { root: input.rootSelector, includeDisabled: input.includeDisabled, scanned, violations, unverifiable }
  }, { rootSelector, includeDisabled })
}

function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

test('FINAL ACCEPTANCE：005 全量验收（最终代码，重拍截图）', async ({ app, window, userDataDir, stateDir }) => {
  const report: Record<string, unknown> = { screenshots: [], checks: {} }
  let currentApp: ElectronApplication | null = null
  const runId = Date.now()
  const acceptanceRoot = path.join('D:\\riccon-acceptance-tmp', `run-${runId}`)
  await mkdir(path.join(acceptanceRoot, 'src'), { recursive: true })
  await writeFile(path.join(acceptanceRoot, 'opencode.json'), `${JSON.stringify({
    $schema: 'https://opencode.ai/config.json', model: 'riccon-mock/echo',
    permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
    providers: { 'riccon-mock': { name: 'Riccon Mock', package: '@opencode/ai/providers/openai-compatible', settings: { baseURL: mock?.baseURL ?? '' }, models: { echo: { name: 'Echo', limit: { context: 128000, output: 4096 } } } } }
  }, null, 2)}\n`, 'utf8')
  await writeFile(path.join(acceptanceRoot, 'README.md'), '# 验收\npreview line one\npreview line two\n', 'utf8')
  await writeFile(path.join(acceptanceRoot, 'src', 'app.ts'), 'export const app = 1\n', 'utf8')
  const wsName = path.basename(acceptanceRoot)
  try {
    await mkdir(finalDir, { recursive: true })
    await waitEngineReady(window)
    await resize(app, window, 1280, 800)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await waitModelsLoaded(window)
    await waitConnectionSettled(window)

    // ---- 主页 ----
    report.checks['home'] = await window.evaluate(() => {
      const doc = (globalThis as unknown as { document: Document }).document
      const topbar = doc.querySelector('[data-testid="workbench-topbar"]')
      const sidebar = doc.querySelector('.ric-sidebar')
      let fontFace = 0
      for (const sheet of Array.from(doc.styleSheets)) { try { for (const rule of Array.from((sheet as CSSStyleSheet).cssRules)) { if (rule.constructor.name === 'CSSFontFaceRule') fontFace += 1 } } catch { /* noop */ } }
      return {
        suggestions: doc.querySelectorAll('[data-testid="suggestion-card"]').length,
        greeting: doc.querySelector('.ric-home__greeting')?.textContent ?? null,
        brandInSidebar: sidebar?.textContent?.includes('Riccon Studio') ?? false,
        brandInTopbar: topbar?.textContent?.includes('Riccon Studio') ?? false,
        contextOpen: doc.querySelector('.ric-workspace')?.getAttribute('data-context-open'),
        qoder: doc.documentElement.outerHTML.toLowerCase().includes('qoder'),
        fontFace,
        fontResources: (globalThis as unknown as { performance: Performance }).performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\.(woff2?|ttf|otf)$/i.test(n))
      }
    })
    report.checks['aaHome'] = await scanAA(window, 'body', false)
    await window.getByTestId('suggestion-card').filter({ hasText: '解释这个代码库' }).click()
    report.checks['suggestion'] = { value: await window.getByLabel('消息输入').inputValue(), focus: await activeInfo(window) }
    await window.getByLabel('消息输入').fill('')
    report.screenshots.push(await shot(window, 'home-1280.png'))

    // ---- scratch：两条会话 + 重启 ----
    await sendFromHome(window, '验收第一条临时消息')
    await renameActive(window, '验收临时甲')
    await stopElectronApp(app, stateDir)
    currentApp = await launchElectronApp({ userDataDir, stateDir, enginePort: await allocateFreePort(), extraEnv: { XDG_CONFIG_HOME: CONFIG_ROOT } })
    window = await currentApp.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await waitEngineReady(window)
    await resize(currentApp, window, 1280, 800)
    await expect(window.getByTestId('home')).toBeVisible({ timeout: 20_000 })
    await waitModelsLoaded(window)
    await waitConnectionSettled(window)
    report.checks['restartHome'] = true
    report.checks['scratchVisibleAfterRestart'] = await window.getByTestId('session-item').filter({ hasText: '验收临时甲' }).isVisible()
    await sendFromHome(window, '验收第二条临时消息')
    await renameActive(window, '验收临时乙')
    await expect(window.getByTestId('session-item').filter({ hasText: '验收临时甲' })).toBeVisible({ timeout: 20_000 })
    report.checks['scratchRecent'] = {
      sessions: await window.getByTestId('session-item').evaluateAll((nodes: Array<{ getAttribute(n: string): string | null }>) => nodes.map((n) => n.getAttribute('data-session-title'))),
      switcher: await window.getByTestId('scratch-workspace-item').evaluateAll((nodes: Array<{ textContent: string | null }>) => nodes.map((n) => (n.textContent ?? '').trim()))
    }
    report.screenshots.push(await shot(window, 'scratch-recent-1280.png'))

    // ---- 真实验收工作空间 + T049 ----
    expect(await window.evaluate(async (target) => await (globalThis as unknown as { riccon: { workspaces: { add(i: { path: string }): Promise<unknown> } } }).riccon.workspaces.add({ path: target }), acceptanceRoot)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await waitConnectionSettled(window)
    await window.getByTestId('workspace-item').filter({ hasText: wsName }).click()
    await expect(window.getByTestId('workspace-item').filter({ hasText: wsName })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
    await expect
      .poll(async () => await window.evaluate(() => Array.from((globalThis as unknown as { document: Document }).document.querySelectorAll('[data-testid="scratch-workspace-item"]')).map((el) => (el.textContent ?? '').trim())), { timeout: 20_000, intervals: [300] })
      .toContain('验收临时甲')
    report.checks['t049'] = await window.evaluate(async () => {
      const doc = (globalThis as unknown as { document: Document }).document
      const labels = Array.from(doc.querySelectorAll('[data-testid="scratch-workspace-item"]')).map((el) => (el.textContent ?? '').trim())
      const html = doc.documentElement.outerHTML
      const bridge = (globalThis as unknown as { riccon: { workspaces: { getState(): Promise<{ scratchWorkspaces: Array<{ path: string }> }> }; chat: { listSessions(i: { directory: string }): Promise<{ items: Array<{ title: string }> }> } } }).riccon
      const state = await bridge.workspaces.getState()
      const engineTitles: string[] = []
      for (const w of state.scratchWorkspaces) { const page = await bridge.chat.listSessions({ directory: w.path }); engineTitles.push(page.items[0]?.title ?? '(none)') }
      return { labels, engineTitles, hasPath: /scratch[\\\\/]+20\\d\\d-/.test(html) }
    })

    // ---- 会话：权限/工具/流式 + 截图 ----
    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill('验收会话')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(window.getByTestId('chat-pane')).toBeVisible({ timeout: 20_000 })
    await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })
    mock?.reset()
    mock?.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo acceptance' } })
    mock?.enqueue({ kind: 'text', text: '验收工具完成' })
    const composer = window.getByLabel('消息输入')
    await composer.fill('触发验收权限卡')
    await composer.press('Enter')
    await expect(window.getByTestId('permission-card')).toBeVisible({ timeout: 30_000 })
    await expect(window.getByTestId('composer-stop')).toBeVisible()
    await expect(window.getByTestId('composer-send')).toHaveCount(0)
    await expect(window.getByLabel('队列投递')).toBeVisible()
    await expect(window.getByLabel('插话投递')).toBeVisible()
    await expect(window.locator('[data-part="tool"]').first()).toBeVisible({ timeout: 20_000 })
    report.checks['busy'] = { pill: await window.getByTestId('session-status-pill').textContent() }
    report.checks['aaChatBusy'] = await scanAA(window, 'body', false)
    await window.getByRole('button', { name: '收起上下文面板' }).click()
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'false')
    report.screenshots.push(await shot(window, 'chat-1280.png'))
    await window.getByLabel('权限允许一次').click()
    await expect(window.getByText('已处理 · 1 个工具活动')).toBeVisible({ timeout: 30_000 })
    await expect(window.locator('[data-testid="message-item"][data-role="assistant"]').filter({ hasText: '验收工具完成' })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('button', { name: '展开上下文面板' }).click()
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'true')
    report.checks['contextSource'] = await window.locator('.ric-context__source').first().textContent()
    report.checks['aaChatSettled'] = await scanAA(window, 'body', false)
    report.checks['column720'] = await window.evaluate(() => {
      const doc = (globalThis as unknown as { document: Document }).document
      const el = doc.querySelector('.ric-messages__inner, .ric-messages__plain') as Element | null
      const composerEl = doc.querySelector('.ric-composer') as Element | null
      return { messageMax: el ? getComputedStyle(el).maxWidth : null, composerMax: composerEl ? getComputedStyle(composerEl).maxWidth : null }
    })
    report.screenshots.push(await shot(window, 'chat-context-1280.png'))

    // ---- 设置 ----
    await window.getByRole('button', { name: '设置', exact: true }).click()
    const modal = window.getByTestId('settings-modal')
    await expect(modal).toBeVisible()
    await expect.poll(async () => (await activeInfo(window)).inSettings, { timeout: 5_000 }).toBe(true)
    const nav = window.getByTestId('settings-nav')
    report.checks['settings'] = {
      dialogCount: await window.getByRole('dialog', { name: '设置' }).count(),
      nav: await nav.getByRole('button').evaluateAll((nodes: Array<{ textContent: string | null }>) => nodes.map((n) => (n.textContent ?? '').trim()))
    }
    report.checks['aaSettingsEngine'] = await scanAA(window, '[data-testid="settings-modal"]', false)
    await nav.getByRole('button', { name: '模型' }).click()
    await expect(window.getByTestId('provider-row').first()).toBeVisible({ timeout: 30_000 })
    await expect(window.getByTestId('model-item').first()).toBeVisible({ timeout: 30_000 }).catch(() => undefined)
    await window.waitForTimeout(600)
    report.checks['aaSettingsModels'] = await scanAA(window, '[data-testid="settings-modal"]', false)
    report.checks['aaProviderRows'] = await scanAA(window, '[data-testid="provider-list"]', true)
    report.checks['providerTags'] = await window.evaluate(() => {
      const doc = (globalThis as unknown as { document: Document }).document
      const parse = (v: string): { rgb: [number, number, number] } => { const m = v.match(/rgba?\(([^)]+)\)/); const p = (m?.[1] ?? '0,0,0').split(',').map(Number); return { rgb: [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0] } }
      const lum = (c: [number, number, number]): number => { const f = (v: number): number => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
      const ratio = (a: [number, number, number], b: [number, number, number]): number => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
      return Array.from(doc.querySelectorAll('[data-testid="provider-row"] [data-testid="provider-status"]')).map((el) => {
        const st = getComputedStyle(el); const fg = parse(st.color).rgb; const bg = parse(st.backgroundColor).rgb
        return { text: (el.textContent ?? '').trim(), cls: el.className, ratio: Math.round(ratio(fg, bg) * 100) / 100 }
      })
    })
    await window.screenshot({ path: path.join(finalDir, 'settings-1280.png'), scale: 'css' })
    report.screenshots.push(path.join(finalDir, 'settings-1280.png'))
    await window.keyboard.press('Escape')
    report.checks['settings']['escClosed'] = await expect(modal).toBeHidden({ timeout: 5_000 }).then(() => true).catch(() => false)
    report.checks['settings']['focusAfterClose'] = await activeInfo(window)
    await currentApp.evaluate(({ Menu, BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows()[0]
      const menu = Menu.getApplicationMenu()
      const walk = (items: Array<{ label?: string; submenu?: { items: unknown[] }; click?: unknown }>): boolean => {
        for (const item of items) {
          const submenu = item.submenu as { items: Array<never> } | null | undefined
          if (submenu !== null && submenu !== undefined && walk(submenu.items)) return true
          if (typeof item.label === 'string' && item.label.includes('打开设置')) {
            const click = item.click as ((m: unknown, w: unknown, e: unknown) => void) | undefined
            if (typeof click === 'function') { click(item, target, {}); return true }
          }
        }
        return false
      }
      walk((menu?.items ?? []) as never)
    })
    await expect(modal).toBeVisible({ timeout: 10_000 })
    await expect.poll(async () => (await activeInfo(window)).inSettings, { timeout: 5_000 }).toBe(true)
    report.checks['settings']['menuEntry'] = true
    await window.keyboard.press('Escape')
    await expect(modal).toBeHidden({ timeout: 5_000 })

    // ---- 文件 / 断点 / 覆盖树 / <1000 / 1024 / 960 ----
    await resize(currentApp, window, 1920, 1080)
    await window.getByRole('button', { name: '打开工作区文件' }).click()
    await expect(window.locator('.ric-file-tree').first()).toBeVisible({ timeout: 15_000 })
    await window.locator('.ric-file-tree').first().locator('[data-path="README.md"]').click()
    await expect(window.getByTestId('preview-column')).toBeVisible()
    const measure = async (): Promise<Record<string, unknown>> => await window.evaluate(() => {
      const doc = (globalThis as unknown as { document: Document }).document
      const rect = (sel: string): { width: number } | null => { const el = doc.querySelector(sel); return el === null ? null : { width: el.getBoundingClientRect().width } }
      const wa = doc.querySelector('.ric-workspace')
      return {
        sidebar: rect('.ric-sidebar'), chat: rect('[data-testid="chat-column"]'), preview: rect('[data-testid="preview-column"]'), tree: rect('[data-testid="file-tree-column"]'),
        sidebarMode: wa?.getAttribute('data-layout-sidebar'), treeMode: wa?.getAttribute('data-file-tree-mode'), previewWidth: wa?.getAttribute('data-preview-width'),
        statusbar: doc.querySelector('[data-testid="preview-statusbar"]')?.textContent ?? null,
        header: doc.querySelector('.ric-file-preview__header')?.textContent ?? null,
        scrollWidth: doc.documentElement.scrollWidth,
        innerWidth: (globalThis as unknown as { innerWidth: number }).innerWidth
      }
    })
    report.checks['files1920'] = await measure()
    report.screenshots.push(await shot(window, 'files-1920.png'))
    const widths: Record<string, unknown> = {}
    for (const w of [1560, 1464, 1248, 1024] as const) { await resize(currentApp, window, w, 800); await window.waitForTimeout(350); widths[String(w)] = await measure() }
    report.checks['breakpoints'] = widths
    await resize(currentApp, window, 1280, 800)
    await window.waitForTimeout(350)
    report.checks['files1280'] = await measure()
    report.checks['aaFiles1280'] = await scanAA(window, 'body', false)
    report.screenshots.push(await shot(window, 'files-1280.png'))
    await window.getByRole('button', { name: '切换文件树' }).click()
    await expect(window.getByTestId('file-tree-overlay')).toBeVisible()
    report.screenshots.push(await shot(window, 'files-overlay-1280.png'))
    await window.keyboard.press('Escape')
    await expect(window.getByTestId('file-tree-overlay')).toHaveCount(0)
    report.checks['overlayFocus'] = await window.evaluate(() => (globalThis as unknown as { document: Document }).document.activeElement?.getAttribute('aria-label'))
    await resize(currentApp, window, 960, 640)
    await expect(window.getByText('窗口过窄，预览已关闭')).toBeVisible({ timeout: 10_000 })
    await expect(window.getByTestId('preview-column')).toHaveCount(0)
    await expect(window.getByText('窗口过窄，预览已关闭')).toBeHidden({ timeout: 8_000 })
    await window.locator('.ric-file-tree').first().locator('[data-path="README.md"]').click()
    await expect(window.getByText('窗口过窄，请扩大窗口后再打开预览')).toBeVisible({ timeout: 10_000 })
    await expect(window.getByTestId('preview-column')).toHaveCount(0)
    await window.waitForTimeout(350)
    report.screenshots.push(await shot(window, 'preview-blocked-960.png'))
    report.checks['blocked960'] = { previewCount: await window.getByTestId('preview-column').count() }
    await expect(window.getByText('窗口过窄，请扩大窗口后再打开预览')).toBeHidden({ timeout: 8_000 })
    await resize(currentApp, window, 1024, 768)
    await window.waitForTimeout(400)
    report.checks['files1024'] = await measure()
    report.checks['t050'] = await window.evaluate(() => {
      const doc = (globalThis as unknown as { document: Document }).document
      const selectors = doc.querySelector('.ric-composer__selectors') as HTMLElement | null
      const hintEl = doc.querySelector('.ric-composer__hint') as HTMLElement | null
      const toolbar = doc.querySelector('.ric-composer__toolbar') as HTMLElement | null
      return {
        chat: doc.querySelector('[data-testid="chat-column"]')?.getBoundingClientRect().width ?? 0,
        hintDisplay: hintEl === null ? null : getComputedStyle(hintEl).display,
        wrap: toolbar === null ? null : getComputedStyle(toolbar).flexWrap,
        scrollWidth: selectors?.scrollWidth ?? null,
        clientWidth: selectors?.clientWidth ?? null,
        docScrollWidth: doc.documentElement.scrollWidth,
        innerWidth: (globalThis as unknown as { innerWidth: number }).innerWidth
      }
    })
    // 先截取干净的 files-1024（无下拉/无焦点环），再做控件可点检查
    report.screenshots.push(await shot(window, 'files-1024.png'))
    const selects = window.locator('.ric-composer__selectors .ant-select')
    await selects.first().click()
    report.checks['t050']['modelDropdown'] = await window.locator('.ant-select-dropdown:visible').count()
    await window.keyboard.press('Escape')
    await expect(window.locator('.ant-select-dropdown:visible')).toHaveCount(0, { timeout: 5_000 })
    await selects.last().click()
    report.checks['t050']['agentDropdown'] = await window.locator('.ant-select-dropdown:visible').count()
    await window.keyboard.press('Escape')
    await expect(window.locator('.ant-select-dropdown:visible')).toHaveCount(0, { timeout: 5_000 })
    await window.locator('[data-testid="chat-column"]').click({ position: { x: 40, y: 32 } }).catch(() => undefined)
    await resize(currentApp, window, 960, 640)
    await window.waitForTimeout(400)
    await window.locator('[data-testid="chat-column"]').click({ position: { x: 40, y: 32 } }).catch(() => undefined)
    await window.waitForTimeout(200)
    report.checks['files960'] = await measure()
    report.screenshots.push(await shot(window, 'files-960.png'))

    // ---- 浅色 / reduced-motion / 性能 / PII ----
    await resize(currentApp, window, 1280, 800)
    await window.emulateMedia({ reducedMotion: 'reduce' })
    report.checks['reducedMotion'] = await window.evaluate(() => getComputedStyle((globalThis as unknown as { document: Document }).document.documentElement).getPropertyValue('--ric-motion').trim())
    await window.emulateMedia({ reducedMotion: 'no-preference' })
    report.checks['darkTheme'] = await currentApp.evaluate(async ({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; return nativeTheme.shouldUseDarkColors })
    await window.waitForTimeout(250)
    report.checks['darkBodyBg'] = await window.evaluate(() => getComputedStyle((globalThis as unknown as { document: Document }).document.body).backgroundColor)
    await currentApp.evaluate(async ({ nativeTheme }) => { nativeTheme.themeSource = 'system' })

    const widthsSample = [1000, 1248, 1464, 1560, 1784, 1920] as const
    const t0 = performance.now()
    for (let i = 0; i < 1000; i += 1) computeWorkbenchLayout(widthsSample[i % 6] as number, { previewActive: true, isHome: false })
    const total = performance.now() - t0
    report.checks['layoutPerf'] = { iterations: 1000, totalMs: Math.round(total * 1000) / 1000, avgMs: Math.round((total / 1000) * 10000) / 10000, targetMs: 16, pass: total / 1000 <= 16 }
    report.checks['scratchAggregationMs'] = await window.evaluate(async () => {
      const bridge = (globalThis as unknown as { riccon: { workspaces: { getState(): Promise<{ scratchWorkspaces: Array<{ path: string }> }> }; chat: { listSessions(i: { directory: string }): Promise<unknown> } } }).riccon
      const state = await bridge.workspaces.getState()
      const dirs = state.scratchWorkspaces.map((w) => w.path)
      const start = performance.now()
      await Promise.all(dirs.map(async (dir) => await bridge.chat.listSessions({ directory: dir })))
      return { dirs: dirs.length, ms: Math.round((performance.now() - start) * 10) / 10 }
    })
    const domHtml = await window.evaluate(() => (globalThis as unknown as { document: Document }).document.documentElement.outerHTML)
    report.checks['pii'] = {
      homePath: domHtml.includes(homedir()) || /C:\\\\Users\\\\/i.test(domHtml),
      email: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/.test(domHtml),
      scratchLeak: /scratch-workspaces|scratch\\\\+20\\d\\d-/i.test(domHtml),
      allowedPathPresent: domHtml.includes(acceptanceRoot)
    }
  } finally {
    mock?.reset()
    if (currentApp !== null) await stopElectronApp(currentApp, stateDir).catch(() => undefined)
    await rm(acceptanceRoot, { recursive: true, force: true }).catch(() => undefined)
  }

  const manifest = report.screenshots.map((file) => ({ file: path.basename(file as string), ...pngSize(file as string), bytes: statSync(file as string).size }))
  report.screenshotManifest = manifest
  writeFileSync(path.join(finalDir, 'acceptance-run.json'), JSON.stringify(report, null, 2))
  console.log('FINAL-RESULTS=' + JSON.stringify(report, null, 2))
})
