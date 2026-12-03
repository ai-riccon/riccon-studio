import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { WorkspaceRef } from '@riccon/shared'
import WorkspaceSwitcher from '../WorkspaceSwitcher'

/**
 * 005 T026 切换器临时空间分组（FR-040(c)(f)）：
 * 真实工作空间 + 临时空间分组；scratch 显示会话标题（不含绝对路径）；
 * 选中态/可移除；纯展示（回调交由 App）。
 */

const WORKSPACES: WorkspaceRef[] = [
  { path: 'D:/ws/alpha', name: 'alpha', lastOpenedAt: '2026-12-02T00:00:02.000Z' }
]

function render(overrides: Partial<React.ComponentProps<typeof WorkspaceSwitcher>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(WorkspaceSwitcher, {
      workspaces: WORKSPACES,
      activeWorkspacePath: 'D:/ws/alpha',
      onSelect: vi.fn(),
      onRemove: vi.fn(),
      onOpenDialog: vi.fn(),
      ...overrides
    })
  )
}

describe('WorkspaceSwitcher — scratch group (T026)', () => {
  it('renders scratch workspaces under their own group with session titles', () => {
    const html = render({
      scratchWorkspaces: [
        { path: 'C:/Users/secret/scratch/a', title: '会议纪要整理' },
        { path: 'C:/Users/secret/scratch/b', title: '临时工作空间 · 12-02 10:30' }
      ]
    })
    expect(html).toContain('data-testid="scratch-workspace-group"')
    expect(html).toContain('临时空间')
    expect(html).toContain('data-testid="scratch-workspace-item"')
    expect(html).toContain('会议纪要整理')
    expect(html).toContain('临时工作空间 · 12-02 10:30')
    expect(html).toContain('aria-label="临时空间 会议纪要整理"')
    expect(html).toContain('aria-label="移除临时空间 会议纪要整理"')
    // PII：不渲染用户目录路径（DOM 文本/属性均不含）
    expect(html).not.toContain('C:/Users/secret')
    expect(html).not.toContain('scratch/a')
  })

  it('marks the active scratch entry and keeps real workspaces unchanged', () => {
    const html = render({
      activeWorkspacePath: 'C:/Users/secret/scratch/a',
      scratchWorkspaces: [{ path: 'C:/Users/secret/scratch/a', title: '当前临时会话' }]
    })
    expect(html).toContain('data-testid="workspace-item"')
    expect(html).toContain('alpha')
    // scratch 选中态
    expect(html).toMatch(/data-testid="scratch-workspace-item"[^>]*aria-pressed="true"/)
    // 真实工作空间不再选中
    expect(html).toMatch(/data-testid="workspace-item"[^>]*aria-pressed="false"/)
  })

  it('does not show the empty hint when only scratch spaces exist', () => {
    const html = render({
      workspaces: [],
      activeWorkspacePath: null,
      scratchWorkspaces: [{ path: 'C:/s/x', title: '会话' }]
    })
    expect(html).not.toContain('尚无工作空间')
    expect(html).toContain('临时空间')
  })

  it('shows the empty hint when both lists are empty', () => {
    const html = render({ workspaces: [], activeWorkspacePath: null, scratchWorkspaces: [] })
    expect(html).toContain('尚无工作空间')
    expect(html).not.toContain('data-testid="scratch-workspace-group"')
  })
})
