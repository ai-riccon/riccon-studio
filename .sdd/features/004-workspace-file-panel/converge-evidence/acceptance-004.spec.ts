import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from '../../../../apps/desktop/e2e/fixtures/app'
import { allocateFreePort } from '../../../../apps/desktop/e2e/fixtures/engine'
import { seedFilesWorkspace } from '../../../../apps/desktop/e2e/fixtures/files'
import { createTempWorkspace } from '../../../../apps/desktop/e2e/fixtures/workspace'

/**
 * 004 终局验收脚本（spec-auditor converge-R2；审计证据工具，非产品测试）：
 * - 真实 Electron + 真实 opencode 引擎（fixtures/app 隔离 userData/XDG/随机端口）
 * - 每检查点截图（scale:'css'，宽度 ≤1280px）
 * - 覆盖 FR-016(a–l) 与 SC-008 的审计检查点，补充 L5 套件未截图项：
 *   菜单入口、面板切换、文件消失自动刷新（T032 真实操作）、工作空间切换清空预览、1024 响应式。
 */

test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const SCREENSHOT_DIR = path.resolve(__dirname, '../acceptance/screenshots')

const repoRoot = path.resolve(__dirname, '../../../..')
const engineBinary = path.join(repoRoot, 'apps/desktop/resources/engine/win32-x64/opencode.exe')
const serviceModuleUrl = pathToFileURL(
  path.join(repoRoot, 'node_modules/@opencode/client/dist/promise/service.js')
).href

/** FR-016(j)：真实外部 server（内置引擎以 service 模式扮演；us2 场景8 同设施）。 */
let externalService: {
  ensure(options: {
    command?: readonly string[]
    env?: Record<string, string>
    version?: string | ((version: string) => boolean)
  }): Promise<{ url: string; auth?: { username: string; password: string } }>
  stop(options?: { pty?: 'clear' | 'handoff' }): Promise<void>
} | null = null
let externalStateDir: string | null = null
let externalEndpoint: { url: string; auth?: { username: string; password: string } } | null = null
const previousXdgStateHome = process.env['XDG_STATE_HOME']

test.beforeAll(async () => {
  externalStateDir = await mkdtemp(path.join(tmpdir(), 'riccon-acceptance-004-external-'))
  const port = await allocateFreePort()
  process.env['XDG_STATE_HOME'] = externalStateDir
  const serviceModule = (await import(serviceModuleUrl)) as unknown as {
    Service: NonNullable<typeof externalService>
  }
  externalService = serviceModule.Service
  externalEndpoint = await serviceModule.Service.ensure({
    command: [engineBinary, 'serve', '--service', '--port', String(port)],
    env: { ...process.env, XDG_STATE_HOME: externalStateDir },
    version: '2.4.3'
  })
})

test.afterAll(async () => {
  await externalService?.stop({ pty: 'clear' }).catch(() => undefined)
  if (previousXdgStateHome === undefined) {
    delete process.env['XDG_STATE_HOME']
  } else {
    process.env['XDG_STATE_HOME'] = previousXdgStateHome
  }
  if (externalStateDir !== null) {
    await rm(externalStateDir, { recursive: true, force: true })
  }
})

async function waitEngineReady(window: Page): Promise<void> {
  await expect(window.locator('.ric-status')).toContainText('引擎就绪', { timeout: 45_000 })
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
          const view = globalThis as unknown as { innerWidth: number; innerHeight: number }
          return { width: view.innerWidth, height: view.innerHeight }
        }),
      { timeout: 10_000, intervals: [100] }
    )
    .toMatchObject({ width })
  await window.waitForTimeout(120)
}

/** 截图（scale:'css' → 文件宽度 = CSS 视口宽度，满足 ≤1280px）。 */
async function screenshot(window: Page, name: string): Promise<void> {
  await window.screenshot({ path: path.join(SCREENSHOT_DIR, name), scale: 'css' })
}

async function screenshotClean(window: Page, name: string): Promise<void> {
  await window.mouse.move(8, 8)
  await window.evaluate(() => {
    const active = (
      globalThis as unknown as { document?: { activeElement?: { blur?: () => void } | null } }
    ).document?.activeElement
    active?.blur?.()
  })
  await window.waitForTimeout(150)
  await screenshot(window, name)
}

async function addWorkspaceViaBridge(window: Page, workspacePath: string): Promise<unknown> {
  return await window.evaluate(
    async (targetPath) =>
      await (
        globalThis as unknown as {
          riccon: { workspaces: { add(input: { path: string }): Promise<unknown> } }
        }
      ).riccon.workspaces.add({ path: targetPath }),
    workspacePath
  )
}

