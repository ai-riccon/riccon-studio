import {
  AppstoreOutlined,
  CloseOutlined,
  LeftOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  RightOutlined,
  SettingOutlined
} from '@ant-design/icons'
import { Alert, Button, Spin, Tooltip, Typography } from 'antd'
import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { EngineRuntimeState, RError } from '@riccon/shared'
import EmptyState from '../sessions/EmptyState'
import { zhCN } from '../i18n/zh-CN'
import {
  canExpandSidebar,
  computeWorkbenchLayout,
  describeLayout,
  type SidebarMode
} from './layout'
import WorkbenchTopbar, {
  type WorkbenchBreadcrumb,
  type WorkbenchSessionStatus
} from './WorkbenchTopbar'

/**
 * 工作台骨架：
 * - 005 T041：侧栏全高 + 主区列（52px 顶栏 + workarea）；顶栏不横跨侧栏
 * - 005 T022：使用 computeWorkbenchLayout —— 预览态四栏（侧栏｜会话≥640｜预览 560｜文件树 320）；
 *   会话列始终挂载且可见（不再 hidden）；<1784 顶栏面板开关打开 320 覆盖式文件树；
 *   <1000 禁止预览（由 useFiles 守门；已打开缩窗经 onPreviewTooNarrow 关闭并提示）
 * - 004：非预览态右栏视图 context|files 保留（侧栏底部工作空间卡由装配层注入）
 * - 纯展示组件（SSR 可测）；不展示未实现能力入口；不使用 Qoder 素材
 */

export type SidePanelView = 'context' | 'files'

export interface AppShellProps {
  engineState: EngineRuntimeState | null
  engineLoading?: boolean
  engineError?: RError | null
  restarting?: boolean
  onRestart?: () => void
  onOpenSettings: () => void
  sidebar?: ReactNode
  chat?: ReactNode
  context?: ReactNode
  /** 侧栏底部工作空间卡（WorkspaceSwitcher）。 */
  workspaceCard?: ReactNode
  /** 顶栏面包屑（工作空间 / 会话）。 */
  breadcrumb?: WorkbenchBreadcrumb
  /** 顶栏会话状态胶囊（无活动会话时省略）。 */
  sessionStatus?: WorkbenchSessionStatus | null
  /** 主页默认上下文 40 轨（UI contract §2；可手动展开）。 */
  isHome?: boolean
  /** 非预览态右栏视图（缺省 context）。 */
  sidePanelView?: SidePanelView
  /** 文件树内容（FilePanel；四栏列或覆盖层复用）。 */
  files?: ReactNode
  /** 预览列内容（FilePreview）。 */
  filePreview?: ReactNode
  /** 预览是否激活（会话列保持可见；四栏/断点由 layout.ts 计算）。 */
  previewActive?: boolean
  /** 非预览态顶栏面板开关（切上下文/文件视图）。 */
  onToggleFiles?: () => void
  /** 005 T022：预览已打开但视口 <1000 时回调（App 关闭预览并提示）。 */
  onPreviewTooNarrow?: () => void
  /** 005 T022：文件选择令牌 +1 时关闭覆盖式文件树（App 在选中文件后递增）。 */
  treeOverlayCloseToken?: number
}

/** 兼容导出（002/004 测试与旧装配）：非预览态三栏断点口径保持不变。 */
export interface ResponsiveLayout {
  sidebarOpen: boolean
  contextOpen: boolean
}

export function computeResponsiveLayout(width: number): ResponsiveLayout {
  if (width >= 1280) {
    return { sidebarOpen: true, contextOpen: true }
  }
  if (width >= 1024) {
    return { sidebarOpen: true, contextOpen: false }
  }
  return { sidebarOpen: false, contextOpen: false }
}

function readViewportWidth(): number {
  const width = (globalThis as { innerWidth?: number }).innerWidth
  return typeof width === 'number' && width > 0 ? width : 1280
}

type EngineTone = 'ready' | 'processing' | 'error' | 'default'

