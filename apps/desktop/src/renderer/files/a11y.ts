/**
 * 004 T026 文件面板可访问性辅助（FR-016(k)；architecture §可访问性与响应式）：
 * - Esc 返回/关闭预览：焦点常在文件树/搜索框，需窗口级键盘监听
 * - 忽略已消费事件、输入法组合、带修饰键与打开中的 AntD 浮层（菜单/对话框自行处理 Esc）
 * - 纯函数（DOM 查询经结构类型注入），可在 node 环境单测；真实接线在 App.tsx
 */

export interface EscapeLikeEvent {
  key: string
  defaultPrevented?: boolean
  isComposing?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}

export interface EscapeCloseOptions {
  /** 有打开中的 AntD 浮层（菜单/对话框/下拉/抽屉）时让位给浮层自身的 Esc 处理。 */
  overlayOpen?: boolean
}

/** 是否应将本次按键解释为「关闭预览」。 */
export function shouldClosePreviewOnEscape(
  event: EscapeLikeEvent,
  options: EscapeCloseOptions = {}
): boolean {
  if (event.key !== 'Escape') {
    return false
  }
  if (event.defaultPrevented === true || event.isComposing === true) {
    return false
  }
  if (
    event.altKey === true ||
    event.ctrlKey === true ||
    event.metaKey === true ||
    event.shiftKey === true
  ) {
    return false
  }
  if (options.overlayOpen === true) {
    return false
  }
  return true
}

/** document 查询最小面（SSR/测试可注入 null）。 */
export interface DocumentQuery {
  querySelector(selector: string): unknown
}

const OPEN_OVERLAY_SELECTOR = [
  '.ant-dropdown:not(.ant-dropdown-hidden)',
  '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
  '.ant-modal-wrap',
  '.ant-drawer-open'
].join(', ')

/** 当前 DOM 是否存在打开中的 AntD 浮层。 */
export function hasOpenAntdOverlay(
  doc: DocumentQuery | null | undefined
): boolean {
  if (doc === null || doc === undefined || typeof doc.querySelector !== 'function') {
    return false
  }
  try {
    return doc.querySelector(OPEN_OVERLAY_SELECTOR) !== null
  } catch {
    // 非 DOM 环境/选择器异常：按无浮层处理（Esc 关闭预览仍是安全默认）
    return false
  }
}
