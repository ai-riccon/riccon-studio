import { describe, expect, expectTypeOf, it } from 'vitest'
import { zhCN } from '../../i18n/zh-CN'
import {
  HOME_SUGGESTIONS,
  type HomeSuggestion,
  type HomeSuggestionIcon,
  type HomeSuggestionId
} from '../suggestions'

/**
 * 005 T005 主页建议卡与 005 文案（data-model §4.2、FR-039(a)）。
 * 四卡为产品固定配置：id/title/icon 为需求事实；description 只断言非空（文案可润色）。
 */

const EXPECTED_IDS: HomeSuggestionId[] = [
  'explain-code',
  'fix-build',
  'release-notes',
  'meeting-notes'
]

const EXPECTED_TITLES: Record<HomeSuggestionId, string> = {
  'explain-code': '解释这个代码库',
  'fix-build': '修复失败的构建',
  'release-notes': '生成发布说明',
  'meeting-notes': '整理会议纪要'
}

const EXPECTED_ICONS: Record<HomeSuggestionId, HomeSuggestionIcon> = {
  'explain-code': 'msg',
  'fix-build': 'wrench',
  'release-notes': 'file',
  'meeting-notes': 'sparkle'
}

describe('HOME_SUGGESTIONS (data-model §4.2)', () => {
  it('exposes exactly the four contract cards in stable order', () => {
    expect(HOME_SUGGESTIONS.map((card) => card.id)).toEqual(EXPECTED_IDS)
    expect(new Set(HOME_SUGGESTIONS.map((card) => card.id)).size).toBe(HOME_SUGGESTIONS.length)
  })

  it('carries the required titles and non-empty descriptions', () => {
    for (const card of HOME_SUGGESTIONS) {
      expect(card.title).toBe(EXPECTED_TITLES[card.id])
      expect(card.description.trim().length).toBeGreaterThan(0)
    }
  })

  it('maps each card to its icon key', () => {
    for (const card of HOME_SUGGESTIONS) {
      expect(card.icon).toBe(EXPECTED_ICONS[card.id])
    }
    expectTypeOf<(typeof HOME_SUGGESTIONS)[number]>().toMatchTypeOf<HomeSuggestion>()
    expectTypeOf<(typeof HOME_SUGGESTIONS)[number]['id']>().toEqualTypeOf<HomeSuggestionId>()
  })
})

describe('005 copy baseline (zh-CN)', () => {
  it('declares the home greeting and four suggestion copies (FR-039(a))', () => {
    expect(zhCN.home.greeting).toBe('今天想让 Agent 做什么？')
    expect(zhCN.home.subtitle.length).toBeGreaterThan(0)
    for (const id of EXPECTED_IDS) {
      expect(zhCN.home.suggestions[id].title).toBe(EXPECTED_TITLES[id])
      expect(zhCN.home.suggestions[id].description.length).toBeGreaterThan(0)
    }
  })

  it('declares the six settings nav labels (FR-038(b))', () => {
    expect(zhCN.settings.title).toBe('设置')
    expect(Object.values(zhCN.settings.tabs)).toEqual([
      '引擎',
      '更新',
      '模型',
      '隐私',
      '权限规则',
      '关于'
    ])
  })

  it('declares scratch fallback title and preview status labels (FR-040/FR-037(e))', () => {
    expect(zhCN.scratch.label).toBe('临时工作空间')
    expect(zhCN.scratch.fallbackTitle('12-02 10:30')).toBe('临时工作空间 · 12-02 10:30')
    expect(zhCN.scratch.createFailed.length).toBeGreaterThan(0)

    expect(zhCN.preview.statusBar.utf8).toBe('UTF-8')
    expect(zhCN.preview.statusBar.lf).toBe('LF')
    expect(zhCN.preview.statusBar.crlf).toBe('CRLF')
    for (const label of Object.values(zhCN.preview.statusBar)) {
      expect(label.length).toBeGreaterThan(0)
    }
  })

  it('declares the preview guard copy (FR-037(g))', () => {
    // <1000 打开被拒绝 → 提示扩大窗口
    expect(zhCN.layout.previewBlocked.length).toBeGreaterThan(0)
    // 已打开预览缩窗 → 自动关闭并提示
    expect(zhCN.layout.previewClosed).toBe('窗口过窄，预览已关闭')
    // 005 T061（FR-037(h)/LOCAL-UI-005）：右栏标题统一「工作区文件」；开关动作文案保持「切换文件树」
    expect(zhCN.layout.fileTree).toBe('工作区文件')
    expect(zhCN.layout.toggleFileTree).toBe('切换文件树')
  })
})
