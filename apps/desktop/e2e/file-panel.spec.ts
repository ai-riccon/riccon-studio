import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/app'
import { seedFilesWorkspace } from './fixtures/files'
import { createTempWorkspace } from './fixtures/workspace'

/**
 * 004 US1 E2E（T014，FR-016 / SC-008 浏览部分）：
 * 真实 Electron + 真实 opencode 引擎 + 隔离 XDG/临时工作空间：
 * - 打开「工作区文件」视图（头部图标）→ 无工作空间引导
 * - 根层可见、目录优先排序、`.git`/`node_modules` 隐藏
 * - 逐层懒加载展开（src → nested → deep → deep.txt）、选中态、折叠
 * - 空工作空间空态
 * 截图落 .sdd/features/004-workspace-file-panel/acceptance/screenshots/（每检查点）。
 * 目录注入：原生目录对话框不可驱动 → preload workspaces:add 注入后 reload，其余流程走真实 UI。
 */

test.describe.configure({ mode: 'serial' })

// e2e/ → desktop → apps → repo 根
const acceptanceDir = path.resolve(
  __dirname,
  '../../../.sdd/features/004-workspace-file-panel/acceptance/screenshots'
)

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

async function screenshot(window: Page, name: string): Promise<void> {
  // 移开鼠标并清除焦点，避免 tooltip/悬停态进入验收截图
  await window.mouse.move(8, 8)
  await window.evaluate(() => {
    const active = (
      globalThis as unknown as { document?: { activeElement?: { blur?: () => void } | null } }
    ).document?.activeElement
    active?.blur?.()
  })
  await window.waitForTimeout(150)
  await window.screenshot({ path: path.join(acceptanceDir, name) })
}

/** 注入临时工作空间 → reload 经真实启动恢复 → 选中（注入路径为唯一非 UI 步骤）。 */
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

test.beforeAll(async () => {
  await mkdir(acceptanceDir, { recursive: true })
})

test('US1：无工作空间时打开文件面板显示引导并可切回上下文', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  await openFilesPanel(window)
  await expect(window.getByText('尚未打开工作空间')).toBeVisible()
  await expect(window.getByPlaceholder('筛选文件…')).toBeDisabled()
  await screenshot(window, 'us1-no-workspace-1280.png')

  await window.getByLabel('切换到上下文面板').click()
  await expect(window.locator('[aria-label="上下文面板"]')).toBeVisible()
})

test('US1：浏览根层/隐藏规则/排序/逐层懒加载/选中/折叠', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const tree = window.locator('.ric-file-tree')
    await expect(tree).toBeVisible()

    // 根层可见：目录 + 文件
    await expect(tree.locator('[data-path="src"]')).toBeVisible()
    await expect(tree.locator('[data-path="README.md"]')).toBeVisible()
    await expect(tree.locator('[data-path="big.txt"]')).toBeVisible()

    // 隐藏规则：.git / node_modules 不出现
    await expect(tree.locator('[data-path=".git"]')).toHaveCount(0)
    await expect(tree.locator('[data-path="node_modules"]')).toHaveCount(0)

    // 排序：目录优先，其后文件按名称不区分大小写（抽查相对顺序）
    const topLevel = await tree.locator('[data-file-type]').evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const element = node as unknown as { getAttribute(name: string): string | null }
          return {
            path: element.getAttribute('data-path'),
            type: element.getAttribute('data-file-type')
          }
        })
        .filter((item): item is { path: string; type: string } => item.path !== null)
        .filter((item) => !item.path.includes('/'))
    )
    const firstFileIndex = topLevel.findIndex((item) => item.type === 'file')
    expect(firstFileIndex).toBeGreaterThan(0)
    expect(topLevel.slice(0, firstFileIndex).every((item) => item.type === 'directory')).toBe(true)
    expect(topLevel.slice(firstFileIndex).every((item) => item.type === 'file')).toBe(true)
    const paths = topLevel.map((item) => item.path)
    expect(paths.indexOf('big.txt')).toBeLessThan(paths.indexOf('README.md'))

    // 懒加载：未展开前深层条目不存在；逐层展开后出现
    await expect(tree.locator('[data-path="src/nested"]')).toHaveCount(0)
    await tree.locator('[data-path="src"]').click()
    await expect(tree.locator('[data-path="src/hello.ts"]')).toBeVisible()
    await expect(tree.locator('[data-path="src/nested"]')).toBeVisible()
    await tree.locator('[data-path="src/nested"]').click()
    await expect(tree.locator('[data-path="src/nested/deep"]')).toBeVisible()
    await tree.locator('[data-path="src/nested/deep"]').click()
    await expect(tree.locator('[data-path="src/nested/deep/deep.txt"]')).toBeVisible()
    await screenshot(window, 'us1-browse-expanded-1280.png')

    // 选中态（B3 仅选中；预览属 US2）
    await tree.locator('[data-path="README.md"]').click()
    await expect(tree.locator('[data-path="README.md"]')).toHaveAttribute('data-selected', 'true')

    // 折叠：隐藏已加载子层（缓存保留，展开不重拉由单测覆盖）
    await tree.locator('[data-path="src"]').click()
    await expect(tree.locator('[data-path="src/nested"]')).toHaveCount(0)
  } finally {
    await workspace.cleanup()
  }
})