async function openWorkspace(window: Page, workspacePath: string): Promise<void> {
  expect(await addWorkspaceViaBridge(window, workspacePath)).not.toHaveProperty('code')
  await window.reload({ waitUntil: 'domcontentloaded' })
  await waitEngineReady(window)
  const item = window.getByTestId('workspace-item').first()
  await expect(item).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(
      async () => {
        await item.click()
        return await item.getAttribute('aria-pressed')
      },
      { timeout: 15_000, intervals: [250] }
    )
    .toBe('true')
}

async function openFilesPanel(window: Page): Promise<void> {
  await window.getByLabel('打开工作区文件').click()
  await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
  await expect(window.getByPlaceholder('筛选文件…')).toBeVisible()
}

test('验收 FR-016(a/b/c/d/e/f/g/h)：1280 主流程逐检查点', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const tree = window.locator('.ric-file-tree')
    await expect(tree.locator('[data-path="README.md"]')).toBeVisible()
    await screenshotClean(window, 'FR-016-a-1.png')

    // 懒加载展开（FR-016(b)）
    await tree.locator('[data-path="src"]').click()
    await tree.locator('[data-path="src/nested"]').click()
    await tree.locator('[data-path="src/nested/deep"]').click()
    await expect(tree.locator('[data-path="src/nested/deep/deep.txt"]')).toBeVisible()
    await screenshotClean(window, 'FR-016-b-1.png')

    // 文本预览 + 面包屑/行号（FR-016(c)(d)）
    await tree.locator('[data-path="README.md"]').click()
    const preview = window.locator('.ric-file-preview')
    await expect(preview).toHaveAttribute('data-kind', 'text')
    await expect(preview.locator('.ric-file-preview__breadcrumb')).toContainText('README.md')
    await expect(preview.locator('.ric-file-preview__line-number').first()).toHaveText('1')
    await screenshotClean(window, 'FR-016-c-1.png')

    // 返回恢复对话且树状态保留（FR-016(c)）
    await window.keyboard.press('Escape')
    await expect(window.locator('.ric-chat__preview')).toHaveCount(0)
    await expect(window.locator('.ric-chat__body')).toBeVisible()
    await expect(tree.locator('[data-path="src/nested/deep/deep.txt"]')).toBeVisible()

    // 截断提示（FR-016(d)）
    await tree.locator('[data-path="big.txt"]').click()
    await expect(preview.locator('.ric-file-preview__notice')).toContainText('已截断')
    await screenshotClean(window, 'FR-016-d-1.png')

    // 图片与二进制（FR-016(e)）
    await tree.locator('[data-path="image.png"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'image')
    await expect(preview.locator('img.ric-file-preview__image')).toBeVisible()
    await screenshotClean(window, 'FR-016-e-1.png')
    await tree.locator('[data-path="tool.exe"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'binary')
    await expect(preview.locator('.ric-file-preview__details')).toBeVisible()
    await screenshotClean(window, 'FR-016-e-2.png')

    // 搜索（FR-016(f)）
    const filter = window.getByPlaceholder('筛选文件…')
    await filter.fill('unique-needle')
    const result = window.locator('.ric-file-search__row[data-path="unique-needle.txt"]')
    await expect(result).toBeVisible({ timeout: 15_000 })
    await screenshotClean(window, 'FR-016-f-1.png')
    await filter.fill('match-file')
    await expect(window.locator('.ric-file-search__notice')).toBeVisible({ timeout: 15_000 })
    await screenshotClean(window, 'FR-016-f-2.png')
    await filter.fill('')
    await expect(tree).toBeVisible()

    // 右键菜单（FR-016(g)）+ 只读边界（FR-016(h)）：仅复制/本地动作，无写类入口
    await tree.locator('[data-path="README.md"]').click({ button: 'right' })
    const menu = window.locator('.ant-dropdown:visible')
    await expect(menu.getByText('复制路径', { exact: true })).toBeVisible()
    await expect(menu.getByText('复制相对路径', { exact: true })).toBeVisible()
    await expect(menu.getByText('在文件资源管理器中显示', { exact: true })).toBeVisible()
    await expect(menu.getByText('用系统应用打开', { exact: true })).toBeVisible()
    for (const forbidden of ['新建', '删除', '重命名', '编辑', '添加到任务']) {
      await expect(menu.getByText(forbidden)).toHaveCount(0)
    }
    await screenshot(window, 'FR-016-g-1.png')
    await window.keyboard.press('Escape')
  } finally {
    await workspace.cleanup()
  }
})

