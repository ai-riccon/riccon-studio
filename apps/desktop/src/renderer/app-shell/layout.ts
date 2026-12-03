/**
 * 005 工作台布局纯函数（data-model §4.1、contracts/ui-contract.md §2、research R1）。
 *
 * 断点口径（预览打开时，边界值属于右侧区间）：
 * - `>=1784`：侧栏 264 + 会话 ≥640 + 预览 560 + 文件树 320（四栏）
 * - `1560–1783`：收文件树（会话 ≥736），预览 560
 * - `1464–1559`：收文件树（会话 640–735），预览 560
 * - `1248–1463`：侧栏 48 窄轨 + 预览 560
 * - `1000–1247`：侧栏隐藏 + 预览 clamp(360, width-640, 560)
 * - `<1000`：禁止打开预览（已打开则关闭），预览宽 null
 *
 * 非预览态：`>=1280` 上下文 320（主页默认 40 轨）；`1024–1279` 上下文收起；
 * `<1024` 侧栏隐藏 + 上下文收起。手动开合（sidebar/context）优先于断点推导，
 * 覆盖式文件树（treeOverlayOpen）仅适用于预览态且宽度不足四栏（<1784）。
 */

export const WORKBENCH = {
  topbar: 52,
  sidebarFull: 264,
  sidebarRail: 48,
  contentMax: 720,
  chatMin: 640,
  preview: 560,
  previewMin: 360,
  previewBlock: 1000,
  fileTree: 320,
  context: 320,
  contextRail: 40,
  breakpoints: {
    fourColumn: 1784,
    wide: 1560,
    mid: 1464,
    rail: 1248,
    previewBlock: 1000,
    contextOpen: 1280,
    sidebarCollapse: 1024
  }
} as const

export type SidebarMode = 'full' | 'rail' | 'hidden'
export type FileTreeMode = 'column' | 'overlay' | 'hidden'

/** 手动开合覆盖（当前会话内记忆，不跨重启持久化）；null/undefined 表示不覆盖。 */
export interface WorkbenchManualInput {
  sidebar?: SidebarMode | null
  contextOpen?: boolean | null
  treeOverlayOpen?: boolean
}

export interface WorkbenchInput {
  previewActive: boolean
  isHome: boolean
  manual?: WorkbenchManualInput
}

export interface WorkbenchLayout {
  sidebarMode: SidebarMode
  contextOpen: boolean
  /** 预览列宽；null 表示未打开或视口 <1000 禁止预览。 */
  previewWidth: number | null
  fileTreeMode: FileTreeMode
  canPreview: boolean
}

/** E2E data-* 标记（contracts/ui-contract.md §3）。 */
export interface WorkbenchDataAttributes {
  'data-layout-sidebar': SidebarMode
  'data-context-open': 'true' | 'false'
  'data-preview-open': 'true' | 'false'
  'data-preview-width': string
  'data-file-tree-mode': FileTreeMode
  'data-can-preview': 'true' | 'false'
}

function previewSidebar(width: number): SidebarMode {
  if (width >= WORKBENCH.breakpoints.mid) {
    return 'full'
  }
  if (width >= WORKBENCH.breakpoints.rail) {
    return 'rail'
  }
  return 'hidden'
}

function canvasSidebar(width: number): SidebarMode {
  return width >= WORKBENCH.breakpoints.sidebarCollapse ? 'full' : 'hidden'
}

const SIDEBAR_RANK: Record<SidebarMode, number> = { hidden: 0, rail: 1, full: 2 }

/**
 * 005 T046：预览态侧栏展开护栏（NFR-014/FR-037(b)）。
 * 预览打开时展开侧栏不得挤压会话/预览产生横向溢出：
 * - full 需 264+640+560=1464（`breakpoints.mid`）；低于此仅允许收缩（rail/hidden）；
 * - rail 需 48+640+560=1248，低于此仅 hidden。
 * 非预览态不受限（画布态由既有断点/手动语义决定）。
 */
export function canExpandSidebar(width: number, previewOpen: boolean): boolean {
  if (!previewOpen) {
    return true
  }
  return Number.isFinite(width) && width >= WORKBENCH.breakpoints.mid
}

/** 手动侧栏不得比断点推导更「展开」（预览态）；收缩方向始终允许。 */
function resolveSidebarMode(
  base: SidebarMode,
  manual: SidebarMode | null | undefined,
  previewOpen: boolean
): SidebarMode {
  if (manual === null || manual === undefined) {
    return base
  }
  if (previewOpen && SIDEBAR_RANK[manual] > SIDEBAR_RANK[base]) {
    return base
  }
  return manual
}

/** 预览列宽：≥1248 固定 560；1000–1247 clamp(360, width-640, 560)。 */
function previewWidthFor(width: number): number {
  if (width >= WORKBENCH.breakpoints.rail) {
    return WORKBENCH.preview
  }
  return Math.max(
    WORKBENCH.previewMin,
    Math.min(WORKBENCH.preview, width - WORKBENCH.chatMin)
  )
}

export function computeWorkbenchLayout(width: number, input: WorkbenchInput): WorkbenchLayout {
  const safeWidth = Number.isFinite(width) ? Math.max(0, width) : 0
  const canPreview = safeWidth >= WORKBENCH.breakpoints.previewBlock
  const previewOpen = input.previewActive && canPreview

  const baseSidebar = previewOpen ? previewSidebar(safeWidth) : canvasSidebar(safeWidth)
  const sidebarMode = resolveSidebarMode(baseSidebar, input.manual?.sidebar, previewOpen)

  let contextOpen: boolean
  if (previewOpen) {
    // 预览态右栏仅文件树（FR-037(f)），上下文面板不占列
    contextOpen = false
  } else if (typeof input.manual?.contextOpen === 'boolean') {
    contextOpen = input.manual.contextOpen
  } else {
    contextOpen = safeWidth >= WORKBENCH.breakpoints.contextOpen && !input.isHome
  }

  const previewWidth = previewOpen ? previewWidthFor(safeWidth) : null

  let fileTreeMode: FileTreeMode = 'hidden'
  if (previewOpen) {
    if (safeWidth >= WORKBENCH.breakpoints.fourColumn) {
      fileTreeMode = 'column'
    } else if (input.manual?.treeOverlayOpen === true) {
      fileTreeMode = 'overlay'
    }
  }

  return { sidebarMode, contextOpen, previewWidth, fileTreeMode, canPreview }
}

export function describeLayout(layout: WorkbenchLayout): WorkbenchDataAttributes {
  return {
    'data-layout-sidebar': layout.sidebarMode,
    'data-context-open': layout.contextOpen ? 'true' : 'false',
    'data-preview-open': layout.previewWidth !== null ? 'true' : 'false',
    'data-preview-width': String(layout.previewWidth ?? 0),
    'data-file-tree-mode': layout.fileTreeMode,
    'data-can-preview': layout.canPreview ? 'true' : 'false'
  }
}
