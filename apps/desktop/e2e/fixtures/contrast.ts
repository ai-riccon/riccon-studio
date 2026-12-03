import type { Page } from '@playwright/test'

/**
 * 005 T048：全量可见文本对比度扫描（WCAG AA）。
 * - 仅扫描当前渲染中（getClientRects 非空；非 display:none/visibility:hidden）的直接文本节点
 * - 排除 aria-hidden 子树、禁用控件与显式排除选择器（任务口径：装饰文本/禁用态豁免）
 * - 前景色 alpha 与元素/祖先 opacity 合成到有效背景后计算
 * - 大字（≥24px，或 ≥18.66px 且 font-weight ≥700）阈值 3:1，其余 4.5:1
 */

export interface TextContrastViolation {
  text: string
  tag: string
  className: string
  ratio: number
  fontSize: number
  fontWeight: number
  color: string
  background: string
}

export interface TextContrastSweepOptions {
  rootSelector?: string
  excludeSelectors?: string[]
  normalTextThreshold?: number
  largeTextThreshold?: number
  /** 005 T051：Provider 行等只读信息即使 aria-disabled 也应纳入（默认排除禁用控件）。 */
  includeDisabledControls?: boolean
}

const DISABLED_SELECTORS = [
  '[disabled]',
  '[aria-disabled="true"]',
  '.ant-btn-disabled',
  '.ant-select-disabled',
  '.ant-input-disabled',
  '.ant-checkbox-disabled',
  '.ant-radio-disabled',
  '.ant-switch-disabled',
  '.ant-typography-disabled'
]

const DEFAULT_EXCLUDED_SELECTORS = ['[aria-hidden="true"]', '.ric-visually-hidden', ...DISABLED_SELECTORS]

/** 序列化到 page.evaluate 的排除选择器（闭包变量不会随函数传递）。 */
function resolveExcludedSelectors(
  extra: string[] | undefined,
  includeDisabledControls: boolean
): string[] {
  const base = includeDisabledControls
    ? DEFAULT_EXCLUDED_SELECTORS.filter((selector) => !DISABLED_SELECTORS.includes(selector))
    : DEFAULT_EXCLUDED_SELECTORS
  return [...base, ...(extra ?? [])]
}

export interface EvaluatedSweepOptions {
  rootSelector?: string
  excludedSelectors: string[]
  normalTextThreshold: number
  largeTextThreshold: number
}

interface Rgba {
  rgb: [number, number, number]
  alpha: number
}