function describeEngine(
  state: EngineRuntimeState | null,
  loading: boolean
): { tone: EngineTone; text: string } {
  if (loading) {
    return { tone: 'processing', text: '正在获取引擎状态' }
  }
  if (state === null) {
    return { tone: 'default', text: '引擎状态未知' }
  }
  switch (state.status) {
    case 'ready':
      return {
        tone: 'ready',
        text: state.version !== undefined ? `引擎就绪（v${state.version}）` : '引擎就绪'
      }
    case 'starting':
      return { tone: 'processing', text: '引擎启动中…' }
    case 'failed':
      return { tone: 'error', text: '引擎启动失败' }
    default:
      return { tone: 'default', text: '引擎未运行' }
  }
}

function SidebarPlaceholder(): React.JSX.Element {
  return (
    <div className="ric-sidebar__placeholder">
      <EmptyState
        title="尚无工作空间"
        description="打开本地目录开始使用"
        action={
          <Tooltip title="工作空间能力将在后续批次开放">
            <Button type="primary" size="small" disabled>
              打开工作空间
            </Button>
          </Tooltip>
        }
      />
    </div>
  )
}

const CONTEXT_SECTIONS = ['会话概览', '待处理权限', '工具活动', '附件', '来源'] as const

function ContextPlaceholder(): React.JSX.Element {
  return (
    <div className="ric-context__placeholder">
      {CONTEXT_SECTIONS.map((title) => (
        <section key={title} className="ric-context__section">
          <header className="ric-context__section-header">
            <AppstoreOutlined className="ric-context__section-icon" />
            <span className="ric-context__section-title">{title}</span>
            <span className="ric-context__section-count">—</span>
          </header>
          <div className="ric-context__section-empty">将在后续批次展示</div>
        </section>
      ))}
    </div>
  )
}

function FilesPlaceholder(): React.JSX.Element {
  return (
    <div className="ric-context__placeholder">
      <EmptyState title="工作区文件" description="打开工作空间后浏览与预览文件" />
    </div>
  )
}

interface MinimalEvent {
  key?: string
  target?: unknown
  preventDefault?(): void
}

function contains(ref: { current: unknown }, target: unknown): boolean {
  const element = ref.current as { contains?(node: unknown): boolean } | null
  return element?.contains?.(target) === true
}

