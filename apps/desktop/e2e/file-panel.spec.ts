import { mkdir, rm, writeFile } from 'node:fs/promises'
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
const acceptanceRoot = path.resolve(
  __dirname,
  '../../../.sdd/features/004-workspace-file-panel/acceptance'
)
const acceptanceDir = path.join(acceptanceRoot, 'screenshots')
/** T027 性能证据（SC-008 本地引擎基线）。 */
const performancePath = path.join(acceptanceRoot, 'performance.json')
/** 006 T009：本特性验收证据目录（截图/title 原始值；不写入 004 历史截图）。 */
const evidenceRoot = path.resolve(
  __dirname,
  '../../../.sdd/features/006-ux-debt-polish/acceptance'
)
const evidenceShots = path.join(evidenceRoot, 'screenshots')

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

/** 006 T009：同上口径，但落 006 验收目录（不触碰 004 历史截图）。 */
async function evidenceScreenshot(window: Page, name: string): Promise<void> {
  await window.mouse.move(8, 8)
  await window.evaluate(() => {
    const active = (
      globalThis as unknown as { document?: { activeElement?: { blur?: () => void } | null } }
    ).document?.activeElement
    active?.blur?.()
  })
  await window.waitForTimeout(150)
  // scale: 'css' → 按 CSS 像素落盘（≤1280 预算；不受 DPR 放大影响）
  await window.screenshot({ path: path.join(evidenceShots, name), scale: 'css' })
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

interface ContrastItem {
  selector: string
  label: string
}

/**
 * T031：WCAG AA 对比度探针——前景取计算色，背景沿祖先链取首个不透明底色，
 * 覆盖白底（预览头部/正文）与 surface-subtle 底（不可预览说明/搜索超限提示）。
 */
async function measureContrasts(
  window: Page,
  items: ContrastItem[]
): Promise<Array<ContrastItem & { ratio: number }>> {
  return await window.evaluate((list) => {
    interface ElementLike {
      parentElement: ElementLike | null
    }
    const view = globalThis as unknown as {
      document: { querySelector(selector: string): ElementLike | null }
      getComputedStyle(element: unknown): { color: string; backgroundColor: string }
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
    return list.map(({ selector, label }) => {
      const element = view.document.querySelector(selector)
      if (element === null) {
        return { ratio: 0, label, selector }
      }
      const foreground = parseColor(view.getComputedStyle(element).color).rgb
      const background = effectiveBackground(element)
      const light = Math.max(luminance(foreground), luminance(background))
      const dark = Math.min(luminance(foreground), luminance(background))
      return { ratio: (light + 0.05) / (dark + 0.05), label, selector }
    })
  }, items)
}

test.beforeAll(async () => {
  await mkdir(acceptanceDir, { recursive: true })
  await mkdir(evidenceShots, { recursive: true })
})

/** T027：等待条件成立并返回耗时（10ms 轮询，降低测量过冲）。 */
async function waitUntil(
  probe: () => Promise<boolean>,
  timeoutMs: number,
  label: string
): Promise<number> {
  const startedAt = Date.now()
  while (Date.now() - startedAt <= timeoutMs) {
    if (await probe()) {
      return Date.now() - startedAt
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`${label} 未在 ${timeoutMs}ms 内完成`)
}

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

    // 选中态（005 T022：点击文件即打开预览；1280 预览态树收起 → 关闭预览后校验选中保留）
    await tree.locator('[data-path="README.md"]').click()
    await expect(window.locator('.ric-file-preview')).toBeVisible()
    await window.getByLabel('关闭预览').click()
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
    await expect(preview.locator('.ric-file-preview__statusbar')).toContainText('UTF-8')
    // 005 T022：预览独立中栏，会话列保持可见（不再隐藏）
    await expect(window.locator('.ric-chat__body')).toBeVisible()
    await expect(window.getByTestId('chat-column')).toBeVisible()
    await screenshot(window, 'us2-text-preview-1280.png')

    await window.getByLabel('关闭预览').click()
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
  // 005 T025：预览为独立中栏，1920 下文件树常驻以便切换文件（1280 时树收起需覆盖层）
  await resizeWindow(app, window, 1920, 1080)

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
    await expect(preview.locator('.ric-file-preview__statusbar')).toContainText('image/png')
    await screenshot(window, 'us2-image-preview-1280.png')

    // 二进制：说明 + MIME 提示；本地模式提供「用系统应用打开」（不实际触发）
    await tree.locator('[data-path="tool.exe"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'binary')
    await expect(preview.locator('.ric-file-preview__reason')).toContainText(
      '二进制文件，暂不支持预览'
    )
    await expect(preview.locator('.ric-file-preview__statusbar')).toContainText(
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
  // 005 T025：1920 下预览态文件树常驻，搜索/清空流程保持可用
  await resizeWindow(app, window, 1920, 1080)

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

/**
 * 004 T026 E2E（FR-016(k)/SC-008 可访问性与响应式）：
 * - 键盘可达：Tab 进入文件树（焦点可见 2px accent）→ 方向键移动 → Enter 打开预览
 * - Esc 返回对话；对话画布恢复
 * - 对比度：预览正文/树行名称 vs 面板底色满足 WCAG AA（≥4.5）
 * - 1024×768：右栏文件面板保持 360–400px、预览不破版（无横向溢出）
 * 截图：us5-keyboard-preview-1280.png、us5-responsive-1024.png（新文件，不改既有验收截图）。
 */
test('US5：键盘打开预览/Esc 返回/焦点可见/对比度与 1024×768 响应式', async ({
  app,
  window
}) => {
  await waitEngineReady(window)
  // 005 T025：预览态四栏（1920）——文件树常驻，键盘/对比度/切换文件流程沿用
  await resizeWindow(app, window, 1920, 1080)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    // 键盘路径：筛选框 → Tab（刷新）→ Tab（树；rc-tree 焦点落在树内无障碍 input）
    await window.getByPlaceholder('筛选文件…').click()
    await window.keyboard.press('Tab')
    await window.keyboard.press('Tab')
    const focusInfo = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: {
          activeElement: {
            closest: (selector: string) => unknown
          } | null
        }
      }
      const active = view.document.activeElement
      return {
        insideTree:
          active !== null && active.closest('.ric-file-tree') !== null
      }
    })
    expect(focusInfo.insideTree).toBe(true)

    // 方向键移动活动节点至 README.md（文件）→ Enter 打开预览（键盘与鼠标同一路径）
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
          view.document
            .querySelector('.ant-tree-treenode-active [data-path]')
            ?.getAttribute('data-path') ?? null
        )
      })
    for (let attempt = 0; attempt < 15; attempt += 1) {
      if ((await activeTreePath()) === 'README.md') {
        break
      }
      await window.keyboard.press('ArrowDown')
    }
    await expect.poll(activeTreePath).toBe('README.md')

    // 焦点可见：活动树行获得 2px accent 焦点环（:focus-within 落到可见行）
    const readActiveOutline = async (): Promise<{
      outlineWidth: string
      outlineStyle: string
      outlineColor: string
      outlineOffset: string
    }> =>
      await window.evaluate(() => {
        const view = globalThis as unknown as {
          document: { querySelector: (selector: string) => unknown }
          getComputedStyle: (element: unknown) => {
            outlineWidth: string
            outlineStyle: string
            outlineColor: string
            outlineOffset: string
          }
        }
        const activeRow = view.document.querySelector(
          '.ric-file-tree .ant-tree-treenode-active .ant-tree-node-content-wrapper'
        )
        if (activeRow === null) {
          throw new Error('未找到活动树行')
        }
        const style = view.getComputedStyle(activeRow)
        return {
          outlineWidth: style.outlineWidth,
          outlineStyle: style.outlineStyle,
          outlineColor: style.outlineColor.replace(/\s+/g, ''),
          outlineOffset: style.outlineOffset
        }
      })
    // AntD 行样式带 160ms transition（outline 随颜色/偏移过渡）：轮询至终值再断言
    await expect.poll(async () => (await readActiveOutline()).outlineColor).toBe(
      'rgb(14,159,110)'
    )
    const activeOutline = await readActiveOutline()
    expect(activeOutline.outlineStyle).toBe('solid')
    expect(Number.parseFloat(activeOutline.outlineWidth)).toBeGreaterThanOrEqual(2)
    expect(Number.parseFloat(activeOutline.outlineOffset)).toBeGreaterThanOrEqual(2)

    await window.keyboard.press('Enter')

    const preview = window.locator('.ric-file-preview')
    await expect(preview).toHaveAttribute('data-kind', 'text')
    await expect(preview.locator('.ric-file-preview__line-text').first()).toContainText(
      '# Riccon files fixture'
    )

    // 005 T061（L5/LOCAL-UI-005）：预览态常驻第四栏标题与 aria-label 统一「工作区文件」
    const previewTreeColumn = window.getByTestId('file-tree-column')
    await expect(previewTreeColumn).toHaveAttribute('aria-label', '工作区文件')
    await expect(previewTreeColumn.locator('.ric-context__title')).toHaveText('工作区文件')

    // 对比度（WCAG AA）：预览正文 & 树行名称 vs 面板底色
    const contrast = await window.evaluate(() => {
      const view = globalThis as unknown as {
        document: { querySelector: (selector: string) => unknown }
        getComputedStyle: (element: unknown) => { color: string; backgroundColor: string }
      }
      const parse = (value: string): [number, number, number] | null => {
        const match = value.match(/rgba?\(([^)]+)\)/)
        if (match === null) {
          return null
        }
        const parts = (match[1] ?? '').split(',').map((part) => Number(part.trim()))
        if (parts.length < 3 || parts.slice(0, 3).some((part) => Number.isNaN(part))) {
          return null
        }
        return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]
      }
      const luminance = (rgb: [number, number, number]): number => {
        const channel = (value: number): number => {
          const normalized = value / 255
          return normalized <= 0.04045
            ? normalized / 12.92
            : Math.pow((normalized + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
      }
      const ratio = (foreground: unknown, background: unknown): number => {
        const fg = parse(view.getComputedStyle(foreground).color)
        const bg = parse(view.getComputedStyle(background).backgroundColor)
        if (fg === null || bg === null) {
          throw new Error('无法解析对比度颜色')
        }
        const first = luminance(fg)
        const second = luminance(bg)
        return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
      }
      const panel = view.document.querySelector('.ric-context--files')
      const previewLine = view.document.querySelector('.ric-file-preview__line-text')
      const treeName = view.document.querySelector('.ric-file-tree__name')
      return {
        previewText: ratio(previewLine, panel),
        treeName: ratio(treeName, panel)
      }
    })
    expect(contrast.previewText).toBeGreaterThanOrEqual(4.5)
    expect(contrast.treeName).toBeGreaterThanOrEqual(4.5)

    // T031：预览次级文字（面包屑根/元信息/行号）各自底色实测 ≥4.5
    const previewContrasts = await measureContrasts(window, [
      { selector: '.ric-file-preview__crumb-root', label: 'preview-crumb-root' },
      { selector: '.ric-file-preview__meta', label: 'preview-meta' },
      { selector: '.ric-file-preview__line-number', label: 'preview-line-number' }
    ])
    for (const probe of previewContrasts) {
      expect(probe.ratio, `contrast ${probe.label}`).toBeGreaterThanOrEqual(4.5)
    }

    // 键盘打开预览 + 树行焦点环取证（不调用 blur 版 screenshot helper）
    await window.screenshot({ path: path.join(acceptanceDir, 'us5-keyboard-preview-1280.png') })

    // T031：截断提示（白底）≥4.5
    await window.locator('.ric-file-tree [data-path="big.txt"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'text')
    await expect(preview.locator('.ric-file-preview__notice')).toBeVisible()
    const noticeContrasts = await measureContrasts(window, [
      { selector: '.ric-file-preview__notice', label: 'preview-notice' }
    ])
    for (const probe of noticeContrasts) {
      expect(probe.ratio, `contrast ${probe.label}`).toBeGreaterThanOrEqual(4.5)
    }

    // T031：不可预览详情/路径（surface-subtle 底）≥4.5
    await window.locator('.ric-file-tree [data-path="tool.exe"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'binary')
    await expect(preview.locator('.ric-file-preview__details')).toBeVisible()
    const unavailableContrasts = await measureContrasts(window, [
      { selector: '.ric-file-preview__details', label: 'preview-details' },
      { selector: '.ric-file-preview__path', label: 'preview-path' }
    ])
    for (const probe of unavailableContrasts) {
      expect(probe.ratio, `contrast ${probe.label}`).toBeGreaterThanOrEqual(4.5)
    }

    // T031：搜索超限提示（surface-subtle 底）≥4.5；随后清空恢复树
    await window.getByPlaceholder('筛选文件…').fill('match-file')
    await expect(window.locator('.ric-file-search__notice')).toBeVisible({ timeout: 15_000 })
    const searchNoticeContrasts = await measureContrasts(window, [
      { selector: '.ric-file-search__notice', label: 'search-notice' }
    ])
    for (const probe of searchNoticeContrasts) {
      expect(probe.ratio, `contrast ${probe.label}`).toBeGreaterThanOrEqual(4.5)
    }
    await window.getByPlaceholder('筛选文件…').fill('')
    await expect(window.locator('.ric-file-tree')).toBeVisible()

    // Esc 返回对话（预览关闭、对话画布恢复、树状态保留）
    await window.keyboard.press('Escape')
    await expect(window.locator('.ric-chat__preview')).toHaveCount(0)
    await expect(window.locator('.ric-chat__body')).toBeVisible()
    await expect(window.locator('.ric-file-tree')).toBeVisible()

    // 005 T023：文件树/面板固定 320（004 的 360–400 band 已迁移）
    await resizeWindow(app, window, 1024, 768)
    await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
    const panelWidth = await window
      .locator('.ric-context--files')
      .evaluate((node) => (node as unknown as { getBoundingClientRect(): { width: number } }).getBoundingClientRect().width)
    expect(panelWidth).toBe(320)

    await window.locator('.ric-file-tree [data-path="README.md"]').click()
    await expect(window.locator('.ric-file-preview')).toHaveAttribute('data-kind', 'text')
    // 005 T022：1024 预览态 → 侧栏隐藏、预览 clamp=384、会话 ≥640，无横向溢出
    const workarea = window.locator('.ric-workspace')
    await expect(workarea).toHaveAttribute('data-preview-open', 'true')
    await expect(workarea).toHaveAttribute('data-preview-width', '384')
    await expect(workarea).toHaveAttribute('data-layout-sidebar', 'hidden')
    const overflow = await window.evaluate(() => {
      const view = globalThis as unknown as {
        innerWidth: number
        document: { documentElement: { scrollWidth: number } }
      }
      return {
        scrollWidth: view.document.documentElement.scrollWidth,
        innerWidth: view.innerWidth
      }
    })
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1)
    await screenshot(window, 'us5-responsive-1024.png')
  } finally {
    await workspace.cleanup()
  }
})

