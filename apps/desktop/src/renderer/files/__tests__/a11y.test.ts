import { describe, expect, it } from 'vitest'
import { hasOpenAntdOverlay, shouldClosePreviewOnEscape } from '../a11y'

/**
 * T026 可访问性：Esc 关闭预览的判定（FR-016(k)）。
 * 覆盖：普通 Esc 生效；非 Esc/修饰键/输入法组合/已消费事件/浮层打开时让位。
 */

function escape(overrides: Record<string, unknown> = {}) {
  return { key: 'Escape', ...overrides }
}

describe('shouldClosePreviewOnEscape', () => {
  it('accepts a plain Escape key press', () => {
    expect(shouldClosePreviewOnEscape(escape())).toBe(true)
  })

  it('ignores other keys and modifier combinations', () => {
    expect(shouldClosePreviewOnEscape({ key: 'Enter' })).toBe(false)
    expect(shouldClosePreviewOnEscape(escape({ ctrlKey: true }))).toBe(false)
    expect(shouldClosePreviewOnEscape(escape({ altKey: true }))).toBe(false)
    expect(shouldClosePreviewOnEscape(escape({ metaKey: true }))).toBe(false)
    expect(shouldClosePreviewOnEscape(escape({ shiftKey: true }))).toBe(false)
  })

  it('ignores consumed events and IME composition', () => {
    expect(shouldClosePreviewOnEscape(escape({ defaultPrevented: true }))).toBe(false)
    expect(shouldClosePreviewOnEscape(escape({ isComposing: true }))).toBe(false)
  })

  it('yields to an open overlay (menus/dialogs handle their own Escape)', () => {
    expect(shouldClosePreviewOnEscape(escape(), { overlayOpen: true })).toBe(false)
    expect(shouldClosePreviewOnEscape(escape(), { overlayOpen: false })).toBe(true)
  })
})

describe('hasOpenAntdOverlay', () => {
  it('tolerates missing document (SSR/node)', () => {
    expect(hasOpenAntdOverlay(undefined)).toBe(false)
    expect(hasOpenAntdOverlay(null)).toBe(false)
  })

  it('detects open AntD overlay elements', () => {
    const doc = {
      querySelector: (selector: string) => {
        expect(selector).toContain('.ant-dropdown:not(.ant-dropdown-hidden)')
        expect(selector).toContain('.ant-modal-wrap')
        expect(selector).toContain('.ant-drawer-open')
        return {}
      }
    }
    expect(hasOpenAntdOverlay(doc)).toBe(true)
  })

  it('returns false when no overlay matches', () => {
    expect(hasOpenAntdOverlay({ querySelector: () => null })).toBe(false)
  })
})
