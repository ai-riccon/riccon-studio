import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EngineRuntimeState, FileTextPreview } from '@riccon/shared'
import FilePreview from '../../files/FilePreview'
import { createInitialFilePreviewState } from '../../files/useFiles'
import { zhCN } from '../../i18n/zh-CN'
import AppShell, { type AppShellProps } from '../AppShell'

const STYLES_CSS = new URL('../../styles.css', import.meta.url)
const APP_SHELL_SOURCE = new URL('../AppShell.tsx', import.meta.url)

/**
 * T015 三栏骨架（FR-034）：三栏区域/占位/断点/引擎状态与设置入口保留；无 Qoder 素材。
 * node + renderToStaticMarkup 做结构断言（交互与视觉细节归 T039/E2E）。
 */

const READY: EngineRuntimeState = {
  status: 'ready',
  mode: 'bundled',
  version: '2.4.3',
  url: 'http://127.0.0.1:4096',
  restarts: 0
}

function render(overrides: Partial<AppShellProps> = {}): string {
  return renderToStaticMarkup(
    React.createElement(AppShell, {
      engineState: READY,
      onOpenSettings: () => undefined,
      ...overrides
    })
  )
}

describe('AppShell — three-pane skeleton', () => {
  it('renders topbar, three regions and honest placeholders', () => {
    const html = render()
    expect(html).toContain('Riccon Studio')
    expect(html).toContain('设置')
    expect(html).toContain('ric-sidebar')
    expect(html).toContain('ric-chat')
    expect(html).toContain('ric-context')
    expect(html).toContain('尚无工作空间')
    expect(html).toContain('选择或新建会话开始对话')

    for (const section of ['会话概览', '待处理权限', '工具活动', '附件', '来源']) {
      expect(html).toContain(section)
    }
  })

  it('keeps engine state and settings entry from 001', () => {
    expect(render()).toContain('引擎就绪（v2.4.3）')
    expect(render({ engineState: { status: 'starting', mode: 'bundled', restarts: 0 } })).toContain(
      '引擎启动中'
    )
    expect(render({ engineState: null, engineLoading: true })).toContain('正在获取引擎状态')

    const failed = render({
      engineState: { status: 'failed', mode: 'bundled', restarts: 0 },
      engineError: { code: 'ENGINE_START_FAILED', message: '引擎启动失败告警' }
    })
    expect(failed).toContain('引擎启动失败告警')
    expect(failed).toContain('重试')

    expect(render({ engineState: { status: 'stopped', mode: 'bundled', restarts: 0 } })).toContain(
      '启动引擎'
    )
  })

  it('renders provided slot content instead of placeholders', () => {
    const html = render({
      sidebar: React.createElement('span', null, 'SLOT-SIDEBAR'),
      chat: React.createElement('span', null, 'SLOT-CHAT'),
      context: React.createElement('span', null, 'SLOT-CONTEXT')
    })
    expect(html).toContain('SLOT-SIDEBAR')
    expect(html).toContain('SLOT-CHAT')
    expect(html).toContain('SLOT-CONTEXT')
    expect(html).not.toContain('尚无工作空间')
  })

  it('provides accessible labels and no Qoder branding/assets', () => {
    const html = render()
    expect(html).toContain('aria-label="收起侧栏"')
    expect(html).toContain('aria-label="收起上下文面板"')
    expect(html).toContain('aria-label="工作空间与会话"')
    expect(html).toContain('aria-label="对话区"')
    expect(html).toContain('aria-label="上下文面板"')
    expect(html.toLowerCase()).not.toContain('qoder')
  })

  it('switches the right panel to the workspace files view (T009)', () => {
    const html = render({
      sidePanelView: 'files',
      files: React.createElement('span', null, 'SLOT-FILES'),
      context: React.createElement('span', null, 'SLOT-CONTEXT')
    })
    expect(html).toContain('SLOT-FILES')
    expect(html).not.toContain('SLOT-CONTEXT')
    expect(html).toContain('工作区文件')
    expect(html).toContain('ric-context--files')
    expect(html).toContain('aria-label="工作区文件面板"')
    expect(html).toContain('aria-label="收起工作区文件面板"')
  })

  it('renders an honest files placeholder without a files slot', () => {
    const html = render({ sidePanelView: 'files' })
    expect(html).toContain('打开工作空间后浏览与预览文件')
  })

  it('exposes the workspace files entry in the header (T013)', () => {
    const inactive = render({ onToggleFiles: () => undefined })
    expect(inactive).toContain('aria-label="打开工作区文件"')
    expect(inactive).toContain('aria-pressed="false"')

    const active = render({ sidePanelView: 'files', onToggleFiles: () => undefined })
    expect(active).toContain('aria-label="切换到上下文面板"')
    expect(active).toContain('aria-pressed="true"')
  })

  it('omits the files entry when no toggle handler is wired', () => {
    expect(render()).not.toContain('aria-label="打开工作区文件"')
  })

  it('keeps the chat visible beside the preview column (T022)', () => {
    const html = render({
      chat: React.createElement('span', null, 'SLOT-CHAT'),
      previewActive: true,
      filePreview: React.createElement('span', null, 'SLOT-PREVIEW'),
      onToggleFiles: () => undefined
    })
    expect(html).toContain('SLOT-CHAT')
    expect(html).toContain('SLOT-PREVIEW')
    // 会话列不再 hidden（FR-037(a)）
    expect(html).not.toContain('hidden=""')
    expect(html).toContain('data-testid="preview-column"')
    expect(html).toContain('aria-label="文件预览"')
    expect(html).toContain('data-preview-open="true"')
    expect(html).toContain('data-preview-width="560"')
    // 1280 预览态：侧栏 rail + 文件树 hidden（可覆盖）
    expect(html).toContain('data-layout-sidebar="rail"')
    expect(html).toContain('data-file-tree-mode="hidden"')
    expect(html).toContain('aria-label="切换文件树"')
    // 005 T046：预览态 1280 展开入口禁用（264+640+560 超出视口）+ 可读原因
    expect(html).toMatch(/aria-label="展开侧栏"[^>]*disabled/)
    expect(html).toContain('title="预览打开时窗口宽度不足，请先关闭预览再展开侧栏"')
    // 预览态右栏不渲染上下文面板（FR-037(f)）
    expect(html).not.toContain('aria-label="上下文面板"')
  })

  it('renders the four-column file tree at >=1784 (T022)', () => {
    const g = globalThis as { innerWidth?: number }
    const previous = g.innerWidth
    g.innerWidth = 1920
    let html: string
    try {
      html = render({
        chat: React.createElement('span', null, 'SLOT-CHAT'),
        previewActive: true,
        filePreview: React.createElement('span', null, 'SLOT-PREVIEW'),
        files: React.createElement('span', null, 'SLOT-FILES')
      })
    } finally {
      if (previous === undefined) {
        delete g.innerWidth
      } else {
        g.innerWidth = previous
      }
    }
    expect(html).toContain('data-file-tree-mode="column"')
    expect(html).toContain('data-testid="file-tree-column"')
    expect(html).toContain('SLOT-FILES')
    expect(html).toContain('SLOT-CHAT')
    expect(html).toContain('data-layout-sidebar="full"')
    // 005 T061（L5/LOCAL-UI-005）：常驻第四栏标题与 aria-label 统一「工作区文件」
    const columnHtml = html.slice(html.indexOf('ric-file-tree-column'))
    expect(columnHtml).toContain(`aria-label="${zhCN.layout.fileTree}"`)
    expect(columnHtml).toContain(
      `<span class="ric-context__title">${zhCN.layout.fileTree}</span>`
    )
    // 文件树列已常驻 → 顶栏不显示覆盖树开关
    expect(html).not.toContain('aria-label="切换文件树"')
    expect(html).not.toContain('aria-label="文件树"')
  })

  it('uses the unified 「工作区文件」 title for the overlay/column (T061 source contract)', async () => {
    const source = await readFile(APP_SHELL_SOURCE, 'utf8')
    // 覆盖层与常驻列均引用同一 i18n 值（不再硬编码「文件树」标题）
    expect(source).toContain('aria-label={zhCN.layout.fileTree}')
    expect(source).toContain('{zhCN.layout.fileTree}</span>')
    expect(source).toContain('zhCN.layout.toggleFileTree')
    // 动作文案保留；FileTree 内部 aria-label 不在本文件
    expect(source).toContain('aria-label="关闭文件树"')
    expect(source).not.toContain('<span>文件树</span>')
  })

  it('integrates the FilePreview header and actions in the preview column (T021)', () => {
    const preview: FileTextPreview = {
      path: 'src/hello.ts',
      name: 'hello.ts',
      kind: 'text',
      size: 21,
      modifiedAt: 1_700_000_000_000,
      text: 'export const hello = 1',
      truncated: false,
      encoding: 'utf-8'
    }
    const html = render({
      chat: React.createElement('span', null, 'SLOT-CHAT'),
      previewActive: true,
      filePreview: React.createElement(FilePreview, {
        state: {
          ...createInitialFilePreviewState(),
          status: 'ready',
          target: { directory: 'D:/ws', path: preview.path },
          preview,
          requestSeq: 1
        },
        localActions: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onCopyPath: () => undefined,
        onOpenWithSystem: () => undefined
      })
    })
    expect(html).not.toContain('hidden=""')
    expect(html).toContain('ric-file-preview')
    expect(html).toContain('aria-label="关闭预览"')
    expect(html).toContain('aria-label="复制路径"')
    expect(html).toContain('aria-label="用系统应用打开"')
    expect(html).toContain('data-testid="preview-statusbar"')
    expect(html).toContain('src')
    expect(html).toContain('hello.ts')
    expect(html).toContain('export const hello = 1')
  })

  it('does not render the preview container when the preview is inactive', () => {
    const html = render({ filePreview: React.createElement('span', null, 'SLOT-PREVIEW') })
    expect(html).not.toContain('SLOT-PREVIEW')
    expect(html).not.toContain('aria-label="文件预览"')
    expect(html).not.toContain('data-testid="preview-column"')
  })
})

