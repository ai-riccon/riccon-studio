import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MessageView, PermissionRequestView, SessionView } from '@riccon/shared'
import ContextPanel, { collectToolActivities } from '../ContextPanel'

/**
 * T038 右侧上下文面板：五分区（概览/权限/工具活动/附件/来源）、计数、紧凑行、空态。
 */

const SESSION: SessionView = {
  id: 'ses_1',
  projectID: 'prj_1',
  directory: 'D:/ws/alpha',
  title: '会话',
  archived: false,
  createdAt: 1,
  updatedAt: 2,
  status: 'busy'
}

const MESSAGES: MessageView[] = [
  {
    id: 'm1',
    role: 'assistant',
    createdAt: 1,
    parts: [
      { type: 'text', text: 'hi' },
      { type: 'tool', id: 't1', name: 'shell', status: 'completed', input: {} },
      { type: 'tool', id: 't2', name: '', status: 'running', input: {} }
    ]
  }
]

const PERMISSIONS: PermissionRequestView[] = [
  { id: 'per_1', sessionID: 'ses_1', action: 'shell', resources: ['echo a'], createdAt: 0 },
  { id: 'per_2', sessionID: 'ses_1', action: 'edit', resources: ['a.txt'], createdAt: 0 }
]

function render(overrides: Partial<React.ComponentProps<typeof ContextPanel>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(ContextPanel, {
      session: SESSION,
      messages: MESSAGES,
      pendingPermissions: PERMISSIONS,
      attachments: [
        { path: 'D:/ws/alpha/note.txt', name: 'note.txt', size: 2048 },
        { path: 'D:/ws/alpha/doc.md', name: 'doc.md', size: 12 }
      ],
      workspacePath: 'D:/ws/alpha',
      sessionCount: 3,
      ...overrides
    })
  )
}

describe('ContextPanel sections', () => {
  it('renders five sections with counts and compact rows', () => {
    const html = render()
    expect(html).toContain('data-testid="context-panel"')
    for (const title of ['会话概览', '待处理权限', '工具活动', '附件', '来源']) {
      expect(html).toContain(title)
    }
    expect(html).toContain('运行中')
    expect(html).toContain('1 条')
    expect(html).toContain('echo a')
    expect(html).toContain('edit')
    expect(html).toContain('shell')
    expect(html).toContain('完成')
    expect(html).toContain('工具') // 空工具名占位
    expect(html).toContain('note.txt')
    expect(html).toContain('2.0 KB')
    expect(html).toContain('D:/ws/alpha')
  })

  it('shows 临时工作空间 instead of the scratch absolute path (FR-040(f))', () => {
    const html = render({
      workspacePath: 'C:/Users/someone/AppData/Local/riccon/scratch/2026-12-02/abc',
      scratchWorkspace: true
    })
    expect(html).toContain('data-testid="context-source-scratch"')
    expect(html).toContain('临时工作空间')
    expect(html).not.toContain('C:/Users/someone')
  })

  it('renders empty states when no data', () => {
    const html = render({
      session: null,
      messages: [],
      pendingPermissions: [],
      attachments: [],
      workspacePath: null,
      sessionCount: undefined
    })
    expect(html).toContain('未选择会话')
    expect(html).toContain('暂无待处理权限')
    expect(html).toContain('暂无工具活动')
    expect(html).toContain('暂无待发送附件')
    expect(html).toContain('未打开工作空间')
  })

  it('collects latest tool activities with name fallback and limit', () => {
    const many: MessageView[] = Array.from({ length: 7 }, (_, index) => ({
      id: `m${index}`,
      role: 'assistant' as const,
      createdAt: index,
      parts: [
        {
          type: 'tool' as const,
          id: `t${index}`,
          name: index === 6 ? '' : `tool-${index}`,
          status: 'completed' as const,
          input: {}
        }
      ]
    }))
    const activities = collectToolActivities(many, 5)
    expect(activities).toHaveLength(5)
    expect(activities[0]?.id).toBe('t2')
    expect(activities[4]).toMatchObject({ id: 't6', name: '工具' })
  })

  it('does not reference Qoder branding', () => {
    expect(render().toLowerCase()).not.toContain('qoder')
  })
})
