import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import { isProcessAlive, waitForEnginePid } from './fixtures/engine'
import { createMockModelServer, type MockModelServer } from './fixtures/mock-model-server'
import { createTempWorkspace } from './fixtures/workspace'
import { collectTextContrastViolations, formatContrastViolations } from './fixtures/contrast'

/**
 * US6 视觉与键盘验收（T041，SC-017/SC-018）：
 * 1280×800 / 1024×768 / 960×640 三档截图；关键状态（empty/permission/tool running/error）；
 * 键盘主流程（Tab 顺序/焦点环/Esc 关闭浮层）；对比度自检（WCAG AA）。
 * 截图落 .sdd/features/002-workspace-chat-core/acceptance/（预审；最终 auditor 复核）。
 * 不使用 Qoder 素材；仅操作本测试临时 XDG 引擎。
 */

test.describe.configure({ mode: 'serial' })

interface BridgeWindow {
  riccon: {
    workspaces: { add(input: { path: string }): Promise<unknown> }
  }
}

// e2e/ → desktop → apps → repo 根
const acceptanceDir = path.resolve(
  __dirname,
  '../../../.sdd/features/002-workspace-chat-core/acceptance'
)

const pendingCleanups: Array<() => Promise<void>> = []

async function retryCleanup(task: () => Promise<void>, attempts = 20): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await task()
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}

test.afterAll(async () => {
  for (const cleanup of pendingCleanups.splice(0)) {
    await retryCleanup(cleanup)
  }
})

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
          const view = globalThis as unknown as { innerWidth: number; innerHeight: number }
          return { width: view.innerWidth, height: view.innerHeight }
        }),
      { timeout: 10_000, intervals: [100] }
    )
    .toMatchObject({ width })
  await window.waitForTimeout(120)
}

async function screenshot(window: Page, name: string): Promise<void> {
  await window.screenshot({ path: path.join(acceptanceDir, name) })
}

async function waitEngineReady(window: Page, timeout = 45_000): Promise<void> {
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout })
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

async function createSessionViaUi(window: Page, title: string): Promise<void> {
  await window.getByRole('button', { name: '新建会话' }).click()
  await window.getByLabel('会话标题').fill(title)
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(window.getByTestId('session-item').filter({ hasText: title })).toBeVisible()
  // 证据质量（T048）：Modal 关闭动画结束后再截图，避免 1280-empty 含新建弹窗
  await expect(window.locator('.ant-modal')).toBeHidden({ timeout: 10_000 })
}

/** 连接横幅消失（connected）后再截图，避免与顶栏“引擎就绪”矛盾。 */
async function waitConnectionSettled(window: Page): Promise<void> {
  await expect(window.getByTestId('connection-banner')).toBeHidden({ timeout: 15_000 })
}