test('验收 FR-016(a)：应用菜单入口与右栏视图切换', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)

    // 头部按钮进入文件视图
    await openFilesPanel(window)
    // 切回上下文面板
    await window.getByLabel('切换到上下文面板').click()
    await expect(window.locator('[aria-label="上下文面板"]')).toBeVisible()
    // 点击中央空白画布消除按钮 tooltip，再截图（证据洁净）
    await window.mouse.click(640, 600)
    await window.waitForTimeout(250)
    await screenshotClean(window, 'FR-016-a-2.png')

    // 应用菜单「打开工作区文件」→ app:navigateFiles → 文件视图
    const menuInfo = await app.evaluate(({ Menu, BrowserWindow }) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById('app-menu-open-files') ?? null
      const win = BrowserWindow.getAllWindows()[0]
      if (item !== null && win !== undefined) {
        item.click(item, win, {})
      }
      return { id: item?.id ?? null, label: item?.label ?? null, accelerator: item?.accelerator ?? null }
    })
    console.log('[acceptance] menu item =', JSON.stringify(menuInfo))
    await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
    await screenshotClean(window, 'FR-016-a-3.png')
  } finally {
    await workspace.cleanup()
  }
})

test('验收 FR-016(i)：文件消失 → 错误提示 + 目录自动刷新移除条目', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await workspace.writeFile('vanishing.txt', 'will disappear\n')
    await workspace.writeFile('stable.txt', 'stable\n')
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const tree = window.locator('.ric-file-tree')
    await expect(tree.locator('[data-path="vanishing.txt"]')).toBeVisible()

    // 列表与读取之间删除文件 → 点击预览触发 FILE_NOT_FOUND
    await rm(path.join(workspace.path, 'vanishing.txt'))
    await tree.locator('[data-path="vanishing.txt"]').click()
    const preview = window.locator('.ric-file-preview')
    await expect(preview.locator('.ant-alert-error')).toBeVisible({ timeout: 15_000 })
    await screenshotClean(window, 'FR-016-i-1.png')

    // T032：自动刷新目录（无需手动刷新），幽灵条目被移除
    await expect(tree.locator('[data-path="vanishing.txt"]')).toHaveCount(0, { timeout: 15_000 })
    await expect(tree.locator('[data-path="stable.txt"]')).toBeVisible()
    await screenshotClean(window, 'FR-016-i-2.png')
  } finally {
    await workspace.cleanup()
  }
})

test('验收 FR-016(i)：切换工作空间清空预览并重载文件树', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspaceA = await createTempWorkspace({})
  const workspaceB = await createTempWorkspace({})
  try {
    await workspaceA.writeFile('a-only.txt', 'workspace A\n')
    await workspaceB.writeFile('b-only.txt', 'workspace B\n')
    expect(await addWorkspaceViaBridge(window, workspaceA.path)).not.toHaveProperty('code')
    expect(await addWorkspaceViaBridge(window, workspaceB.path)).not.toHaveProperty('code')
    await window.reload({ waitUntil: 'domcontentloaded' })
    await waitEngineReady(window)

    const itemA = window.getByTestId('workspace-item').filter({ hasText: path.basename(workspaceA.path) })
    await expect(itemA).toBeVisible({ timeout: 15_000 })
    await expect
      .poll(
        async () => {
          await itemA.click()
          return await itemA.getAttribute('aria-pressed')
        },
        { timeout: 15_000, intervals: [250] }
      )
      .toBe('true')

    await openFilesPanel(window)
    const tree = window.locator('.ric-file-tree')
    await expect(tree.locator('[data-path="a-only.txt"]')).toBeVisible()
    await tree.locator('[data-path="a-only.txt"]').click()
    await expect(window.locator('.ric-file-preview')).toBeVisible()

    const itemB = window.getByTestId('workspace-item').filter({ hasText: path.basename(workspaceB.path) })
    await expect
      .poll(
        async () => {
          await itemB.click()
          return await itemB.getAttribute('aria-pressed')
        },
        { timeout: 15_000, intervals: [250] }
      )
      .toBe('true')

    // 预览关闭、对话恢复；文件视图仍是当前右栏视图 → 树重载为 B 空间根层
    await expect(window.locator('.ric-chat__preview')).toHaveCount(0)
    await expect(window.locator('.ric-chat__body')).toBeVisible()
    await expect(tree.locator('[data-path="b-only.txt"]')).toBeVisible({ timeout: 15_000 })
    await expect(tree.locator('[data-path="a-only.txt"]')).toHaveCount(0)
    await screenshotClean(window, 'FR-016-i-3.png')
  } finally {
    await workspaceA.cleanup()
    await workspaceB.cleanup()
  }
})