export async function collectTextContrastViolations(
  page: Page,
  options: TextContrastSweepOptions = {}
): Promise<TextContrastViolation[]> {
  const evaluated: EvaluatedSweepOptions = {
    rootSelector: options.rootSelector,
    excludedSelectors: resolveExcludedSelectors(
      options.excludeSelectors,
      options.includeDisabledControls === true
    ),
    normalTextThreshold: options.normalTextThreshold ?? 4.5,
    largeTextThreshold: options.largeTextThreshold ?? 3
  }
  return await page.evaluate((opts) => {
    interface StyleLike {
      color: string
      backgroundColor: string
      backgroundImage: string
      display: string
      visibility: string
      opacity: string
      fontSize: string
      fontWeight: string
    }
    interface RectLike {
      width: number
      height: number
    }
    interface ElementLike {
      tagName: string
      className: string
      parentElement: ElementLike | null
      firstChild: NodeLike | null
      closest(selector: string): ElementLike | null
      getBoundingClientRect(): RectLike
      getClientRects(): ArrayLike<unknown>
    }
    interface NodeLike {
      nodeType: number
      nodeValue: string | null
      parentElement: ElementLike | null
      firstChild: NodeLike | null
      nextSibling: NodeLike | null
    }
    interface Violation {
      text: string
      tag: string
      className: string
      ratio: number
      fontSize: number
      fontWeight: number
      color: string
      background: string
    }

    const view = globalThis as unknown as {
      document: { querySelector(selector: string): ElementLike | null }
      getComputedStyle(element: unknown): StyleLike
    }

    const parseColor = (value: string): Rgba => {
      const match = /rgba?\(([^)]+)\)/.exec(value)
      const parts = (match?.[1] ?? '0,0,0')
        .split(',')
        .map((item) => Number.parseFloat(item))
      return {
        rgb: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0],
        alpha: parts.length > 3 ? (parts[3] ?? 1) : 1
      }
    }

    const luminance = (rgb: [number, number, number]): number => {
      const channel = (value: number): number => {
        const normalized = value / 255
        return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
    }

    const effectiveBackground = (element: ElementLike): [number, number, number] | null => {
      let current: ElementLike | null = element
      while (current !== null) {
        const style = view.getComputedStyle(current)
        // 背景图/渐变无法可靠计算 → 跳过该文本（避免误报）
        if (style.backgroundImage !== 'none') {
          return null
        }
        const background = parseColor(style.backgroundColor)
        if (background.alpha > 0.5) {
          return background.rgb
        }
        current = current.parentElement
      }
      return [255, 255, 255]
    }

    const effectiveOpacity = (element: ElementLike): number => {
      let opacity = 1
      let current: ElementLike | null = element
      while (current !== null && opacity > 0.01) {
        opacity *= Number.parseFloat(view.getComputedStyle(current).opacity || '1')
        current = current.parentElement
      }
      return opacity
    }

    const isRendered = (element: ElementLike): boolean => {
      let current: ElementLike | null = element
      while (current !== null) {
        const style = view.getComputedStyle(current)
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse'
        ) {
          return false
        }
        current = current.parentElement
      }
      if (element.getClientRects().length === 0) {
        return false
      }
      const box = element.getBoundingClientRect()
      return box.width > 0 || box.height > 0
    }

    const root = view.document.querySelector(opts.rootSelector ?? 'body')
    if (root === null) {
      return []
    }

    const excluded = opts.excludedSelectors
    const normalThreshold = opts.normalTextThreshold
    const largeThreshold = opts.largeTextThreshold
    const violations: Violation[] = []

    const visit = (node: NodeLike | null): void => {
      for (let current = node; current !== null; current = current.nextSibling) {
        if (current.nodeType === 3) {
          const text = (current.nodeValue ?? '').trim()
          const element = current.parentElement
          if (text.length > 0 && element !== null) {
            const tag = element.tagName.toUpperCase()
            if (tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'TEMPLATE' && tag !== 'NOSCRIPT') {
              const skipped = excluded.some(
                (selector) => element.closest(selector) !== null
              )
              if (!skipped && isRendered(element)) {
                const style = view.getComputedStyle(element)
                const background = effectiveBackground(element)
                const foreground = parseColor(style.color)
                if (background !== null && foreground.alpha > 0) {
                  const opacity = effectiveOpacity(element)
                  const alpha = foreground.alpha * opacity
                  const blended: [number, number, number] = [
                    foreground.rgb[0] * alpha + background[0] * (1 - alpha),
                    foreground.rgb[1] * alpha + background[1] * (1 - alpha),
                    foreground.rgb[2] * alpha + background[2] * (1 - alpha)
                  ]
                  const light = Math.max(luminance(blended), luminance(background))
                  const dark = Math.min(luminance(blended), luminance(background))
                  const ratio = (light + 0.05) / (dark + 0.05)
                  const fontSize = Number.parseFloat(style.fontSize || '0')
                  const fontWeight = Number.parseFloat(style.fontWeight || '400')
                  const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700)
                  const threshold = large ? largeThreshold : normalThreshold
                  if (ratio + 0.005 < threshold) {
                    violations.push({
                      text: text.length > 48 ? `${text.slice(0, 48)}…` : text,
                      tag,
                      className: typeof element.className === 'string' ? element.className : '',
                      ratio,
                      fontSize,
                      fontWeight,
                      color: style.color,
                      background: `rgb(${background[0]}, ${background[1]}, ${background[2]})`
                    })
                  }
                }
              }
            }
          }
        }
        if (current.firstChild !== null) {
          visit(current.firstChild)
        }
      }
    }

    visit(root.firstChild)
    return violations.sort((a, b) => a.ratio - b.ratio)
  }, evaluated)
}

/** 违规列表 → 可读断言消息（Playwright expect 第二参数）。 */
export function formatContrastViolations(violations: readonly TextContrastViolation[]): string {
  if (violations.length === 0) {
    return 'no violations'
  }
  return violations
    .map(
      (item) =>
        `${item.ratio.toFixed(2)}:1 ${item.fontSize}px/${item.fontWeight} ` +
        `${item.tag}.${item.className.split(' ').filter(Boolean).join('.')} ` +
        `fg=${item.color} bg=${item.background} text="${item.text}"`
    )
    .join('\n')
}
