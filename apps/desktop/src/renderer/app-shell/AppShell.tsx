import {
  AppstoreOutlined,
  LeftOutlined,
  MenuFoldOutlined,
  RightOutlined,
  SettingOutlined
} from '@ant-design/icons'
import { Alert, Button, Spin, Tooltip, Typography } from 'antd'
import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { EngineRuntimeState, RError } from '@riccon/shared'
import EmptyState from '../sessions/EmptyState'
import WorkbenchTopbar, {
  type WorkbenchBreadcrumb,
  type WorkbenchSessionStatus
} from './WorkbenchTopbar'

/**
 * 002 三栏工作台骨架（T015，FR-034；.sdd/architecture.md §UI/UX 设计基线）：
 * - 005 T008：顶栏 52px 仅面包屑/状态胶囊/面板开关（WorkbenchTopbar）；
 *   品牌入侧栏头部；引擎状态/设置齿轮/工作空间卡入侧栏底部
 * - 左栏（工作空间/会话 + 底部工作空间卡） + 中栏（对话画布） + 右栏（上下文面板）
 * - 1024–1279 右栏折叠、<1024 侧栏可收起（初始折叠由装配层按视口决定）
 * - 纯展示组件（SSR 可测）；不展示未实现能力入口；不使用 Qoder 素材
 * - 004 T009/T017：右栏视图 context|files；中央画布文件预览主视图
 *   （对话画布保持挂载并隐藏 → 返回时滚动位置自然保留）；预览头部/返回动作由 FilePreview 承载
 *   （005 T022 将改为四栏共存）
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
  /** 005 T008：侧栏底部工作空间卡（WorkspaceSwitcher）。 */
  workspaceCard?: ReactNode
  /** 005 T008：顶栏面包屑（工作空间 / 会话）。 */
  breadcrumb?: WorkbenchBreadcrumb
  /** 005 T008：顶栏会话状态胶囊（无活动会话时省略）。 */
  sessionStatus?: WorkbenchSessionStatus | null
  /** 005 T015：主页默认上下文 40 轨（UI contract §2；可手动展开）。 */
  isHome?: boolean
  /** 004：右栏视图（缺省 context；由装配层控制）。 */
  sidePanelView?: SidePanelView
  /** 004：右栏「工作区文件」内容（FilePanel）。 */
  files?: ReactNode
  /** 004：中央画布文件预览内容（FilePreview；头部/返回动作由预览组件承载）。 */
  filePreview?: ReactNode
  /** 004：预览是否占据中央画布（对话画布隐藏但保持挂载）。 */
  previewActive?: boolean
  /** 004 T013：应用头部「工作区文件」入口（无工作空间也可切换查看引导）。 */
  onToggleFiles?: () => void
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

export interface ResponsiveLayout {
  sidebarOpen: boolean
  contextOpen: boolean
}

/** 断点口径（FR-034/FR-035）：≥1280 三栏常显；1024–1279 右栏折叠；<1024 侧栏可收起（默认收起）。 */
export function computeResponsiveLayout(width: number): ResponsiveLayout {
  if (width >= 1280) {
    return { sidebarOpen: true, contextOpen: true }
  }
  if (width >= 1024) {
    return { sidebarOpen: true, contextOpen: false }
  }
  return { sidebarOpen: false, contextOpen: false }
}

function viewportWidth(): number | null {
  const width = (globalThis as { innerWidth?: number }).innerWidth
  return typeof width === 'number' ? width : null
}