describe('AppShell — 005 skeleton (T008)', () => {
  it('moves brand into the sidebar header; topbar keeps breadcrumb/status/panel switch only', () => {
    const html = render({
      onToggleFiles: () => undefined,
      breadcrumb: { workspace: 'ws-a', session: '会话 A' },
      sessionStatus: { status: 'busy' }
    })
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>') + '</header>'.length)
    expect(header).toContain('data-testid="workbench-topbar"')
    expect(header).toContain('aria-label="面包屑"')
    expect(header).toContain('ws-a')
    expect(header).toContain('会话 A')
    expect(header).toContain('data-testid="session-status-pill"')
    expect(header).toContain('data-status="busy"')
    expect(header).toContain('运行中')
    expect(header).toContain('aria-label="打开工作区文件"')
    // 顶栏不再有品牌/副标题/设置按钮
    expect(header).not.toContain('Riccon Studio')
    expect(header).not.toContain('企业 Agent 客户端')
    expect(header).not.toContain('aria-label="设置"')

    // 005 T057（L1）：状态胶囊紧跟面包屑（左侧文本链），右侧操作区仅面板开关
    const leftIndex = header.indexOf('ric-topbar__left')
    const breadcrumbEnd = header.indexOf('</nav>', leftIndex)
    const pillIndex = header.indexOf('data-testid="session-status-pill"')
    const actionsIndex = header.indexOf('ric-topbar__actions')
    expect(leftIndex).toBeGreaterThan(-1)
    expect(breadcrumbEnd).toBeGreaterThan(-1)
    expect(pillIndex).toBeGreaterThan(breadcrumbEnd)
    expect(actionsIndex).toBeGreaterThan(pillIndex)
    const actions = header.slice(actionsIndex)
    expect(actions).not.toContain('session-status-pill')
    expect(actions).toContain('aria-label="打开工作区文件"')

    // 品牌在侧栏头部；引擎状态与设置齿轮在侧栏底部
    expect(html).toContain('ric-sidebar__header')
    expect(html).toContain('Riccon Studio')
    expect(html).toContain('ric-sidebar__footer')
    expect(html).toContain('ric-sidebar__engine')
    expect(html).toContain('aria-label="设置"')
  })

  it('exposes app-shell data-testid and data-layout-sidebar', () => {
    const html = render()
    expect(html).toContain('data-testid="app-shell"')
    expect(html).toContain('data-layout-sidebar="full"')
  })

  it('shows a topbar expand entry and hides brand/footer when the sidebar is collapsed', () => {
    const g = globalThis as { innerWidth?: number }
    const previous = g.innerWidth
    g.innerWidth = 960
    let html: string
    try {
      html = render()
    } finally {
      if (previous === undefined) {
        delete g.innerWidth
      } else {
        g.innerWidth = previous
      }
    }
    expect(html).toContain('aria-label="展开侧栏"')
    // 005 T046：非预览态不受展开护栏限制（960 画布可展开）
    expect(html).not.toMatch(/aria-label="展开侧栏"[^>]*disabled/)
    expect(html).toContain('data-layout-sidebar="hidden"')
    expect(html).toContain('data-open="false"')
    expect(html).not.toContain('Riccon Studio')
    expect(html).not.toContain('aria-label="收起侧栏"')
    expect(html).not.toContain('aria-label="设置"')
  })

  it('renders the workspace card and session status only when provided', () => {
    const html = render({
      workspaceCard: React.createElement('span', null, 'SLOT-WORKSPACE-CARD'),
      breadcrumb: { workspace: null, session: null },
      sessionStatus: { status: 'retry' }
    })
    expect(html).toContain('ric-sidebar__workspace-card')
    expect(html).toContain('SLOT-WORKSPACE-CARD')
    expect(html).toContain('data-status="retry"')
    expect(html).toContain('重试中')

    const plain = render()
    expect(plain).not.toContain('data-testid="session-status-pill"')
    expect(plain).not.toContain('ric-sidebar__workspace-card')
    // 无面包屑数据时显示占位文案
    expect(plain).toContain('工作空间')
  })

  it('defaults the context panel to the 40px rail on the home view (UI contract §2)', () => {
    const html = render({ isHome: true })
    expect(html).toContain('data-testid="context-rail-toggle"')
    expect(html).toMatch(/class="ric-context" data-open="false"/)
  })

  it('shows the running elapsed timer on the session pill (T042)', () => {
    const html = render({
      sessionStatus: { status: 'busy', startedAt: Date.now() - 69_000 }
    })
    expect(html).toContain('运行中 · ')
    expect(html).toMatch(/运行中 · \d+m\d{2}s/)
  })

  it('lays out a full-height sidebar beside a main column (T041)', () => {
    const html = render()
    expect(html).toContain('ric-main')
    // 侧栏在主区之前（顶栏不横跨侧栏）
    expect(html.indexOf('class="ric-sidebar"')).toBeGreaterThan(-1)
    expect(html.indexOf('class="ric-sidebar"')).toBeLessThan(
      html.indexOf('data-testid="workbench-topbar"')
    )
    // 品牌 R mark + 名称
    expect(html).toContain('ric-brand__mark')
    expect(html).toMatch(/ric-brand__mark[^>]*>R</)
    expect(html).toContain('Riccon Studio')
  })
})

