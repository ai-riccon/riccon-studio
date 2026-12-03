import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ModelView } from '@riccon/shared'
import { zhCN } from '../../i18n/zh-CN'
import HomeView, { hasEnabledModel, type HomeViewProps } from '../HomeView'
import { HOME_SUGGESTIONS } from '../suggestions'

/**
 * 005 T011/T013 主页（FR-039）：问候/副标题/四建议卡/居中 Composer；
 * 引擎未就绪禁用与提示、无启用模型禁用发送 +「设置 → 模型」引导、
 * 无真实目录附件禁用（tooltip）、模型 chip 固定只读文案「Riccon Agent · 默认」。
 * 交互（点击填标题并聚焦）由 T014 E2E 真实驱动；此处覆盖结构与状态渲染。
 * 005 T056（M1）：建议卡两列 grid（icon 30×30 跨两行 + 文本列）结构/样式断言。
 */

const STYLES_CSS = new URL('../../styles.css', import.meta.url)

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

  it('renders the fixed read-only model chip copy in every model state', () => {
    // 005 T058（L2/FR-039(e)(f)）：chip 只读、文案固定「Riccon Agent · 默认」，
    // 有默认模型/无默认/无可用模型三种状态均不改写。
    const withDefault = render({
      defaultModel: { providerID: 'riccon-mock', id: 'echo' }
    })
    expect(withDefault).toContain('data-testid="home-model-chip"')
    expect(withDefault).toContain(zhCN.home.modelChip)
    expect(zhCN.home.modelChip).toBe('Riccon Agent · 默认')

    expect(render({ defaultModel: null })).toContain(zhCN.home.modelChip)
    expect(render({ models: [model({ enabled: false })] })).toContain(zhCN.home.modelChip)
  })

  it('keeps suggestion cards as icon-left + text-column markup (T056 DOM 顺序)', () => {
    const html = render()
    const cardPattern =
      /<button[^>]*data-testid="suggestion-card"[^>]*>([\s\S]*?)<\/button>/g
    let match: RegExpExecArray | null
    let cards = 0
    while ((match = cardPattern.exec(html)) !== null) {
      cards += 1
      const body = match[1] ?? ''
      const iconIndex = body.indexOf('ric-home__suggestion-icon')
      const titleIndex = body.indexOf('ric-home__suggestion-title')
      const descriptionIndex = body.indexOf('ric-home__suggestion-description')
      // DOM 顺序不变（可访问性/点击行为不变）：icon → title → description
      expect(iconIndex).toBeGreaterThan(-1)
      expect(titleIndex).toBeGreaterThan(iconIndex)
      expect(descriptionIndex).toBeGreaterThan(titleIndex)
    }
    expect(cards).toBe(HOME_SUGGESTIONS.length)
  })
})

describe('HomeView — suggestion grid stylesheet contract (T056)', () => {
  it('declares the two-column grid with icon 30x30 spanning two rows', async () => {
    const css = await readFile(STYLES_CSS, 'utf8')
    const rule = css.slice(
      css.indexOf('.ric-home__suggestion {'),
      css.indexOf('.ric-home__suggestion:hover')
    )
    expect(rule).toContain('display: grid')
    expect(rule).toContain('grid-template-columns: 30px minmax(0, 1fr)')
    expect(rule).toContain('column-gap: 11px')
    expect(rule).toContain('padding: 14px 15px')

    const iconRule = css.slice(
      css.indexOf('.ric-home__suggestion-icon {'),
      css.indexOf('.ric-home__suggestion-title')
    )
    expect(iconRule).toContain('grid-row: 1 / span 2')
    expect(iconRule).toContain('width: 30px')
    expect(iconRule).toContain('height: 30px')

    const titleRule = css.slice(
      css.indexOf('.ric-home__suggestion-title'),
      css.indexOf('.ric-home__suggestion-description')
    )
    expect(titleRule).toContain('grid-column: 2')
    expect(css.slice(css.indexOf('.ric-home__suggestion-description')).slice(0, 200)).toContain(
      'grid-column: 2'
    )
  })
})

describe('HomeView — composer box model (T065)', () => {
  it('boxes the home composer card to the wrap width (no content-box overflow)', async () => {
    const css = await readFile(STYLES_CSS, 'utf8')
    const cardRule =
      css.match(/\.ric-composer-wrap > \.ric-composer \{[^}]*\}/)?.[0] ?? ''
    expect(cardRule).toContain('box-sizing: border-box')
    expect(cardRule).toContain('width: 100%')
    const homeWrap =
      css.match(/\.ric-home__composer \.ric-composer-wrap \{[^}]*\}/)?.[0] ?? ''
    expect(homeWrap).toContain('width: 100%')
    expect(homeWrap).toContain('max-width: none')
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
    // 005 T058：无可用模型时 chip 文案不变（仍为固定只读文案）
    expect(html).toContain(zhCN.home.modelChip)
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
})
