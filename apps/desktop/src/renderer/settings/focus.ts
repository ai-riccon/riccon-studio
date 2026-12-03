/**
 * 005 T044 设置模态焦点编排（FR-038(a)/US5-AC5；converge R1 发现 1）。
 *
 * rc-dialog 的 Esc 监听挂在 `.ant-modal-wrap` 的 keydown 上，只有焦点位于对话框内
 * 才能收到按键；打开后若焦点停留在触发按钮（齿轮/菜单触发的先前元素），Esc 不会关闭。
 * 因此打开后必须把焦点移入对话框（导航首项或容器），关闭后回到打开前的元素。
 *
 * 纯逻辑（鸭式接口）便于 node 单测；DOM 接线在 SettingsModal 的 useEffect。
 */

export interface FocusTarget {
  focus?: (options?: { preventScroll?: boolean }) => void
  /** 方法签名（双变）便于 DOM Element/HTMLElement 直接传入。 */
  contains?(node: unknown): boolean
  querySelector?(selector: string): FocusTarget | null
  isConnected?: boolean
}

/**
 * 打开后应聚焦的目标：
 * - 焦点已在对话框内（rc-dialog 已聚焦哨兵）→ null（不抢焦点）；
 * - 否则导航首项（data-settings-nav-item）；无导航项时回退对话框容器。
 */
export function planSettingsFocusOnOpen(
  container: FocusTarget | null,
  activeElement: FocusTarget | null
): FocusTarget | null {
  if (container === null) {
    return null
  }
  if (activeElement !== null && container.contains?.(activeElement) === true) {
    return null
  }
  return container.querySelector?.('[data-settings-nav-item]') ?? container
}

/**
 * 关闭后应恢复焦点：打开前的元素仍挂载时返回它；已卸载（isConnected=false）→ null。
 */
export function planSettingsFocusOnClose(restoreTarget: FocusTarget | null): FocusTarget | null {
  if (restoreTarget === null) {
    return null
  }
  if (restoreTarget.isConnected === false) {
    return null
  }
  return restoreTarget
}
