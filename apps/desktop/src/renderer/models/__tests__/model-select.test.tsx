import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AgentView, ModelView } from '@riccon/shared'
import ModelSelect, {
  groupedModelOptions,
  modelDisplayName,
  modelOptionValue,
  parseModelOptionValue
} from '../ModelSelect'
import AgentSelect, { agentDisplayName, selectableAgents } from '../AgentSelect'

/**
 * 003 T024 会话内选择器：
 * 模型按 provider 分组、未认证/禁用置灰；Agent 排除 subagent/hidden；
 * 生成中 disabled + 文案提示（不只靠颜色）。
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
  model({ id: 'echo', providerID: 'riccon-mock', providerName: 'Riccon Mock', name: 'Echo' }),
  model({
    id: 'echo-b',
    providerID: 'riccon-mock-b',
    providerName: 'Riccon Mock B',
    name: 'Echo B'
  }),
  model({
    id: 'gpt-4o-mini',
    providerID: 'openai',
    providerName: 'OpenAI',
    name: 'GPT-4o mini',
    enabled: false
  })
]

const AGENTS: AgentView[] = [
  { id: 'build', name: 'Build', mode: 'primary', hidden: false },
  { id: 'plan', name: 'Plan', mode: 'all', hidden: false },
  { id: 'explore', name: 'Explore', mode: 'subagent', hidden: false },
  { id: 'hidden', name: 'Hidden', mode: 'primary', hidden: true }
]

describe('model select helpers', () => {
  it('groups options by provider and disables unavailable models', () => {
    const groups = groupedModelOptions(MODELS)
    expect(groups.map((group) => group.label)).toEqual([
      'Riccon Mock',
      'Riccon Mock B',
      'OpenAI'
    ])
    expect(groups[2]?.options[0]).toMatchObject({ disabled: true })
    expect(groups[2]?.options[0]?.label).toContain('不可用')
  })

  it('round-trips model values and resolves display names', () => {
    const value = modelOptionValue({ providerID: 'riccon-mock', id: 'echo' })
    expect(value).toBe('riccon-mock::echo')
    expect(parseModelOptionValue(value)).toEqual({ providerID: 'riccon-mock', id: 'echo' })
    expect(parseModelOptionValue('bad')).toBeNull()
    expect(modelDisplayName(MODELS, { providerID: 'riccon-mock-b', id: 'echo-b' })).toBe('Echo B')
    expect(modelDisplayName(MODELS, { providerID: 'ghost', id: 'x' })).toBe('x')
    expect(modelDisplayName(MODELS, undefined)).toBeUndefined()
  })
})

describe('ModelSelect rendering', () => {
  it('renders current model and enables switching when idle', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelSelect, {
        models: MODELS,
        value: { providerID: 'riccon-mock', id: 'echo' },
        onChange: vi.fn()
      })
    )
    expect(html).toContain('data-testid="model-select"')
    expect(html).toContain('aria-label="切换模型"')
    expect(html).toContain('title="Echo"')
    expect(html).not.toContain('ant-select-disabled')
    expect(html).not.toContain('data-testid="model-select-busy"')
  })

  it('falls back to the raw model id while the catalog lacks the current model', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelSelect, {
        models: [],
        value: { providerID: 'riccon-mock', id: 'echo' },
        onChange: vi.fn()
      })
    )
    // 006 T002（LOCAL-DEBT-002）：加载/未命中态显示 id，无 provider 前缀、无占位
    expect(html).toMatch(/>echo</)
    expect(html).not.toContain('riccon-mock::')
    expect(html).not.toContain('ant-select-selection-placeholder')
  })

  it('shows the display name once the catalog resolves the current model', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelSelect, {
        models: MODELS,
        value: { providerID: 'riccon-mock', id: 'echo' },
        onChange: vi.fn()
      })
    )
    expect(html).toMatch(/>Echo</)
    expect(html).not.toContain('riccon-mock::')
  })

  it('disables switching during generation with a textual hint', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelSelect, {
        models: MODELS,
        value: { providerID: 'riccon-mock', id: 'echo' },
        busy: true,
        onChange: vi.fn()
      })
    )
    expect(html).toContain('ant-select-disabled')
    expect(html).toContain('data-testid="model-select-busy"')
    expect(html).toContain('生成中，暂不可切换')
    expect(html).toContain('title="生成中不可切换模型"')
  })
})

describe('AgentSelect', () => {
  it('excludes subagent/hidden agents and resolves display names', () => {
    expect(selectableAgents(AGENTS).map((agent) => agent.id)).toEqual(['build', 'plan'])
    expect(agentDisplayName(AGENTS, 'plan')).toBe('Plan')
    expect(agentDisplayName(AGENTS, 'explore')).toBe('Explore')
    expect(agentDisplayName(AGENTS, undefined)).toBeUndefined()
  })

  it('renders selection and generation-disabled hint', () => {
    const idle = renderToStaticMarkup(
      React.createElement(AgentSelect, { agents: AGENTS, value: 'build', onChange: vi.fn() })
    )
    expect(idle).toContain('data-testid="agent-select"')
    expect(idle).toContain('aria-label="切换 Agent"')
    expect(idle).toContain('title="Build"')
    expect(idle).not.toContain('ant-select-disabled')

    const busy = renderToStaticMarkup(
      React.createElement(AgentSelect, {
        agents: AGENTS,
        value: 'build',
        busy: true,
        onChange: vi.fn()
      })
    )
    expect(busy).toContain('ant-select-disabled')
    expect(busy).toContain('data-testid="agent-select-busy"')
    expect(busy).toContain('生成中，暂不可切换')
  })
})
