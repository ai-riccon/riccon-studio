import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MessageView } from '@riccon/shared'
import MessageItem from '../MessageItem'
import FilePart from '../parts/FilePart'
import ReasoningPart from '../parts/ReasoningPart'
import TextPart from '../parts/TextPart'
import ToolCard from '../parts/ToolCard'

/**
 * T022 分部分渲染：Markdown/GFM + 禁 raw HTML；推理折叠；工具卡（名称占位/状态/错误）；
 * 文件 chip；MessageItem 角色与终态状态行。
 */

describe('TextPart (Markdown/GFM, safe by default)', () => {
  it('renders GFM headings/lists/tables', () => {
    const html = renderToStaticMarkup(
      React.createElement(TextPart, {
        text: '# 标题\n\n- 项目一\n- 项目二\n\n| 列A | 列B |\n|---|---|\n| 1 | 2 |'
      })
    )
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<table>')
  })

  it('escapes raw HTML and strips javascript: links (no raw HTML renderer)', () => {
    const html = renderToStaticMarkup(
      React.createElement(TextPart, {
        text: '<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))'
      })
    )
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('javascript:alert')
  })
})

describe('ReasoningPart', () => {
  it('expands while streaming and collapses when completed', () => {
    const streaming = renderToStaticMarkup(
      React.createElement(ReasoningPart, { text: '思考中', completed: false })
    )
    expect(streaming).toContain('推理过程（进行中）')
    expect(streaming).toContain('open')

    const completed = renderToStaticMarkup(
      React.createElement(ReasoningPart, { text: '思考完成', completed: true })
    )
    expect(completed).toContain('推理过程（已完成）')
    expect(completed).not.toContain('open=""')
  })
})

describe('ToolCard', () => {
  it('uses 「工具」 placeholder for empty names and shows running state', () => {
    const html = renderToStaticMarkup(
      React.createElement(ToolCard, {
        part: {
          type: 'tool',
          id: 't1',
          name: '',
          status: 'running',
          input: { command: 'echo hi' }
        }
      })
    )
    expect(html).toContain('工具')
    expect(html).toContain('运行中')
    expect(html).toContain('echo hi')
  })

  it('shows failure summary and output for completed tools', () => {
    const failed = renderToStaticMarkup(
      React.createElement(ToolCard, {
        part: {
          type: 'tool',
          id: 't2',
          name: 'shell',
          status: 'error',
          input: { command: 'bad' },
          error: 'command failed'
        }
      })
    )
    expect(failed).toContain('失败')
    expect(failed).toContain('错误：command failed')

    const completed = renderToStaticMarkup(
      React.createElement(ToolCard, {
        part: {
          type: 'tool',
          id: 't3',
          name: 'shell',
          status: 'completed',
          input: {},
          output: 'tool-ok'
        }
      })
    )
    expect(completed).toContain('完成')
    expect(completed).toContain('tool-ok')
  })
})

describe('FilePart', () => {
  it('renders name/mime/size without reading the file', () => {
    const html = renderToStaticMarkup(
      React.createElement(FilePart, {
        part: {
          type: 'file',
          uri: 'file:///D:/ws/a/note.txt',
          name: 'note.txt',
          mime: 'text/plain',
          size: 2048
        }
      })
    )
    expect(html).toContain('note.txt')
    expect(html).toContain('text/plain')
    expect(html).toContain('2.0 KB')
  })
})

describe('MessageItem', () => {
  const assistant: MessageView = {
    id: 'a1',
    role: 'assistant',
    createdAt: 2,
    pending: true,
    parts: [{ type: 'text', text: '流式中' }]
  }

  it('renders assistant flat layout with pending label', () => {
    const html = renderToStaticMarkup(React.createElement(MessageItem, { message: assistant }))
    expect(html).toContain('data-role="assistant"')
    expect(html).toContain('生成中')
    expect(html).toContain('流式中')
  })

  it('renders user bubble and terminal status rows', () => {
    const user = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 'u1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: '你好' }] }
      })
    )
    expect(user).toContain('ric-message--user')

    const interrupted = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 'i1', role: 'system', createdAt: 3, parts: [], outcome: 'interrupted' }
      })
    )
    expect(interrupted).toContain('已中断')

    const failed = renderToStaticMarkup(
      React.createElement(MessageItem, {
        message: { id: 'i2', role: 'system', createdAt: 4, parts: [], outcome: 'failed' }
      })
    )
    expect(failed).toContain('生成失败')
  })
})