test('验收 FR-016(k/l)：1280 键盘焦点 + 1024×768 响应式无破版', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    // 键盘：筛选框 → Tab（刷新）→ Tab（树）→ 方向键到 README，焦点环 2px
    const tree = window.locator('.ric-file-tree')
    await window.getByPlaceholder('筛选文件…').click()
    await window.keyboard.press('Tab')
    await window.keyboard.press('Tab')
    const activeTreePath = async (): Promise<string | null> =>
      await window.evaluate(() => {
        const view = globalThis as unknown as {
          document: {
            querySelector: (selector: string) => {
              getAttribute: (name: string) => string | null
            } | null
          }
        }
        return (
          view.document.querySelector('.ant-tree-treenode-active [data-path]')?.getAttribute('data-path') ??
          null
        )
      })
    for (let attempt = 0; attempt < 15; attempt += 1) {
      if ((await activeTreePath()) === 'README.md') break
      await window.keyboard.press('ArrowDown')
    }
    await expect.poll(activeTreePath).toBe('README.md')
    const readOutline = async (): Promise<{ width: string; style: string; color: string }> =>
      await window.evaluate(() => {
        const view = globalThis as unknown as {
          document: { querySelector: (selector: string) => unknown }
          getComputedStyle: (element: unknown) => {
            outlineWidth: string
            outlineStyle: string
            outlineColor: string
          }
        }
        const node = view.document.querySelector(
          '.ric-file-tree .ant-tree-treenode-active .ant-tree-node-content-wrapper'
        )
        const style = view.getComputedStyle(node)
        return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor.replace(/\s+/g, '') }
      })
    // AntD 行样式带 160ms transition：等待终值 accent 绿再截图（L5 US5 同口径）
    await expect.poll(async () => (await readOutline()).color).toBe('rgb(14,159,110)')
    const outline = await readOutline()
    expect(outline.style).not.toBe('none')
    expect(Number.parseFloat(outline.width)).toBeGreaterThanOrEqual(2)
    await screenshot(window, 'FR-016-k-1.png')

    // 1024×768：右栏文件面板可用、无横向溢出、预览不破版
    await resizeWindow(app, window, 1024, 768)
    if ((await window.locator('[aria-label="工作区文件面板"]').count()) === 0) {
      await openFilesPanel(window)
    }
    await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
    await tree.locator('[data-path="README.md"]').click()
    await expect(window.locator('.ric-file-preview')).toBeVisible()
    const overflow = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: { documentElement: { scrollWidth: number; clientWidth: number } }
      }
      return {
        scrollWidth: view.document.documentElement.scrollWidth,
        clientWidth: view.document.documentElement.clientWidth
      }
    })
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth)
    await screenshotClean(window, 'FR-016-l-1.png')
  } finally {
    await workspace.cleanup()
  }
})

test('验收 FR-016(j)：外部 server 模式浏览/预览/搜索（真实引擎，无本地元数据）', async ({
  app,
  window
}) => {
  test.setTimeout(240_000)
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)
  if (externalEndpoint === null) {
    throw new Error('外部 server 未就绪')
  }

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)

    // 设置 → 外部 server → 测试连接 → 保存并切换（真实用户动作）
    await window.getByRole('button', { name: /设\s*置/ }).click()
    await window.getByText('外部 server', { exact: true }).click()
    await window.getByLabel('外部 server URL').fill(externalEndpoint.url)
    await window.getByLabel('用户名').fill(externalEndpoint.auth?.username ?? 'opencode')
    await window.getByLabel('凭证', { exact: true }).fill(externalEndpoint.auth?.password ?? 'no-auth')
    await window.getByRole('button', { name: /测试连接/ }).click()
    await expect(window.getByText(/连接成功/)).toBeVisible({ timeout: 20_000 })
    await window.getByRole('button', { name: /保存并切换/ }).click()
    await expect(window.getByText(/已切换到外部 server 模式/)).toBeVisible({ timeout: 30_000 })
    await window.keyboard.press('Escape')
    await waitEngineReady(window)

    // 外部模式：文件能力经引擎 fs API（真实外部 server）
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)
    const tree = window.locator('.ric-file-tree')
    await expect(tree.locator('[data-path="README.md"]')).toBeVisible({ timeout: 20_000 })
    await expect(tree.locator('[data-path="src"]')).toBeVisible()
    await screenshotClean(window, 'FR-016-j-1.png')

    // 预览可用；无 size/修改时间元数据（meta 仅 UTF-8 编码标注）
    await tree.locator('[data-path="README.md"]').click()
    const preview = window.locator('.ric-file-preview')
    await expect(preview).toHaveAttribute('data-kind', 'text')
    await expect(preview.locator('.ric-file-preview__line-text').first()).toContainText(
      '# Riccon files fixture'
    )
    await expect(preview.locator('.ric-file-preview__meta')).toHaveText('UTF-8')
    await screenshotClean(window, 'FR-016-j-2.png')

    // 搜索（引擎 find，type='file'）
    await window.getByPlaceholder('筛选文件…').fill('unique-needle')
    await expect(
      window.locator('.ric-file-search__row[data-path="unique-needle.txt"]')
    ).toBeVisible({ timeout: 20_000 })
    await screenshotClean(window, 'FR-016-j-3.png')
  } finally {
    await workspace.cleanup()
  }
})
