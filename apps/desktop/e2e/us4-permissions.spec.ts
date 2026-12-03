import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import { createMockModelServer, type MockModelServer } from './fixtures/mock-model-server'
import { createTempWorkspace } from './fixtures/workspace'

/**
 * US4 E2E（T032，quickstart US4）：
 * 真实引擎 + mock provider（workspace permissions shell=ask）：
 * 卡片 ≤1s / once / always / reject / 其他会话不串台 / 跨空间角标 /
 * always 规则设置可见 → 撤销后重新询问。
 *
 * T054 修改声明（非削弱）：设置 Drawer/Tabs 已由 005 统一 Modal 取代；
 * 导航改为 `settings-nav` 按钮 + `aria-current="page"`，关闭改为模态关闭按钮 + 模态隐藏；
 * 三决策/跨会话跨空间角标/规则撤销重问断言全部保留。
 */

test.describe.configure({ mode: 'serial' })

interface BridgeWindow {
  riccon: {
    workspaces: { add(input: { path: string }): Promise<unknown> }
  }
}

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

async function addWorkspaceViaBridge(window: Page, workspacePath: string): Promise<unknown> {
  return await window.evaluate(
    async (targetPath) =>
      await (globalThis as unknown as BridgeWindow).riccon.workspaces.add({ path: targetPath }),
    workspacePath
  )
}

async function waitEngineReady(window: Page): Promise<void> {
  // T045：收窄到顶栏引擎状态，避免与 ConnectionBanner 的 role=status 冲突（strict mode）
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 45_000 })
}

function workspaceItem(window: Page, name: string) {
  return window.getByTestId('workspace-item').filter({ hasText: name })
}

function sessionItem(window: Page, title: string) {
  return window.getByTestId('session-item').filter({ hasText: title })
}

async function selectWorkspace(window: Page, name: string): Promise<void> {
  await expect(workspaceItem(window, name)).toBeVisible({ timeout: 15_000 })
  // 启动恢复为异步：状态未就绪时点击可能 no-op → 轮询点击直至 pressed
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
  await expect(sessionItem(window, title)).toBeVisible()
}

async function sendMessage(window: Page, text: string): Promise<void> {
  const input = window.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
}

function permissionCard(window: Page) {
  return window.getByTestId('permission-card')
}

async function openPermissionsSettings(window: Page): Promise<void> {
  await window.getByRole('button', { name: /设\s*置/ }).click()
  // 005 T054：设置 Drawer/Tabs → Modal 左导航（settings-nav + aria-current）
  const nav = window.getByTestId('settings-nav')
  await expect(nav).toBeVisible({ timeout: 10_000 })
  const permissionsItem = nav.getByRole('button', { name: '权限规则' })
  await permissionsItem.click()
  await expect(permissionsItem).toHaveAttribute('aria-current', 'page')
  await expect(window.getByLabel('已保存的权限规则')).toBeVisible({ timeout: 15_000 })
}

async function closeSettings(window: Page): Promise<void> {
  // 005 T054：Modal 关闭（原 .ant-drawer-close 已移除）；规则撤销后焦点可能回落到已移除控件，
  // 使用模态关闭按钮（Close）而非 Esc，确保不受焦点位置影响
  await window.locator('.ric-settings-root .ant-modal-close').click()
  await expect(window.getByTestId('settings-modal')).toBeHidden({ timeout: 5_000 })
}

