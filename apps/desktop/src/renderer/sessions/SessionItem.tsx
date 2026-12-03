import { MoreOutlined } from '@ant-design/icons'
import { Button, Dropdown, type MenuProps } from 'antd'
import React from 'react'
import type { SessionView } from '@riccon/shared'
import PermissionBadge from '../permissions/PermissionBadge'

/**
 * 会话行（T017；005 T016 方案 A 样式）：
 * 选中 pill / 运行脉冲/归档状态 / 待审批角标 / 操作菜单
 * （重命名、归档/取消归档、删除——删除的二次确认在 App 层 Modal.confirm）。
 */

export interface SessionItemProps {
  session: SessionView
  active: boolean
  permissionCount?: number
  disabled?: boolean
  onSelect(): void
  onRename(): void
  onArchive(): void
  onDelete(): void
}

function statusLabel(session: SessionView): string | null {
  if (session.archived) {
    return '已归档'
  }
  if (session.status === 'busy' || session.status === 'retry') {
    return session.status === 'retry' ? '重试中' : '运行中'
  }
  return null
}

export default function SessionItem(props: SessionItemProps): React.JSX.Element {
  const { session } = props
  const title = session.title.length > 0 ? session.title : '未命名会话'
  const badge = statusLabel(session)
  const menuItems: MenuProps['items'] = [
    { key: 'rename', label: '重命名' },
    { key: 'archive', label: session.archived ? '取消归档' : '归档' },
    { type: 'divider' },
    { key: 'delete', label: '删除', danger: true }
  ]

  return (
    <li className="ric-session" data-active={props.active ? 'true' : 'false'}>
      <button
        type="button"
        className="ric-session__select"
        data-testid="session-item"
        data-session-id={session.id}
        data-session-title={title}
        aria-current={props.active ? 'true' : undefined}
        disabled={props.disabled === true}
        onClick={props.onSelect}
      >
        <span className="ric-session__title">{title}</span>
        {badge !== null || (props.permissionCount ?? 0) > 0 ? (
          <span className="ric-session__meta">
            {props.permissionCount !== undefined && props.permissionCount > 0 ? (
              <PermissionBadge count={props.permissionCount} />
            ) : null}
            {session.status === 'busy' || session.status === 'retry' ? (
              <span
                className="ric-session__pulse"
                data-status={session.status}
                aria-hidden="true"
              />
            ) : null}
            {badge !== null ? <span className="ric-session__badge">{badge}</span> : null}
          </span>
        ) : null}
      </button>
      <Dropdown
        trigger={['click']}
        disabled={props.disabled === true}
        menu={{
          items: menuItems,
          onClick: ({ key }) => {
            if (key === 'rename') {
              props.onRename()
            } else if (key === 'archive') {
              props.onArchive()
            } else if (key === 'delete') {
              props.onDelete()
            }
          }
        }}
      >
        <Button
          size="small"
          type="text"
          className="ric-session__more"
          aria-label={`会话操作 ${title}`}
          icon={<MoreOutlined />}
        />
      </Dropdown>
    </li>
  )
}