test('US1：空工作空间显示空态', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    // 空根目录：移除 fixture 默认 opencode.json（应用使用引擎默认配置）
    await rm(workspace.configPath)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    await expect(window.getByText('暂无文件')).toBeVisible()
    await expect(window.getByText('工作空间为空或尚未加载')).toBeVisible()
    await screenshot(window, 'us1-empty-workspace-1280.png')
  } finally {
    await workspace.cleanup()
  }
})

/**
 * 004 US2 E2E（T018，FR-016 / SC-008 预览部分）：
 * 点击文件 → 中央画布预览（面包屑/行号/截断/图片/二进制说明）；
 * 返回恢复对话（对话画布保持挂载），树展开状态保留。
 */

test('US2：文本预览（面包屑/行号）→ 返回对话并保留树状态', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const tree = window.locator('.ric-file-tree')
    await tree.locator('[data-path="src"]').click()
    await tree.locator('[data-path="src/nested"]').click()
    await tree.locator('[data-path="src/nested/deep"]').click()
    await expect(tree.locator('[data-path="src/nested/deep/deep.txt"]')).toBeVisible()

    await tree.locator('[data-path="src/nested/deep/deep.txt"]').click()

    const preview = window.locator('.ric-file-preview')
    await expect(preview).toBeVisible()
    await expect(preview).toHaveAttribute('data-kind', 'text')
    const breadcrumb = preview.locator('.ric-file-preview__breadcrumb')
    for (const segment of ['工作空间', 'src', 'nested', 'deep', 'deep.txt']) {
      await expect(breadcrumb).toContainText(segment)
    }
    await expect(preview.locator('.ric-file-preview__line-number').first()).toHaveText('1')
    await expect(preview.locator('.ric-file-preview__line-text').first()).toHaveText('deep file')
    await expect(preview.locator('.ric-file-preview__meta')).toContainText('UTF-8')
    // 对话画布保持挂载但隐藏 → 返回后滚动位置自然保留
    await expect(window.locator('.ric-chat__body')).toBeHidden()
    await screenshot(window, 'us2-text-preview-1280.png')

    await window.getByLabel('返回对话').click()
    await expect(window.locator('.ric-chat__preview')).toHaveCount(0)
    await expect(window.locator('.ric-chat__body')).toBeVisible()
    // 树展开状态保留（面板未卸载）
    await expect(tree.locator('[data-path="src/nested"]')).toBeVisible()
    await expect(tree.locator('[data-path="src/nested/deep/deep.txt"]')).toBeVisible()
  } finally {
    await workspace.cleanup()
  }
})

