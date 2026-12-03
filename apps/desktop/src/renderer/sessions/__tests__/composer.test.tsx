import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AttachmentRef, RError } from '@riccon/shared'
import Composer, {
  COMPOSER_MAX_HEIGHT,
  COMPOSER_MIN_HEIGHT,
  computeComposerHeight,
  shouldSubmitOnKey
} from '../Composer'

/**
 * T025 Composer：键盘语义 helper、自增高钳制、结构（queue/steer 分段、停止/发送、
 * 附件 chips、队列列表、错误回显）。交互级验证（Enter/Shift+Enter/IME/发送）由 E2E 覆盖。
 */

function render(overrides: Partial<React.ComponentProps<typeof Composer>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(Composer, {
      busy: false,
      mode: 'queue',
      onModeChange: vi.fn(),
      attachments: [],
      onPickAttachments: vi.fn(),
      onRemoveAttachment: vi.fn(),
      onSend: async () => true,
      onStop: vi.fn(),
      ...overrides
    })
  )
}

describe('Composer keyboard helpers', () => {
  it('submits on plain Enter, not on Shift+Enter or during IME composition', () => {
    expect(shouldSubmitOnKey({ key: 'Enter' })).toBe(true)
    expect(shouldSubmitOnKey({ key: 'Enter', shiftKey: true })).toBe(false)
    expect(shouldSubmitOnKey({ key: 'Enter', isComposing: true })).toBe(false)
    expect(shouldSubmitOnKey({ key: 'a' })).toBe(false)
  })

  it('clamps auto-grow height between 44 and 180', () => {
    expect(computeComposerHeight(10)).toBe(COMPOSER_MIN_HEIGHT)
    expect(computeComposerHeight(96)).toBe(96)
    expect(computeComposerHeight(400)).toBe(COMPOSER_MAX_HEIGHT)
    expect(computeComposerHeight(Number.NaN)).toBe(COMPOSER_MIN_HEIGHT)
  })
})

describe('Composer structure', () => {
  it('renders textarea, attachments, hint and send button when idle', () => {
    const html = render()
    expect(html).toContain('data-testid="composer"')
    expect(html).toContain('aria-label="消息输入"')
    expect(html).toContain('Enter 发送 · Shift+Enter 换行')
    expect(html).toContain('aria-label="发送消息"')
    expect(html).toContain('aria-label="添加附件"')
    expect(html).not.toContain('aria-label="中断生成"')
    expect(html).not.toContain('aria-label="队列投递"')
  })

  it('shows queue/steer segments, stop button and queued list while busy', () => {
    const html = render({
      busy: true,
      queued: [{ id: 'q1', text: '排队中的消息' }]
    })
    expect(html).toContain('aria-label="队列投递"')
    expect(html).toContain('aria-label="插话投递"')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('aria-label="中断生成"')
    expect(html).toContain('data-testid="composer-stop"')
    expect(html).toContain('data-testid="composer-queue"')
    expect(html).toContain('排队中的消息')
    // 005 T018：流式态圆形区仅停止按钮（发送隐藏）
    expect(html).not.toContain('aria-label="发送消息"')
    expect(html).not.toContain('data-testid="composer-send"')
  })

  it('marks steer as active when selected', () => {
    const html = render({ busy: true, mode: 'steer' })
    expect(html).toMatch(/aria-label="插话投递"[^>]*aria-pressed="true"/)
  })

  it('renders attachment chips and errors', () => {
    const attachments: AttachmentRef[] = [
      { path: 'D:/ws/a/note.txt', name: 'note.txt', size: 2048 },
      { path: 'D:/ws/a/doc.md', name: 'doc.md', size: 12 }
    ]
    const error: RError = { code: 'ATTACHMENT_INVALID', message: '单个附件不得超过 20MB' }
    const html = render({ attachments, error })
    expect(html).toContain('note.txt')
    expect(html).toContain('2.0 KB')
    expect(html).toContain('doc.md')
    expect(html).toContain('aria-label="移除附件 note.txt"')
    expect(html).toContain('role="alert"')
    expect(html).toContain('单个附件不得超过 20MB')
  })

  it('disables inputs when requested and avoids Qoder branding', () => {
    const html = render({ disabled: true })
    expect(html).toMatch(/<textarea[^>]*disabled/)
    expect(html).toMatch(/aria-label="发送消息"[^>]*disabled/)
    expect(html.toLowerCase()).not.toContain('qoder')
  })
})
