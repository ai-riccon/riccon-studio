import { FolderOpenOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import React, { useEffect, useState } from 'react'
import type { SessionRunStatus } from '@riccon/shared'

/**
 * 005 工作台顶栏（FR-036(c)、contracts/ui-contract.md §3；T042 运行计时）：
 * 仅面包屑（工作空间 / 会话）+ 会话状态胶囊（圆点 + 文案 + 计时）+ 面板开关；
 * 品牌/引擎/设置移至侧栏。侧栏收起时提供「展开侧栏」入口（键盘可达）。
 */

export interface WorkbenchBreadcrumb {
  workspace: string | null
  session: string | null
}

export interface WorkbenchSessionStatus {
  status: SessionRunStatus
  /** 运行开始时间（busy/retry 计时；缺省不显示计时）。 */
  startedAt?: number
}

export interface WorkbenchTopbarProps {
  breadcrumb: WorkbenchBreadcrumb
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  /** 005 T046：预览态宽度不足时禁用展开入口（可读原因经 title 呈现）。 */
  sidebarExpandDisabled?: boolean
  sidebarExpandDisabledReason?: string
  onToggleFiles?: () => void
  sidePanelView: 'context' | 'files'
  sessionStatus?: WorkbenchSessionStatus | null
  /** 面板开关自定义文案/按下态（预览态「切换文件树」）。 */
  panelToggleLabel?: string
  panelTogglePressed?: boolean
  /** 触发按钮引用（覆盖树关闭后焦点返回）。 */
  panelToggleRef?: React.Ref<HTMLElement>
}

const STATUS_TEXT: Record<SessionRunStatus, string> = {
  idle: '空闲',
  busy: '运行中',
  retry: '重试中'
}

/** 运行计时（原型口径：`XmYYs`，如 1m09s）。 */
export function formatElapsed(milliseconds: number): string {
  const totalSeconds = Number.isFinite(milliseconds)
    ? Math.max(0, Math.floor(milliseconds / 1000))
    : 0
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m${String(seconds).padStart(2, '0')}s`
}

export default function WorkbenchTopbar(props: WorkbenchTopbarProps): React.JSX.Element {
  const status = props.sessionStatus ?? null
  const running = status !== null && (status.status === 'busy' || status.status === 'retry')
  const [now, setNow] = useState<number>(() => Date.now())

  useEffect(() => {
    if (!running || status?.startedAt === undefined) {
      return
    }
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running, status?.startedAt])

  const elapsedLabel =
    running && status?.startedAt !== undefined
      ? formatElapsed(now - status.startedAt)
      : undefined

  const filesLabel =
    props.panelToggleLabel ??
    (props.sidePanelView === 'files' ? '切换到上下文面板' : '打开工作区文件')
  const pressed = props.panelTogglePressed ?? props.sidePanelView === 'files'

  return (
    <header className="ric-topbar ric-workbench-topbar" data-testid="workbench-topbar">
      <div className="ric-topbar__left">
        {props.sidebarCollapsed ? (
          <button
            type="button"
            className="ric-icon-button"
            aria-label="展开侧栏"
            aria-expanded={false}
            disabled={props.sidebarExpandDisabled === true}
            title={
              props.sidebarExpandDisabled === true
                ? (props.sidebarExpandDisabledReason ?? '当前窗口宽度不足，无法展开侧栏')
                : '展开侧栏'
            }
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
            {elapsedLabel !== undefined ? ` · ${elapsedLabel}` : ''}
          </span>
        ) : null}
        {props.onToggleFiles !== undefined ? (
          <Tooltip title={filesLabel}>
            <Button
              ref={props.panelToggleRef as React.Ref<HTMLButtonElement>}
              size="small"
              type="text"
              icon={<FolderOpenOutlined />}
              aria-label={filesLabel}
              aria-pressed={pressed}
              onClick={props.onToggleFiles}
            />
          </Tooltip>
        ) : null}
      </div>
    </header>
  )
}
