import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { MessageView } from '@riccon/shared'
import Composer from '../Composer'
import MessageItem, { formatMessageTime } from '../MessageItem'
import SessionItem from '../SessionItem'
import SessionSidebar from '../SessionSidebar'

/**
 * US2 视觉细化（结构断言；像素级观感由 E2E 截图复核）：
 * 005 T020：ChatHeader 已删除（T008 起无引用，面包屑/状态由 WorkbenchTopbar 承载）；
 * assistant 扁平头像+已处理+工具活动折叠；user 气泡；选中 pill/运行脉冲；Composer 深色圆形发送。
 */

function message(overrides: Partial<MessageView> = {}): MessageView {
  return {
    id: 'msg_1',
    role: 'assistant',
    createdAt: 1,
    parts: [{ type: 'text', text: '你好' }],
    ...overrides
  }
}

describe('MessageItem — assistant flat layout', () => {
  it('renders avatar/name and processed chip for completed tool messages', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: message({
          pending: false,
          parts: [
            { type: 'text', text: '结果' },
            {
              type: 'tool',
              id: 't1',
              name: 'shell',
              status: 'completed',
              input: {},
              output: 'ok'
            }
          ]
        })
      })
    )
    expect(html).toContain('ric-message__avatar')
    expect(html).toContain('助手')
    expect(html).toContain('已处理')
    expect(html).toContain('ric-tool-activity')
    expect(html).toContain('1 个工具活动')
  })

  it('keeps tool activity open while streaming', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: message({
          pending: true,
          parts: [
            { type: 'tool', id: 't1', name: '', status: 'running', input: {} }
          ]
        })
      })
    )
    expect(html).toContain('ric-tool-activity__summary')
    expect(html).toMatch(/<details[^>]*open/)
    expect(html).toContain('工具活动')
  })

  it('renders user bubble class', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 'u1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: '你好' }] }
      })
    )
    expect(html).toContain('ric-message--user')
  })
})

describe('MessageItem — system/synthetic notes (T048②)', () => {
  const longText = [
    'The Code Mode tool catalog has changed.',
    '',
    'New tools are available:',
    '- godot-ai (47 tools, 12 shown)',
    '  tools["godot-ai"].animation_create(/* Scane path ... */ player_path: string, ...)'
  ].join('\n')

  it('collapses long multi-line system text into a one-line summary', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 'sys1', role: 'system', createdAt: 1, parts: [{ type: 'text', text: longText }] }
      })
    )
    expect(html).toContain('data-testid="system-note"')
    expect(html).toContain('data-testid="system-note-summary"')
    expect(html).toContain('The Code Mode tool catalog has changed.')
    expect(html).not.toMatch(/<details[^>]*\sopen/)
    expect(html).toContain('godot-ai')
  })

  it('renders short system text inline without a collapsible wrapper', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 'sys2', role: 'system', createdAt: 1, parts: [{ type: 'text', text: '已切换模型' }] }
      })
    )
    expect(html).not.toContain('data-testid="system-note"')
    expect(html).toContain('已切换模型')
  })
})

