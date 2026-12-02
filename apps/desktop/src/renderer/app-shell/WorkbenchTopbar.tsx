import { FolderOpenOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import React from 'react'
import type { SessionRunStatus } from '@riccon/shared'

/**
 * 005 T008 工作台顶栏（FR-036(c)、contracts/ui-contract.md §3）：
 * 仅面包屑（工作空间 / 会话）+ 会话状态胶囊 + 面板开关；品牌/引擎/设置移至侧栏。
 * 侧栏收起时在顶栏左侧提供「展开侧栏」入口（键盘可达）。
 */

export interface WorkbenchBreadcrumb {
  workspace: string | null
  session: string | null
}

export interface WorkbenchSessionStatus {
  status: SessionRunStatus
  /** 运行中计时文案（可选；由上层按需提供）。 */
  elapsedLabel?: string
}

export interface WorkbenchTopbarProps {
  breadcrumb: WorkbenchBreadcrumb
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  onToggleFiles?: () => void
  sidePanelView: 'context' | 'files'
  sessionStatus?: WorkbenchSessionStatus | null
}

const STATUS_TEXT: Record<SessionRunStatus, string> = {
  idle: '空闲',
  busy: '运行中',
  retry: '重试中'
}

export default function WorkbenchTopbar(props: WorkbenchTopbarProps): React.JSX.Element {
  const status = props.sessionStatus ?? null
  const filesLabel =
    props.sidePanelView === 'files' ? '切换到上下文面板' : '打开工作区文件'
  return (
    <header className="ric-topbar ric-workbench-topbar" data-testid="workbench-topbar">
      <div className="ric-topbar__left">
        {props.sidebarCollapsed ? (
          <button
            type="button"
            className="ric-icon-button"
            aria-label="展开侧栏"
            aria-expanded={false}
            onClick={props.onToggleSidebar}
          >
            <MenuUnfoldOutlined />
          </button>
        ) : null}
        <nav className="ric-topbar__breadcrumb" aria-label="面包屑">
          <span className="ric-topbar__breadcrumb-workspace">
            {props.breadcrumb.workspace ?? '工作空间'}
          </span>
          {props.breadcrumb.session !== null ? (
            <>
              <span className="ric-topbar__breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <strong className="ric-topbar__breadcrumb-session">
                {props.breadcrumb.session}
              </strong>
            </>
          ) : null}
        </nav>
      </div>
      <div className="ric-topbar__actions">
        {status !== null ? (
          <span
            className="ric-session-pill"
            data-testid="session-status-pill"
            data-status={status.status}
            role="status"
          >
            {STATUS_TEXT[status.status]}
            {status.elapsedLabel !== undefined ? ` · ${status.elapsedLabel}` : ''}
          </span>
        ) : null}
        {props.onToggleFiles !== undefined ? (
          <Tooltip title={filesLabel}>
            <Button
              size="small"
              type="text"
              icon={<FolderOpenOutlined />}
              aria-label={filesLabel}
              aria-pressed={props.sidePanelView === 'files'}
              onClick={props.onToggleFiles}
            />
          </Tooltip>
        ) : null}
      </div>
    </header>
  )
}
