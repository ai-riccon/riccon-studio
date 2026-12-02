import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import AppShell, { computeResponsiveLayout } from '../AppShell'

/**
 * T039 响应式与可访问性（FR-035）：
 * 断点映射（≥1280 三栏 / 1024–1279 右栏折叠 / <1024 侧栏收起）；aria-expanded；
 * CSS 焦点环 2px / reduced-motion / 无横向破版约束。
 */

const READY = {
  status: 'ready' as const,
  mode: 'bundled' as const,
  version: '2.4.3',
  url: 'http://127.0.0.1:4096',
  restarts: 0
}

const STYLES_CSS = new URL('../../styles.css', import.meta.url)

function render(): string {
  return renderToStaticMarkup(
    React.createElement(AppShell, {
      engineState: READY,
      onOpenSettings: () => undefined,
      sidebar: React.createElement('span', null, 'SIDEBAR'),
      chat: React.createElement('span', null, 'CHAT'),
      context: React.createElement('span', null, 'CONTEXT')
    })
  )
}

/** SSR 无 useEffect：通过 innerWidth 控制初始布局（T048 折叠窄轨）。 */
function renderAtWidth(width: number): string {
  const g = globalThis as { innerWidth?: number }
  const previous = g.innerWidth
  g.innerWidth = width
  try {
    return render()
  } finally {
    if (previous === undefined) {
      delete g.innerWidth
    } else {
      g.innerWidth = previous
    }
  }
}

describe('computeResponsiveLayout', () => {
  it('maps the three breakpoint bands', () => {
    expect(computeResponsiveLayout(1280)).toEqual({ sidebarOpen: true, contextOpen: true })
    expect(computeResponsiveLayout(1920)).toEqual({ sidebarOpen: true, contextOpen: true })
    expect(computeResponsiveLayout(1279)).toEqual({ sidebarOpen: true, contextOpen: false })
    expect(computeResponsiveLayout(1024)).toEqual({ sidebarOpen: true, contextOpen: false })
    expect(computeResponsiveLayout(1023)).toEqual({ sidebarOpen: false, contextOpen: false })
    expect(computeResponsiveLayout(960)).toEqual({ sidebarOpen: false, contextOpen: false })
  })
})

describe('AppShell accessibility hooks', () => {
  it('renders toggles with aria-expanded and region labels', () => {
    const html = render()
    expect(html).toContain('aria-label="收起侧栏"')
    expect(html).toContain('aria-label="收起上下文面板"')
    expect(html).toMatch(/aria-label="收起侧栏"[^>]*aria-expanded="true"/)
    expect(html).toMatch(/aria-label="收起上下文面板"[^>]*aria-expanded="true"/)
    expect(html).toContain('aria-label="工作空间与会话"')
    expect(html).toContain('aria-label="对话区"')
    expect(html).toContain('aria-label="上下文面板"')
    expect(html).toContain('SIDEBAR')
    expect(html).toContain('CHAT')
    expect(html).toContain('CONTEXT')
  })

  it('keeps a visible context rail entry when collapsed (T048①)', () => {
    const html = renderAtWidth(1024)
    expect(html).toContain('data-open="false"')
    expect(html).toContain('ric-context__rail')
    expect(html).toContain('data-testid="context-rail-toggle"')
    expect(html).toMatch(/aria-label="展开上下文面板"[^>]*aria-expanded="false"/)
    expect(html).not.toContain('CONTEXT')
  })

  it('keeps the files view rail entry when collapsed (004 T009)', () => {
    const g = globalThis as { innerWidth?: number }
    const previous = g.innerWidth
    g.innerWidth = 1024
    let html: string
    try {
      html = renderToStaticMarkup(
        React.createElement(AppShell, {
          engineState: READY,
          onOpenSettings: () => undefined,
          sidePanelView: 'files',
          files: React.createElement('span', null, 'FILES'),
          context: React.createElement('span', null, 'CONTEXT')
        })
      )
    } finally {
      if (previous === undefined) {
        delete g.innerWidth
      } else {
        g.innerWidth = previous
      }
    }
    expect(html).toContain('data-open="false"')
    expect(html).toMatch(/aria-label="展开工作区文件面板"[^>]*aria-expanded="false"/)
    expect(html).toContain('工作区文件')
    expect(html).not.toContain('FILES')
  })
})

describe('styles.css accessibility/responsive contract', () => {
  it('declares breakpoints, focus ring, reduced motion and overflow guards', async () => {
    const css = await readFile(STYLES_CSS, 'utf8')
    // 1024–1279 的右栏折叠由 computeResponsiveLayout + data-open 驱动（无需 1279 媒体查询）
    expect(css).toContain('@media (max-width: 1023px)')
    expect(css).toContain(':focus-visible')
    expect(css).toContain('outline: 2px solid var(--ric-accent)')
    expect(css).toContain('prefers-reduced-motion')
    expect(css).toContain('.ric-workspace,')
    expect(css).toContain('min-width: 0;')
    // 断点折叠基于 data-open 状态（JS 自动折叠 + 手动记忆）
    expect(css).toMatch(/\.ric-sidebar\[data-open='false'\]/)
    // T048①：折叠态不再 display:none，保留窄轨入口
    expect(css).toMatch(/\.ric-context\[data-open='false'\]\s*{[^}]*--ric-context-rail-width/s)
    expect(css).not.toMatch(/\.ric-context\s*{[^}]*display:\s*none/s)
    expect(css).toContain('.ric-context__rail-toggle')
    // T048④：细滚动条（accent 软色 thumb）
    expect(css).toContain('scrollbar-color: var(--ric-scrollbar-thumb) transparent')
    expect(css).toContain('::-webkit-scrollbar-thumb')
  })

  it('declares the 360–400 files panel width band (004 T009)', async () => {
    const tokens = await readFile(new URL('../../theme/tokens.css', import.meta.url), 'utf8')
    expect(tokens).toContain('--ric-context-files-width: 380px')
    expect(tokens).toContain('--ric-context-files-width-min: 360px')
    expect(tokens).toContain('--ric-context-files-width-max: 400px')
    const css = await readFile(STYLES_CSS, 'utf8')
    expect(css).toMatch(/\.ric-context--files\s*{[^}]*--ric-context-files-width-min/s)
    expect(css).toMatch(/\.ric-context--files\s*{[^}]*--ric-context-files-width-max/s)
  })
})