export default function AppShell(props: AppShellProps): React.JSX.Element {
  const isHome = props.isHome === true
  const sidePanelView: SidePanelView = props.sidePanelView ?? 'context'
  const previewOpen =
    props.previewActive === true && props.filePreview !== undefined && props.filePreview !== null

  const [viewportWidth, setViewportWidth] = useState<number>(() => readViewportWidth())
  const [sidebarManual, setSidebarManual] = useState<SidebarMode | null>(null)
  const [contextManual, setContextManual] = useState<boolean | null>(null)
  const [treeOverlayOpen, setTreeOverlayOpen] = useState(false)
  const triggerRef = useRef<HTMLElement | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const narrowHandledRef = useRef(false)
  const overlayTokenRef = useRef(props.treeOverlayCloseToken ?? 0)

  const layout = computeWorkbenchLayout(viewportWidth, {
    previewActive: previewOpen,
    isHome,
    manual: {
      sidebar: sidebarManual,
      contextOpen: contextManual,
      treeOverlayOpen
    }
  })

  // 视口变化：width 驱动布局（rAF 非必需；React 批量渲染足够）
  useEffect(() => {
    const g = globalThis as {
      addEventListener?: (type: 'resize', listener: () => void) => void
      removeEventListener?: (type: 'resize', listener: () => void) => void
    }
    const onResize = (): void => setViewportWidth(readViewportWidth())
    g.addEventListener?.('resize', onResize)
    return () => {
      g.removeEventListener?.('resize', onResize)
    }
  }, [])

  // <1000 已打开预览：通知装配层关闭并提示（FR-037(g)/NFR-014）
  useEffect(() => {
    if (previewOpen && !layout.canPreview) {
      if (!narrowHandledRef.current) {
        narrowHandledRef.current = true
        props.onPreviewTooNarrow?.()
      }
    } else {
      narrowHandledRef.current = false
    }
  }, [previewOpen, layout.canPreview, props.onPreviewTooNarrow])

  // 覆盖树随布局失效（预览关闭 / 四栏列 / 无法预览）自动收起
  useEffect(() => {
    if (layout.fileTreeMode !== 'overlay' && treeOverlayOpen) {
      setTreeOverlayOpen(false)
    }
  }, [layout.fileTreeMode, treeOverlayOpen])

  // 选中文件后由 App 递增令牌关闭覆盖树（FR-037(c)）
  useEffect(() => {
    const token = props.treeOverlayCloseToken ?? 0
    if (token !== overlayTokenRef.current) {
      overlayTokenRef.current = token
      setTreeOverlayOpen(false)
    }
  }, [props.treeOverlayCloseToken])

  const closeOverlay = (focusTrigger: boolean): void => {
    setTreeOverlayOpen(false)
    if (focusTrigger) {
      const element = triggerRef.current as { focus?(): void } | null
      element?.focus?.()
    }
  }

  // 菜单/外部切换到文件视图时确保右栏展开（用户手动折叠仍生效）
  const previousSidePanelViewRef = useRef(sidePanelView)
  useEffect(() => {
    if (previousSidePanelViewRef.current === sidePanelView) {
      return
    }
    previousSidePanelViewRef.current = sidePanelView
    if (sidePanelView === 'files') {
      setContextManual(true)
    }
  }, [sidePanelView])

  // 覆盖树：Esc / 点击外部关闭（不阻塞会话交互：无全屏遮罩）
  useEffect(() => {
    if (!treeOverlayOpen) {
      return
    }
    const g = globalThis as {
      addEventListener?: (type: 'keydown' | 'mousedown', listener: (event: MinimalEvent) => void) => void
      removeEventListener?: (type: 'keydown' | 'mousedown', listener: (event: MinimalEvent) => void) => void
    }
    const onKeyDown = (event: MinimalEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault?.()
        closeOverlay(true)
      }
    }
    const onMouseDown = (event: MinimalEvent): void => {
      if (contains(overlayRef, event.target) || contains(triggerRef, event.target)) {
        return
      }
      closeOverlay(false)
    }
    g.addEventListener?.('keydown', onKeyDown)
    g.addEventListener?.('mousedown', onMouseDown)
    return () => {
      g.removeEventListener?.('keydown', onKeyDown)
      g.removeEventListener?.('mousedown', onMouseDown)
    }
  }, [treeOverlayOpen])

  const toggleSidebar = (): void => {
    // 005 T046：预览态宽度不足以容纳 264+会话≥640+预览宽时禁止展开（禁用入口 + 逻辑护栏）
    if (!canExpandSidebar(viewportWidth, previewOpen)) {
      return
    }
    setSidebarManual(layout.sidebarMode === 'full' ? 'hidden' : 'full')
  }

  const toggleTreeOverlay = (): void => {
    // 覆盖树仅在预览态且非四栏（<1784）可用；column 时文件树常驻无需切换
    if (!previewOpen || layout.fileTreeMode === 'column') {
      return
    }
    setTreeOverlayOpen((open) => !open)
  }

  const engine = describeEngine(props.engineState, props.engineLoading === true)
  const panelLabel = sidePanelView === 'files' ? '工作区文件' : '上下文'
  // 005 T046：预览态宽度不足以容纳展开侧栏时禁用入口（≥1464 仍可展开）
  const sidebarExpandable = canExpandSidebar(viewportWidth, previewOpen)
  const sidebarExpandBlockedReason = '预览打开时窗口宽度不足，请先关闭预览再展开侧栏'

  let chatBody: ReactNode
  if (props.engineLoading === true) {
    chatBody = (
      <div className="ric-chat__center">
        <Spin tip="正在获取引擎状态…">
          <div className="ric-chat__spin-anchor" />
        </Spin>
      </div>
    )
  } else if (
    props.engineState?.status === 'failed' ||
    (props.engineError !== null && props.engineError !== undefined)
  ) {
    const error = props.engineError ?? props.engineState?.error ?? null
    chatBody = (
      <div className="ric-chat__center">
        <Alert
          className="ric-chat__alert"
          type="error"
          showIcon
          message={error?.message ?? '引擎启动失败'}
          description="请确认安装完整性或调整引擎设置后重试；若问题持续，可查看诊断日志。"
          action={
            <Button danger type="primary" loading={props.restarting === true} onClick={props.onRestart}>
              重试
            </Button>
          }
        />
      </div>
    )
  } else if (props.engineState?.status === 'starting') {
    chatBody = (
      <div className="ric-chat__center">
        <Spin tip="引擎启动中，首次启动通常需要数秒…">
          <div className="ric-chat__spin-anchor" />
        </Spin>
      </div>
    )
  } else if (props.engineState?.status === 'ready') {
    chatBody =
      props.chat ?? (
        <EmptyState
          title="选择或新建会话开始对话"
          description="工作空间与会话能力已就绪"
        />
      )
  } else {
    chatBody = (
      <div className="ric-chat__center">
        <Typography.Text type="secondary">引擎当前未运行。</Typography.Text>
        <Button type="primary" loading={props.restarting === true} onClick={props.onRestart}>
          启动引擎
        </Button>
      </div>
    )
  }

  const dataAttributes = describeLayout(layout)
  const panelToggleHandler = previewOpen
    ? layout.fileTreeMode === 'column'
      ? undefined
      : toggleTreeOverlay
    : props.onToggleFiles
  const panelToggleLabel = previewOpen ? zhCN.layout.toggleFileTree : undefined
  const panelTogglePressed = previewOpen ? treeOverlayOpen : undefined

  return (
    <main
      className="ric-app"
      data-testid="app-shell"
      data-layout-sidebar={layout.sidebarMode}
    >
      <aside
        className="ric-sidebar"
        data-mode={layout.sidebarMode}
        data-open={layout.sidebarMode === 'full' ? 'true' : 'false'}
        aria-label="工作空间与会话"
      >
        {layout.sidebarMode === 'rail' ? (
          <div className="ric-sidebar__rail">
            <button
              type="button"
              className="ric-icon-button"
              aria-label="展开侧栏"
              aria-expanded={false}
              disabled={!sidebarExpandable}
              title={sidebarExpandable ? '展开侧栏' : sidebarExpandBlockedReason}
              onClick={toggleSidebar}
            >
              <MenuUnfoldOutlined />
            </button>
          </div>
        ) : null}
        {layout.sidebarMode === 'full' ? (
          <>
            <div className="ric-sidebar__header">
              <span className="ric-brand">
                <span className="ric-brand__mark" aria-hidden="true">
                  R
                </span>
                <span className="ric-brand__name">Riccon Studio</span>
              </span>
              <button
                type="button"
                className="ric-icon-button"
                aria-label="收起侧栏"
                aria-expanded={true}
                onClick={toggleSidebar}
              >
                <MenuFoldOutlined />
              </button>
            </div>
            <div className="ric-sidebar__body">{props.sidebar ?? <SidebarPlaceholder />}</div>
            <div className="ric-sidebar__footer">
              {props.workspaceCard !== undefined ? (
                <div className="ric-sidebar__workspace-card">{props.workspaceCard}</div>
              ) : null}
              <div className="ric-sidebar__engine">
                <span className={`ric-status ric-status--${engine.tone}`} role="status">
                  {engine.text}
                </span>
                <Tooltip title="设置">
                  <button
                    type="button"
                    className="ric-icon-button"
                    aria-label="设置"
                    onClick={props.onOpenSettings}
                  >
                    <SettingOutlined />
                  </button>
                </Tooltip>
              </div>
            </div>
          </>
        ) : null}
      </aside>

      {/* 005 T041：顶栏仅占主区，不横跨侧栏 */}
      <div className="ric-main">
        <WorkbenchTopbar
          breadcrumb={props.breadcrumb ?? { workspace: null, session: null }}
          sidebarCollapsed={layout.sidebarMode === 'hidden'}
          onToggleSidebar={toggleSidebar}
          sidebarExpandDisabled={!sidebarExpandable}
          sidebarExpandDisabledReason={sidebarExpandBlockedReason}
          onToggleFiles={panelToggleHandler}
          sidePanelView={sidePanelView}
          sessionStatus={props.sessionStatus ?? null}
          panelToggleLabel={panelToggleLabel}
          panelTogglePressed={panelTogglePressed}
          panelToggleRef={triggerRef}
        />

        <div className="ric-workspace" {...dataAttributes}>
          {/* 会话列：始终挂载且可见（预览打开也不再 hidden；FR-037(a)） */}
          <section className="ric-chat" aria-label="对话区" data-testid="chat-column">
            <div className="ric-chat__body">{chatBody}</div>
          </section>

          {previewOpen && layout.previewWidth !== null ? (
            <section
              className="ric-chat__preview"
              aria-label="文件预览"
              data-testid="preview-column"
              style={{ width: `${layout.previewWidth}px` }}
            >
              {props.filePreview}
              {layout.fileTreeMode === 'overlay' && treeOverlayOpen ? (
                <div
                  className="ric-file-tree-overlay"
                  data-testid="file-tree-overlay"
                  role="dialog"
                  aria-label={zhCN.layout.fileTree}
                  ref={overlayRef}
                  tabIndex={-1}
                >
                  <div className="ric-file-tree-overlay__header">
                    <span>{zhCN.layout.fileTree}</span>
                    <button
                      type="button"
                      className="ric-icon-button"
                      aria-label="关闭文件树"
                      onClick={() => closeOverlay(true)}
                    >
                      <CloseOutlined />
                    </button>
                  </div>
                  <div className="ric-file-tree-overlay__body">
                    {props.files ?? <FilesPlaceholder />}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {previewOpen && layout.fileTreeMode === 'column' ? (
            <aside
              className="ric-context ric-context--files ric-file-tree-column"
              aria-label={zhCN.layout.fileTree}
              data-testid="file-tree-column"
            >
              <div className="ric-context__header">
                <span className="ric-context__title">{zhCN.layout.fileTree}</span>
              </div>
              <div className="ric-context__body">{props.files ?? <FilesPlaceholder />}</div>
            </aside>
          ) : null}

          {!previewOpen ? (
            <aside
              className={`ric-context${sidePanelView === 'files' ? ' ric-context--files' : ''}`}
              data-open={layout.contextOpen ? 'true' : 'false'}
              aria-label={sidePanelView === 'files' ? '工作区文件面板' : '上下文面板'}
            >
              {layout.contextOpen ? (
                <>
                  <div className="ric-context__header">
                    <span className="ric-context__title">{panelLabel}</span>
                    <button
                      type="button"
                      className="ric-icon-button"
                      aria-label={
                        sidePanelView === 'files' ? '收起工作区文件面板' : '收起上下文面板'
                      }
                      aria-expanded={true}
                      onClick={() => setContextManual(false)}
                    >
                      <RightOutlined />
                    </button>
                  </div>
                  <div className="ric-context__body">
                    {sidePanelView === 'files'
                      ? (props.files ?? <FilesPlaceholder />)
                      : (props.context ?? <ContextPlaceholder />)}
                  </div>
                </>
              ) : (
                <div className="ric-context__rail">
                  <button
                    type="button"
                    className="ric-context__rail-toggle"
                    data-testid="context-rail-toggle"
                    aria-label={
                      sidePanelView === 'files' ? '展开工作区文件面板' : '展开上下文面板'
                    }
                    aria-expanded={false}
                    title={
                      sidePanelView === 'files' ? '展开工作区文件面板' : '展开上下文面板'
                    }
                    onClick={() => setContextManual(true)}
                  >
                    <LeftOutlined />
                  </button>
                  <span className="ric-context__rail-label" aria-hidden="true">
                    {panelLabel}
                  </span>
                </div>
              )}
            </aside>
          ) : null}
        </div>
      </div>
    </main>
  )
}
