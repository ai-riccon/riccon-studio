import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ModelView, RError } from '@riccon/shared'
import ModelList, {
  defaultModelAvailability,
  formatContextWindow,
  formatModalities,
  formatModelCost,
  formatUsdPerMillion,
  groupModelsByProvider,
  isDefaultModel,
  modelDisabledReason
} from '../ModelList'

/**
 * 003 T020 模型列表：
 * 分组/能力/上下文/价格（USD per 1M，不换算）/状态标签；未认证或禁用置灰 + 原因；
 * 设为默认按钮状态（默认项禁用、置灰项禁用）；空/加载/错误态。
 */

function model(overrides: Partial<ModelView> & { id: string; providerID: string }): ModelView {
  return {
    modelID: overrides.id.split('/').pop() ?? overrides.id,
    providerName: overrides.providerID,
    name: overrides.id,
    tools: true,
    inputModalities: ['text'],
    outputModalities: ['text'],
    contextLimit: 128_000,
    outputLimit: 4096,
    cost: [{ input: 0.5, output: 1.5, cacheRead: 0.1, cacheWrite: 0.2 }],
    status: 'active',
    enabled: true,
    ...overrides
  }
}

const MODELS: ModelView[] = [
  model({ id: 'riccon-mock/echo', providerID: 'riccon-mock', name: 'Echo' }),
  model({
    id: 'openai/gpt-4o-mini',
    providerID: 'openai',
    providerName: 'OpenAI',
    name: 'GPT-4o mini',
    enabled: false,
    status: 'beta',
    contextLimit: 1_000_000
  }),
  model({
    id: 'riccon-mock/reasoner',
    providerID: 'riccon-mock',
    name: 'Reasoner',
    tools: false,
    cost: [{ input: 1, output: 2 }]
  })
]

describe('model list helpers', () => {
  it('groups models by provider preserving order', () => {
    const groups = groupModelsByProvider(MODELS)
    expect(groups.map((group) => group.providerID)).toEqual(['riccon-mock', 'openai'])
    expect(groups[0]?.models.map((item) => item.id)).toEqual([
      'riccon-mock/echo',
      'riccon-mock/reasoner'
    ])
  })

  it('formats context windows and USD/1M costs without converting units', () => {
    expect(formatContextWindow(1_000_000)).toBe('1M')
    expect(formatContextWindow(128_000)).toBe('128K')
    expect(formatContextWindow(512)).toBe('512')
    expect(formatUsdPerMillion(0.5)).toBe('0.5')
    expect(formatUsdPerMillion(1.23456)).toBe('1.2346')
    expect(formatModelCost([{ input: 0.5, output: 1.5, cacheRead: 0.1, cacheWrite: 0.2 }])).toBe(
      '输入 $0.5 / 输出 $1.5 / 缓存读 $0.1 / 缓存写 $0.2'
    )
    expect(formatModelCost([{ input: 1, output: 2 }])).toBe('输入 $1 / 输出 $2')
    expect(formatModelCost([])).toBe('价格未提供')
  })

  it('formats input/output modalities with zh labels (T039)', () => {
    expect(formatModalities(['text', 'image'])).toBe('文本/图像')
    expect(formatModalities(['audio'])).toBe('音频')
    expect(formatModalities([])).toBeNull()
    expect(formatModalities(['custom'])).toBe('custom')
  })

  it('marks unavailable default model with reason (T041)', () => {
    const disabled = model({ id: 'openai/disabled-model', providerID: 'openai', enabled: false })
    expect(defaultModelAvailability(MODELS, null)).toEqual({
      available: true,
      reason: null,
      message: null
    })
    expect(defaultModelAvailability(MODELS, { providerID: 'ghost', id: 'missing' })).toMatchObject(
      { available: false, reason: 'deleted' }
    )
    expect(
      defaultModelAvailability([disabled], { providerID: 'openai', id: 'openai/disabled-model' })
    ).toMatchObject({ available: false, reason: 'disabled' })
  })

  it('derives disabled reasons and default matching', () => {
    expect(modelDisabledReason(MODELS[0]!)).toBeNull()
    expect(modelDisabledReason(MODELS[1]!)).toContain('未认证或已禁用')
    expect(isDefaultModel(MODELS[0]!, { providerID: 'riccon-mock', id: 'riccon-mock/echo' })).toBe(
      true
    )
    expect(isDefaultModel(MODELS[1]!, { providerID: 'riccon-mock', id: 'riccon-mock/echo' })).toBe(
      false
    )
    expect(isDefaultModel(MODELS[0]!, null)).toBe(false)
  })
})

