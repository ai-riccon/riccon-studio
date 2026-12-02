import { describe, expect, it } from 'vitest'
import {
  WORKBENCH,
  canExpandSidebar,
  computeWorkbenchLayout,
  describeLayout,
  type WorkbenchInput
} from '../layout'

/**
 * 005 T004 工作台布局纯函数（contracts/ui-contract.md §2、data-model §4.1）：
 * 六档断点边界（1784/1560/1464/1248/1000/1024）、主页/预览/手动覆盖与覆盖式文件树。
 */

const canvas: WorkbenchInput = { previewActive: false, isHome: false }
const home: WorkbenchInput = { previewActive: false, isHome: true }
const preview: WorkbenchInput = { previewActive: true, isHome: false }

describe('WORKBENCH constants (data-model §1)', () => {
  it('exposes the 方案 A layout sizes', () => {
    expect(WORKBENCH.sidebarFull).toBe(264)
    expect(WORKBENCH.sidebarRail).toBe(48)
    expect(WORKBENCH.topbar).toBe(52)
    expect(WORKBENCH.contentMax).toBe(720)
    expect(WORKBENCH.chatMin).toBe(640)
    expect(WORKBENCH.preview).toBe(560)
    expect(WORKBENCH.previewMin).toBe(360)
    expect(WORKBENCH.previewBlock).toBe(1000)
    expect(WORKBENCH.fileTree).toBe(320)
    expect(WORKBENCH.context).toBe(320)
    expect(WORKBENCH.contextRail).toBe(40)
  })
})

describe('computeWorkbenchLayout — 预览态断点矩阵（UI contract §2）', () => {
  it('>=1784: four columns (sidebar full + preview 560 + tree column)', () => {
    const layout = computeWorkbenchLayout(1784, preview)
    expect(layout).toEqual({
      sidebarMode: 'full',
      contextOpen: false,
      previewWidth: 560,
      fileTreeMode: 'column',
      canPreview: true
    })
  })

  it('1560..1783: file tree hidden, preview 560 (chat >=736)', () => {
    expect(computeWorkbenchLayout(1560, preview)).toEqual({
      sidebarMode: 'full',
      contextOpen: false,
      previewWidth: 560,
      fileTreeMode: 'hidden',
      canPreview: true
    })
    // 上界：1783 仍属本档（边界值属于右侧区间）
    expect(computeWorkbenchLayout(1783, preview).fileTreeMode).toBe('hidden')
  })

  it('1464..1559: file tree hidden, preview 560 (chat 640..735)', () => {
    expect(computeWorkbenchLayout(1464, preview)).toEqual({
      sidebarMode: 'full',
      contextOpen: false,
      previewWidth: 560,
      fileTreeMode: 'hidden',
      canPreview: true
    })
    // 1559 仍属本档；1560 起会话 ≥736（文件树仍收起）
    expect(computeWorkbenchLayout(1559, preview).sidebarMode).toBe('full')
    expect(computeWorkbenchLayout(1560, preview).fileTreeMode).toBe('hidden')
  })

  it('1248..1463: sidebar rail 48, preview 560', () => {
    expect(computeWorkbenchLayout(1248, preview)).toEqual({
      sidebarMode: 'rail',
      contextOpen: false,
      previewWidth: 560,
      fileTreeMode: 'hidden',
      canPreview: true
    })
    expect(computeWorkbenchLayout(1463, preview).sidebarMode).toBe('rail')
    // 1464 起回到 full（右侧区间）
    expect(computeWorkbenchLayout(1464, preview).sidebarMode).toBe('full')
  })

  it('1000..1247: sidebar hidden, preview clamp(360, width-640, 560)', () => {
    expect(computeWorkbenchLayout(1000, preview)).toEqual({
      sidebarMode: 'hidden',
      contextOpen: false,
      previewWidth: 360,
      fileTreeMode: 'hidden',
      canPreview: true
    })
    // width-640 落在 clamp 区间内：1100-640=460
    expect(computeWorkbenchLayout(1100, preview).previewWidth).toBe(460)
    // 1200-640=560 恰好到达上限
    expect(computeWorkbenchLayout(1200, preview).previewWidth).toBe(560)
    expect(computeWorkbenchLayout(1247, preview).previewWidth).toBe(560)
    expect(computeWorkbenchLayout(1000, preview).canPreview).toBe(true)
  })

  it('<1000: preview blocked (null width) and falls back to canvas layout', () => {
    const layout = computeWorkbenchLayout(999, preview)
    expect(layout.previewWidth).toBeNull()
    expect(layout.canPreview).toBe(false)
    expect(layout.fileTreeMode).toBe('hidden')
    expect(layout.sidebarMode).toBe('hidden')
    expect(layout.contextOpen).toBe(false)
  })
})

