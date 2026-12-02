import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionView, WorkspaceRef } from '@riccon/shared'
import SessionItem from '../SessionItem'
import SessionSearch from '../SessionSearch'
import SessionSidebar from '../SessionSidebar'
import WorkspaceSwitcher from '../WorkspaceSwitcher'

/**
 * T017 侧栏组件（US1）：工作空间最近列表/选中 pill/角标；会话分组/搜索/归档筛选/选中/操作菜单。
 * node + renderToStaticMarkup 结构断言（交互流程见 session-actions 与 E2E）。
 */

const WORKSPACES: WorkspaceRef[] = [
  { path: 'D:/ws/a', name: 'alpha', lastOpenedAt: '2026-12-02T00:00:02.000Z' },
  { path: 'D:/ws/b', name: 'beta', lastOpenedAt: '2026-12-02T00:00:01.000Z' }
]

function session(overrides: Partial<SessionView> = {}): SessionView {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    directory: 'D:/ws/a',
    title: '会话',
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    status: 'idle',
    ...overrides
  }
}

describe('WorkspaceSwitcher', () => {
  it('renders the recent list with active pill, badges and actions', () => {
    const html = renderToStaticMarkup(
      React.createElement(WorkspaceSwitcher, {
        workspaces: WORKSPACES,
        activeWorkspacePath: 'D:/ws/a',
        permissionCountByWorkspace: { 'D:/ws/b': 2 },
        onSelect: vi.fn(),
        onRemove: vi.fn(),
        onOpenDialog: vi.fn()
      })
    )
    expect(html).toContain('alpha')
    expect(html).toContain('beta')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('data-active="true"')
    expect(html).toContain('aria-label="打开工作空间"')
    expect(html).toContain('aria-label="移除工作空间 beta"')
    expect(html).toContain('>2<')
  })

  it('shows an honest empty state without workspaces', () => {
    const html = renderToStaticMarkup(
      React.createElement(WorkspaceSwitcher, {
        workspaces: [],
        activeWorkspacePath: null,
        onSelect: vi.fn(),
        onRemove: vi.fn(),
        onOpenDialog: vi.fn()
      })
    )
    expect(html).toContain('尚无工作空间')
  })
})

describe('SessionSidebar', () => {
  const baseProps = {
    activeSessionID: 'ses_2',
    search: '',
    showArchived: false,
    onSearchChange: vi.fn(),
    onToggleArchived: vi.fn(),
    onCreate: vi.fn(),
    onSelectSession: vi.fn(),
    onRename: vi.fn(),
    onArchive: vi.fn(),
    onDelete: vi.fn()
  }

  it('groups running sessions separately and marks the active pill', () => {
    const sessions = [
      session({ id: 'ses_busy', title: '运行中会话', status: 'busy', updatedAt: 3 }),
      session({ id: 'ses_retry', title: '重试会话', status: 'retry', updatedAt: 2 }),
      session({ id: 'ses_2', title: '最近会话', status: 'idle', updatedAt: 1 })
    ]
    const html = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions,
        permissionCountBySession: { ses_2: 3 }
      })
    )
    expect(html).toContain('运行中')
    expect(html).toContain('最近')
    expect(html).toContain('运行中会话')
    expect(html).toContain('重试会话')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('会话操作 最近会话')
    expect(html).toContain('>3<')
    expect(html).toContain('aria-label="新建会话"')
    expect(html).toContain('aria-label="搜索会话"')
    expect(html).toContain('aria-label="显示已归档"')
  })

  it('shows archived entries with status meta when the filter is on', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [session({ id: 'ses_arch', title: '归档会话', archived: true })],
        showArchived: true
      })
    )
    expect(html).toContain('已归档')
    expect(html).toContain('归档会话')
    expect(html).toContain('aria-pressed="true"')
  })

  it('renders honest empty and loading states', () => {
    const empty = renderToStaticMarkup(
      React.createElement(SessionSidebar, { ...baseProps, sessions: [], activeSessionID: null })
    )
    expect(empty).toContain('尚无会话')
    const noMatch = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [],
        search: 'nomatch',
        activeSessionID: null
      })
    )
    expect(noMatch).toContain('未找到匹配会话')

    const archivedEmpty = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [],
        showArchived: true,
        activeSessionID: null
      })
    )
    expect(archivedEmpty).toContain('没有已归档的会话')

    const loading = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [session()],
        loading: true
      })
    )
    expect(loading).toContain('ant-spin')
  })

  it('disables the new-session button without workspace/engine and exposes a readable reason (T047)', () => {
    const disabled = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [],
        activeSessionID: null,
        disabled: true,
        createDisabledReason: '请先打开工作空间，或从主页发送消息创建临时空间'
      })
    )
    expect(disabled).toMatch(/<button[^>]*aria-label="新建会话"[^>]*disabled=""/)
    expect(disabled).toContain('aria-disabled="true"')
    expect(disabled).toContain('title="请先打开工作空间，或从主页发送消息创建临时空间"')

    // 有工作空间/scratch（disabled=false）时可用，无 title/aria-disabled 残留
    const enabled = renderToStaticMarkup(
      React.createElement(SessionSidebar, { ...baseProps, sessions: [session()] })
    )
    expect(enabled).not.toMatch(/<button[^>]*aria-label="新建会话"[^>]*disabled/)
    expect(enabled).not.toContain('aria-disabled')
  })
})

describe('SessionSearch & SessionItem', () => {
  it('renders search value and archived state', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionSearch, {
        value: 'Alpha',
        onChange: vi.fn(),
        showArchived: true,
        onToggleArchived: vi.fn()
      })
    )
    expect(html).toContain('value="Alpha"')
    expect(html).toContain('aria-pressed="true"')
  })

  it('renders session row title, status meta and actions menu', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionItem, {
        session: session({ id: 'ses_9', title: '', status: 'busy' }),
        active: false,
        permissionCount: 1,
        onSelect: vi.fn(),
        onRename: vi.fn(),
        onArchive: vi.fn(),
        onDelete: vi.fn()
      })
    )
    expect(html).toContain('未命名会话')
    expect(html).toContain('运行中')
    expect(html).toContain('aria-label="会话操作 未命名会话"')
    expect(html.toLowerCase()).not.toContain('qoder')
  })
})
