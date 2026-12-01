import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AttachmentRef } from '@riccon/shared'
import AttachmentPicker, { formatAttachmentSize } from '../AttachmentPicker'

/**
 * T026 AttachmentPicker：添加按钮/移除 chips/大小格式化/禁用与选择中状态。
 * 校验（realpath/数量/大小）在 main/chat/attachments 单测覆盖；本组件不含业务校验。
 */

const ATTACHMENTS: AttachmentRef[] = [
  { path: 'D:/ws/a/note.txt', name: 'note.txt', size: 2048 },
  { path: 'D:/ws/a/photo.png', name: 'photo.png', size: 3_500_000 }
]

function render(overrides: Partial<React.ComponentProps<typeof AttachmentPicker>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(AttachmentPicker, {
      attachments: [],
      onPick: vi.fn(),
      onRemove: vi.fn(),
      ...overrides
    })
  )
}

describe('AttachmentPicker', () => {
  it('renders the add affordance and no chips when empty', () => {
    const html = render()
    expect(html).toContain('aria-label="添加附件"')
    expect(html).not.toContain('ric-attach__chip')
  })

  it('renders chips with name, formatted size and remove affordance', () => {
    const html = render({ attachments: ATTACHMENTS })
    expect(html).toContain('note.txt')
    expect(html).toContain('2.0 KB')
    expect(html).toContain('photo.png')
    expect(html).toContain('3.3 MB')
    expect(html).toContain('aria-label="移除附件 note.txt"')
    expect(html).toContain('aria-label="移除附件 photo.png"')
  })

  it('disables adding while picking or disabled', () => {
    expect(render({ picking: true })).toContain('选择中…')
    expect(render({ picking: true })).toMatch(/aria-label="添加附件"[^>]*disabled/)
    expect(render({ disabled: true })).toMatch(/aria-label="添加附件"[^>]*disabled/)
  })

  it('formats sizes for B/KB/MB', () => {
    expect(formatAttachmentSize(512)).toBe('512 B')
    expect(formatAttachmentSize(2048)).toBe('2.0 KB')
    expect(formatAttachmentSize(3_500_000)).toBe('3.3 MB')
  })
})
