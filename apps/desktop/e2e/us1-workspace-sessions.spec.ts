import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Page } from '@playwright/test'
import {
  test,
  expect,
  launchElectronApp,
  retryCleanup,
  scheduleDeferredDirectoryRemoval,
  stopElectronApp
} from './fixtures/app'
import { allocateFreePort } from './fixtures/engine'

/**
 * US1 E2E（T019，quickstart US1）：
 * 两目录隔离 / 搜索 / 归档筛选 / 删除二次确认 / 重启恢复 / 无效目录。
 * 目录注入：Playwright 无法操作原生目录对话框 → 经 preload `workspaces:add` 注入后 reload；
 * 其余流程（切换/新建/重命名/归档/删除/恢复）全部走真实 UI + 真实 Electron + 真实引擎。
 */

test.describe.configure({ mode: 'serial' })

/**
 * 临时工作空间清理：先关闭应用并等待 Electron/引擎退出，再重试删除（最多 20s）。
 * B13 converge R1 的 EBUSY flake 根因是 close() 返回时子进程句柄尚未释放。
 */

interface BridgeWindow {
  riccon: {
    workspaces: {
      add(input: { path: string }): Promise<unknown>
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

function workspaceItem(window: Page, name: string) {
  return window.getByTestId('workspace-item').filter({ hasText: name })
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

async function openSessionMenu(window: Page, title: string): Promise<void> {
  await window.getByLabel(`会话操作 ${title}`).click()
}

test('US1：两目录隔离/搜索/重命名/归档筛选/删除确认/无效目录', async ({
  app,
  window,
  stateDir
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-us1-'))
  const workspaceA = path.join(root, 'ws-a')
  const workspaceB = path.join(root, 'ws-b')
  await mkdir(workspaceA, { recursive: true })
  await mkdir(workspaceB, { recursive: true })

  try {
    await waitEngineReady(window)

    // 目录注入（原生对话框不可驱动）→ reload 走真实 UI 引导
    expect(await addWorkspaceViaBridge(window, workspaceA)).not.toHaveProperty('code')
    expect(await addWorkspaceViaBridge(window, workspaceB)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await expect(window.getByTestId('workspace-item')).toHaveCount(2)

    // 切换 workspace A → 空会话
    await workspaceItem(window, 'ws-a').click()
    await expect(workspaceItem(window, 'ws-a')).toHaveAttribute('aria-pressed', 'true')
    await expect(window.getByText('尚无会话')).toBeVisible()

    // 新建 + 选中
    await createSessionViaUi(window, 'Alpha 会话')
    await expect(sessionItem(window, 'Alpha 会话')).toHaveAttribute('aria-current', 'true')
    await createSessionViaUi(window, 'Beta 计划')
    await expect(sessionItem(window, 'Beta 计划')).toHaveAttribute('aria-current', 'true')

    // 搜索（引擎按标题）
    await window.getByLabel('搜索会话').fill('Alpha')
    await expect(sessionItem(window, 'Alpha 会话')).toBeVisible()
    await expect(sessionItem(window, 'Beta 计划')).toHaveCount(0)
    await window.getByLabel('搜索会话').fill('')
    await expect(sessionItem(window, 'Beta 计划')).toBeVisible()

    // 重命名
    await openSessionMenu(window, 'Beta 计划')
    await window.getByRole('menuitem', { name: '重命名' }).click()
    await window.getByLabel('会话标题').fill('Beta 重命名')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(sessionItem(window, 'Beta 重命名')).toBeVisible()

    // 归档 → 默认列表隐藏 → 已归档筛选可见（含状态）
    await openSessionMenu(window, 'Beta 重命名')
    await window.getByRole('menuitem', { name: '归档' }).click()
    await expect(sessionItem(window, 'Beta 重命名')).toHaveCount(0)
    await window.getByLabel('显示已归档').click()
    await expect(sessionItem(window, 'Beta 重命名')).toBeVisible()
    await expect(sessionItem(window, 'Beta 重命名')).toContainText('已归档')

    // 删除二次确认（归档视图内）
    await openSessionMenu(window, 'Beta 重命名')
    await window.getByRole('menuitem', { name: '删除' }).click()
    await expect(
      window.locator('.ant-modal-confirm-title', { hasText: '删除会话？' })
    ).toBeVisible()
    await window.getByRole('button', { name: /删\s*除/ }).click()
    await expect(sessionItem(window, 'Beta 重命名')).toHaveCount(0)
    await window.getByLabel('显示已归档').click()

    // 两目录隔离：B 空间为空，新建只属于 B
    await workspaceItem(window, 'ws-b').click()
    await expect(window.getByText('尚无会话')).toBeVisible()
    await createSessionViaUi(window, 'B 会话')
    await workspaceItem(window, 'ws-a').click()
    await expect(sessionItem(window, 'Alpha 会话')).toBeVisible()
    await expect(sessionItem(window, 'B 会话')).toHaveCount(0)

    // 无效目录：校验错误且列表不变
    const invalid = (await addWorkspaceViaBridge(
      window,
      path.join(root, 'missing-directory')
    )) as { code?: string }
    expect(invalid.code).toBe('WORKSPACE_INVALID')
    await expect(window.getByTestId('workspace-item')).toHaveCount(2)
  } finally {
    // 先关闭应用/本测试引擎并等待进程退出，再清理临时工作空间；
    // 空目录仍被外部扫描器短暂锁定（EBUSY/EPERM）时转 detached 清理，测试不因环境锁失败
    await stopElectronApp(app, stateDir)
    try {
      await retryCleanup(async () => {
        await rm(root, { recursive: true, force: true })
      }, 4, 500)
    } catch {
      scheduleDeferredDirectoryRemoval(root)
    }
  }
})

test('US1：重启恢复活动工作空间与会话列表、不自动打开会话、归档状态持久', async ({
  app,
  window,
  userDataDir,
  stateDir
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-us1-restart-'))
  const workspaceA = path.join(root, 'ws-a')
  await mkdir(workspaceA, { recursive: true })

  try {
    await waitEngineReady(window)
    expect(await addWorkspaceViaBridge(window, workspaceA)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)
    await workspaceItem(window, 'ws-a').click()

    await createSessionViaUi(window, '恢复会话一')
    await createSessionViaUi(window, '恢复会话二')
    await openSessionMenu(window, '恢复会话二')
    await window.getByRole('menuitem', { name: '重命名' }).click()
    await window.getByLabel('会话标题').fill('恢复目标')
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await expect(sessionItem(window, '恢复目标')).toBeVisible()

    // 归档非当前会话（持久化验证）
    await openSessionMenu(window, '恢复会话一')
    await window.getByRole('menuitem', { name: '归档' }).click()
    await expect(sessionItem(window, '恢复会话一')).toHaveCount(0)
    await expect(sessionItem(window, '恢复目标')).toHaveAttribute('aria-current', 'true')

    // 关闭并重启（同一 userData/XDG → 恢复上次空间与列表；005 FR-039(c) 不自动打开会话）
    await stopElectronApp(app, stateDir)

    const relaunched = await launchElectronApp({
      userDataDir,
      stateDir,
      enginePort: await allocateFreePort()
    })
    try {
      const restartedWindow = await relaunched.firstWindow()
      await restartedWindow.waitForLoadState('domcontentloaded')
      await waitEngineReady(restartedWindow)

      // 活动工作空间与侧栏列表恢复
      await expect(workspaceItem(restartedWindow, 'ws-a')).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      await expect(sessionItem(restartedWindow, '恢复目标')).toBeVisible()
      // 启动不自动打开上次会话（005 替代 002 行为，非削弱）
      await expect(sessionItem(restartedWindow, '恢复目标')).not.toHaveAttribute(
        'aria-current',
        'true'
      )
      // 可手动打开
      await sessionItem(restartedWindow, '恢复目标').click()
      await expect(sessionItem(restartedWindow, '恢复目标')).toHaveAttribute(
        'aria-current',
        'true'
      )
      await expect(restartedWindow.getByTestId('chat-pane')).toBeVisible({ timeout: 15_000 })

      await restartedWindow.getByLabel('显示已归档').click()
      await expect(sessionItem(restartedWindow, '恢复会话一')).toBeVisible()
      await expect(sessionItem(restartedWindow, '恢复会话一')).toContainText('已归档')
    } finally {
      await stopElectronApp(relaunched, stateDir)
    }
  } finally {
    await stopElectronApp(app, stateDir)
    await retryCleanup(async () => {
      await rm(root, { recursive: true, force: true })
    }, 40, 500)
  }
})
