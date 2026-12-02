import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ModelView } from '@riccon/shared'
import { zhCN } from '../../i18n/zh-CN'
import HomeView, { describeHomeModel, hasEnabledModel, type HomeViewProps } from '../HomeView'
import { HOME_SUGGESTIONS } from '../suggestions'

/**
 * 005 T011/T013 主页（FR-039）：问候/副标题/四建议卡/居中 Composer；
 * 引擎未就绪禁用与提示、无启用模型禁用发送 +「设置 → 模型」引导、
 * 无真实目录附件禁用（tooltip）、默认模型只读 chip。
 * 交互（点击填标题并聚焦）由 T014 E2E 真实驱动；此处覆盖结构与状态渲染。
 */

function model(overrides: Partial<ModelView> = {}): ModelView {
  return {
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
    enabled: true,
    ...overrides
  }
}

function render(overrides: Partial<HomeViewProps> = {}): string {
  return renderToStaticMarkup(
    React.createElement(HomeView, {
      engineReady: true,
      models: [model()],
      defaultModel: null,
      attachmentsEnabled: false,
      onSend: async () => true,
      onOpenModelSettings: () => undefined,
      ...overrides
    })
  )
}

describe('HomeView — structure (FR-039(a))', () => {
  it('renders greeting, subtitle, four suggestion cards and the centered composer', () => {
    const html = render()
    expect(html).toContain('data-testid="home"')
    expect(html).toContain(zhCN.home.greeting)
    expect(html).toContain(zhCN.home.subtitle)
    expect(html).toContain('data-testid="home-composer"')
    expect(html).toContain('aria-label="消息输入"')

    for (const card of HOME_SUGGESTIONS) {
      expect(html).toContain(`data-suggestion-id="${card.id}"`)
      expect(html).toContain(card.title)
      expect(html).toContain(card.description)
    }
    // 建议卡为按钮（点击填入标题，不自动发送）
    expect((html.match(/data-testid="suggestion-card"/g) ?? []).length).toBe(
      HOME_SUGGESTIONS.length
    )
  })

  it('renders the read-only default model chip', () => {
    const withDefault = render({
      defaultModel: { providerID: 'riccon-mock', id: 'echo' }
    })
    expect(withDefault).toContain('data-testid="home-model-chip"')
    expect(withDefault).toContain('Echo（Riccon Mock）')

    // 未设默认但有启用模型 → 引擎默认
    expect(render()).toContain(zhCN.home.modelDefaultFallback)
  })
})

describe('HomeView — composer states (FR-039(e)(f)、T013)', () => {
  it('disables the composer and shows a notice while the engine is not ready', () => {
    const html = render({ engineReady: false })
    expect(html).toMatch(/aria-label="消息输入"[^>]*disabled=""/)
    expect(html).toContain(zhCN.home.engineNotReady)
    // 模型中无可用项不额外给出「设置 → 模型」引导（引擎未就绪优先）
    expect(html).not.toContain(zhCN.home.openModelSettings)
  })

  it('disables send and shows the model guidance when no model is enabled', () => {
    const html = render({ models: [model({ enabled: false })] })
    expect(html).toContain(zhCN.home.noModel)
    expect(html).toContain(zhCN.models.guidance)
    expect(html).toContain(zhCN.home.openModelSettings)
    // 发送按钮禁用（AntD Button disabled → disabled 属性）
    expect(html).toMatch(/aria-label="发送消息"[^>]*disabled=""/)
  })

  it('disables attachments without a real workspace and enables them with one', () => {
    const blocked = render({ attachmentsEnabled: false })
    expect(blocked).toContain(`title="${zhCN.home.attachmentsAfterFirst}"`)
    expect(blocked).toMatch(/aria-label="添加附件"[^>]*disabled=""/)

    const enabled = render({ attachmentsEnabled: true })
    expect(enabled).not.toContain(`title="${zhCN.home.attachmentsAfterFirst}"`)
  })

  it('keeps suggestions fillable while sending is blocked', () => {
    const html = render({ models: [], engineReady: false })
    expect((html.match(/data-testid="suggestion-card"/g) ?? []).length).toBe(
      HOME_SUGGESTIONS.length
    )
    expect(html).not.toMatch(/data-testid="suggestion-card"[^>]*disabled/)
  })
})

describe('home model helpers', () => {
  it('detects whether any enabled model exists', () => {
    expect(hasEnabledModel([model()])).toBe(true)
    expect(hasEnabledModel([model({ enabled: false })])).toBe(false)
    expect(hasEnabledModel([])).toBe(false)
  })

  it('describes the default model / engine default / missing catalog', () => {
    expect(
      describeHomeModel([model()], { providerID: 'riccon-mock', id: 'echo' })
    ).toBe('Echo（Riccon Mock）')
    expect(describeHomeModel([model()], null)).toBe(zhCN.home.modelDefaultFallback)
    // 默认模型不在目录 → 引擎默认
    expect(
      describeHomeModel([model()], { providerID: 'other', id: 'missing' })
    ).toBe(zhCN.home.modelDefaultFallback)
    expect(describeHomeModel([], null)).toBe(zhCN.home.noModel)
  })
})
