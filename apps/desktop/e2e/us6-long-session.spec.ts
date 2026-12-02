import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import {
  deleteSeedSession,
  seedLongSession,
  type SeedLongSessionResult
} from './fixtures/seed-session'
import { createTempWorkspace, type TempWorkspace } from './fixtures/workspace'

/**
 * US6/SC-013 长会话 E2E（T043）：
 * - 1000 条消息种子（优先 experimental.session.import；失败回退 synthetic 并记录）
 * - 打开会话 ≤2s（data-model §SessionMessagesWindow：首屏 50 条 + 虚拟滚动）
 * - 向上滚动加载更早页（cursor 链），输入/滚动不阻塞
 * 仅操作本测试临时 XDG 引擎（service.json 鉴权），不触碰用户既有 opencode。
 */

test.describe.configure({ mode: 'serial' })

interface BridgeWindow {
  riccon: {
    workspaces: { add(input: { path: string }): Promise<unknown> }
  }
}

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

async function addWorkspaceViaBridge(window: Page, workspacePath: string): Promise<unknown> {
  return await window.evaluate(
    async (targetPath) =>
      await (globalThis as unknown as BridgeWindow).riccon.workspaces.add({ path: targetPath }),
    workspacePath
  )
}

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

async function scrollListToTop(window: Page): Promise<void> {
  await window.getByTestId('message-list').evaluate((element) => {
    const target = element as unknown as { scrollTop: number }
    target.scrollTop = 0
  })
}

/**
 * 向上加载一页并等待目标消息进入可视区。
 * 虚拟列表在 prepend 后会补偿 scrollTop 保持锚点，因此需在加载完成后再次滚到顶部。
 */
async function expectOlderMessage(window: Page, text: string): Promise<void> {
  await expect
    .poll(
      async () => {
        await scrollListToTop(window)
        await window.waitForTimeout(150)
        return await window.getByTestId('message-item').filter({ hasText: text }).count()
      },
      { timeout: 20_000, intervals: [400] }
    )
    .toBeGreaterThan(0)
}

test('US6-long：1000 条消息打开 ≤2s / 向上分页 / 输入不阻塞', async ({
  app,
  window,
  stateDir
}) => {
  test.setTimeout(300_000)
  await mkdir(acceptanceDir, { recursive: true })
  const workspace: TempWorkspace = await createTempWorkspace()
  pendingCleanups.push(() => workspace.cleanup())
  const workspaceName = path.basename(workspace.path)

  let seeded: SeedLongSessionResult | null = null
  try {
    await waitEngineReady(window)
    expect(await addWorkspaceViaBridge(window, workspace.path)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)

    seeded = await seedLongSession({
      stateDir,
      workspacePath: workspace.path,
      messageCount: 1000,
      title: '长会话种子'
    })
    // 种子选择记录：import 可用性属 T043 验证点（失败时 fixture 会回退 synthetic 并将原因写入 notes）
    test.info().annotations.push({
      type: 'seed-method',
      description: `${seeded.method} · ${seeded.durationMs}ms · ${seeded.notes.join(' | ')}`
    })
    console.log('[seed]', seeded.method, seeded.durationMs, seeded.persistedCount, seeded.notes)
    expect(seeded.method).toBe('import')
    expect(seeded.persistedCount).toBe(1000)

    // 重新加载以拉取种子会话（启动恢复路径）
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)

    const sessionItem = window.getByTestId('session-item').filter({ hasText: '长会话种子' })
    await expect(sessionItem).toBeVisible({ timeout: 15_000 })

    // 打开 ≤2s：点击 → 最新一页（50 条）与最新消息可见
    const startedAt = Date.now()
    await sessionItem.click()
    await expect(window.getByTestId('message-list')).toBeVisible({ timeout: 5_000 })
    const latest = window.getByTestId('message-item').filter({ hasText: '种子助手回复 #999' })
    await expect(latest).toBeVisible({ timeout: 5_000 })
    const openMs = Date.now() - startedAt
    console.log('[long-session] openMs', openMs)
    expect(openMs, `open latency ${openMs}ms`).toBeLessThanOrEqual(2_000)

    await resizeWindow(app, window, 1280, 800)
    await window.screenshot({ path: path.join(acceptanceDir, '1280-long-session.png') })

    // 向上分页：首屏 950–999 → 900–999 → 850–999（cursor.next 链）
    await expectOlderMessage(window, '种子用户消息 #900')
    await expectOlderMessage(window, '种子用户消息 #850')

    // 滚动/输入不阻塞：输入框即时响应，滚动赋值同步完成
    const input = window.getByLabel('消息输入')
    const typeStartedAt = Date.now()
    await input.fill('长会话输入不阻塞')
    const typeMs = Date.now() - typeStartedAt
    await expect(input).toHaveValue('长会话输入不阻塞')
    console.log('[long-session] typeMs', typeMs)
    expect(typeMs, `input latency ${typeMs}ms`).toBeLessThanOrEqual(2_000)

    const scrollProbe = await window.getByTestId('message-list').evaluate((element) => {
      const target = element as unknown as { scrollTop: number; scrollHeight: number }
      const view = globalThis as unknown as { performance: { now(): number } }
      const before = view.performance.now()
      target.scrollTop = target.scrollHeight
      return { elapsedMs: view.performance.now() - before, scrollTop: target.scrollTop }
    })
    console.log('[long-session] scrollProbe', scrollProbe)
    expect(scrollProbe.scrollTop).toBeGreaterThan(0)
    expect(scrollProbe.elapsedMs).toBeLessThan(200)

    // app fixture 由 Playwright 关闭并清理；此处仅保留计时/方法证据供批次报告
    expect(seeded.durationMs).toBeGreaterThanOrEqual(0)
    expect(seeded.sessionID.startsWith('ses_')).toBe(true)
  } finally {
    if (seeded !== null) {
      await deleteSeedSession({ stateDir }, seeded.sessionID)
    }
    await retryCleanup(() => workspace.cleanup(), 3)
  }
})