describe('computeWorkbenchLayout — 非预览态与主页（UI contract §2）', () => {
  it('>=1280: sidebar full, context open for chat but closed on home', () => {
    expect(computeWorkbenchLayout(1280, canvas)).toEqual({
      sidebarMode: 'full',
      contextOpen: true,
      previewWidth: null,
      fileTreeMode: 'hidden',
      canPreview: true
    })
    expect(computeWorkbenchLayout(1280, home).contextOpen).toBe(false)
  })

  it('1024..1279: sidebar full, context rail (closed)', () => {
    expect(computeWorkbenchLayout(1024, canvas)).toEqual({
      sidebarMode: 'full',
      contextOpen: false,
      previewWidth: null,
      fileTreeMode: 'hidden',
      canPreview: true
    })
    expect(computeWorkbenchLayout(1279, canvas).contextOpen).toBe(false)
  })

  it('<1024: sidebar hidden, context closed (960 window baseline)', () => {
    expect(computeWorkbenchLayout(960, canvas)).toEqual({
      sidebarMode: 'hidden',
      contextOpen: false,
      previewWidth: null,
      fileTreeMode: 'hidden',
      canPreview: false
    })
    expect(computeWorkbenchLayout(1023, canvas).sidebarMode).toBe('hidden')
    expect(computeWorkbenchLayout(1023, canvas).canPreview).toBe(true)
  })
})

