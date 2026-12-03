import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProviderView, RError } from '@riccon/shared'
import ModelsSection from '../../models/ModelsSection'
import type { ModelsApi, ModelsSettingsApi } from '../../models/ModelsSection'
import type { ModelsStore, ModelsStoreState } from '../../models/modelsStore'
import { zhCN } from '../../i18n/zh-CN'
import { planSettingsFocusOnClose, planSettingsFocusOnOpen } from '../focus'

/**
 * 005 T031 设置模态壳（FR-038；data-model §4.3）：
 * - AntD Modal 居中 1024×640（max-width/max-height calc(…-96px)）；左导航 216px 六项
 *   （引擎/更新/模型/隐私/权限规则/关于）；右侧单列内容内部滚动；Esc/焦点由 Modal 处理
 * - SettingsTab/app:navigateSettings 契约不变；权限规则加载/撤销逻辑迁移
 * - Modal 依赖 window，node 环境以源级契约 + ModelsSection 渲染断言；交互由 E2E 覆盖
 */

const SETTINGS_SOURCE = new URL('../SettingsModal.tsx', import.meta.url)
const APP_SOURCE = new URL('../../App.tsx', import.meta.url)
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
    load: async () => undefined,
    ensureLoaded: async () => undefined,
    invalidate: () => undefined,
    dispose: () => undefined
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
  get: async () => {
    throw new Error('not used')
  },
  update: async () => {
    throw new Error('not used')
  }
}

const api: ModelsApi = {
  listProviders: async () => [],
  listModels: async () => [],
  listAgents: async () => [],
  createCredential: async () => {
    throw new Error('not used')
  },
  activateCredential: async () => ({ ok: true as const }),
  removeCredential: async () => ({ ok: true as const }),
  oauthConnect: async () => {
    throw new Error('not used')
  },
  oauthStatus: async () => ({ status: 'pending' as const }),
  oauthComplete: async () => ({ status: 'complete' as const }),
  oauthCancel: async () => ({ ok: true as const })
}

describe('SettingsModal 壳契约 (T031)', () => {
  it('uses AntD Modal centered 1024 with six-item nav (order and labels)', async () => {
    const source = await readFile(SETTINGS_SOURCE, 'utf8')
    expect(source).toContain('<Modal')
    expect(source).toContain('centered')
    expect(source).toContain('width={1024}')
    expect(source).toContain('footer={null}')
    expect(source).toContain('data-testid="settings-modal"')
    expect(source).toContain('data-testid="settings-nav"')
    // 005 T036：仅一个 dialog role（AntD 外层）；内层为普通容器，标题视觉隐藏提供可访问名
    expect(source).toContain('ric-visually-hidden')
    expect(source).not.toContain('role="dialog"')
    expect(source).toContain('ric-settings__content')

    // 六项顺序：engine/update/models/privacy/permissions/about（标签经 zhCN）
    const keys = ['engine', 'update', 'models', 'privacy', 'permissions', 'about']
    const positions = keys.map((key) => source.indexOf(`key: '${key}'`))
    for (const [index, position] of positions.entries()) {
      expect(position, keys[index]).toBeGreaterThan(-1)
    }
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(Object.values(zhCN.settings.tabs)).toEqual([
      '引擎',
      '更新',
      '模型',
      '隐私',
      '权限规则',
      '关于'
    ])
  })

  it('keeps SettingsTab/app:navigateSettings contract and migrates permissions logic', async () => {
    const source = await readFile(SETTINGS_SOURCE, 'utf8')
    expect(source).toContain("type PanelTab = SettingsTab | 'permissions'")
    expect(source).toContain('listSavedPermissions')
    expect(source).toContain('removeSavedPermission')
    expect(source).toContain('SavedPermissionsPanel')
    expect(source).toContain('<ModelsSection />')

    const app = await readFile(APP_SOURCE, 'utf8')
    expect(app).toContain("import SettingsModal from './settings/SettingsModal'")
    expect(app).toContain('<SettingsModal')
    expect(app).not.toContain('SettingsDrawer')
    // 菜单事件仍打开同一模态并定位页签
    expect(app).toContain('onNavigateSettings')
    expect(app).toContain('setSettingsOpen(true)')
  })

  it('keeps ModelsSection wired to the models:invalidate bridge event', async () => {
    const source = await readFile(MODELS_SECTION_SOURCE, 'utf8')
    expect(source).toContain('subscribeInvalidate')
    expect(source).toContain('onModelsInvalidate')
    expect(source).toContain('getModelsBridge')
    expect(source).toContain('createModelsStore')
  })
})

describe('SettingsModal 焦点编排 (T044)', () => {
  it('plans focus into the dialog: first nav item when focus is outside', () => {
    const navItem = { focus: vi.fn() }
    const container = {
      contains: () => false,
      querySelector: (selector: string) =>
        selector === '[data-settings-nav-item]' ? navItem : null
    }
    expect(planSettingsFocusOnOpen(container, {})).toBe(navItem)
  })

  it('does not steal focus when rc-dialog already focused inside the dialog', () => {
    const container = { contains: () => true, querySelector: () => null }
    expect(planSettingsFocusOnOpen(container, {})).toBeNull()
  })

  it('falls back to the dialog container when no nav item exists', () => {
    const container = { contains: () => false, querySelector: () => null }
    expect(planSettingsFocusOnOpen(container, {})).toBe(container)
    expect(planSettingsFocusOnOpen(null, {})).toBeNull()
  })

  it('restores focus on close only while the previous element is connected', () => {
    const trigger = { focus: vi.fn(), isConnected: true }
    expect(planSettingsFocusOnClose(trigger)).toBe(trigger)
    expect(planSettingsFocusOnClose(null)).toBeNull()
    expect(planSettingsFocusOnClose({ focus: vi.fn(), isConnected: false })).toBeNull()
  })

  it('wires dialog focus management into SettingsModal (source contract)', async () => {
    const source = await readFile(SETTINGS_SOURCE, 'utf8')
    expect(source).toContain('planSettingsFocusOnOpen')
    expect(source).toContain('planSettingsFocusOnClose')
    expect(source).toContain('ref={dialogRef}')
    expect(source).toContain('tabIndex={-1}')
    expect(source).toContain('data-settings-nav-item')
    // 仍保留单一 dialog role（外层 AntD；内层为普通容器）
    expect(source).not.toContain('role="dialog"')
  })
})

describe('ModelsSection 区块（回归）', () => {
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
        store: fakeStore({ ...readyState([]), status: 'error', error: failure }),
        api,
        settings: settingsApi
      })
    )
    expect(error).toContain('加载 Provider 失败')
    expect(error).toContain('引擎不可用')
  })
})