/**
 * 004 T027 性能证据（SC-008 本地引擎基线）：
 * - 浏览：打开面板 → 根层条目可见；刷新 → 新条目可见
 * - 展开：首次展开目录 → 子条目可见
 * - 预览：点击文本/图片 → 内容可见
 * - 搜索：输入 → 结果可见（含 300ms 防抖）
 * 计时口径：Playwright 驱动真实 Electron + 真实 opencode 引擎；Date.now() 环绕 UI 动作 +
 * 10ms 轮询可见性（含 IPC/渲染开销，属保守上界）。结果写入 acceptance/performance.json。
 */
test('US5：性能基线（浏览/展开/预览/搜索，SC-008）', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1280, 800)

  const thresholds = {
    openPanelMs: 1000,
    refreshRootMs: 1000,
    expandDirectoryMs: 500,
    textPreviewMs: 1000,
    imagePreviewMs: 1500,
    searchMs: 1000
  }
  const samples: Record<keyof typeof thresholds, number[]> = {
    openPanelMs: [],
    refreshRootMs: [],
    expandDirectoryMs: [],
    textPreviewMs: [],
    imagePreviewMs: [],
    searchMs: []
  }

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)

    const tree = window.locator('.ric-file-tree')

    // 浏览：打开面板 → 根层可见
    {
      const startedAt = Date.now()
      await window.getByLabel('打开工作区文件').click()
      await expect(window.locator('[aria-label="工作区文件面板"]')).toBeVisible()
      await waitUntil(
        async () => (await tree.locator('[data-path="README.md"]').count()) > 0,
        5000,
        '浏览根目录'
      )
      samples.openPanelMs.push(Date.now() - startedAt)
    }

    // 浏览：创建新文件 → 刷新 → 新条目可见（真实重载根目录，两次样本）
    for (let index = 0; index < 2; index += 1) {
      const created = `perf-refresh-${index}.txt`
      await workspace.writeFile(created, `refresh ${index}`)
      const startedAt = Date.now()
      await window.getByLabel('刷新').click()
      await waitUntil(
        async () => (await tree.locator(`[data-path="${created}"]`).count()) > 0,
        5000,
        `刷新根目录 ${created}`
      )
      samples.refreshRootMs.push(Date.now() - startedAt)
    }

    // 展开：三次首次展开（src → nested → deep），每次真实 files:list
    const expandChain: Array<[string, string]> = [
      ['src', 'src/hello.ts'],
      ['src/nested', 'src/nested/deep'],
      ['src/nested/deep', 'src/nested/deep/deep.txt']
    ]
    for (const [directoryPath, childPath] of expandChain) {
      const startedAt = Date.now()
      await tree.locator(`[data-path="${directoryPath}"]`).click()
      await waitUntil(
        async () => (await tree.locator(`[data-path="${childPath}"]`).count()) > 0,
        5000,
        `展开 ${directoryPath}`
      )
      samples.expandDirectoryMs.push(Date.now() - startedAt)
    }

    // 文本预览：三个文件各一次（含 Esc 关闭，打开→内容可见）
    for (const filePath of ['README.md', 'src/hello.ts', 'src/nested/deep/deep.txt']) {
      const startedAt = Date.now()
      await tree.locator(`[data-path="${filePath}"]`).click()
      await waitUntil(
        async () =>
          (await window
            .locator('.ric-file-preview[data-kind="text"] .ric-file-preview__line-text')
            .count()) > 0,
        5000,
        `文本预览 ${filePath}`
      )
      samples.textPreviewMs.push(Date.now() - startedAt)
      await window.keyboard.press('Escape')
      await expect(window.locator('.ric-chat__preview')).toHaveCount(0)
    }

    // 图片预览：同一图片三次（Blob URL + 自然尺寸就绪）
    for (let index = 0; index < 3; index += 1) {
      const startedAt = Date.now()
      await tree.locator('[data-path="image.png"]').click()
      await waitUntil(
        async () =>
          (await window.locator('.ric-file-preview[data-kind="image"] img').count()) > 0 &&
          (await window
            .locator('.ric-file-preview[data-kind="image"] img')
            .evaluate((node) => (node as unknown as { naturalWidth: number }).naturalWidth)) > 0,
        5000,
        '图片预览'
      )
      samples.imagePreviewMs.push(Date.now() - startedAt)
      await window.keyboard.press('Escape')
      await expect(window.locator('.ric-chat__preview')).toHaveCount(0)
    }

    // 搜索：三次查询（含 300ms 防抖）
    const searchCases: Array<[string, string]> = [
      ['unique-needle', 'unique-needle.txt'],
      ['match-file-00', 'many/match-file-00.txt'],
      ['big.txt', 'big.txt']
    ]
    const filter = window.getByPlaceholder('筛选文件…')
    for (const [query, expectedPath] of searchCases) {
      const startedAt = Date.now()
      await filter.fill(query)
      await waitUntil(
        async () =>
          (await window.locator(`.ric-file-search__row[data-path="${expectedPath}"]`).count()) > 0,
        5000,
        `搜索 ${query}`
      )
      samples.searchMs.push(Date.now() - startedAt)
      await filter.fill('')
      await expect(tree).toBeVisible()
    }

    // 汇总 + 阈值对照（SC-008），落盘 acceptance/performance.json
    const electronVersion = await app.evaluate(() => process.versions.electron ?? null)
    const appVersion = await app.evaluate(({ app: electronApp }) => electronApp.getVersion())
    const engineStatus = await window.locator('.ric-status').innerText()
    const summarize = (values: number[]) => ({
      samples: values,
      min: Math.min(...values),
      max: Math.max(...values),
      mean: Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
    })
    const summary = {
      openPanel: summarize(samples.openPanelMs),
      refreshRoot: summarize(samples.refreshRootMs),
      expandDirectory: summarize(samples.expandDirectoryMs),
      textPreview: summarize(samples.textPreviewMs),
      imagePreview: summarize(samples.imagePreviewMs),
      search: summarize(samples.searchMs)
    }
    const pass =
      summary.openPanel.max <= thresholds.openPanelMs &&
      summary.refreshRoot.max <= thresholds.refreshRootMs &&
      summary.expandDirectory.max <= thresholds.expandDirectoryMs &&
      summary.textPreview.max <= thresholds.textPreviewMs &&
      summary.imagePreview.max <= thresholds.imagePreviewMs &&
      summary.search.max <= thresholds.searchMs
    await mkdir(acceptanceRoot, { recursive: true })
    await writeFile(
      performancePath,
      `${JSON.stringify(
        {
          feature: '004-workspace-file-panel',
          task: 'T027',
          generatedAt: new Date().toISOString(),
          method:
            'Playwright 驱动真实 Electron + 真实 opencode 引擎；Date.now() 环绕 UI 动作 + 10ms 轮询目标可见（含 IPC/渲染开销，保守上界）；窗口内容尺寸 1280×800',
          environment: {
            platform: process.platform,
            electron: electronVersion,
            app: appVersion,
            engineStatus
          },
          thresholds,
          samples,
          summary,
          pass
        },
        null,
        2
      )}\n`,
      'utf8'
    )

    expect(summary.openPanel.max).toBeLessThanOrEqual(thresholds.openPanelMs)
    expect(summary.refreshRoot.max).toBeLessThanOrEqual(thresholds.refreshRootMs)
    expect(summary.expandDirectory.max).toBeLessThanOrEqual(thresholds.expandDirectoryMs)
    expect(summary.textPreview.max).toBeLessThanOrEqual(thresholds.textPreviewMs)
    expect(summary.imagePreview.max).toBeLessThanOrEqual(thresholds.imagePreviewMs)
    expect(summary.search.max).toBeLessThanOrEqual(thresholds.searchMs)
  } finally {
    await workspace.cleanup()
  }
})