describe('computeWorkbenchLayout — 手动覆盖与覆盖式文件树', () => {
  it('manual sidebar override wins over breakpoint derivation', () => {
    expect(
      computeWorkbenchLayout(1280, { ...canvas, manual: { sidebar: 'rail' } }).sidebarMode
    ).toBe('rail')
    expect(
      computeWorkbenchLayout(1280, { ...canvas, manual: { sidebar: 'hidden' } }).sidebarMode
    ).toBe('hidden')
    // null 表示不覆盖
    expect(
      computeWorkbenchLayout(960, { ...canvas, manual: { sidebar: null } }).sidebarMode
    ).toBe('hidden')
    expect(
      computeWorkbenchLayout(960, { ...canvas, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('full')
    // 预览态同样尊重手动侧栏（收缩方向）
    expect(
      computeWorkbenchLayout(1248, { ...preview, manual: { sidebar: 'hidden' } }).sidebarMode
    ).toBe('hidden')
    // 005 T046：预览态展开方向受断点约束（1248 时 full 会挤压出横向溢出 → 回退 rail）
    expect(
      computeWorkbenchLayout(1248, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('rail')
  })

  it('manual context override wins in canvas mode; preview mode keeps context closed', () => {
    expect(
      computeWorkbenchLayout(1280, { ...home, manual: { contextOpen: true } }).contextOpen
    ).toBe(true)
    expect(
      computeWorkbenchLayout(1280, { ...canvas, manual: { contextOpen: false } }).contextOpen
    ).toBe(false)
    expect(
      computeWorkbenchLayout(960, { ...canvas, manual: { contextOpen: true } }).contextOpen
    ).toBe(true)
    // null 表示不覆盖（主页默认 40 轨）
    expect(
      computeWorkbenchLayout(1280, { ...home, manual: { contextOpen: null } }).contextOpen
    ).toBe(false)
    // 预览态右栏仅文件树（FR-037(f)），上下文不占列
    expect(
      computeWorkbenchLayout(1920, { ...preview, manual: { contextOpen: true } }).contextOpen
    ).toBe(false)
  })

  it('treeOverlayOpen switches hidden tree to overlay below 1784 only', () => {
    const overlay = { ...preview, manual: { treeOverlayOpen: true } }
    expect(computeWorkbenchLayout(1280, overlay).fileTreeMode).toBe('overlay')
    expect(computeWorkbenchLayout(1560, overlay).fileTreeMode).toBe('overlay')
    // ≥1784 文件树常驻列，覆盖层不适用
    expect(computeWorkbenchLayout(1784, overlay).fileTreeMode).toBe('column')
    // 未打开预览时无覆盖树
    expect(
      computeWorkbenchLayout(1280, { ...canvas, manual: { treeOverlayOpen: true } }).fileTreeMode
    ).toBe('hidden')
    // <1000 禁止预览时覆盖树也不出现
    expect(
      computeWorkbenchLayout(960, { ...preview, manual: { treeOverlayOpen: true } }).fileTreeMode
    ).toBe('hidden')
  })
})

describe('computeWorkbenchLayout — 预览态手动展开护栏（T046，NFR-014）', () => {
  it('1248/1280 preview: manual full falls back to rail (264+640+560 > viewport)', () => {
    expect(
      computeWorkbenchLayout(1248, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('rail')
    expect(
      computeWorkbenchLayout(1280, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('rail')
    expect(
      computeWorkbenchLayout(1463, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('rail')
  })

  it('1024 preview: manual full/rail fall back to hidden (sidebar hidden below 1248)', () => {
    expect(
      computeWorkbenchLayout(1024, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('hidden')
    expect(
      computeWorkbenchLayout(1024, { ...preview, manual: { sidebar: 'rail' } }).sidebarMode
    ).toBe('hidden')
    expect(
      computeWorkbenchLayout(1200, { ...preview, manual: { sidebar: 'rail' } }).sidebarMode
    ).toBe('hidden')
  })

  it('>=1464 preview: manual full stays full (fits 264+640+560)', () => {
    expect(
      computeWorkbenchLayout(1464, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('full')
    expect(
      computeWorkbenchLayout(1560, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('full')
    expect(
      computeWorkbenchLayout(1920, { ...preview, manual: { sidebar: 'full' } }).sidebarMode
    ).toBe('full')
  })

  it('canExpandSidebar blocks expansion only in preview below 1464', () => {
    expect(canExpandSidebar(1248, true)).toBe(false)
    expect(canExpandSidebar(1280, true)).toBe(false)
    expect(canExpandSidebar(1024, true)).toBe(false)
    expect(canExpandSidebar(1463, true)).toBe(false)
    expect(canExpandSidebar(1464, true)).toBe(true)
    expect(canExpandSidebar(1920, true)).toBe(true)
    // 非预览态不受限（画布态 960 仍可展开）
    expect(canExpandSidebar(960, false)).toBe(true)
  })
})

describe('describeLayout — E2E data-* 标记（UI contract §3)', () => {
  it('serializes the layout into data attributes', () => {
    expect(describeLayout(computeWorkbenchLayout(1920, preview))).toEqual({
      'data-layout-sidebar': 'full',
      'data-context-open': 'false',
      'data-preview-open': 'true',
      'data-preview-width': '560',
      'data-file-tree-mode': 'column',
      'data-can-preview': 'true'
    })
    expect(describeLayout(computeWorkbenchLayout(1280, home))).toEqual({
      'data-layout-sidebar': 'full',
      'data-context-open': 'false',
      'data-preview-open': 'false',
      'data-preview-width': '0',
      'data-file-tree-mode': 'hidden',
      'data-can-preview': 'true'
    })
    expect(describeLayout(computeWorkbenchLayout(960, preview))).toMatchObject({
      'data-preview-open': 'false',
      'data-preview-width': '0',
      'data-can-preview': 'false'
    })
  })
})
