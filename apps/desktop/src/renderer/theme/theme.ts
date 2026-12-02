import type { ThemeConfig } from 'antd'

/**
 * 主题基座（005 方案 A · 中性极简，.sdd/architecture.md §UI/UX 设计基线）：
 * - 与 tokens.css 同步的双源（CSS 变量供布局/组件，AntD token 供组件库）
 * - `colorPrimary` 仍为 accent（焦点/运行状态）；主操作（发送/允许一次）使用
 *   `--ric-primary`（#131316）或组件自定义 class，不改变 AntD 全局 primary
 * - 系统字体栈（无外部字体）、160ms ease-out 动效（reduced-motion 由 tokens.css 置 0ms）
 * - 仅浅色基线；深色 tokens 预留（本特性不实现）
 */

export const RICCON_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"

export const RICCON_MOTION_DURATION = '160ms'

export const RICCON_TOKENS = {
  canvas: '#FFFFFF',
  topbar: '#FFFFFF',
  sidebar: '#F7F7F8',
  sidebarActive: '#E7E7E9',
  surface: '#FFFFFF',
  surfaceSubtle: '#F4F4F5',
  bubbleUser: '#F3F3F4',
  text: '#111113',
  textSecondary: '#5F6066',
  textTertiary: '#93949B',
  border: '#E6E6E9',
  divider: '#EFEFF1',
  accent: '#0E9F6E',
  accentSoft: '#E3F5EC',
  actionStrong: '#131316',
  /** 方案 A 主操作（发送/允许一次/主按钮；不替换 AntD colorPrimary）。 */
  primary: '#131316',
  sectionTitle: '#5F6066',
  danger: '#D14343',
  warning: '#A8690F'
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
      // 005 T048：Typography type="secondary" 使用 colorTextDescription（默认 #93949B 仅 3.02:1）
      colorTextDescription: RICCON_TOKENS.textSecondary,
      // 005 T036：占位文案承载可读信息 → AA（tertiary 仅用于装饰/图标）
      colorTextPlaceholder: RICCON_TOKENS.textSecondary,
      fontFamily: RICCON_FONT_FAMILY,
      fontSize: 14,
      fontSizeSM: 12,
      fontSizeLG: 16,
      fontSizeXL: 20,
      lineHeight: 1.6,
      borderRadius: 8,
      borderRadiusLG: 14,
      colorSplit: RICCON_TOKENS.divider,
      boxShadow: '0 1px 2px rgba(16, 17, 20, 0.04)',
      motionDurationMid: RICCON_MOTION_DURATION
    },
    components: {
      Button: {
        borderRadius: 8
      },
      Drawer: {
        colorBgElevated: RICCON_TOKENS.surface
      },
      Modal: {
        contentBg: RICCON_TOKENS.surface,
        headerBg: RICCON_TOKENS.surface,
        borderRadiusLG: 16
      },
      Descriptions: {
        // 005 T048：默认 labelColor=colorTextTertiary（#93949B 仅 2.9:1）
        labelColor: RICCON_TOKENS.textSecondary
      },
      Tabs: {
        itemSelectedColor: RICCON_TOKENS.accent,
        inkBarColor: RICCON_TOKENS.accent
      }
    }
  }
}