/**
 * 006 T008/T009（LOCAL-DEBT-005/006，契约 C5/C6 / SC-004）：
 * - 1024×768 展开文件面板 → 文本预览 header title 含「体积 · 修改时间」（窄档 meta 隐藏仍可读）
 * - 图片预览可辨识：fixture 32×32（T007），既有 naturalWidth>0 断言保持
 * - 证据截图/title 原始值落 006 验收目录；不触碰 004 历史截图
 */
test('006：1024 预览头 title 与 32×32 图片可辨识（T008/T009）', async ({ app, window }) => {
  await waitEngineReady(window)
  await resizeWindow(app, window, 1024, 768)

  const workspace = await createTempWorkspace({})
  try {
    await seedFilesWorkspace(workspace)
    await openWorkspace(window, workspace.path)
    await openFilesPanel(window)

    const preview = window.locator('.ric-file-preview')
    await window.locator('.ric-file-tree [data-path="README.md"]').click()
    await expect(preview).toHaveAttribute('data-kind', 'text')
    // 契约 C5：1024 预览列 <560px → meta 视觉隐藏，header title 承载完整信息
    await expect(preview.locator('.ric-file-preview__meta')).toBeHidden()
    const header = preview.locator('.ric-file-preview__header')
    const textTitle = await header.getAttribute('title')
    expect(textTitle).toMatch(/\d+(?:\.\d+)? (?:B|KB) · 修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    await evidenceScreenshot(window, 'preview-header-1024.png')

    // 契约 C6：32×32 不透明 PNG 可辨识（naturalWidth>0 保持；尺寸为 fixture 契约，非像素颜色断言）
    // 1024 预览态文件树以覆盖层提供（005 布局）：打开覆盖树 → 选中图片 → 覆盖层关闭且预览刷新
    await window.getByRole('button', { name: '切换文件树' }).click()
    const treeOverlay = window.getByTestId('file-tree-overlay')
    await expect(treeOverlay).toBeVisible()
    await treeOverlay.locator('[data-path="image.png"]').click()
    await expect(treeOverlay).toHaveCount(0)
    await expect(preview).toHaveAttribute('data-kind', 'image')
    const image = preview.locator('img.ric-file-preview__image')
    await expect(image).toBeVisible()
    await expect
      .poll(async () =>
        await image.evaluate((node) => (node as unknown as { naturalWidth: number }).naturalWidth)
      )
      .toBeGreaterThan(0)
    const natural = await image.evaluate((node) => {
      const img = node as unknown as { naturalWidth: number; naturalHeight: number }
      return { width: img.naturalWidth, height: img.naturalHeight }
    })
    expect(natural).toEqual({ width: 32, height: 32 })
    const imageTitle = await header.getAttribute('title')
    expect(imageTitle).toMatch(/· 修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    await evidenceScreenshot(window, 'image-preview-32x32-1024.png')

    await writeFile(
      path.join(evidenceRoot, 'preview-title.json'),
      `${JSON.stringify(
        {
          feature: '006-ux-debt-polish',
          task: 'T006/T008/T009',
          generatedAt: new Date().toISOString(),
          viewport: { width: 1024, height: 768 },
          previewHeaderTitle: { text: textTitle, image: imageTitle },
          image: {
            naturalWidth: natural.width,
            naturalHeight: natural.height,
            fixture: 'PNG_32X32_BYTES'
          },
          note: '窄档（容器 <560px）meta 视觉隐藏，header title 为完整信息入口（LOCAL-DEBT-005）'
        },
        null,
        2
      )}\n`,
      'utf8'
    )
  } finally {
    await workspace.cleanup()
  }
})
