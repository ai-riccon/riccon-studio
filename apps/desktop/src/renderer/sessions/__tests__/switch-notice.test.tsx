import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MessageView } from '@riccon/shared'
import MessageItem from '../MessageItem'
import SwitchNotice, { parseSwitchNotice } from '../parts/SwitchNotice'

/**
 * 003 T026 切换系统提示：
 * B3 将 model-switched/agent-switched 映射为 system 单条 text（已切换模型至 <id>/
 * 已切换 Agent 至 <id>）；SwitchNotice 识别并渲染细线居中提示；普通系统消息不误判。
 */

function systemMessage(text: string): MessageView {
  return {
    id: 'msg_switch',
    role: 'system',
    createdAt: 15,
    parts: [{ type: 'text', text }]
  }
}

describe('parseSwitchNotice (B3 message mapping contract)', () => {
  it('parses model/agent switch messages', () => {
    expect(parseSwitchNotice(systemMessage('已切换模型至 echo-b'))).toEqual({
      kind: 'model',
      target: 'echo-b'
    })
    expect(parseSwitchNotice(systemMessage('已切换 Agent 至 build'))).toEqual({
      kind: 'agent',
      target: 'build'
    })
  })

  it('ignores non-system and non-switch messages', () => {
    expect(
      parseSwitchNotice({
        id: 'm1',
        role: 'assistant',
        createdAt: 1,
        parts: [{ type: 'text', text: '已切换模型至 echo' }]
      })
    ).toBeNull()
    expect(parseSwitchNotice(systemMessage('普通系统消息'))).toBeNull()
    expect(
      parseSwitchNotice({
        id: 'm2',
        role: 'system',
        createdAt: 1,
        parts: [
          { type: 'text', text: '已切换模型至 a' },
          { type: 'text', text: '已切换模型至 b' }
        ]
      })
    ).toBeNull()
  })
})

describe('SwitchNotice rendering', () => {
  it('renders thin centered notice text per kind', () => {
    const model = renderToStaticMarkup(
      React.createElement(SwitchNotice, { notice: { kind: 'model', target: 'echo-b' } })
    )
    expect(model).toContain('data-testid="switch-notice"')
    expect(model).toContain('data-kind="model"')
    expect(model).toContain('已切换模型至 echo-b')
    expect(model).toContain('ric-switch-notice__line')

    const agent = renderToStaticMarkup(
      React.createElement(SwitchNotice, { notice: { kind: 'agent', target: 'build' } })
    )
    expect(agent).toContain('data-kind="agent"')
    expect(agent).toContain('已切换 Agent 至 build')
  })

  it('renders two hairline marks around a single text label (structure contract)', () => {
    const html = renderToStaticMarkup(
      React.createElement(SwitchNotice, { notice: { kind: 'model', target: 'echo-b' } })
    )
    expect(html.match(/ric-switch-notice__line/g)).toHaveLength(2)
    expect(html).toContain('class="ric-switch-notice__text"')
    expect(html).toMatch(/<span class="ric-switch-notice__text">已切换模型至 echo-b<\/span>/)
  })

  it('ships centered hairline notice styles without touching message spacing (source contract)', async () => {
    const css = await readFile(new URL('../../styles.css', import.meta.url), 'utf8')
    const rule = (selector: string): string => {
      const start = css.indexOf(selector)
      expect(start, `missing CSS rule ${selector}`).toBeGreaterThanOrEqual(0)
      return css.slice(start, css.indexOf('}', start))
    }

    const notice = rule('.ric-switch-notice {')
    expect(notice).toContain('display: flex')
    expect(notice).toContain('align-items: center')
    expect(notice).toContain('justify-content: center')
    expect(notice).toContain('gap:')

    const line = rule('.ric-switch-notice__line {')
    expect(line).toContain('flex: 1')
    expect(line).toContain('height: 1px')
    expect(line).toContain('background: var(--ric-divider)')

    const text = rule('.ric-switch-notice__text {')
    expect(text).toContain('color: var(--ric-text-secondary)')
    expect(text).toContain('font-size: var(--ric-font-size-meta)')
    expect(text).toContain('white-space: nowrap')
  })

  it('MessageItem renders switch messages as notices (not generic system note)', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { ...systemMessage('已切换模型至 echo-b'), id: 'msg_model_switch' }
      })
    )
    expect(html).toContain('data-testid="switch-notice"')
    expect(html).toContain('已切换模型至 echo-b')
    expect(html).not.toContain('data-testid="system-note"')

    const normal = renderToStaticMarkup(
      React.createElement(MessageItem, { message: systemMessage('普通系统消息') })
    )
    expect(normal).not.toContain('data-testid="switch-notice"')
  })
})
