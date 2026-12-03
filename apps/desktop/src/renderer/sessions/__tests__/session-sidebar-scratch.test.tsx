import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionView } from '@riccon/shared'
import SessionSidebar from '../SessionSidebar'
import { filterScratchSessions } from '../scratch-mode'

/**
 * 005 T027 侧栏 scratch 模式（FR-040(b)(c)(f)）：
 * 聚合会话按 updatedAt desc（调用方排序）；本地标题搜索；已归档视图仅 archived；
 * 真实目录保持 002 引擎语义（筛选在 App 分流，本测试覆盖纯函数与渲染）。
 */

function session(overrides: Partial<SessionView> = {}): SessionView {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    directory: 'C:/scratch/a',
    title: '会话',
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    status: 'idle',
    ...overrides
  }
}

const SESSIONS: SessionView[] = [
  session({ id: 's1', title: '发布说明 Alpha', updatedAt: 30 }),
  session({ id: 's2', title: '会议纪要 Beta', updatedAt: 20 }),
  session({ id: 's3', title: '旧归档', updatedAt: 10, archived: true })
]

describe('filterScratchSessions (T027)', () => {
  it('keeps non-archived sessions by default (order preserved)', () => {
    expect(
      filterScratchSessions(SESSIONS, { query: '', showArchived: false }).map((s) => s.id)
    ).toEqual(['s1', 's2'])
  })

  it('shows only archived sessions in the archived view', () => {
    expect(
      filterScratchSessions(SESSIONS, { query: '', showArchived: true }).map((s) => s.id)
    ).toEqual(['s3'])
  })

  it('filters locally by title (case-insensitive, trimmed)', () => {
    expect(
      filterScratchSessions(SESSIONS, { query: '  beta ', showArchived: false }).map((s) => s.id)
    ).toEqual(['s2'])
    expect(
      filterScratchSessions(
        [session({ id: 'x', title: 'Fix The Build' })],
        { query: 'the build', showArchived: false }
      ).map((s) => s.id)
    ).toEqual(['x'])
    expect(
      filterScratchSessions(SESSIONS, { query: 'nomatch', showArchived: false })
    ).toEqual([])
  })
})

describe('SessionSidebar — scratch aggregation rendering', () => {
  const baseProps = {
    activeSessionID: 's1',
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

  it('renders aggregated scratch sessions grouped as 运行中/最近 with titles only', () => {
    const sessions = [
      session({ id: 'run', title: '运行中的临时会话', status: 'busy', updatedAt: 40 }),
      session({ id: 's1', title: '发布说明 Alpha', updatedAt: 30 }),
      session({ id: 's2', title: '会议纪要 Beta', updatedAt: 20 })
    ]
    const html = renderToStaticMarkup(
      React.createElement(SessionSidebar, { ...baseProps, sessions })
    )
    expect(html).toContain('运行中')
    expect(html).toContain('最近')
    expect(html).toContain('运行中的临时会话')
    expect(html).toContain('发布说明 Alpha')
    expect(html).toContain('aria-current="true"')
    // PII：会话目录/绝对路径不渲染
    expect(html).not.toContain('C:/scratch')
  })

  it('renders the archived view with the archived empty hint', () => {
    const archived = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [session({ id: 's3', title: '旧归档', archived: true })],
        showArchived: true
      })
    )
    expect(archived).toContain('已归档')
    expect(archived).toContain('旧归档')
    expect(archived).toContain('aria-pressed="true"')

    const empty = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        ...baseProps,
        sessions: [],
        showArchived: true,
        activeSessionID: null
      })
    )
    expect(empty).toContain('没有已归档的会话')
  })
})
