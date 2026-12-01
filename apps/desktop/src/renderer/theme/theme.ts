import type { ThemeConfig } from 'antd'

/**
 * 主题基座（T013，.sdd/architecture.md §UI/UX 设计基线）：
 * - 暖纸浅色 tokens（与 tokens.css 同步；CSS 变量供布局/组件，AntD token 供组件库）
 * - 系统字体栈（无外部字体）、160ms ease-out 动效（reduced-motion 由 tokens.css 置 0ms）
 * - 仅浅色基线；深色 tokens 预留（002 不实现）
 */

export const RICCON_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"

export const RICCON_MOTION_DURATION = '160ms'

export const RICCON_TOKENS = {
  canvas: '#FBFAF5',
  topbar: '#EBEBC7',
  sidebar: '#E1E4D2',
  sidebarActive: '#E4E6CF',
  surface: '#FFFFFF',
  surfaceSubtle: '#F5F6F2',
  bubbleUser: '#F2F4F2',
  text: '#1F2328',
  textSecondary: '#6B7280',
  textTertiary: '#9CA3AF',
  border: '#E7E5DA',
  divider: '#F0EFE8',
  accent: '#0E9F6E',
  accentSoft: '#DDF3E9',
  actionStrong: '#1F2328',
  sectionTitle: '#6B7280',
  danger: '#D14343',
  warning: '#B7791F'
} as const

/** CSS 变量 ↔ AntD token 的唯一映射（tokens.css 为布局真源，本函数为组件真源）。 */
export function createRicconTheme(): ThemeConfig {
  return {
    token: {
      colorPrimary: RICCON_TOKENS.accent,
      colorInfo: RICCON_TOKENS.accent,
      colorSuccess: RICCON_TOKENS.accent,
      colorError: RICCON_TOKENS.danger,
      colorWarning: RICCON_TOKENS.warning,
      colorBgLayout: RICCON_TOKENS.canvas,
      colorBgContainer: RICCON_TOKENS.surface,
      colorBgElevated: RICCON_TOKENS.surface,
      colorBorder: RICCON_TOKENS.border,
      colorBorderSecondary: RICCON_TOKENS.divider,
      colorText: RICCON_TOKENS.text,
      colorTextSecondary: RICCON_TOKENS.textSecondary,
      colorTextTertiary: RICCON_TOKENS.textTertiary,
      fontFamily: RICCON_FONT_FAMILY,
      fontSize: 14,
      fontSizeSM: 12,
      fontSizeLG: 16,
      fontSizeXL: 20,
      lineHeight: 1.6,
      borderRadius: 8,
      borderRadiusLG: 12,
      colorSplit: RICCON_TOKENS.divider,
      boxShadow: '0 1px 2px rgba(20, 24, 18, 0.04)',
      motionDurationMid: RICCON_MOTION_DURATION
    },
    components: {
      Button: {
        borderRadius: 8
      },
      Drawer: {
        colorBgElevated: RICCON_TOKENS.surface
      },
      Tabs: {
        itemSelectedColor: RICCON_TOKENS.accent,
        inkBarColor: RICCON_TOKENS.accent
      }
    }
  }
}
