import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import { isProcessAlive, waitForEnginePid } from './fixtures/engine'
import { createMockModelServer, type MockModelServer } from './fixtures/mock-model-server'
import { createTempWorkspace } from './fixtures/workspace'

/**
 * US5 E2E（T035，quickstart US5）：
 * 仅操作本测试临时 XDG 注册的引擎（禁止误杀用户既有 opencode）：
 * 杀引擎 → 连接状态 ≤1s 可见 → 引擎自动重启/重连 → 10s 内快照补齐 → 无重复消息；
 * 再次杀引擎（自动重启额度耗尽）→ 引擎不可用 → 可操作错误（重试）→ 恢复后仍无重复。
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

async function waitEngineReady(window: Page, timeout = 45_000): Promise<void> {
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout })
}

function workspaceItem(window: Page, name: string) {
  return window.getByTestId('workspace-item').filter({ hasText: name })
}

function sessionItem(window: Page, title: string) {
  return window.getByTestId('session-item').filter({ hasText: title })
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
  await expect(sessionItem(window, title)).toBeVisible()
}

async function sendMessage(window: Page, text: string): Promise<void> {
  const input = window.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
}

test('US5：断线状态≤1s / 自动重连快照补齐 / 引擎不可用可操作错误 / 无重复', async ({
  window,
  stateDir
}) => {
  test.setTimeout(300_000)
  const mock: MockModelServer = await createMockModelServer()
  const workspace = await createTempWorkspace({ modelServer: { baseURL: mock.baseURL } })
  pendingCleanups.push(() => workspace.cleanup())
  const workspaceName = path.basename(workspace.path)

  try {
    await waitEngineReady(window)
    expect(await addWorkspaceViaBridge(window, workspace.path)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await selectWorkspace(window, workspaceName)
    await createSessionViaUi(window, 'US5 会话')

    mock.enqueue({ kind: 'text', text: '初始回复' })
    await sendMessage(window, '初始消息')
    await expect(
      window.getByTestId('message-item').filter({ hasText: '初始回复' })
    ).toBeVisible({ timeout: 20_000 })

    // 1) 杀本测试临时 XDG 注册的引擎 → 连接状态 ≤1s 可见
    const firstPid = await waitForEnginePid(stateDir, { timeoutMs: 15_000 })
    expect(firstPid).not.toBeNull()
    expect(isProcessAlive(firstPid as number)).toBe(true)
    const killedAt = Date.now()
    process.kill(firstPid as number)

    const banner = window.getByTestId('connection-banner')
    await expect(banner).toBeVisible({ timeout: 5_000 })
    expect(Date.now() - killedAt).toBeLessThan(1_000)
    await expect(banner).toHaveAttribute('data-status', /reconnecting|connecting|failed/)

    // 2) 引擎自动重启并重连 → 10s 内快照补齐；无重复消息
    await waitEngineReady(window, 25_000)
    await expect(banner).toHaveCount(0, { timeout: 15_000 })
    expect(Date.now() - killedAt).toBeLessThan(10_000)
    await expect(
      window.getByTestId('message-item').filter({ hasText: '初始回复' })
    ).toHaveCount(1, { timeout: 20_000 })
    await expect(sessionItem(window, 'US5 会话')).toBeVisible()

    // 3) 再次杀引擎（自动重启额度耗尽）→ 可操作错误
    const secondPid = await waitForEnginePid(stateDir, {
      timeoutMs: 15_000,
      excludePid: firstPid as number
    })
    expect(secondPid).not.toBeNull()
    process.kill(secondPid as number)

    await expect(window.getByText('引擎启动失败')).toBeVisible({ timeout: 20_000 })
    const retryButton = window.getByRole('button', { name: /重\s*试/ })
    await expect(retryButton).toBeVisible({ timeout: 10_000 })

    // 4) 手动重试恢复：会话/消息恢复且无重复
    await retryButton.click()
    await waitEngineReady(window, 45_000)
    await expect(banner).toHaveCount(0, { timeout: 15_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: '初始回复' })
    ).toHaveCount(1, { timeout: 20_000 })
    await expect(sessionItem(window, 'US5 会话')).toBeVisible()
  } finally {
    await mock.close()
    await retryCleanup(() => workspace.cleanup(), 3)
  }
})
