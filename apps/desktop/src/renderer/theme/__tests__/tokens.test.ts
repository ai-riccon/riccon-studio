import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  RICCON_FONT_FAMILY,
  RICCON_MOTION_DURATION,
  RICCON_TOKENS,
  createRicconTheme
} from '../theme'

/**
 * T036 主题 tokens 与 AntD 映射收口（.sdd/architecture.md §UI/UX 设计基线）：
 * 颜色/字体/间距/圆角/阴影/动效与事实源一致；light-only（深色预留未实现）；
 * 替换 AntD 默认蓝；不使用 Qoder 素材/外部字体。
 */

const TOKENS_CSS = new URL('../tokens.css', import.meta.url)
const STYLES_CSS = new URL('../../styles.css', import.meta.url)

const CSS_VAR_BY_TOKEN: Record<keyof typeof RICCON_TOKENS, string> = {
  canvas: '--ric-canvas',
  topbar: '--ric-topbar',
  sidebar: '--ric-sidebar',
  sidebarActive: '--ric-sidebar-active',
  surface: '--ric-surface',
  surfaceSubtle: '--ric-surface-subtle',
  bubbleUser: '--ric-bubble-user',
  text: '--ric-text',
  textSecondary: '--ric-text-secondary',
  textTertiary: '--ric-text-tertiary',
  border: '--ric-border',
  divider: '--ric-divider',
  accent: '--ric-accent',
  accentSoft: '--ric-accent-soft',
  actionStrong: '--ric-action-strong',
  primary: '--ric-primary',
  sectionTitle: '--ric-section-title',
  danger: '--ric-danger',
  warning: '--ric-warning'
}

async function readCss(): Promise<{ tokens: string; styles: string }> {
  return {
    tokens: await readFile(TOKENS_CSS, 'utf8'),
    styles: await readFile(STYLES_CSS, 'utf8')
  }
}

describe('tokens.css — US6 closeout', () => {
  it('keeps JS token mirror in sync with CSS variables', async () => {
    const { tokens } = await readCss()
    for (const [key, cssVar] of Object.entries(CSS_VAR_BY_TOKEN)) {
      const value = RICCON_TOKENS[key as keyof typeof RICCON_TOKENS].toLowerCase()
      expect(tokens).toContain(`${cssVar}: ${value};`)
    }
  })

  it('defines spacing/radius/shadow/typography/motion tokens per architecture', async () => {
    const { tokens } = await readCss()
    const expected: Array<[string, string]> = [
      ['--ric-space-1', '4px'],
      ['--ric-space-2', '8px'],
      ['--ric-space-3', '12px'],
      ['--ric-space-4', '16px'],
      ['--ric-space-5', '20px'],
      ['--ric-space-6', '24px'],
      ['--ric-space-8', '32px'],
      ['--ric-radius-control', '8px'],
      // 005：方案 A 圆角（卡片 14 / 气泡 18 / Composer 24 / 模态 16）
      ['--ric-radius-card', '14px'],
      ['--ric-radius-bubble', '18px'],
      ['--ric-radius-composer', '24px'],
      ['--ric-radius-modal', '16px'],
      ['--ric-font-size-meta', '12px'],
      ['--ric-font-size-sidebar', '13px'],
      ['--ric-font-size-body', '14px'],
      ['--ric-font-size-title', '16px'],
      ['--ric-line-height-body', '1.6'],
      ['--ric-motion', '160ms ease-out']
    ]
    for (const [name, value] of expected) {
      expect(tokens).toContain(`${name}: ${value};`)
    }
    expect(tokens).toContain('--ric-shadow-card: 0 1px 2px')
    expect(tokens).toContain('--ric-font-mono')
  })

  it('is light-only and respects reduced motion', async () => {
    const { tokens, styles } = await readCss()
    expect(tokens).not.toMatch(/prefers-color-scheme\s*:\s*dark/i)
    expect(tokens).not.toMatch(/--ric-dark/i)
    expect(tokens).toContain('@media (prefers-reduced-motion: reduce)')
    expect(tokens).toContain('--ric-motion: 0ms;')
    expect(styles).toContain('prefers-reduced-motion')
  })

  it('contains no default AntD blue, Qoder assets or external fonts/URLs', async () => {
    const { tokens, styles } = await readCss()
    for (const css of [tokens, styles]) {
      expect(css.toLowerCase()).not.toContain('#1677ff')
      expect(css).not.toMatch(/@import\s+url\(/)
      expect(css).not.toMatch(/https?:\/\//)
      // 不使用 Qoder 素材（允许政策注释提及）
      expect(css).not.toMatch(/url\([^)]*qoder/i)
    }
  })
})

describe('styles.css — token consumption', () => {
  it('uses theme tokens for surfaces/text/bubble/send action/radii', async () => {
    const { styles } = await readCss()
    expect(styles).toContain('background: var(--ric-canvas)')
    expect(styles).toContain('color: var(--ric-text)')
    expect(styles).toContain('background: var(--ric-bubble-user)')
    expect(styles).toContain('background: var(--ric-action-strong)')
    expect(styles).toContain('border-radius: var(--ric-radius-bubble)')
    expect(styles).toContain(':focus-visible')
    expect(styles).toContain('font-family: var(--ric-font-family)')
  })
})

describe('createRicconTheme — AntD mapping closeout', () => {
  it('maps palette/typography/radius/shadow/motion tokens', () => {
    const theme = createRicconTheme()
    expect(theme.token?.colorPrimary).toBe(RICCON_TOKENS.accent)
    expect(theme.token?.colorPrimary).not.toBe('#1677ff')
    expect(theme.token?.colorBgLayout).toBe(RICCON_TOKENS.canvas)
    expect(theme.token?.colorBgContainer).toBe(RICCON_TOKENS.surface)
    expect(theme.token?.colorBorder).toBe(RICCON_TOKENS.border)
    expect(theme.token?.colorSplit).toBe(RICCON_TOKENS.divider)
    expect(theme.token?.colorText).toBe(RICCON_TOKENS.text)
    expect(theme.token?.fontFamily).toBe(RICCON_FONT_FAMILY)
    expect(RICCON_FONT_FAMILY).toContain('Segoe UI')
    expect(theme.token?.fontSize).toBe(14)
    expect(theme.token?.fontSizeSM).toBe(12)
    expect(theme.token?.fontSizeLG).toBe(16)
    expect(theme.token?.fontSizeXL).toBe(20)
    expect(theme.token?.lineHeight).toBe(1.6)
    expect(theme.token?.borderRadius).toBe(8)
    expect(theme.token?.borderRadiusLG).toBe(14)
    expect(theme.token?.boxShadow).toContain('rgba(16, 17, 20')
    expect(theme.token?.motionDurationMid).toBe(RICCON_MOTION_DURATION)
  })
})
