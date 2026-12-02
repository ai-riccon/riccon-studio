import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ModelView } from '@riccon/shared'
import {
  NoSessionModelPicker,
  buildNoSessionModelOptions,
  modelSelectValue,
  parseModelSelectValue
} from '../Composer'

/**
 * 003 T022 无会话模型选择（data-model.md §默认模型解析）：
 * 显示默认模型、可临时改选（仅本次 create，不写回）；不改变 002 Composer 行为。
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
    cost: [],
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
    enabled: false
  })
]

describe('no-session model picker helpers', () => {
  it('round-trips model select values', () => {
    const value = modelSelectValue({ providerID: 'riccon-mock', id: 'echo' })
    expect(value).toBe('riccon-mock::echo')
    expect(parseModelSelectValue(value)).toEqual({ providerID: 'riccon-mock', id: 'echo' })
    expect(parseModelSelectValue('invalid')).toBeNull()
    expect(parseModelSelectValue('::id')).toBeNull()
  })

  it('builds flat searchable options with provider suffix and disabled state', () => {
    const options = buildNoSessionModelOptions(MODELS)
    expect(options).toHaveLength(2)
    expect(options[0]).toEqual({
      value: 'riccon-mock::riccon-mock/echo',
      label: 'Echo（riccon-mock）',
      disabled: false
    })
    expect(options[1]?.disabled).toBe(true)
    expect(options[1]?.label).toContain('OpenAI')
    expect(options[1]?.label).toContain('不可用')
  })

  it('renders the picker with the effective selection and no-write-back hint', () => {
    const html = renderToStaticMarkup(
      React.createElement(NoSessionModelPicker, {
        models: MODELS,
        value: { providerID: 'riccon-mock', id: 'riccon-mock/echo' },
        onChange: vi.fn()
      })
    )
    expect(html).toContain('data-testid="no-session-model-picker"')
    expect(html).toContain('aria-label="本次新建模型"')
    expect(html).toContain('临时选择仅用于本次新建，不写回默认设置')
    expect(html).toContain('模型（仅本次新建）')
    // 当前选中默认模型回显
    expect(html).toContain('title="Echo（riccon-mock）"')
  })

  it('shows the follow-default placeholder and disabled/loading states', () => {
    const placeholder = renderToStaticMarkup(
      React.createElement(NoSessionModelPicker, {
        models: MODELS,
        value: null,
        onChange: vi.fn()
      })
    )
    expect(placeholder).toContain('跟随默认模型')

    const disabled = renderToStaticMarkup(
      React.createElement(NoSessionModelPicker, {
        models: [],
        value: null,
        onChange: vi.fn(),
        disabled: true,
        loading: true
      })
    )
    expect(disabled).toContain('ant-select-disabled')
  })
})
