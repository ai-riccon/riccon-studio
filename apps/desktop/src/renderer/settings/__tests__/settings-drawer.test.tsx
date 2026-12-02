import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProviderView, RError } from '@riccon/shared'
import ModelsSection from '../../models/ModelsSection'
import type { ModelsApi, ModelsSettingsApi } from '../../models/ModelsSection'
import type { ModelsStore, ModelsStoreState } from '../../models/modelsStore'

/**
 * 003 T018 设置「模型」页签：
 * - SettingsDrawer 页签顺序（引擎/更新/模型/隐私/权限规则/关于）与 ModelsSection 接入
 * - ModelsSection 接线 modelsStore（subscribeInvalidate → window.riccon.onModelsInvalidate；B3 R2）
 * - 区块渲染（Provider 列表 + 刷新）与空/错误态
 */

const SETTINGS_SOURCE = new URL('../SettingsDrawer.tsx', import.meta.url)
const MODELS_SECTION_SOURCE = new URL('../../models/ModelsSection.tsx', import.meta.url)

function provider(): ProviderView {
  return {
    id: 'p1',
    name: 'Provider One',
    activation: 'auto',
    status: 'needs-auth',
    integrationID: 'int_1',
    methods: [{ type: 'key', label: 'API Key' }],
    credentials: []
  }
}

function fakeStore(state: ModelsStoreState): ModelsStore {
  return {
    getState: () => state,
    subscribe: () => () => undefined,
    load: vi.fn(async () => undefined),
    ensureLoaded: vi.fn(async () => undefined),
    invalidate: vi.fn(),
    dispose: vi.fn()
  }
}

function readyState(providers: ProviderView[]): ModelsStoreState {
  return {
    status: 'ready',
    providers,
    models: [],
    agents: [],
    error: null,
    lastLoadedAt: 1,
    stale: false
  }
}

const settingsApi: ModelsSettingsApi = {
  get: vi.fn(async () => {
    throw new Error('not used')
  }),
  update: vi.fn(async () => {
    throw new Error('not used')
  })
}

const api: ModelsApi = {
  listProviders: vi.fn(async () => []),
  listModels: vi.fn(async () => []),
  listAgents: vi.fn(async () => []),
  createCredential: vi.fn(async () => {
    throw new Error('not used')
  }),
  activateCredential: vi.fn(async () => ({ ok: true as const })),
  removeCredential: vi.fn(async () => ({ ok: true as const })),
  oauthConnect: vi.fn(async () => {
    throw new Error('not used')
  }),
  oauthStatus: vi.fn(async () => ({ status: 'pending' as const })),
  oauthComplete: vi.fn(async () => ({ status: 'complete' as const })),
  oauthCancel: vi.fn(async () => ({ ok: true as const }))
}

describe('SettingsDrawer 模型页签', () => {
  it('orders tabs 引擎/更新/模型/隐私/权限规则/关于 and mounts ModelsSection', async () => {
    const source = await readFile(SETTINGS_SOURCE, 'utf8')
    const labels = [
      "label: '引擎'",
      "label: '更新'",
      "label: '模型'",
      "label: '隐私'",
      "label: '权限规则'",
      "label: '关于'"
    ]
    const positions = labels.map((label) => source.indexOf(label))
    for (const [index, position] of positions.entries()) {
      expect(position, labels[index]).toBeGreaterThan(-1)
    }
    const sorted = [...positions].sort((a, b) => a - b)
    expect(positions).toEqual(sorted)
    expect(source).toContain("from '../models/ModelsSection'")
    expect(source).toContain('<ModelsSection />')
  })

  it('wires modelsStore to the models:invalidate bridge event (B3 R2)', async () => {
    const source = await readFile(MODELS_SECTION_SOURCE, 'utf8')
    expect(source).toContain('subscribeInvalidate')
    expect(source).toContain('onModelsInvalidate')
    expect(source).toContain('getModelsBridge')
    expect(source).toContain('createModelsStore')
  })
})

describe('ModelsSection 区块', () => {
  it('renders provider list with refresh action', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelsSection, {
        store: fakeStore(readyState([provider()])),
        api,
        settings: settingsApi
      })
    )
    expect(html).toContain('data-testid="models-section"')
    expect(html).toContain('Provider 与凭证')
    expect(html).toMatch(/刷\s*新/)
    expect(html).toContain('data-testid="provider-row"')
    expect(html).toContain('aria-label="Provider One（需认证）"')
    expect(html).toContain('aria-label="为 Provider One 添加 Key"')
  })

  it('renders empty and error states from the store', () => {
    const empty = renderToStaticMarkup(
      React.createElement(ModelsSection, {
        store: fakeStore(readyState([])),
        api,
        settings: settingsApi
      })
    )
    expect(empty).toContain('暂无 Provider')

    const failure: RError = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    const error = renderToStaticMarkup(
      React.createElement(ModelsSection, {
        store: fakeStore({
          ...readyState([]),
          status: 'error',
          error: failure
        }),
        api,
        settings: settingsApi
      })
    )
    expect(error).toContain('加载 Provider 失败')
    expect(error).toContain('引擎不可用')
  })
})
