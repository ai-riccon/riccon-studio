import {
  AppstoreOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlusOutlined,
  RightOutlined,
  SettingOutlined
} from '@ant-design/icons'
import { Alert, Button, Empty, Spin, Tooltip, Typography } from 'antd'
import React, { useState, type ReactNode } from 'react'
import type { EngineRuntimeState, RError } from '@riccon/shared'

/**
 * 002 三栏工作台骨架（T015，FR-034；.sdd/architecture.md §UI/UX 设计基线）：
 * - 顶栏（品牌 + 引擎状态 + 设置入口，保留 001 能力）+ 左栏（工作空间/会话占位）
 *   + 中栏（对话画布）+ 右栏（上下文面板占位：概览/权限/工具活动/附件/来源）
 * - 1024–1279 右栏折叠、<1024 侧栏可收起（初始折叠由装配层按视口决定；T039 完善交互记忆）
 * - 纯展示组件（SSR 可测）；不展示未实现能力入口；不使用 Qoder 素材
 */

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

function matchesMedia(query: string): boolean {
  const matcher = (globalThis as { matchMedia?: (value: string) => { matches: boolean } })
    .matchMedia
  if (typeof matcher !== 'function') {
    return false
  }
  try {
    return matcher(query).matches
  } catch {
    return false
  }
}

function isNarrowViewport(): boolean {
  return matchesMedia('(max-width: 1023px)')
}

function isCompactViewport(): boolean {
  return matchesMedia('(max-width: 1279px)')
}

function SidebarPlaceholder(): React.JSX.Element {
  return (
    <div className="ric-sidebar__placeholder">
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={<span className="ric-sidebar__empty-title">尚无工作空间</span>}
      >
        <Tooltip title="工作空间能力将在后续批次开放">
          <Button type="primary" disabled>
            打开工作空间
          </Button>
        </Tooltip>
      </Empty>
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

function ChatEmpty(): React.JSX.Element {
  return (
    <div className="ric-chat__empty">
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={<span className="ric-chat__empty-title">选择或新建会话开始对话</span>}
      />
      <Typography.Paragraph type="secondary" className="ric-chat__empty-hint">
        工作空间与会话能力将在后续批次接入。
      </Typography.Paragraph>
    </div>
  )
}

export default function AppShell(props: AppShellProps): React.JSX.Element {
  const [sidebarOpen, setSidebarOpen] = useState(() => !isNarrowViewport())
  const [contextOpen, setContextOpen] = useState(() => !isCompactViewport())

  const engine = describeEngine(props.engineState, props.engineLoading === true)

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
    chatBody = props.chat ?? <ChatEmpty />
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
    <main className="ric-app">
      <header className="ric-topbar">
        <div className="ric-topbar__brand">
          <button
            type="button"
            className="ric-icon-button"
            aria-label={sidebarOpen ? '收起侧栏' : '展开侧栏'}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
          </button>
          <span className="ric-brand">Riccon Studio</span>
          <span className="ric-brand__subtitle">企业 Agent 客户端</span>
        </div>
        <div className="ric-topbar__actions">
          <span className={`ric-status ric-status--${engine.tone}`} role="status">
            {engine.text}
          </span>
          <Button size="small" icon={<SettingOutlined />} onClick={props.onOpenSettings}>
            设置
          </Button>
        </div>
      </header>

      <div className="ric-workspace">
        <aside
          className="ric-sidebar"
          data-open={sidebarOpen ? 'true' : 'false'}
          aria-label="工作空间与会话"
        >
          <div className="ric-sidebar__header">
            <span className="ric-sidebar__title">工作空间</span>
            <Tooltip title="新建会话将在后续批次开放">
              <Button
                size="small"
                type="text"
                disabled
                icon={<PlusOutlined />}
                aria-label="新建会话（暂不可用）"
              />
            </Tooltip>
          </div>
          <div className="ric-sidebar__body">{props.sidebar ?? <SidebarPlaceholder />}</div>
        </aside>

        <section className="ric-chat" aria-label="对话区">
          {chatBody}
        </section>

        <aside
          className="ric-context"
          data-open={contextOpen ? 'true' : 'false'}
          aria-label="上下文面板"
        >
          <div className="ric-context__header">
            <span className="ric-context__title">上下文</span>
            <button
              type="button"
              className="ric-icon-button"
              aria-label={contextOpen ? '收起上下文面板' : '展开上下文面板'}
              onClick={() => setContextOpen((open) => !open)}
            >
              <RightOutlined rotate={contextOpen ? 0 : 180} />
            </button>
          </div>
          {contextOpen ? <div className="ric-context__body">{props.context ?? <ContextPlaceholder />}</div> : null}
        </aside>
      </div>
    </main>
  )
}
