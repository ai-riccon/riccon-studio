import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PermissionRequestView } from '@riccon/shared'
import PermissionCard from '../PermissionCard'
import PermissionBadge from '../PermissionBadge'

/**
 * T030 权限卡片/角标：操作/资源/说明/三决策（reject danger）、决策中禁用、快照 createdAt=0 不展示。
 */

const REQUEST: PermissionRequestView = {
  id: 'per_1',
  sessionID: 'ses_1',
  action: 'shell',
  resources: ['echo permission-ok'],
  message: 'Agent 需要执行命令',
  source: { type: 'tool', messageID: 'msg_1', id: 'tool_1' },
  createdAt: 0
}

describe('PermissionCard', () => {
  it('renders action/resources/message and the three decisions', () => {
    const html = renderToStaticMarkup(
      React.createElement(PermissionCard, { request: REQUEST, onDecide: vi.fn() })
    )
    expect(html).toContain('data-testid="permission-card"')
    expect(html).toContain('data-request-id="per_1"')
    expect(html).toContain('shell')
    expect(html).toContain('echo permission-ok')
    expect(html).toContain('Agent 需要执行命令')
    expect(html).toContain('aria-label="权限允许一次"')
    expect(html).toContain('aria-label="权限总是允许"')
    expect(html).toContain('aria-label="权限拒绝"')
    expect(html).toContain('ant-btn-dangerous')
    // 快照 createdAt=0（list 无事件时间）：UI 不展示时间
    expect(html).not.toContain('1970')
  })

  it('disables decisions while deciding or disabled', () => {
    const deciding = renderToStaticMarkup(
      React.createElement(PermissionCard, { request: REQUEST, deciding: true, onDecide: vi.fn() })
    )
    expect(deciding).toContain('ant-btn-loading')

    const disabled = renderToStaticMarkup(
      React.createElement(PermissionCard, { request: REQUEST, disabled: true, onDecide: vi.fn() })
    )
    expect(disabled).toMatch(/aria-label="权限允许一次"[^>]*disabled/)
  })
})

describe('PermissionBadge', () => {
  it('renders a count badge only for positive counts', () => {
    expect(renderToStaticMarkup(React.createElement(PermissionBadge, { count: 2 }))).toContain('>2<')
    expect(renderToStaticMarkup(React.createElement(PermissionBadge, { count: 0 }))).toBe('')
    expect(renderToStaticMarkup(React.createElement(PermissionBadge, {}))).toBe('')
  })
})
