import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { RError, SavedPermissionView } from '@riccon/shared'
import SavedPermissionsPanel from '../SavedPermissionsPanel'

/**
 * T030 已保存权限规则面板（设置页签，查看/撤销）：
 * 空态/加载/错误/列表（action/resource/updatedAt/撤销 aria）。
 */

const RULES: SavedPermissionView[] = [
  {
    id: 'sav_1',
    projectID: 'prj_1',
    action: 'shell',
    resource: '*',
    createdAt: 1,
    updatedAt: Date.UTC(2026, 11, 2, 1, 30)
  }
]

function render(overrides: Partial<React.ComponentProps<typeof SavedPermissionsPanel>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(SavedPermissionsPanel, {
      rules: [],
      onRefresh: vi.fn(),
      onRemove: vi.fn(),
      ...overrides
    })
  )
}

describe('SavedPermissionsPanel', () => {
  it('renders saved rules with action/resource/time and revoke affordance', () => {
    const html = render({ rules: RULES })
    expect(html).toContain('aria-label="已保存的权限规则"')
    expect(html).toContain('shell')
    expect(html).toContain('*')
    expect(html).toContain('2026-12-02')
    expect(html).toContain('aria-label="撤销规则 shell *"')
    expect(html).toContain('aria-label="刷新权限规则"')
  })

  it('renders empty, loading and error states', () => {
    expect(render()).toContain('暂无已保存的权限规则')
    expect(render({ loading: true })).toContain('ant-spin')

    const error: RError = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    const withError = render({ error })
    expect(withError).toContain('role="alert"')
    expect(withError).toContain('引擎不可用')
  })
})