test('US2：大文本截断提示、图片内嵌与二进制说明', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const tree = window.locator('.ric-file-tree')
    const preview = window.locator('.ric-file-preview')

    // >256KB 文本：本地模式显示总量
    await tree.locator('[data-path="big.txt"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'text')
    await expect(preview.locator('.ric-file-preview__notice')).toContainText(
      '已截断：仅显示前 256KB / 共 300 KB'
    )
    await screenshot(window, 'us2-truncated-1280.png')

    // PNG：Blob URL 内嵌显示
    await tree.locator('[data-path="image.png"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'image')
    const image = preview.locator('img.ric-file-preview__image')
    await expect(image).toBeVisible()
    await expect(image).toHaveAttribute('src', /^blob:/)
    await expect
      .poll(async () =>
        await image.evaluate((node) => (node as unknown as { naturalWidth: number }).naturalWidth)
      )
      .toBeGreaterThan(0)
    await expect(preview.locator('.ric-file-preview__meta')).toContainText('image/png')
    await screenshot(window, 'us2-image-preview-1280.png')

    // 二进制：说明 + MIME 提示；本地模式提供「用系统应用打开」（不实际触发）
    await tree.locator('[data-path="tool.exe"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'binary')
    await expect(preview.locator('.ric-file-preview__reason')).toContainText(
      '二进制文件，暂不支持预览'
    )
    await expect(preview.locator('.ric-file-preview__meta')).toContainText(
      'application/octet-stream'
    )
    await expect(window.getByLabel('用系统应用打开')).toBeVisible()
    await screenshot(window, 'us2-binary-preview-1280.png')
  } finally {
    await workspace.cleanup()
  }
})

/**
 * 004 US3 E2E（T021，FR-016 / SC-008 搜索部分）：
 * 「筛选文件…」→ 300ms 防抖后按文件名全工作空间搜索，结果平铺相对路径并替换树；
 * 唯一文件名可打开预览；清空恢复树；无匹配显示引导；>50 显示超限提示。
 */

test('US3：唯一文件名搜索返回结果、可打开预览并清空恢复树', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const filter = window.getByPlaceholder('筛选文件…')
    const rows = window.locator('.ric-file-search__row')
    await filter.fill('unique-needle')

    await expect(rows).toHaveCount(1)
    const needle = window.locator('.ric-file-search__row[data-path="unique-needle.txt"]')
    await expect(needle).toBeVisible()
    // 搜索结果替换树视图
    await expect(window.locator('.ric-file-tree')).toHaveCount(0)
    await screenshot(window, 'us3-search-unique-1280.png')

    // 点击结果打开中央预览
    await needle.click()
    const preview = window.locator('.ric-file-preview')
    await expect(preview).toHaveAttribute('data-kind', 'text')
    await expect(preview.locator('.ric-file-preview__line-text').first()).toHaveText('needle')

    // 清空恢复树
    await filter.fill('')
    await expect(window.locator('.ric-file-tree')).toBeVisible()
    await expect(rows).toHaveCount(0)
    await expect(window.locator('[data-path="README.md"]')).toBeVisible()
  } finally {
    await workspace.cleanup()
  }
})

test('US3：无匹配时显示空结果引导', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    await window.getByPlaceholder('筛选文件…').fill('zzz-no-such-file')
    await expect(window.getByText('无匹配文件')).toBeVisible()
    await expect(window.locator('.ric-file-search__row')).toHaveCount(0)
    await screenshot(window, 'us3-search-empty-1280.png')
  } finally {
    await workspace.cleanup()
  }
})