describe('MessageItem — roles and times (T050 / FR-008)', () => {
  const createdAt = new Date(2026, 0, 2, 9, 5, 0).getTime()

  it('formats local HH:mm and hides placeholder timestamps', () => {
    expect(formatMessageTime(0)).toBe('')
    expect(formatMessageTime(Number.NaN)).toBe('')
    expect(formatMessageTime(createdAt)).toBe('09:05')
  })

  it('renders user role and local time', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: {
          id: 'u1',
          role: 'user',
          createdAt,
          parts: [{ type: 'text', text: '你好' }]
        }
      })
    )
    expect(html).toContain('ric-message__meta--user')
    expect(html).toContain('你')
    expect(html).toContain('data-testid="message-time"')
    expect(html).toContain('09:05')
    expect(html).toContain('<time')
  })

  it('renders assistant role, time and step status (T051 / FR-009)', () => {
    const stepMessage = {
      ...message({ createdAt, pending: true, parts: [{ type: 'text', text: '处理中' }] }),
      stepPhase: 'streamed'
    } as MessageView & { stepPhase: 'streamed' }
    const html = renderToStaticMarkup(React.createElement(MessageItem, { message: stepMessage }))
    expect(html).toContain('助手')
    expect(html).toContain('data-testid="step-status"')
    expect(html).toContain('data-phase="streamed"')
    expect(html).toContain('步骤进行中')
    expect(html).toContain('data-testid="message-time"')
    expect(html).toContain('09:05')
  })

  it('marks system role/time in both collapsed and inline system notes', () => {
    const longText = ['工具目录已变更。', '', '新增工具：', '- tool-a'].join('\n')
    const collapsed = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 's1', role: 'system', createdAt, parts: [{ type: 'text', text: longText }] }
      })
    )
    expect(collapsed).toContain('data-testid="system-note"')
    expect(collapsed).toContain('系统')
    expect(collapsed).toContain('09:05')

    const inline = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 's2', role: 'system', createdAt, parts: [{ type: 'text', text: '已切换模型' }] }
      })
    )
    expect(inline).not.toContain('data-testid="system-note"')
    expect(inline).toContain('系统')
    expect(inline).toContain('09:05')
  })
})

describe('Sidebar visual hooks & Composer send button', () => {
  it('marks selected session pill and running group', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionSidebar, {
        sessions: [
          {
            id: 's1',
            projectID: 'p',
            directory: 'D:/ws/a',
            title: '运行中会话',
            archived: false,
            createdAt: 1,
            updatedAt: 2,
            status: 'busy'
          }
        ],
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
      })
    )
    expect(html).toContain('data-active="true"')
    expect(html).toContain('运行中')
    expect(html).toContain('ric-session__select')
    // 005 T016：运行中分组脉冲 + 会话行运行脉冲（不只靠颜色）
    expect(html).toContain('ric-sessions__pulse')
    expect(html).toContain('ric-session__pulse')
    expect(html).toContain('ric-sidebar__new')
  })

  it('uses dark circular send button styling hook', () => {
    const html = renderToStaticMarkup(
      React.createElement(Composer, {
        busy: false,
        mode: 'queue',
        onModeChange: vi.fn(),
        attachments: [],
        onPickAttachments: vi.fn(),
        onRemoveAttachment: vi.fn(),
        onSend: async () => true,
        onStop: vi.fn()
      })
    )
    expect(html).toContain('ric-composer__send')
    expect(html).toContain('aria-label="发送消息"')
  })

  it('shows only the stop action while streaming (T018)', () => {
    const html = renderToStaticMarkup(
      React.createElement(Composer, {
        busy: true,
        mode: 'queue',
        onModeChange: vi.fn(),
        attachments: [],
        onPickAttachments: vi.fn(),
        onRemoveAttachment: vi.fn(),
        onSend: async () => true,
        onStop: vi.fn()
      })
    )
    expect(html).toContain('data-testid="composer-stop"')
    expect(html).toContain('aria-label="中断生成"')
    expect(html).not.toContain('data-testid="composer-send"')
    expect(html).not.toContain('aria-label="发送消息"')
    // 排队/插话切换保留
    expect(html).toContain('aria-label="队列投递"')
    expect(html).toContain('aria-label="插话投递"')
  })

  it('SessionItem exposes selected state for pill styling', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionItem, {
        session: {
          id: 's1',
          projectID: 'p',
          directory: 'D:/ws/a',
          title: '会话',
          archived: false,
          createdAt: 1,
          updatedAt: 2,
          status: 'idle'
        },
        active: true,
        onSelect: vi.fn(),
        onRename: vi.fn(),
        onArchive: vi.fn(),
        onDelete: vi.fn()
      })
    )
    expect(html).toContain('data-active="true"')
  })
})
