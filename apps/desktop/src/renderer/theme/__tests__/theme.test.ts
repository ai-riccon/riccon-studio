import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  RICCON_FONT_FAMILY,
  RICCON_MOTION_DURATION,
  RICCON_TOKENS,
  createRicconTheme
} from '../theme'

/**
 * T013 主题基座（.sdd/architecture.md §UI/UX 设计基线）：
 * tokens.css 与 theme.ts 同步；系统字体；160ms 动效；仅浅色基线；无外部字体/素材。
 */

const TOKENS_CSS = new URL('../tokens.css', import.meta.url)

async function readTokens(): Promise<string> {
  return await readFile(TOKENS_CSS, 'utf8')
}

describe('tokens.css', () => {
  it('declares the暖纸 baseline tokens with architecture values', async () => {
    const tokensCss = await readTokens()
    const expected: Record<string, string> = {
      '--ric-canvas': '#fbfaf5',
      '--ric-topbar': '#ebebc7',
      '--ric-sidebar': '#e1e4d2',
      '--ric-sidebar-active': '#e4e6cf',
      '--ric-surface': '#ffffff',
      '--ric-surface-subtle': '#f5f6f2',
      '--ric-bubble-user': '#f2f4f2',
      '--ric-text': '#1f2328',
      '--ric-text-secondary': '#6b7280',
      '--ric-text-tertiary': '#9ca3af',
      '--ric-border': '#e7e5da',
      '--ric-divider': '#f0efe8',
      '--ric-accent': '#0e9f6e',
      '--ric-accent-soft': '#ddf3e9',
      '--ric-action-strong': '#1f2328',
      '--ric-section-title': '#6b7280',
      '--ric-danger': '#d14343',
      '--ric-warning': '#b7791f'
    }
    for (const [name, value] of Object.entries(expected)) {
      expect(tokensCss).toContain(`${name}: ${value};`)
    }
  })

  it('defines layout sizes, 160ms motion and reduced-motion fallback', async () => {
    const tokensCss = await readTokens()
    expect(tokensCss).toContain('--ric-sidebar-width: 288px;')
    expect(tokensCss).toContain('--ric-context-width: 340px;')
    expect(tokensCss).toContain('--ric-motion: 160ms ease-out;')
    expect(tokensCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(tokensCss).toContain('--ric-motion: 0ms;')
  })

  it('uses system fonts only (no external @import/url fonts)', async () => {
    const tokensCss = await readTokens()
    expect(tokensCss).not.toMatch(/@import\s+url\(/)
    expect(tokensCss).not.toMatch(/https?:\/\//)
    expect(tokensCss.toLowerCase()).toContain("'segoe ui'")
  })
})

describe('createRicconTheme', () => {
  it('maps tokens to AntD ConfigProvider token', () => {
    const theme = createRicconTheme()
    expect(theme.token?.colorPrimary).toBe(RICCON_TOKENS.accent)
    expect(theme.token?.colorBgLayout).toBe(RICCON_TOKENS.canvas)
    expect(theme.token?.colorBgContainer).toBe(RICCON_TOKENS.surface)
    expect(theme.token?.colorBorder).toBe(RICCON_TOKENS.border)
    expect(theme.token?.colorText).toBe(RICCON_TOKENS.text)
    expect(theme.token?.colorTextSecondary).toBe(RICCON_TOKENS.textSecondary)
    expect(theme.token?.fontFamily).toBe(RICCON_FONT_FAMILY)
    expect(theme.token?.fontSize).toBe(14)
    expect(theme.token?.borderRadius).toBe(8)
    expect(theme.token?.borderRadiusLG).toBe(12)
    expect(theme.token?.motionDurationMid).toBe(RICCON_MOTION_DURATION)
  })

  it('keeps the JS token mirror in sync with the architecture baseline', () => {
    expect(RICCON_TOKENS).toMatchObject({
      canvas: '#FBFAF5',
      topbar: '#EBEBC7',
      sidebar: '#E1E4D2',
      sidebarActive: '#E4E6CF',
      surface: '#FFFFFF',
      bubbleUser: '#F2F4F2',
      text: '#1F2328',
      textSecondary: '#6B7280',
      border: '#E7E5DA',
      accent: '#0E9F6E',
      actionStrong: '#1F2328'
    })
    expect(RICCON_MOTION_DURATION).toBe('160ms')
  })
})