test('US4：权限卡片/三决策/跨会话与跨空间角标/规则撤销重问', async ({ window }) => {
  test.setTimeout(300_000)
  const mock: MockModelServer = await createMockModelServer()
  const workspaceA = await createTempWorkspace({
    modelServer: { baseURL: mock.baseURL },
    permissions: [{ action: 'shell', resource: '*', effect: 'ask' }]
  })
  const workspaceB = await createTempWorkspace({
    modelServer: { baseURL: mock.baseURL },
    permissions: [{ action: 'shell', resource: '*', effect: 'ask' }]
  })
  pendingCleanups.push(() => workspaceA.cleanup(), () => workspaceB.cleanup())

  const nameA = path.basename(workspaceA.path)
  const nameB = path.basename(workspaceB.path)

  try {
    await waitEngineReady(window)
    expect(await addWorkspaceViaBridge(window, workspaceA.path)).not.toHaveProperty('code')
    expect(await addWorkspaceViaBridge(window, workspaceB.path)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, nameA)

    await createSessionViaUi(window, '权限会话 A1')
    await createSessionViaUi(window, '权限会话 A2')
    await sessionItem(window, '权限会话 A1').click()

    // 预热一轮对话（模型/provider 首轮注册开销不计入 SC-014 卡片时延口径）
    mock.enqueue({ kind: 'text', text: '预热回复' })
    await sendMessage(window, '预热')
    await expect(
      window.getByTestId('message-item').filter({ hasText: '预热回复' })
    ).toBeVisible({ timeout: 20_000 })

    // 1) once：卡片 ≤1s + 三决策渲染；其他会话不串台
    mock.reset()
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo permission-once' } })
    mock.enqueue({ kind: 'text', text: '一次性通过后回复' })
    const startedAt = Date.now()
    await sendMessage(window, '触发一次性权限')
    await expect(permissionCard(window)).toBeVisible({ timeout: 5_000 })
    const elapsed = Date.now() - startedAt
    expect(elapsed).toBeLessThan(1_000)
    await expect(permissionCard(window)).toContainText('shell')
    await expect(permissionCard(window)).toContainText('echo permission-once')
    await expect(window.getByLabel('权限允许一次')).toBeVisible()
    await expect(window.getByLabel('权限总是允许')).toBeVisible()
    await expect(window.getByLabel('权限拒绝')).toBeVisible()

    // 会话角标
    await expect(
      sessionItem(window, '权限会话 A1').locator('.ant-badge sup')
    ).toHaveAttribute('title', '1')

    // 其他会话不串台
    await sessionItem(window, '权限会话 A2').click()
    await expect(permissionCard(window)).toHaveCount(0)
    await sessionItem(window, '权限会话 A1').click()
    await expect(permissionCard(window)).toBeVisible()

    await window.getByLabel('权限允许一次').click()
    await expect(permissionCard(window)).toHaveCount(0, { timeout: 15_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: '一次性通过后回复' })
    ).toBeVisible({ timeout: 20_000 })

    // 2) always：规则保存（设置可见）
    mock.reset()
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo permission-always' } })
    mock.enqueue({ kind: 'text', text: 'always 通过后回复' })
    await sendMessage(window, '触发 always 权限')
    await expect(permissionCard(window)).toBeVisible({ timeout: 15_000 })
    await window.getByLabel('权限总是允许').click()
    await expect(permissionCard(window)).toHaveCount(0, { timeout: 15_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: 'always 通过后回复' })
    ).toBeVisible({ timeout: 20_000 })

    await openPermissionsSettings(window)
    const savedPanel = window.getByLabel('已保存的权限规则')
    await expect(savedPanel).toContainText('shell', { timeout: 15_000 })
    await expect(window.getByLabel(/^撤销规则 shell/)).toBeVisible()
    await closeSettings(window)

    // 3) reject：拒绝后卡片消失，生成收敛
    mock.reset()
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'printf permission-reject' } })
    mock.enqueue({ kind: 'text', text: '拒绝分支回复' })
    await sendMessage(window, '触发拒绝权限')
    await expect(permissionCard(window)).toBeVisible({ timeout: 15_000 })
    await window.getByLabel('权限拒绝').click()
    await expect(permissionCard(window)).toHaveCount(0, { timeout: 15_000 })
    await expect(window.getByLabel('中断生成')).toHaveCount(0, { timeout: 30_000 })

    // 4) 跨工作空间角标：B 空间触发权限 → 切到 A → B 角标 1；切回 B 卡片仍在
    await selectWorkspace(window, nameB)
    await createSessionViaUi(window, '权限会话 B1')
    mock.reset()
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo permission-cross' } })
    mock.enqueue({ kind: 'text', text: '跨空间通过后回复' })
    await sendMessage(window, '触发跨空间权限')
    await expect(permissionCard(window)).toBeVisible({ timeout: 15_000 })

    await selectWorkspace(window, nameA)
    await expect(permissionCard(window)).toHaveCount(0)
    await expect(
      workspaceItem(window, nameB).locator('.ant-badge sup')
    ).toHaveAttribute('title', '1', { timeout: 15_000 })

    await selectWorkspace(window, nameB)
    await expect(permissionCard(window)).toBeVisible({ timeout: 15_000 })
    await window.getByLabel('权限允许一次').click()
    await expect(permissionCard(window)).toHaveCount(0, { timeout: 15_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: '跨空间通过后回复' })
    ).toBeVisible({ timeout: 20_000 })

    // 5) 撤销 always 规则 → 再次触发重新询问
    await selectWorkspace(window, nameA)
    await openPermissionsSettings(window)
    await expect(window.getByLabel(/^撤销规则 shell/)).toBeVisible({ timeout: 15_000 })
    await window.getByLabel(/^撤销规则 shell/).click()
    await expect(window.locator('.ant-modal-confirm-title')).toContainText('撤销权限规则', {
      timeout: 10_000
    })
    await window.locator('.ant-modal-confirm').getByRole('button', { name: /^撤\s*销$/ }).click()
    await expect(window.getByLabel(/^撤销规则 shell/)).toHaveCount(0, { timeout: 15_000 })
    await expect(window.getByLabel('已保存的权限规则')).toContainText('暂无已保存的权限规则')
    await closeSettings(window)

    mock.reset()
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo permission-retrigger' } })
    mock.enqueue({ kind: 'text', text: '重新询问后回复' })
    await sendMessage(window, '撤销后重新触发')
    await expect(permissionCard(window)).toBeVisible({ timeout: 20_000 })
    await window.getByLabel('权限拒绝').click()
    await expect(permissionCard(window)).toHaveCount(0, { timeout: 15_000 })
  } finally {
    await mock.close()
    await retryCleanup(() => workspaceA.cleanup(), 3)
    await retryCleanup(() => workspaceB.cleanup(), 3)
  }
})
