import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ModelView } from '@riccon/shared'
import { modelDisplayName } from '../../models/ModelSelect'
import ChatHeader, { formatElapsed, workspaceLabel } from '../ChatHeader'

/**
 * 003 T025 对话头部：模型/Agent 只读徽标（store 同源展示）+ 既有运行态；
 * switching 标记 aria-busy；无徽标时保持 002 结构。
 */

function render(overrides: Partial<React.ComponentProps<typeof ChatHeader>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(ChatHeader, {
      title: '会话',
      directory: 'D:/ws/a',
      busy: false,
      ...overrides
    })
  )
}

describe('ChatHeader badges (003)', () => {
  it('renders model/agent read-only badges from provided labels', () => {
    const html = render({
      modelLabel: 'Echo B',
      agentLabel: 'Build',
      switching: true
    })
    expect(html).toContain('data-testid="header-badges"')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('模型：Echo B')
    expect(html).toContain('Agent：Build')
  })

  it('shows the engine-resolved default model instead of the placeholder (T049)', () => {
    // 未设默认/默认失效回退：main 回填 SessionView.model（引擎 model.default），
    // renderer 经目录解析为展示名 → 头部显示实际模型而非「—」（US2 AC3）。
    const catalog: ModelView[] = [
      {
        id: 'echo',
        modelID: 'echo',
        providerID: 'riccon-mock',
        providerName: 'Riccon Mock',
        name: 'Echo',
        tools: true,
        inputModalities: ['text'],
        outputModalities: ['text'],
        contextLimit: 128_000,
        outputLimit: 4_096,
        cost: [],
        status: 'active',
        enabled: true
      }
    ]
    const label = modelDisplayName(catalog, { providerID: 'riccon-mock', id: 'echo' })
    const html = render({ modelLabel: label, agentLabel: '默认' })
    expect(html).toContain('模型：Echo')
    expect(html).not.toContain('模型：—')
  })

  it('keeps 002 header structure without badges when labels are absent', () => {
    const html = render()
    expect(html).not.toContain('data-testid="header-badges"')
    expect(html).toContain('空闲')
    expect(html).toContain('ric-chat-header')
  })

  it('truncates long badges with title tooltip (T046)', () => {
    const longName = 'M'.repeat(80)
    const html = render(
      { modelLabel: longName, agentLabel: 'Build' },
    )
    expect(html).toContain('ric-chat-header__badge ric-truncate')
    expect(html).toContain(`title="模型：${longName}"`)
    expect(html).toContain('title="Agent：Build"')
  })

  it('keeps busy status and elapsed formatting with badges', () => {
    const html = render({
      busy: true,
      startedAt: Date.now() - 69_000,
      modelLabel: 'Echo',
      agentLabel: '默认'
    })
    expect(html).toContain('data-testid="generation-running"')
    expect(html).toContain('模型：Echo')
    expect(formatElapsed(69_000)).toBe('1m09s')
    expect(workspaceLabel('D:/ws/a/')).toBe('a')
  })
})