describe('styles.css — layout contract', () => {
  it('uses theme tokens and implements FR-034 breakpoints', async () => {
    const stylesCss = await readFile(STYLES_CSS, 'utf8')
    expect(stylesCss).toContain('var(--ric-canvas)')
    expect(stylesCss).toContain('var(--ric-sidebar-width)')
    expect(stylesCss).toContain('var(--ric-context-width)')
    // 005 T023：文件树固定 320（004 的 360–400 band 已迁移）
    expect(stylesCss).toContain('var(--ric-file-tree-width)')
    expect(stylesCss).toContain('.ric-context--files')
    expect(stylesCss).toContain('.ric-chat__preview')
    expect(stylesCss).toContain('.ric-file-tree-overlay')
    // T048①：1024–1279 折叠由 data-open + 窄轨入口实现（不再依赖 1279 媒体查询）
    expect(stylesCss).toMatch(/\.ric-context\[data-open='false'\]/)
    expect(stylesCss).toContain('var(--ric-context-rail-width)')
    expect(stylesCss).toContain('@media (max-width: 1023px)')
    expect(stylesCss).toContain('prefers-reduced-motion')
    expect(stylesCss).toContain(':focus-visible')
    // 005 T008：壳层骨架（侧栏头尾/顶栏面包屑/状态胶囊）
    expect(stylesCss).toContain('.ric-sidebar__footer')
    expect(stylesCss).toContain('.ric-sidebar__engine')
    expect(stylesCss).toContain('.ric-session-pill')
    expect(stylesCss).toContain('.ric-topbar__breadcrumb')
    // 005 T057：左侧自适应、胶囊不收缩（胶囊紧跟面包屑，不与右侧操作区争位）
    expect(stylesCss).toMatch(/\.ric-topbar__left\s*\{[^}]*flex:\s*0 1 auto/)
    expect(stylesCss).toContain('.ric-topbar__left .ric-session-pill')
    // 005 T015：52px 顶栏/发丝线、移除顶栏品牌与副标题残留、主页样式
    expect(stylesCss).toContain('height: var(--ric-topbar-height)')
    expect(stylesCss).toContain('border-bottom: 1px solid var(--ric-divider)')
    expect(stylesCss).not.toContain('.ric-topbar__brand')
    expect(stylesCss).not.toContain('.ric-brand__subtitle')
    expect(stylesCss).toContain('.ric-home__suggestion')
    expect(stylesCss).toContain('border-radius: var(--ric-radius-composer)')
    // 005 T016–T019/T041：US2 组件样式钩子
    expect(stylesCss).toContain('.ric-main')
    expect(stylesCss).toContain('.ric-brand__mark')
    expect(stylesCss).toContain('.ric-sidebar__new')
    expect(stylesCss).toContain('.ric-sessions__pulse')
    expect(stylesCss).toContain('.ric-session__pulse')
  })
})