function initialPanelOpen(panel: keyof ResponsiveLayout): boolean {
  const width = viewportWidth()
  return width === null ? true : computeResponsiveLayout(width)[panel]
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

export default function AppShell(props: AppShellProps): React.JSX.Element {
  const isHome = props.isHome === true
  const [sidebarOpen, setSidebarOpen] = useState(() => initialPanelOpen('sidebarOpen'))
  const [contextOpen, setContextOpen] = useState(
    () => !isHome && initialPanelOpen('contextOpen')
  )
  const sidebarManualRef = useRef(false)
  const contextManualRef = useRef(false)

  // 响应式（FR-035）：跨断点自动折叠/展开；用户手动切换后在当前会话内记忆（不跨重启）
  // 005 T015：主页默认上下文 40 轨（FR-037(f)），手动展开仍生效
  useEffect(() => {
    const g = globalThis as {
      matchMedia?: (query: string) => {
        matches: boolean
        addEventListener?: (type: 'change', listener: () => void) => void
        removeEventListener?: (type: 'change', listener: () => void) => void
      }
      innerWidth?: number
    }
    if (typeof g.matchMedia !== 'function') {
      return
    }
    const queries = [g.matchMedia('(max-width: 1279px)'), g.matchMedia('(max-width: 1023px)')]
    const update = (): void => {
      const width = g.innerWidth ?? 1280
      const layout = computeResponsiveLayout(width)
      if (!sidebarManualRef.current) {
        setSidebarOpen(layout.sidebarOpen)
      }
      if (!contextManualRef.current) {
        setContextOpen(isHome ? false : layout.contextOpen)
      }
    }
    for (const query of queries) {
      query.addEventListener?.('change', update)
    }
    update()
    return () => {
      for (const query of queries) {
        query.removeEventListener?.('change', update)
      }
    }
  }, [isHome])

  const engine = describeEngine(props.engineState, props.engineLoading === true)
  const sidePanelView: SidePanelView = props.sidePanelView ?? 'context'
  const previewOpen =
    props.previewActive === true && props.filePreview !== undefined && props.filePreview !== null
  const panelLabel = sidePanelView === 'files' ? '工作区文件' : '上下文'

  // 004 T013：菜单事件/外部切换到文件视图时确保右栏展开（用户手动折叠仍生效）
  const previousSidePanelViewRef = useRef(sidePanelView)
  useEffect(() => {
    if (previousSidePanelViewRef.current === sidePanelView) {
      return
    }
    previousSidePanelViewRef.current = sidePanelView
    if (sidePanelView === 'files') {
      contextManualRef.current = true
      setContextOpen(true)
    }
  }, [sidePanelView])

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

  return (
    <main
      className="ric-app"
      data-testid="app-shell"
      data-layout-sidebar={sidebarOpen ? 'full' : 'hidden'}
    >
      <aside
        className="ric-sidebar"
        data-open={sidebarOpen ? 'true' : 'false'}
        aria-label="工作空间与会话"
      >
        {sidebarOpen ? (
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
              onClick={() => {
                sidebarManualRef.current = true
                setSidebarOpen(false)
              }}
            >
              <MenuFoldOutlined />
            </button>
          </div>
        ) : null}
        <div className="ric-sidebar__body">{props.sidebar ?? <SidebarPlaceholder />}</div>
        {sidebarOpen ? (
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
        ) : null}
      </aside>

      {/* 005 T041：顶栏仅占主区，不横跨侧栏（侧栏全高 + 主区列） */}
      <div className="ric-main">
        <WorkbenchTopbar
          breadcrumb={props.breadcrumb ?? { workspace: null, session: null }}
          sidebarCollapsed={!sidebarOpen}
          onToggleSidebar={() => {
            sidebarManualRef.current = true
            setSidebarOpen((open) => !open)
          }}
          onToggleFiles={props.onToggleFiles}
          sidePanelView={sidePanelView}
          sessionStatus={props.sessionStatus ?? null}
        />

        <div className="ric-workspace">
          <section className="ric-chat" aria-label="对话区">
            <div className="ric-chat__body" hidden={previewOpen}>
              {chatBody}
            </div>
            {previewOpen ? (
              <section className="ric-chat__preview" aria-label="文件预览">
                <div className="ric-chat__preview-body">{props.filePreview}</div>
              </section>
            ) : null}
          </section>

          <aside
            className={`ric-context${sidePanelView === 'files' ? ' ric-context--files' : ''}`}
            data-open={contextOpen ? 'true' : 'false'}
            aria-label={sidePanelView === 'files' ? '工作区文件面板' : '上下文面板'}
          >
            {contextOpen ? (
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
                    onClick={() => {
                      contextManualRef.current = true
                      setContextOpen(false)
                    }}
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
                  onClick={() => {
                    contextManualRef.current = true
                    setContextOpen(true)
                  }}
                >
                  <LeftOutlined />
                </button>
                <span className="ric-context__rail-label" aria-hidden="true">
                  {panelLabel}
                </span>
              </div>
            )}
          </aside>
        </div>
      </div>
    </main>
  )
}
