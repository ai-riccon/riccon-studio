import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ChatConnectionState } from '@riccon/shared'
import EmptyState from '../../sessions/EmptyState'
import ConnectionBanner from '../../sessions/ConnectionBanner'

/**
 * T040 设置与状态页换肤：EmptyState 四态（empty/loading/error/disabled）、
 * ConnectionBanner tokens、设置抽屉统一 tokens + 权限规则页签保持。
 */

const STYLES_CSS = new URL('../../styles.css', import.meta.url)
const SETTINGS_SOURCE = new URL('../SettingsModal.tsx', import.meta.url)
const PROVIDER_SOURCE = new URL('../../models/ProviderRow.tsx', import.meta.url)

describe('EmptyState', () => {
  it('renders title/description/action with tone variants', () => {
    const html = renderToStaticMarkup(
      React.createElement(EmptyState, {
        title: '尚无会话',
        description: '新建一个会话开始',
        action: React.createElement('button', null, '新建')
      })
    )
    expect(html).toContain('data-testid="empty-state"')
    expect(html).toContain('尚无会话')
    expect(html).toContain('新建一个会话开始')
    expect(html).toContain('ric-empty-state__action')

    const loading = renderToStaticMarkup(
      React.createElement(EmptyState, { title: '加载中', tone: 'loading' })
    )
    expect(loading).toContain('ant-spin')
    expect(loading).toContain('data-tone="loading"')

    const error = renderToStaticMarkup(
      React.createElement(EmptyState, { title: '出错', tone: 'error' })
    )
    expect(error).toContain('ric-empty-state--error')

    const disabled = renderToStaticMarkup(
      React.createElement(EmptyState, { title: '不可用', tone: 'disabled' })
    )
    expect(disabled).toContain('ric-empty-state--disabled')
  })
})

describe('ConnectionBanner tokens', () => {
  it('uses themed banner classes for states', () => {
    const connection: ChatConnectionState = { status: 'reconnecting', attempt: 1 }
    const html = renderToStaticMarkup(React.createElement(ConnectionBanner, { connection }))
    expect(html).toContain('ric-connection-banner')
    expect(html).toContain('ric-connection-banner--reconnecting')
  })
})

describe('SettingsModal skin (005 T031/T035)', () => {
  it('uses Modal + six-item nav instead of Drawer/Tabs and keeps permissions panel', async () => {
    // 设置模态依赖 window 的子区块（renderer 运行时组件），node 测试以源级契约断言；
    // 渲染观感由 E2E 截图复核。
    const source = await readFile(SETTINGS_SOURCE, 'utf8')
    for (const key of ['engine', 'update', 'models', 'privacy', 'permissions', 'about']) {
      expect(source).toContain(`key: '${key}'`)
    }
    expect(source).toContain('<Modal')
    expect(source).toContain('ric-settings-modal')
    expect(source).toContain('SavedPermissionsPanel')
    expect(source).not.toContain('<Drawer')
    expect(source).not.toContain('<Tabs')
  })

  it('styles the settings modal and provider rows with theme tokens', async () => {
    const css = await readFile(STYLES_CSS, 'utf8')
    expect(css).toContain('.ric-settings-modal')
    expect(css).toContain('.ric-settings__nav')
    expect(css).toContain('.ric-settings__content')
    expect(css).toContain('max-width: calc(100vw - 96px)')
    expect(css).toContain('max-height: calc(100vh - 96px)')
    expect(css).toContain('.ric-provider-row__line')
    expect(css).toContain('var(--ric-radius-modal)')
    expect(css).toContain('.ric-empty-state')
    expect(css).toContain('.ric-connection-banner')
    // 005 T059：导航图标与底部版本 footer（footer 用 secondary 文本满足 AA）
    expect(css).toContain('.ric-settings__nav-icon')
    expect(css).toMatch(/\.ric-settings__nav-item\s*\{[^}]*display:\s*flex/)
    expect(css).toMatch(/\.ric-settings__nav-foot\s*\{[^}]*margin-top:\s*auto/)
    expect(css).toMatch(/\.ric-settings__nav-foot\s*\{[^}]*color:\s*var\(--ric-text-secondary\)/)
  })

  it('keeps Provider status Tag text AA across presets (005 T051)', async () => {
    const css = await readFile(STYLES_CSS, 'utf8')
    // gold「需认证」：warning 深色变体（实测 5.40:1；AntD 预设 #D48806 仅 2.76:1）
    expect(css).toMatch(
      /\.ant-tag\.ant-tag-gold\s*\{\s*color:\s*var\(--ric-warning-text\)/
    )
    // connected / 凭据激活绿：accent-ink（实测 5.70:1；AntD 预设 #389e0d 仅 3.37:1）
    expect(css).toMatch(/\.ant-tag\.ant-tag-green\s*\{\s*color:\s*var\(--ric-accent-ink\)/)

    const source = await readFile(PROVIDER_SOURCE, 'utf8')
    // 四态语义保持：green/gold/blue/default；状态 Tag 保留图标 + 文案
    expect(source).toContain("tagColor: 'green'")
    expect(source).toContain("tagColor: 'gold'")
    expect(source).toContain('tagColor: undefined')
    expect(source).toContain("tagColor: 'blue'")
    expect(source).toContain('data-testid="provider-status"')
    expect(source).toContain('data-testid="credential-active"')
    expect(source).toContain('icon={meta.icon}')
  })
})
