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
const SETTINGS_SOURCE = new URL('../SettingsDrawer.tsx', import.meta.url)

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

describe('SettingsDrawer skin', () => {
  it('keeps tabs (含权限规则) and themed drawer class', async () => {
    // 设置页签容器包含依赖 window 的子区块（renderer 运行时组件），在 node 测试环境
    // 以源级契约断言（结构）+ 下方 CSS tokens 断言；渲染观感由 E2E 截图复核。
    const source = await readFile(SETTINGS_SOURCE, 'utf8')
    for (const label of ['引擎', '更新', '隐私', '权限规则', '关于']) {
      expect(source).toContain(label)
    }
    expect(source).toContain('ric-settings')
    expect(source).toContain('SavedPermissionsPanel')
  })

  it('styles settings surface with theme tokens', async () => {
    const css = await readFile(STYLES_CSS, 'utf8')
    expect(css).toContain('.ric-settings')
    expect(css).toContain('.ric-settings .ant-tabs-tab-active .ant-tabs-tab-btn')
    expect(css).toContain('var(--ric-accent)')
    expect(css).toContain('.ric-empty-state')
    expect(css).toContain('.ric-connection-banner')
  })
})
