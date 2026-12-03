import { zhCN } from '../i18n/zh-CN'

/**
 * 005 主页建议卡（data-model §4.2、FR-039(a)(b)）：
 * 固定四卡的 id/title/description/icon 为产品配置（静态、不持久化）；
 * 文案唯一来源为 i18n/zh-CN（点击卡片仅填入标题并聚焦，不自动发送）。
 */

export type HomeSuggestionIcon = 'msg' | 'wrench' | 'file' | 'sparkle'

export type HomeSuggestionId = 'explain-code' | 'fix-build' | 'release-notes' | 'meeting-notes'

export interface HomeSuggestion {
  id: HomeSuggestionId
  title: string
  description: string
  icon: HomeSuggestionIcon
}

export const HOME_SUGGESTIONS = [
  {
    id: 'explain-code',
    icon: 'msg',
    ...zhCN.home.suggestions['explain-code']
  },
  {
    id: 'fix-build',
    icon: 'wrench',
    ...zhCN.home.suggestions['fix-build']
  },
  {
    id: 'release-notes',
    icon: 'file',
    ...zhCN.home.suggestions['release-notes']
  },
  {
    id: 'meeting-notes',
    icon: 'sparkle',
    ...zhCN.home.suggestions['meeting-notes']
  }
] as const satisfies readonly HomeSuggestion[]
