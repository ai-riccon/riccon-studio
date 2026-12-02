import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MessageView, TokenUsageView } from '@riccon/shared'
import MessageItem, { messageUsageText } from '../MessageItem'

/**
 * 003 T030 消息级用量小字：
 * assistant 消息 cost/tokens（快照 + step overlay 收敛）→ 底部小字；无值不渲染；
 * user/system 不显示；USD 4 位、tokens 千分位。
 */

const TOKENS: TokenUsageView = {
  input: 1234,
  output: 567,
  reasoning: 8,
  cacheRead: 90,
  cacheWrite: 1
}

function message(overrides: Partial<MessageView> = {}): MessageView {
  return {
    id: 'msg_1',
    role: 'assistant',
    createdAt: 1,
    parts: [{ type: 'text', text: 'hi' }],
    ...overrides
  }
}

describe('messageUsageText', () => {
  it('formats assistant usage (tokens breakdown + 4-decimal USD)', () => {
    const text = messageUsageText(message({ cost: 0.0123, tokens: TOKENS }))
    expect(text).toBe('输入 1,234 · 输出 567 · 推理 8 · 缓存读 90 · 缓存写 1 · $0.0123')
  })

  it('supports cost-only / tokens-only and hides when absent or non-assistant', () => {
    expect(messageUsageText(message({ cost: 0.5 }))).toBe('$0.5000')
    expect(messageUsageText(message({ tokens: TOKENS }))).toContain('输入 1,234')
    expect(messageUsageText(message())).toBeNull()
    expect(messageUsageText(message({ role: 'user', cost: 0.1 }))).toBeNull()
    expect(messageUsageText(message({ role: 'system', tokens: TOKENS }))).toBeNull()
  })
})

describe('MessageItem usage line', () => {
  it('renders the usage line for assistant messages with values', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, { message: message({ cost: 0.0123, tokens: TOKENS }) })
    )
    expect(html).toContain('data-testid="message-usage"')
    expect(html).toContain('输入 1,234')
    expect(html).toContain('$0.0123')
  })

  it('renders step-overlay usage (cost/tokens only) and omits the line when absent', () => {
    const streaming = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: message({ pending: true, cost: 0.2, tokens: { ...TOKENS, input: 10 } })
      })
    )
    expect(streaming).toContain('data-testid="message-usage"')
    expect(streaming).toContain('输入 10')

    const plain = renderToStaticMarkup(
      React.createElement(MessageItem, { message: message() })
    )
    expect(plain).not.toContain('data-testid="message-usage"')

    const user = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: message({ role: 'user', parts: [{ type: 'text', text: 'hi' }], cost: 0.1 })
      })
    )
    expect(user).not.toContain('data-testid="message-usage"')
  })
})
