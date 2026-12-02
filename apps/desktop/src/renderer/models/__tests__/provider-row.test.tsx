import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProviderView, RError } from '@riccon/shared'
import ProviderRow, {
  ProviderList,
  providerStatusMeta
} from '../ProviderRow'

/**
 * 003 T015 ProviderRow/ProviderList：
 * 四态徽标（图标+文案）、认证方式、凭证脱敏列表、禁用只读、操作入口、
 * 列表 loading/empty/error（保留旧数据）状态。
 */

function provider(overrides: Partial<ProviderView> = {}): ProviderView {
  return {
    id: 'p1',
    name: 'Provider One',
    activation: 'auto',
    status: 'needs-auth',
    integrationID: 'int_1',
    methods: [
      { type: 'key', label: 'API Key' },
      { type: 'external', methodID: 'm_ext', label: 'External' },
      { type: 'oauth', methodID: 'm_oauth', label: 'OAuth' }
    ],
    credentials: [],
    ...overrides
  }
}

function renderRow(overrides: Partial<React.ComponentProps<typeof ProviderRow>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(ProviderRow, { provider: provider(), ...overrides })
  )
}

describe('providerStatusMeta', () => {
  it('maps the four provider states to icon+label (not color-only)', () => {
    expect(providerStatusMeta('no-auth').label).toBe('免认证')
    expect(providerStatusMeta('connected').label).toBe('已连接')
    expect(providerStatusMeta('needs-auth').label).toBe('需认证')
    expect(providerStatusMeta('disabled').label).toBe('已禁用')
    for (const status of ['no-auth', 'connected', 'needs-auth', 'disabled'] as const) {
      const meta = providerStatusMeta(status)
      expect(meta.icon).not.toBeUndefined()
    }
  })
})

describe('ProviderRow', () => {
  it('renders status badge, methods and sanitized credentials', () => {
    const html = renderRow({
      provider: provider({
        status: 'connected',
        credentials: [
          { id: 'cred_1', integrationID: 'int_1', label: '工作账号', type: 'key', active: true },
          { id: 'cred_2', integrationID: 'int_1', label: '备用', type: 'oauth', active: false }
        ]
      })
    })
    expect(html).toContain('data-testid="provider-row"')
    expect(html).toContain('data-status="connected"')
    expect(html).toContain('aria-label="Provider One（已连接）"')
    expect(html).toContain('已连接')
    // 005 T032：连接方式/凭证各一行；认证方式标签仅出现一次
    expect(html).toContain('data-testid="provider-methods"')
    expect(html).toContain('连接方式')
    expect(html).toContain('data-testid="provider-credentials"')
    expect((html.match(/data-testid="provider-method"/g) ?? []).length).toBe(3)
    expect(html).toContain('API Key')
    expect(html).toContain('External')
    expect(html).toContain('OAuth')
    expect(html).toContain('工作账号')
    expect(html).toContain('备用')
    expect(html).toContain('已激活')
    // 头部操作区（添加 Key/外部凭证/OAuth 授权）
    expect(html).toContain('data-testid="provider-actions"')
    // 激活按钮仅对未激活凭证可用
    expect(html).toMatch(/aria-label="激活凭证 工作账号"[^>]*disabled/)
    expect(html).toContain('aria-label="激活凭证 备用"')
    expect(html).toContain('aria-label="删除凭证 工作账号"')
    // 凭证视图不含 value/secret 字段
    expect(html).not.toContain('"value"')
    expect(html).not.toContain('sk-test')
  })

  it('shows add actions based on available methods', () => {
    const html = renderRow()
    expect(html).toContain('aria-label="为 Provider One 添加 Key"')
    expect(html).toContain('aria-label="为 Provider One 添加外部凭证"')
    expect(html).toContain('aria-label="为 Provider One 进行 OAuth"')
    // 005 T032：OAuth 操作使用统一文案，认证方式（method label）只在连接方式行出现一次
    expect(html).toContain('OAuth 授权')
  })

  it('is read-only when disabled', () => {
    const html = renderRow({
      provider: provider({ status: 'disabled', credentials: [] }),
      onAddKey: vi.fn()
    })
    expect(html).toContain('data-status="disabled"')
    expect(html).toContain('aria-disabled="true"')
    expect(html).toContain('已禁用（只读）')
    expect(html).not.toContain('添加 Key')
  })

  it('renders no-auth hint without credential actions', () => {
    const html = renderRow({
      provider: provider({
        status: 'no-auth',
        integrationID: undefined,
        methods: [],
        credentials: []
      })
    })
    expect(html).toContain('免认证')
    expect(html).toContain('无需认证，可直接使用其模型')
    expect(html).not.toContain('添加 Key')
    expect(html).toContain('暂无凭证')
  })
})

describe('ProviderList states', () => {
  const retry = vi.fn()

  it('shows loading/empty/error states', () => {
    const loading = renderToStaticMarkup(
      React.createElement(ProviderList, {
        providers: [],
        status: 'loading',
        error: null,
        onRetry: retry
      })
    )
    expect(loading).toContain('data-tone="loading"')
    expect(loading).toContain('正在加载 Provider')

    const empty = renderToStaticMarkup(
      React.createElement(ProviderList, { providers: [], status: 'ready', error: null })
    )
    expect(empty).toContain('暂无 Provider')

    const failure: RError = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    const error = renderToStaticMarkup(
      React.createElement(ProviderList, {
        providers: [],
        status: 'error',
        error: failure,
        onRetry: retry
      })
    )
    expect(error).toContain('data-tone="error"')
    expect(error).toContain('加载 Provider 失败')
    expect(error).toContain('引擎不可用')
    expect(error).toMatch(/重\s*试/)
  })

  it('keeps previous rows and shows a refresh error banner when data is stale', () => {
    const failure: RError = { code: 'INTERNAL', message: '刷新失败' }
    const html = renderToStaticMarkup(
      React.createElement(ProviderList, {
        providers: [provider({ id: 'p1', name: 'One' }), provider({ id: 'p2', name: 'Two' })],
        status: 'error',
        error: failure,
        onRetry: retry
      })
    )
    expect(html).toContain('data-testid="provider-list"')
    expect(html).toContain('目录刷新失败')
    expect(html).toContain('aria-label="One（需认证）"')
    expect(html).toContain('aria-label="Two（需认证）"')
  })
})
