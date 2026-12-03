import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  RICCON_FONT_FAMILY,
  RICCON_MOTION_DURATION,
  RICCON_TOKENS,
  createRicconTheme
} from '../theme'

/**
 * 005 T003 主题双源（.sdd/architecture.md §UI/UX 设计基线 · 方案 A）：
 * tokens.css 与 theme.ts 同步；系统字体；160ms 动效；仅浅色（深色 tokens 预留不实现）；
 * 无外部字体/Qoder 素材。旧暖纸值由方案 A 基线明确替代（非削弱：断言目标随 FR-036 更新）。
 */

const TOKENS_CSS = new URL('../tokens.css', import.meta.url)

async function readTokens(): Promise<string> {
  return await readFile(TOKENS_CSS, 'utf8')
}

describe('tokens.css', () => {
  it('declares the 方案 A neutral tokens with architecture values', async () => {
    const tokensCss = await readTokens()
    const expected: Record<string, string> = {
      '--ric-canvas': '#ffffff',
      '--ric-topbar': '#ffffff',
      '--ric-sidebar': '#f7f7f8',
      '--ric-sidebar-active': '#e7e7e9',
      '--ric-surface': '#ffffff',
      '--ric-surface-subtle': '#f4f4f5',
      '--ric-bubble-user': '#f3f3f4',
      '--ric-text': '#111113',
      '--ric-text-secondary': '#5f6066',
      '--ric-text-tertiary': '#93949b',
      '--ric-border': '#e6e6e9',
      '--ric-divider': '#efeff1',
      '--ric-accent': '#0e9f6e',
      '--ric-accent-soft': '#e3f5ec',
      '--ric-action-strong': '#131316',
      '--ric-section-title': '#5f6066',
      '--ric-danger': '#d14343',
      '--ric-warning': '#a8690f',
      // 005 新增色板变量
      '--ric-bg-subtle': '#f4f4f5',
      '--ric-hover': '#ececee',
      '--ric-active': '#e7e7e9',
      '--ric-primary': '#131316',
      '--ric-border-soft': '#efeff1',
      '--ric-border-strong': '#d7d7db',
      '--ric-accent-ink': '#0a7353',
      '--ric-glyph-bg': '#f0f0f2',
      '--ric-glyph-fg': '#3a3b40',
      '--ric-scroll-thumb': '#dcdce0'
    }
    for (const [name, value] of Object.entries(expected)) {
      expect(tokensCss).toContain(`${name}: ${value};`)
    }
  })

  it('defines 方案 A layout sizes, radii, 160ms motion and reduced-motion fallback', async () => {
    const tokensCss = await readTokens()
    const expected: Array<[string, string]> = [
      ['--ric-topbar-height', '52px'],
      ['--ric-sidebar-width', '264px'],
      ['--ric-sidebar-rail-width', '48px'],
      ['--ric-context-width', '320px'],
      ['--ric-context-rail-width', '40px'],
      ['--ric-chat-min-width', '640px'],
      ['--ric-content-max-width', '720px'],
      ['--ric-file-tree-width', '320px'],
      ['--ric-preview-width', '560px'],
      ['--ric-preview-min-width', '360px'],
      ['--ric-preview-block-width', '1000px'],
      ['--ric-radius-control', '8px'],
      ['--ric-radius-card', '14px'],
      ['--ric-radius-bubble', '18px'],
      ['--ric-radius-composer', '24px'],
      ['--ric-radius-modal', '16px']
    ]
    for (const [name, value] of expected) {
      expect(tokensCss).toContain(`${name}: ${value};`)
    }
    expect(tokensCss).toContain('--ric-motion: 160ms ease-out;')
    expect(tokensCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(tokensCss).toContain('--ric-motion: 0ms;')
  })

  it('is light-only and keeps dark tokens reserved (not implemented)', async () => {
    const tokensCss = await readTokens()
    expect(tokensCss).toContain('color-scheme: light;')
    // 深色 tokens 预留不实现：无深色媒体查询/深色变量
    expect(tokensCss).not.toMatch(/prefers-color-scheme\s*:\s*dark/i)
    expect(tokensCss).not.toMatch(/--ric-dark/i)
    const theme = createRicconTheme()
    expect(theme.algorithm).toBeUndefined()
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
    // colorPrimary 仍为 accent（焦点/运行）；主操作 #131316 走 --ric-primary
    expect(theme.token?.colorPrimary).toBe(RICCON_TOKENS.accent)
    expect(theme.token?.colorPrimary).toBe('#0E9F6E')
    expect(theme.token?.colorBgLayout).toBe(RICCON_TOKENS.canvas)
    expect(theme.token?.colorBgContainer).toBe(RICCON_TOKENS.surface)
    expect(theme.token?.colorBorder).toBe(RICCON_TOKENS.border)
    expect(theme.token?.colorText).toBe(RICCON_TOKENS.text)
    expect(theme.token?.colorTextSecondary).toBe(RICCON_TOKENS.textSecondary)
    expect(theme.token?.fontFamily).toBe(RICCON_FONT_FAMILY)
    expect(theme.token?.fontSize).toBe(14)
    expect(theme.token?.borderRadius).toBe(8)
    expect(theme.token?.borderRadiusLG).toBe(14)
    expect(theme.token?.boxShadow).toBe('0 1px 2px rgba(16, 17, 20, 0.04)')
    expect(theme.token?.motionDurationMid).toBe(RICCON_MOTION_DURATION)
    expect(theme.components?.Modal?.borderRadiusLG).toBe(16)
  })

  it('keeps the JS token mirror in sync with the architecture baseline', () => {
    expect(RICCON_TOKENS).toMatchObject({
      canvas: '#FFFFFF',
      topbar: '#FFFFFF',
      sidebar: '#F7F7F8',
      sidebarActive: '#E7E7E9',
      surface: '#FFFFFF',
      bubbleUser: '#F3F3F4',
      text: '#111113',
      textSecondary: '#5F6066',
      textTertiary: '#93949B',
      border: '#E6E6E9',
      divider: '#EFEFF1',
      accent: '#0E9F6E',
      accentSoft: '#E3F5EC',
      actionStrong: '#131316',
      primary: '#131316',
      danger: '#D14343',
      warning: '#A8690F'
    })
    expect(RICCON_MOTION_DURATION).toBe('160ms')
  })
})
