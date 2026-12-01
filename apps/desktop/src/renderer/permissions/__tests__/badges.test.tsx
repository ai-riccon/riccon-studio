import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionView, WorkspaceRef } from '@riccon/shared'
import SessionItem from '../../sessions/SessionItem'
import WorkspaceSwitcher from '../../sessions/WorkspaceSwitcher'
import { createChatStore } from '../../events/store'
import {
  selectSessionPermissionCount,
  selectWorkspacePermissionCount
} from '../../events/selectors'

/**
 * T031 跨工作空间角标：
 * - WorkspaceSwitcher / SessionItem 使用 PermissionBadge 展示计数
 * - store.hydrateWorkspacePermissions 按目录替换待处理条目并重算会话/工作空间计数
 * - permission 事件（含 directory）增量更新；replied 移除并递减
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

describe('permission badges — components', () => {
  it('shows workspace badge counts from the map', () => {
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
    expect(html).toContain('>2<')
  })

  it('shows session badge counts and hides zero counts', () => {
    const withBadge = renderToStaticMarkup(
      React.createElement(SessionItem, {
        session: session(),
        active: false,
        permissionCount: 3,
        onSelect: vi.fn(),
        onRename: vi.fn(),
        onArchive: vi.fn(),
        onDelete: vi.fn()
      })
    )
    expect(withBadge).toContain('>3<')

    const zero = renderToStaticMarkup(
      React.createElement(SessionItem, {
        session: session(),
        active: false,
        permissionCount: 0,
        onSelect: vi.fn(),
        onRename: vi.fn(),
        onArchive: vi.fn(),
        onDelete: vi.fn()
      })
    )
    expect(zero).not.toContain('ant-badge')
  })
})

describe('permission badges — store hydration/events', () => {
  it('hydrates pending permissions per workspace and recomputes counts', () => {
    const store = createChatStore()
    store.hydrateWorkspacePermissions('D:/ws/a', [
      { id: 'per_a1', sessionID: 'ses_a', action: 'shell', resources: ['x'], createdAt: 0 }
    ])
    store.hydrateWorkspacePermissions('D:/ws/b', [
      { id: 'per_b1', sessionID: 'ses_b', action: 'shell', resources: ['y'], createdAt: 0 },
      { id: 'per_b2', sessionID: 'ses_b', action: 'edit', resources: ['z'], createdAt: 0 }
    ])

    const state = store.getState()
    expect(selectWorkspacePermissionCount(state, 'D:/ws/a')).toBe(1)
    expect(selectWorkspacePermissionCount(state, 'D:/ws/b')).toBe(2)
    expect(selectSessionPermissionCount(state, 'ses_b')).toBe(2)

    // 同目录二次水合替换（不累加）
    store.hydrateWorkspacePermissions('D:/ws/b', [])
    expect(selectWorkspacePermissionCount(store.getState(), 'D:/ws/b')).toBe(0)
    expect(selectWorkspacePermissionCount(store.getState(), 'D:/ws/a')).toBe(1)
  })

  it('applies permission events with directory incrementally', () => {
    const store = createChatStore()
    store.applyBatch({
      seq: 1,
      events: [
        {
          type: 'permission',
          sessionID: 'ses_b',
          directory: 'D:/ws/b',
          kind: 'asked',
          request: {
            id: 'per_b1',
            sessionID: 'ses_b',
            action: 'shell',
            resources: ['echo'],
            createdAt: 0
          }
        }
      ]
    })
    expect(selectWorkspacePermissionCount(store.getState(), 'D:/ws/b')).toBe(1)

    store.applyBatch({
      seq: 2,
      events: [
        {
          type: 'permission',
          sessionID: 'ses_b',
          directory: 'D:/ws/b',
          kind: 'replied',
          requestID: 'per_b1',
          decision: 'once'
        }
      ]
    })
    expect(selectWorkspacePermissionCount(store.getState(), 'D:/ws/b')).toBe(0)
    expect(selectSessionPermissionCount(store.getState(), 'ses_b')).toBe(0)
  })
})