describe('ModelList rendering', () => {
  it('renders provider groups with capabilities, context, cost and status', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: MODELS,
        status: 'ready',
        error: null,
        defaultModel: { providerID: 'riccon-mock', id: 'riccon-mock/echo' },
        onSetDefault: vi.fn()
      })
    )
    expect(html).toContain('data-testid="model-list"')
    expect(html).toContain('data-testid="model-group"')
    // 005 T060（L3）：列表标题「可用模型」（区块标题「模型」由 ModelsSection 提供）
    expect(html).toMatch(/<h5[^>]*>可用模型<\/h5>/)
    expect(html).toContain('Echo')
    expect(html).toContain('GPT-4o mini')
    expect(html).toContain('Reasoner')
    expect(html).toContain('上下文 128K')
    expect(html).toContain('上下文 1M')
    expect(html).toContain('输入 $0.5 / 输出 $1.5')
    expect(html).toContain('USD / 1M tokens')
    expect(html).toContain('Beta')
    expect(html).toContain('data-testid="model-default"')
    // 默认项按钮为「默认」且禁用；非默认可用项提供设为默认
    expect(html).toMatch(/aria-label="Echo 已是默认模型"[^>]*disabled/)
    expect(html).toContain('aria-label="将 Reasoner 设为默认模型"')
  })

  it('grays out unavailable models with reason and disabled action', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: MODELS,
        status: 'ready',
        error: null,
        defaultModel: null,
        onSetDefault: vi.fn()
      })
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain('data-testid="model-disabled-reason"')
    expect(html).toContain('未认证或已禁用')
    expect(html).toMatch(/aria-label="将 GPT-4o mini 设为默认模型"[^>]*disabled/)
    expect(html).toContain('aria-disabled="true"')
  })

  it('renders input/output modalities when present (T039)', () => {
    const withModalities = model({
      id: 'multi/m1',
      providerID: 'multi',
      inputModalities: ['text', 'image'],
      outputModalities: ['text']
    })
    const html = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [withModalities],
        status: 'ready',
        error: null,
        defaultModel: null,
        onSetDefault: vi.fn()
      })
    )
    expect(html).toContain('data-testid="model-modalities"')
    expect(html).toContain('输入 文本/图像')
    expect(html).toContain('输出 文本')

    const noModalities = model({
      id: 'empty/m2',
      providerID: 'empty',
      inputModalities: [],
      outputModalities: []
    })
    const emptyHtml = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [noModalities],
        status: 'ready',
        error: null,
        defaultModel: null,
        onSetDefault: vi.fn()
      })
    )
    expect(emptyHtml).not.toContain('data-testid="model-modalities"')
  })

  it('shows default-model-unavailable banner without rewriting selection (T041)', () => {
    const deleted = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: MODELS,
        status: 'ready',
        error: null,
        defaultModel: { providerID: 'ghost', id: 'missing' },
        onSetDefault: vi.fn()
      })
    )
    expect(deleted).toContain('data-testid="default-model-unavailable"')
    expect(deleted).toContain('data-reason="deleted"')
    expect(deleted).toContain('已从列表删除')

    const disabledModel = model({ id: 'openai/disabled-model', providerID: 'openai', enabled: false })
    const disabled = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [disabledModel],
        status: 'ready',
        error: null,
        defaultModel: { providerID: 'openai', id: 'openai/disabled-model' },
        onSetDefault: vi.fn()
      })
    )
    expect(disabled).toContain('data-reason="disabled"')
    expect(disabled).toContain('未认证或已禁用')

    const ok = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: MODELS,
        status: 'ready',
        error: null,
        defaultModel: { providerID: 'riccon-mock', id: 'riccon-mock/echo' },
        onSetDefault: vi.fn()
      })
    )
    expect(ok).not.toContain('data-testid="default-model-unavailable"')
  })

  it('truncates long model names/prices with title tooltip (T046/T050)', () => {
    const longName = 'A'.repeat(80)
    const longPriced = model({
      id: 'long/m1',
      providerID: 'long',
      name: longName
    })
    const html = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [longPriced],
        status: 'ready',
        error: null,
        defaultModel: null,
        onSetDefault: vi.fn()
      })
    )
    expect(html).toContain(`title="${longName}"`)
    expect(html).toContain('ric-truncate')
    // T050：inline span 上 max-width 不生效（ellipsis 失效）→ 名称必须为可收缩的
    // inline-block 盒且带 maxWidth，title 保留全文（价格行同为 ric-truncate + inline-block）。
    expect(html).toMatch(
      /<span(?=[^>]*class="[^"]*ric-truncate)(?=[^>]*title="A{80}")(?=[^>]*style="[^"]*display:inline-block[^"]*max-width:280px)[^>]*>/
    )
  })

  it('renders loading/empty/error states', () => {
    const loading = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [],
        status: 'loading',
        error: null,
        defaultModel: null,
        onSetDefault: vi.fn()
      })
    )
    expect(loading).toContain('正在加载模型列表')
    expect(loading).toContain('data-tone="loading"')

    const empty = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [],
        status: 'ready',
        error: null,
        defaultModel: null,
        onSetDefault: vi.fn()
      })
    )
    expect(empty).toContain('暂无模型')

    const failure: RError = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    const error = renderToStaticMarkup(
      React.createElement(ModelList, {
        models: [],
        status: 'error',
        error: failure,
        defaultModel: null,
        onSetDefault: vi.fn(),
        onRetry: vi.fn()
      })
    )
    expect(error).toContain('加载模型列表失败')
    expect(error).toContain('引擎不可用')
    expect(error).toMatch(/重\s*试/)
  })
})
