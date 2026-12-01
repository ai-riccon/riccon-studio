import { rm, writeFile } from 'node:fs/promises'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { MAX_ATTACHMENT_BYTES } from '@riccon/shared'
import { test, expect } from './fixtures/app'
import {
  createMockModelServer,
  type MockModelServer
} from './fixtures/mock-model-server'
import { createTempWorkspace, type TempWorkspace } from './fixtures/workspace'

/**
 * US3 E2E（T028，quickstart US3）：
 * Enter/Shift+Enter/IME、附件随消息、超限拦截（数量/大小）、生成中 queue/steer、停止。
 * 附件注入：仅未打包 + RICCON_E2E_ATTACHMENT_MANIFEST（pick 时读取 JSON 清单，
 * 便于用例切换注入集合；产品路径仍走原生对话框）；被测对象仍为真实引擎。
 */

test.describe.configure({ mode: 'serial' })

interface BridgeWindow {
  riccon: {
    workspaces: { add(input: { path: string }): Promise<unknown> }
  }
}

const manifestDir = mkdtempSync(path.join(tmpdir(), 'riccon-e2e-us3-manifest-'))
const manifestPath = path.join(manifestDir, 'attachments.json')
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

test.beforeAll(async () => {
  process.env['RICCON_E2E_ATTACHMENT_MANIFEST'] = manifestPath
  await writeFile(manifestPath, '[]', 'utf8')
})

test.afterAll(async () => {
  delete process.env['RICCON_E2E_ATTACHMENT_MANIFEST']
  // 应用 fixture 已关闭引擎后再清理工作空间（Windows 目录占用需重试）
  for (const cleanup of pendingCleanups.splice(0)) {
    await retryCleanup(cleanup)
  }
  await retryCleanup(async () => {
    await rm(manifestDir, { recursive: true, force: true })
  })
})

async function writeManifest(paths: string[]): Promise<void> {
  await writeFile(manifestPath, JSON.stringify(paths), 'utf8')
}

async function addWorkspaceViaBridge(window: Page, workspacePath: string): Promise<unknown> {
  return await window.evaluate(
    async (targetPath) =>
      await (globalThis as unknown as BridgeWindow).riccon.workspaces.add({ path: targetPath }),
    workspacePath
  )
}

async function waitEngineReady(window: Page): Promise<void> {
  await expect(window.getByRole('status')).toContainText('引擎就绪', { timeout: 45_000 })
}

function sessionItem(window: Page, title: string) {
  return window.getByTestId('session-item').filter({ hasText: title })
}

async function createSessionViaUi(window: Page, title: string): Promise<void> {
  await window.getByRole('button', { name: '新建会话' }).click()
  await window.getByLabel('会话标题').fill(title)
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await expect(sessionItem(window, title)).toBeVisible()
}

function userMessages(window: Page, text: string) {
  return window
    .locator('[data-testid="message-item"][data-role="user"]')
    .filter({ hasText: text })
}

async function sendViaEnter(window: Page, text: string): Promise<void> {
  const input = window.getByLabel('消息输入')
  await input.fill(text)
  await input.press('Enter')
}

