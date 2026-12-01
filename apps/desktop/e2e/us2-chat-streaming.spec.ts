import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import {
  createMockModelServer,
  type MockModelServer
} from './fixtures/mock-model-server'
import { createTempWorkspace, type TempWorkspace } from './fixtures/workspace'

/**
 * US2 E2E（T024，quickstart US2）：
 * 文本流式 / 工具卡（shell allow，不依赖 US4 权限 UI）/ 中断 / 历史回显 /
 * 切走切回快照 / 长会话分页（真实引擎 + 本地 mock provider）。
 * 目录注入经 preload workspaces:add + reload；其余交互走真实 UI。
 */

test.describe.configure({ mode: 'serial' })

const acceptanceDir = path.resolve(
  __dirname,
  '../../../.sdd/features/002-workspace-chat-core/acceptance'
)

interface BridgeWindow {
  riccon: {
    workspaces: { add(input: { path: string }): Promise<unknown> }
    chat: {
      sendPrompt(input: { sessionID: string; text: string }): Promise<unknown>
      listMessages(input: {
        sessionID: string
        limit?: number
        cursor?: string
      }): Promise<unknown>
    }
  }
}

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

function sessionItem(window: Page, title: string) {
  return window.getByTestId('session-item').filter({ hasText: title })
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

test('US2：文本流式/工具卡/中断/历史回显/切换快照/分页', async ({ window }) => {
  test.setTimeout(180_000)
  await mkdir(acceptanceDir, { recursive: true })
  const mock: MockModelServer = await createMockModelServer()
  const workspace: TempWorkspace = await createTempWorkspace({
    modelServer: { baseURL: mock.baseURL },
    permissions: [
      { action: 'shell', resource: '*', effect: 'allow' },
      { action: 'read', resource: '*', effect: 'allow' }
    ]
  })

  try {
    await waitEngineReady(window)
    expect(await addWorkspaceViaBridge(window, workspace.path)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await window.getByTestId('workspace-item').first().click()
    await createSessionViaUi(window, 'US2 会话')

    // 1) 文本流式：用户消息上屏 → 助手最终文本
    mock.enqueue({
      kind: 'text',
      text: '这是流式文本回复，用于验证增量渲染。',
      chunkSize: 2,
      chunkDelayMs: 25
    })
    await sendMessage(window, '你好')
    await expect(window.getByTestId('message-item').filter({ hasText: '你好' })).toBeVisible()
    await expect(
      window.getByTestId('message-item').filter({ hasText: '这是流式文本回复' })
    ).toBeVisible({ timeout: 20_000 })

    // 2) 工具卡（shell allow）：input → 完成 + 输出；随后助手收尾文本
    mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo tool-ok' } })
    mock.enqueue({ kind: 'text', text: '工具执行完成' })
    await sendMessage(window, '执行工具')
    const toolCard = window.locator('[data-part="tool"]').filter({ hasText: 'shell' })
    await expect(toolCard).toBeVisible({ timeout: 20_000 })
    await expect(toolCard).toContainText('完成', { timeout: 20_000 })
    await expect(toolCard).toContainText('tool-ok')
    await expect(
      window.getByTestId('message-item').filter({ hasText: '工具执行完成' })
    ).toBeVisible({ timeout: 20_000 })

    // 3) 中断：长文本流进行中点击停止 → 「已中断」终态，停止按钮消失
    mock.enqueue({ kind: 'text', text: 'X'.repeat(240), chunkSize: 1, chunkDelayMs: 60 })
    await sendMessage(window, '开始长任务')
    await expect(window.getByLabel('中断生成')).toBeVisible({ timeout: 20_000 })
    // T051 证据：step 状态在流式期间可见（真实引擎 step 事件 → 消息 meta）
    await expect(window.getByTestId('step-status')).toBeVisible({ timeout: 20_000 })
    await window.screenshot({ path: path.join(acceptanceDir, '1280-us2-streaming-step.png') })
    await window.getByLabel('中断生成').click()
    await expect(window.getByTestId('message-status')).toContainText('已中断', {
      timeout: 20_000
    })
    await expect(window.getByLabel('中断生成')).toHaveCount(0, { timeout: 20_000 })

    // 4) 切走切回：历史消息以快照回显（无重复）
    await createSessionViaUi(window, 'US2 二号')
    await expect(window.getByText('尚无消息')).toBeVisible()
    await sessionItem(window, 'US2 会话').click()
    await expect(
      window.getByTestId('message-item').filter({ hasText: '工具执行完成' })
    ).toBeVisible({ timeout: 20_000 })
    await expect(
      window.getByTestId('message-item').filter({ hasText: '工具执行完成' })
    ).toHaveCount(1)
    // T050 证据：历史消息显示角色标识与本地时间（user「你」/ assistant「助手」+ HH:mm）
    const historyUser = window.getByTestId('message-item').filter({ hasText: '执行工具' })
    const historyAssistant = window
      .getByTestId('message-item')
      .filter({ hasText: '工具执行完成' })
    await expect(historyUser).toContainText('你')
    await expect(historyUser.getByTestId('message-time')).toBeVisible()
    await expect(historyAssistant).toContainText('助手')
    await expect(historyAssistant.getByTestId('message-time')).toBeVisible()
    await window.screenshot({ path: path.join(acceptanceDir, '1280-us2-history.png') })

    // 5) 长会话分页：经 bridge 顺序产生 30 轮（每轮 user+assistant ≥2 条 → >50 条），
    //    首屏 50 条 + 上滚加载更早页（避免并发生成时 delivery 合并导致轮次丢失）
    await createSessionViaUi(window, 'US2 长会话')
    const sessionID = await window.getByTestId('chat-pane').getAttribute('data-session-id')
    expect(sessionID).toBeTruthy()
    const countMessages = async (id: string): Promise<number> =>
      await window.evaluate(async (targetID: string) => {
        const bridge = (globalThis as unknown as BridgeWindow).riccon
        const result = (await bridge.chat.listMessages({ sessionID: targetID, limit: 100 })) as {
          items?: unknown[]
        }
        return Array.isArray(result.items) ? result.items.length : -1
      }, id)
    for (let index = 0; index < 30; index += 1) {
      const before = await countMessages(sessionID as string)
      mock.enqueue({ kind: 'text', text: `seed-${index}`, chunkSize: 8 })
      await window.evaluate(
        async (input: { sessionID: string; text: string }) => {
          const bridge = (globalThis as unknown as BridgeWindow).riccon
          await bridge.chat.sendPrompt({ sessionID: input.sessionID, text: input.text })
        },
        { sessionID: sessionID as string, text: `seed-${index}` }
      )
      await expect
        .poll(async () => await countMessages(sessionID as string), {
          timeout: 15_000,
          intervals: [200]
        })
        .toBeGreaterThanOrEqual(before + 2)
    }
    await expect
      .poll(async () => await countMessages(sessionID as string), {
        timeout: 60_000,
        intervals: [500]
      })
      .toBeGreaterThanOrEqual(60)

    // 重新进入会话以加载最新一页（50 条；虚拟滚动视口位于底部 → 最新 seed-29）
    await sessionItem(window, 'US2 会话').click()
    await sessionItem(window, 'US2 长会话').click()
    await expect(
      window.getByTestId('message-item').filter({ hasText: 'seed-29' }).first()
    ).toBeVisible({ timeout: 20_000 })

    // 向上滚动触发加载更早一页（seed-0 属于第 51+ 条；重复置顶直至更早页渲染）
    const list = window.getByTestId('message-list')
    await expect
      .poll(
        async () => {
          await list.evaluate((element) => {
            ;(element as unknown as { scrollTop: number }).scrollTop = 0
          })
          return await window
            .getByTestId('message-item')
            .filter({ hasText: 'seed-0' })
            .count()
        },
        { timeout: 20_000, intervals: [400] }
      )
      .toBeGreaterThan(0)
  } finally {
    await mock.close()
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        await workspace.cleanup()
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 300))
      }
    }
  }
})