async function toggleContextRail(window: Page, expectOpen: boolean): Promise<void> {
  const context = window.locator('.ric-context')
  if (expectOpen) {
    await window.getByTestId('context-rail-toggle').click()
    await expect(context).toHaveAttribute('data-open', 'true')
    await expect(window.getByRole('button', { name: '收起上下文面板' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
  } else {
    await window.getByRole('button', { name: '收起上下文面板' }).click()
    await expect(context).toHaveAttribute('data-open', 'false')
    await expect(window.getByTestId('context-rail-toggle')).toHaveAttribute(
      'aria-expanded',
      'false'
    )
  }
}

async function sendMessage(window: Page, text: string): Promise<void> {
  const input = window.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
}

interface ContrastProbe {
  ratio: number
  label: string
}

async function checkContrast(
  window: Page,
  selectors: Array<{ selector: string; label: string; pseudo?: string }>
): Promise<ContrastProbe[]> {
  return await window.evaluate((items) => {
    interface ElementLike {
      parentElement: ElementLike | null
    }
    const view = globalThis as unknown as {
      document: { querySelector(selector: string): ElementLike | null }
      getComputedStyle(element: unknown, pseudo?: string): { color: string; backgroundColor: string }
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
    const effectiveBackground = (element: ElementLike): [number, number, number] => {
      let current: ElementLike | null = element
      while (current !== null) {
        const { rgb, alpha } = parseColor(view.getComputedStyle(current).backgroundColor)
        if (alpha > 0.5) {
          return rgb
        }
        current = current.parentElement
      }
      return [255, 255, 255]
    }
    return items.map(({ selector, label, pseudo }) => {
      const element = view.document.querySelector(selector)
      if (element === null) {
        return { ratio: 0, label }
      }
      const foreground = parseColor(
        pseudo === undefined
          ? view.getComputedStyle(element).color
          : view.getComputedStyle(element, pseudo).color
      ).rgb
      const background = effectiveBackground(element)
      const light = Math.max(luminance(foreground), luminance(background))
      const dark = Math.min(luminance(foreground), luminance(background))
      return { ratio: (light + 0.05) / (dark + 0.05), label }
    })
  }, selectors)
}

test('US7：三档截图/关键状态/键盘焦点/Esc/对比度', async ({ app, window, stateDir }) => {
  test.setTimeout(300_000)
  await mkdir(acceptanceDir, { recursive: true })
  const mock: MockModelServer = await createMockModelServer()
  const workspace = await createTempWorkspace({
    modelServer: { baseURL: mock.baseURL },
    permissions: [{ action: 'shell', resource: '*', effect: 'ask' }]
  })
  pendingCleanups.push(() => workspace.cleanup())
  const workspaceName = path.basename(workspace.path)

  try {
    await waitEngineReady(window)
    expect(
      await window.evaluate(
        async (targetPath) =>
          await (globalThis as unknown as BridgeWindow).riccon.workspaces.add({ path: targetPath }),
        workspace.path
      )
    ).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)

    // 1280×800：空态截图
    await resizeWindow(app, window, 1280, 800)
    await createSessionViaUi(window, '视觉会话')
    await expect(window.getByText('尚无消息')).toBeVisible()
    await expect(workspaceItem(window, workspaceName)).toHaveAttribute('aria-pressed', 'true')
    await expect(window.locator('.ric-context')).toBeVisible()
    await waitConnectionSettled(window)
    await screenshot(window, '1280-empty.png')

    // 基础内容：一轮对话
    mock.enqueue({ kind: 'text', text: '你好，这是视觉基线回复。' })
    await sendMessage(window, '你好')
    await expect(
      window.getByTestId('message-item').filter({ hasText: '视觉基线回复' })
    ).toBeVisible({ timeout: 20_000 })
    await screenshot(window, '1280-main.png')

    // 关键状态：权限卡
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo visual-permission' } })
    mock.enqueue({ kind: 'text', text: '权限后回复' })
    await sendMessage(window, '触发权限')
    await expect(window.getByTestId('permission-card')).toBeVisible({ timeout: 20_000 })
    await screenshot(window, '1280-permission.png')
    await window.getByLabel('权限允许一次').click()

    // 关键状态：工具运行中（sleep 命令留出截图窗口）
    mock.enqueue({
      kind: 'tool-call',
      tool: 'shell',
      input: { command: 'powershell -NoProfile -Command "Start-Sleep -Milliseconds 2500"' }
    })
    mock.enqueue({ kind: 'text', text: '工具执行完毕' })
    await sendMessage(window, '触发运行中工具')
    await expect(window.getByTestId('permission-card')).toBeVisible({ timeout: 20_000 })
    await window.getByLabel('权限允许一次').click()
    await expect(
      window.locator('[data-part="tool"]').filter({ hasText: '运行中' })
    ).toBeVisible({ timeout: 20_000 })
    await screenshot(window, '1280-tool-running.png')
    await expect(
      window.getByTestId('message-item').filter({ hasText: '工具执行完毕' })
    ).toBeVisible({ timeout: 30_000 })

    // 响应式：1024（右栏折叠为窄轨，可手动展开）/ 960（侧栏收起）
    await resizeWindow(app, window, 1024, 768)
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'false', {
      timeout: 10_000
    })
    await expect(window.getByTestId('context-rail-toggle')).toBeVisible()
    await expect(window.getByTestId('context-rail-toggle')).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    await expect(window.locator('.ric-sidebar')).toHaveAttribute('data-open', 'true')
    await screenshot(window, '1024-main.png')

    // T048①：1024 手动展开（窄轨入口 → aria-expanded=true），再收起
    await toggleContextRail(window, true)
    await screenshot(window, '1024-context-open.png')
    await toggleContextRail(window, false)

    await resizeWindow(app, window, 960, 640)
    await expect(window.locator('.ric-context')).toHaveAttribute('data-open', 'false', {
      timeout: 10_000
    })
    await expect(window.getByTestId('context-rail-toggle')).toBeVisible()
    await expect(window.locator('.ric-sidebar')).toHaveAttribute('data-open', 'false', {
      timeout: 10_000
    })
    await screenshot(window, '960-main.png')

    // T048①：960 手动展开上下文（窄轨仍可用），再收起
    await toggleContextRail(window, true)
    await screenshot(window, '960-context-open.png')
    await toggleContextRail(window, false)

    await resizeWindow(app, window, 1280, 800)

    // 键盘与焦点：reload 后从文档起点 Tab（顶栏面板开关 → 侧栏收起）+ 焦点环 2px
    // 005：启动不自动打开上次会话（FR-039(c)）→ 手动打开会话
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    const reopened = window.getByTestId('session-item').filter({ hasText: '视觉会话' })
    await expect(reopened).toBeVisible({ timeout: 20_000 })
    await reopened.click()
    await expect(
      window.getByTestId('message-item').filter({ hasText: '你好，这是视觉基线回复。' })
    ).toBeVisible({ timeout: 20_000 })
    await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: {
          activeElement: { blur(): void } | null
          body: {
            setAttribute(name: string, value: string): void
            removeAttribute(name: string): void
            focus(): void
          }
        }
      }
      // 先 blur 已点击元素（会话项）；临时使 body 可聚焦，确保 Tab 从文档起点开始
      view.document.activeElement?.blur()
      view.document.body.setAttribute('tabindex', '-1')
      view.document.body.focus()
      view.document.body.removeAttribute('tabindex')
    })
    await window.keyboard.press('Tab')
    const firstFocus = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: { activeElement: { getAttribute(name: string): string | null } | null }
        getComputedStyle(element: unknown): { outlineWidth: string; outlineStyle: string }
      }
      const active = view.document.activeElement
      const style = active === null ? null : view.getComputedStyle(active)
      return {
        label: active === null ? null : active.getAttribute('aria-label'),
        outlineWidth: style?.outlineWidth ?? '',
        outlineStyle: style?.outlineStyle ?? ''
      }
    })
    // 005 T041：侧栏在先（DOM 顺序 = 侧栏 → 主区顶栏），首个可聚焦为「收起侧栏」
    expect(firstFocus.label).toBe('收起侧栏')
    // 焦点环可见（语义保持：非 none 且 >=2px；宽度随 Chromium/缩放变化）
    expect(firstFocus.outlineStyle).not.toBe('none')
    expect(Number.parseFloat(firstFocus.outlineWidth)).toBeGreaterThanOrEqual(2)

    // 第二 Tab 命中侧栏「新建会话」（侧栏先于主区顶栏；焦点环可见）
    await window.keyboard.press('Tab')
    const secondFocus = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: {
          activeElement: { getAttribute(name: string): string | null } | null
        }
        getComputedStyle(element: unknown): { outlineWidth: string; outlineStyle: string }
      }
      const active = view.document.activeElement
      const style = active === null ? null : view.getComputedStyle(active)
      return {
        label: active === null ? null : active.getAttribute('aria-label'),
        outlineWidth: style?.outlineWidth ?? '',
        outlineStyle: style?.outlineStyle ?? ''
      }
    })
    expect(secondFocus.label).toBe('新建会话')
    expect(secondFocus.outlineStyle).not.toBe('none')
    expect(Number.parseFloat(secondFocus.outlineWidth)).toBeGreaterThanOrEqual(2)

    // 后续 Tab 可达顶栏面板开关（跨过侧栏/底部入口），且焦点环可见
    let panelFocus: { label: string | null; outlineWidth: string; outlineStyle: string } | null =
      null
    for (let step = 0; step < 12 && panelFocus === null; step += 1) {
      await window.keyboard.press('Tab')
      const info = await window.evaluate(() => {
        const view = globalThis as unknown as {
          document: {
            activeElement: { getAttribute(name: string): string | null } | null
          }
          getComputedStyle(element: unknown): { outlineWidth: string; outlineStyle: string }
        }
        const active = view.document.activeElement
        const style = active === null ? null : view.getComputedStyle(active)
        return {
          label: active === null ? null : active.getAttribute('aria-label'),
          outlineWidth: style?.outlineWidth ?? '',
          outlineStyle: style?.outlineStyle ?? ''
        }
      })
      if (info.label === '打开工作区文件') {
        panelFocus = info
      }
    }
    expect(panelFocus?.label).toBe('打开工作区文件')
    expect(panelFocus?.outlineStyle).not.toBe('none')
    expect(Number.parseFloat(panelFocus?.outlineWidth ?? '0')).toBeGreaterThanOrEqual(2)

    // 005 T008：设置入口移至侧栏底部齿轮（顶栏不再有设置按钮）
    await expect(window.locator('.ric-workbench-topbar').getByRole('button', { name: '设置' }))
      .toHaveCount(0)
    await window.getByRole('button', { name: '设置', exact: true }).click()
    // 005 T031/T035：设置改为居中模态（左导航六项）；权限规则为导航按钮
    const settingsNav = window.getByTestId('settings-nav')
    await expect(settingsNav.getByRole('button', { name: '权限规则' })).toBeVisible({
      timeout: 10_000
    })
    // 聚焦模态内导航后再验证 Esc 关闭（焦点陷阱由 Modal 处理）
    await settingsNav.getByRole('button', { name: '权限规则' }).click()
    await window.keyboard.press('Escape')
    await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 10_000 })

    // 对比度自检（正文/次要文本/侧栏/状态胶囊）
    const contrasts = await checkContrast(window, [
      { selector: '.ric-brand', label: 'brand' },
      { selector: '.ric-topbar__breadcrumb', label: 'breadcrumb-secondary' },
      { selector: '.ric-sessions__group-title', label: 'sidebar-title' },
      { selector: '.ric-session-pill', label: 'session-status-pill' }
    ])
    for (const probe of contrasts) {
      expect(probe.ratio, `contrast ${probe.label}`).toBeGreaterThanOrEqual(4.5)
    }

    // 005 T036：占位/提示/上下文标题等承载可读信息的文字 ≥AA（tertiary 仅装饰）
    const infoContrasts = await checkContrast(window, [
      { selector: '.ric-composer__input', pseudo: '::placeholder', label: 'placeholder' },
      { selector: '.ric-composer__hint', label: 'composer-hint' },
      { selector: '.ric-context__section-title', label: 'context-section-title' },
      { selector: '.ric-context__row--empty', label: 'context-empty' }
    ])
    for (const probe of infoContrasts) {
      expect(probe.ratio, `contrast ${probe.label}`).toBeGreaterThanOrEqual(4.5)
    }

    // 005 T048：全量可见文本 AA 扫描（排除 aria-hidden/禁用控件；违规即失败）
    const sweepViolations = await collectTextContrastViolations(window)
    expect(
      sweepViolations,
      `US7 可见文本 AA 违规：\n${formatContrastViolations(sweepViolations)}`
    ).toEqual([])

    // reduced-motion：动效 token 归零（代表性过渡时长 0s）
    await window.emulateMedia({ reducedMotion: 'reduce' })
    const reducedMotion = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: { querySelector(selector: string): unknown }
        getComputedStyle(element: unknown): { transitionDuration: string }
      }
      const element = view.document.querySelector('.ric-composer')
      return element === null ? '' : view.getComputedStyle(element).transitionDuration
    })
    expect(reducedMotion === '0s' || reducedMotion === '0s, 0s').toBe(true)
    await window.emulateMedia({ reducedMotion: 'no-preference' })

    // 无 Qoder 素材/品牌字样
    expect((await window.locator('body').innerText()).toLowerCase()).not.toContain('qoder')

    // 关键状态：引擎错误卡（第二次杀引擎耗尽自动重启额度）
    const firstPid = await waitForEnginePid(stateDir, { timeoutMs: 15_000 })
    expect(firstPid).not.toBeNull()
    process.kill(firstPid as number)
    await waitEngineReady(window, 25_000)
    const secondPid = await waitForEnginePid(stateDir, {
      timeoutMs: 15_000,
      excludePid: firstPid as number
    })
    expect(secondPid).not.toBeNull()
    expect(isProcessAlive(secondPid as number)).toBe(true)
    process.kill(secondPid as number)
    const retryButton = window.getByRole('button', { name: /重\s*试/ })
    await expect(retryButton).toBeVisible({ timeout: 20_000 })
    await screenshot(window, '1280-error.png')
    await retryButton.click()
    await waitEngineReady(window, 45_000)
    await expect(
      window.getByTestId('message-item').filter({ hasText: '你好，这是视觉基线回复。' })
    ).toHaveCount(1, { timeout: 20_000 })
  } finally {
    await mock.close()
    await retryCleanup(() => workspace.cleanup(), 3)
  }
})