test('US3：超过 50 条时显示前 50 条与细化提示', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    await window.getByPlaceholder('筛选文件…').fill('match-file')
    const rows = window.locator('.ric-file-search__row')
    await expect(rows).toHaveCount(50, { timeout: 15_000 })
    await expect(window.getByText('仅显示前 50 条，请细化关键词')).toBeVisible()
    await screenshot(window, 'us3-search-truncated-1280.png')
  } finally {
    await workspace.cleanup()
  }
})

/**
 * 004 US4 E2E（T024，FR-016 / SC-008 操作辅助部分）：
 * 右键文件/目录/搜索行 → 复制路径/复制相对路径；本地模式显示资源管理器/系统打开（仅断言可见，不实际触发）；
 * 目录无「用系统应用打开」；无编辑/新建/删除/重命名入口（只读）。
 * 剪贴板经 Electron main clipboard 读取（不触碰真实用户目录文件）。
 */

test('US4：右键菜单复制路径/相对路径且仅本地动作可见', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const tree = window.locator('.ric-file-tree')
    const readClipboard = async (): Promise<string> =>
      await app.evaluate(({ clipboard }) => clipboard.readText())
    /** 菜单关闭有过渡动画：等旧菜单完全隐藏后再开下一个，避免 role 匹配重叠。 */
    const waitMenuClosed = async (): Promise<void> => {
      await expect(window.getByRole('menu')).toHaveCount(0)
    }

    // 文件菜单：复制两项 + 本地两项（系统打开仅文件）
    await tree.locator('[data-path="README.md"]').click({ button: 'right' })
    const fileMenu = window.getByRole('menu')
    await expect(fileMenu).toBeVisible()
    await expect(fileMenu.getByText('复制路径', { exact: true })).toBeVisible()
    await expect(fileMenu.getByText('复制相对路径', { exact: true })).toBeVisible()
    await expect(fileMenu.getByText('在文件资源管理器中显示', { exact: true })).toBeVisible()
    await expect(fileMenu.getByText('用系统应用打开', { exact: true })).toBeVisible()
    // 只读边界：无编辑/新建/删除/重命名入口
    for (const forbidden of ['编辑', '新建', '删除', '重命名']) {
      await expect(fileMenu.getByText(forbidden, { exact: true })).toHaveCount(0)
    }
    await screenshot(window, 'us4-context-menu-file-1280.png')

    await fileMenu.getByText('复制路径', { exact: true }).click()
    await expect
      .poll(readClipboard)
      .toBe(path.join(workspace.path, 'README.md'))
    await waitMenuClosed()

    // 目录菜单：本地动作仅资源管理器显示（无系统打开）
    await tree.locator('[data-path="src"]').click({ button: 'right' })
    const directoryMenu = window.getByRole('menu')
    await expect(directoryMenu).toBeVisible()
    await expect(directoryMenu.getByText('在文件资源管理器中显示', { exact: true })).toBeVisible()
    await expect(directoryMenu.getByText('用系统应用打开', { exact: true })).toHaveCount(0)
    await screenshot(window, 'us4-context-menu-directory-1280.png')

    await directoryMenu.getByText('复制相对路径', { exact: true }).click()
    await expect.poll(readClipboard).toBe('src')
    await waitMenuClosed()

    // 搜索行菜单：复制绝对路径 = 工作空间绝对路径 + 相对路径
    await window.getByPlaceholder('筛选文件…').fill('unique-needle')
    const row = window.locator('.ric-file-search__row[data-path="unique-needle.txt"]')
    await expect(row).toBeVisible()
    await row.click({ button: 'right' })
    const searchMenu = window.getByRole('menu')
    await expect(searchMenu.getByText('复制路径', { exact: true })).toBeVisible()
    await searchMenu.getByText('复制路径', { exact: true }).click()
    await expect
      .poll(readClipboard)
      .toBe(path.join(workspace.path, 'unique-needle.txt'))

    // 资源管理器/系统打开未实际触发：无错误提示（仅可见性断言）
    await expect(window.locator('.ant-message-error')).toHaveCount(0)
  } finally {
    await workspace.cleanup()
  }
})
