import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SessionView, TokenUsageView } from '@riccon/shared'
import ContextPanel from '../ContextPanel'
import UsageCard, {
  formatCostUsd,
  formatTokenCount,
  isZeroUsage,
  resolveUsage,
  totalTokens,
  usageFromSession
} from '../UsageCard'

/**
 * 003 T029 用量卡：
 * USD 固定 4 位（千分位）、tokens 分项/千分位；usage 事件优先 + 快照校正；
 * 新会话 0 值显示；无会话空态；NaN 防护。
 */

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

function tokens(input: number, output = 0): TokenUsageView {
  return { input, output, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
}

describe('usage formatting', () => {
  it('formats USD with fixed 4 decimals and tokens with thousand separators', () => {
    expect(formatCostUsd(0)).toBe('$0.0000')
    expect(formatCostUsd(0.0123)).toBe('$0.0123')
    expect(formatCostUsd(1234.5678)).toBe('$1,234.5678')
    expect(formatCostUsd(Number.NaN)).toBe('$0.0000')
    expect(formatTokenCount(1234567)).toBe('1,234,567')
    expect(formatTokenCount(Number.NaN)).toBe('0')
  })

  it('resolves live usage with snapshot correction and zero detection', () => {
    const withSnapshot = session({ cost: 0.5, tokens: tokens(100) })
    expect(usageFromSession(withSnapshot)).toEqual({ cost: 0.5, tokens: tokens(100) })
    expect(usageFromSession(session())).toBeNull()

    const live = { cost: 0.2, tokens: tokens(50) }
    // 事件更新但快照累计更高（重连丢事件）→ 快照校正
    expect(resolveUsage(withSnapshot, live)).toEqual({ cost: 0.5, tokens: tokens(100) })
    // 事件更新且超过快照 → 事件优先
    expect(resolveUsage(withSnapshot, { cost: 0.8, tokens: tokens(200) })).toEqual({
      cost: 0.8,
      tokens: tokens(200)
    })
    expect(resolveUsage(null, live)).toEqual(live)
    expect(resolveUsage(session(), null)).toBeNull()

    expect(isZeroUsage({ cost: 0, tokens: tokens(0) })).toBe(true)
    expect(isZeroUsage({ cost: 0.0001, tokens: tokens(0) })).toBe(false)
  })

  it('corrects zero-cost usage by token totals when costs are equal (T040)', () => {
    const zeroCostSnapshot = session({ cost: 0, tokens: tokens(100, 20) })
    const staleLive = { cost: 0, tokens: tokens(10, 2) }
    expect(totalTokens(zeroCostSnapshot.tokens as TokenUsageView)).toBe(120)
    expect(resolveUsage(zeroCostSnapshot, staleLive)).toEqual({
      cost: 0,
      tokens: tokens(100, 20)
    })
    const fresherLive = { cost: 0, tokens: tokens(200, 5) }
    expect(resolveUsage(zeroCostSnapshot, fresherLive)).toEqual(fresherLive)
    expect(resolveUsage(zeroCostSnapshot, { cost: 0, tokens: tokens(100, 20) })).toEqual({
      cost: 0,
      tokens: tokens(100, 20)
    })
  })

  it('renders snapshot tokens for a zero-cost model when live events were lost (T040)', () => {
    const html = renderToStaticMarkup(
      React.createElement(UsageCard, {
        session: session({ cost: 0, tokens: tokens(500, 50) }),
        usage: { cost: 0, tokens: tokens(5, 0) }
      })
    )
    expect(html).toContain('$0.0000')
    expect(html).toContain('500')
    expect(html).toContain('50')
  })
})

describe('UsageCard rendering', () => {
  it('renders cost and token breakdown from live usage', () => {
    const html = renderToStaticMarkup(
      React.createElement(UsageCard, {
        session: session(),
        usage: {
          cost: 0.0123,
          tokens: { input: 1234, output: 567, reasoning: 8, cacheRead: 90, cacheWrite: 1 }
        }
      })
    )
    expect(html).toContain('data-testid="usage-card"')
    expect(html).toContain('$0.0123')
    expect(html).toContain('1,234')
    expect(html).toContain('567')
    expect(html).toContain('90')
    expect(html).toContain('data-testid="usage-token-cache-write"')
    expect(html).not.toContain('NaN')
  })

  it('prefers a higher snapshot for correction after reconnect', () => {
    const html = renderToStaticMarkup(
      React.createElement(UsageCard, {
        session: session({ cost: 1.2345, tokens: tokens(2000) }),
        usage: { cost: 0.1, tokens: tokens(10) }
      })
    )
    expect(html).toContain('$1.2345')
    expect(html).toContain('2,000')
  })

  it('shows zeros for a new session and empty state without session', () => {
    const zero = renderToStaticMarkup(
      React.createElement(UsageCard, {
        session: session({ cost: 0, tokens: tokens(0) }),
        usage: null
      })
    )
    expect(zero).toContain('$0.0000')
    expect(zero).toContain('data-empty="true"')

    const empty = renderToStaticMarkup(
      React.createElement(UsageCard, { session: null, usage: null })
    )
    expect(empty).toContain('暂无用量')
    expect(empty).toContain('data-empty="true"')
  })

  it('is wired into the ContextPanel overview section', () => {
    const html = renderToStaticMarkup(
      React.createElement(ContextPanel, {
        session: session(),
        messages: [],
        pendingPermissions: [],
        attachments: [],
        workspacePath: 'D:/ws/a',
        sessionCount: 2,
        usage: { cost: 0.02, tokens: tokens(30) }
      })
    )
    expect(html).toContain('data-testid="context-panel"')
    expect(html).toContain('data-testid="usage-card"')
    expect(html).toContain('$0.0200')
    expect(html).toContain('30')
  })
})