test('US3：键盘/IME/附件/超限/queue·steer/停止', async ({ window }) => {
  test.setTimeout(300_000)
  const mock: MockModelServer = await createMockModelServer()
  const workspace: TempWorkspace = await createTempWorkspace({
    modelServer: { baseURL: mock.baseURL },
    permissions: [{ action: 'shell', resource: '*', effect: 'allow' }]
  })
  pendingCleanups.push(() => workspace.cleanup())
  const docPath = await workspace.writeFile('doc.txt', 'hello attachment')
  const manyPaths: string[] = []
  for (let index = 0; index < 11; index += 1) {
    manyPaths.push(await workspace.writeFile(`many/f${index}.txt`, 'x'))
  }
  const bigPath = await workspace.writeFile(
    'big.bin',
    Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x61)
  )

  try {
    await waitEngineReady(window)
    expect(await addWorkspaceViaBridge(window, workspace.path)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await window.getByTestId('workspace-item').first().click()
    await createSessionViaUi(window, 'US3 会话')

    // 1) Shift+Enter 换行不发送；Enter 发送（多行文本入消息）
    mock.enqueue({ kind: 'text', text: '键盘回复一' })
    const input = window.getByLabel('消息输入')
    await input.fill('第一行')
    await input.press('Shift+Enter')
    await input.pressSequentially('第二行')
    await expect(userMessages(window, '第一行')).toHaveCount(0)
    await input.press('Enter')
    await expect(userMessages(window, '第一行')).toBeVisible({ timeout: 20_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: '键盘回复一' })
    ).toBeVisible({ timeout: 20_000 })

    // 2) IME 组合态 Enter 不误发；组合结束后 Enter 发送
    mock.enqueue({ kind: 'text', text: 'IME 回复' })
    await input.fill('输入法文本')
    await input.evaluate((element) => {
      const target = element as unknown as { dispatchEvent(event: unknown): void }
      const view = globalThis as unknown as {
        CompositionEvent: new (type: string, init?: { bubbles?: boolean }) => unknown
        KeyboardEvent: new (
          type: string,
          init?: { key?: string; isComposing?: boolean; bubbles?: boolean }
        ) => unknown
      }
      target.dispatchEvent(new view.CompositionEvent('compositionstart', { bubbles: true }))
      target.dispatchEvent(
        new view.KeyboardEvent('keydown', {
          key: 'Enter',
          isComposing: true,
          bubbles: true
        })
      )
    })
    await expect(userMessages(window, '输入法文本')).toHaveCount(0)
    await input.evaluate((element) => {
      const target = element as unknown as { dispatchEvent(event: unknown): void }
      const view = globalThis as unknown as {
        CompositionEvent: new (type: string, init?: { bubbles?: boolean }) => unknown
      }
      target.dispatchEvent(new view.CompositionEvent('compositionend', { bubbles: true }))
    })
    await input.press('Enter')
    await expect(userMessages(window, '输入法文本')).toBeVisible({ timeout: 20_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: 'IME 回复' })
    ).toBeVisible({ timeout: 20_000 })

    // 3) 附件 chips + 随消息发送；移除 chip
    await writeManifest([docPath])
    await window.getByLabel('添加附件').click()
    await expect(window.getByText('doc.txt')).toBeVisible({ timeout: 15_000 })
    await window.getByLabel('移除附件 doc.txt').click()
    await expect(window.getByText('doc.txt')).toHaveCount(0)

    await window.getByLabel('添加附件').click()
    await expect(window.getByText('doc.txt')).toBeVisible({ timeout: 15_000 })
    mock.enqueue({ kind: 'text', text: '附件回复' })
    await sendViaEnter(window, '附件消息')
    const attachmentMessage = userMessages(window, '附件消息')
    await expect(attachmentMessage).toBeVisible({ timeout: 20_000 })
    await expect(attachmentMessage.locator('[data-part="file"]')).toContainText('doc.txt')

    // 4) 超限拦截：11 个（数量）与 >20MB（大小）
    await writeManifest(manyPaths)
    await window.getByLabel('添加附件').click()
    await expect(window.getByRole('alert')).toContainText('最多 10 个附件', {
      timeout: 15_000
    })

    await writeManifest([bigPath])
    await window.getByLabel('添加附件').click()
    await expect(window.getByRole('alert')).toContainText('不得超过 20MB', {
      timeout: 15_000
    })
    await expect(window.getByTestId('attachment-picker').locator('.ric-attach__chip')).toHaveCount(0)

    // 5) 生成中 queue（默认）与 steer：慢流期间发第二条/第三条
    mock.reset()
    mock.enqueue({ kind: 'text', text: 'Y'.repeat(150), chunkSize: 1, chunkDelayMs: 50 })
    await sendViaEnter(window, '慢任务')
    await expect(window.getByLabel('中断生成')).toBeVisible({ timeout: 20_000 })

    mock.enqueue({ kind: 'text', text: '排队回复' })
    mock.enqueue({ kind: 'text', text: '插话回复' })
    await sendViaEnter(window, '排队消息')
    await expect(window.getByTestId('composer-queue')).toContainText('排队消息')

    await window.getByLabel('插话投递').click()
    await expect(window.getByLabel('插话投递')).toHaveAttribute('aria-pressed', 'true')
    await sendViaEnter(window, '插话消息')
    await expect(userMessages(window, '插话消息')).toBeVisible({ timeout: 20_000 })

    await expect(userMessages(window, '排队消息')).toBeVisible({ timeout: 30_000 })
    await expect(window.getByTestId('composer-queue')).toHaveCount(0, { timeout: 30_000 })
    await expect(window.getByLabel('中断生成')).toHaveCount(0, { timeout: 30_000 })

    // 6) 停止：长流中断 → 「已中断」终态
    mock.reset()
    mock.enqueue({ kind: 'text', text: 'Z'.repeat(200), chunkSize: 1, chunkDelayMs: 50 })
    await sendViaEnter(window, '停止测试')
    await expect(window.getByLabel('中断生成')).toBeVisible({ timeout: 20_000 })
    await window.getByLabel('中断生成').click()
    await expect(window.getByTestId('message-status')).toContainText('已中断', {
      timeout: 20_000
    })
    await expect(window.getByLabel('中断生成')).toHaveCount(0, { timeout: 20_000 })
  } finally {
    await mock.close()
    // 测试内先尽力清理（应用仍持有目录时失败）；afterAll 在 fixture teardown 后重试
    await retryCleanup(() => workspace.cleanup(), 3)
  }
})
