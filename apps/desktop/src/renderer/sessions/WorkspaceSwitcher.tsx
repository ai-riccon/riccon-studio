import { DeleteOutlined, FolderOpenOutlined } from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import React from 'react'
import type { WorkspaceRef } from '@riccon/shared'
import PermissionBadge from '../permissions/PermissionBadge'

/**
 * 工作空间切换器（T017）：最近列表（≤10）/ 当前选中 pill / 打开与移除。
 * 纯展示组件（回调注入）；权限角标由跨空间计数传入（US4 填充）。
 */

export interface WorkspaceSwitcherProps {
  workspaces: WorkspaceRef[]
  activeWorkspacePath: string | null
  permissionCountByWorkspace?: Record<string, number>
  onSelect(path: string): void
  onRemove(path: string): void
  onOpenDialog(): void
}

export default function WorkspaceSwitcher(props: WorkspaceSwitcherProps): React.JSX.Element {
  return (
    <section className="ric-workspaces" aria-label="工作空间列表">
      <div className="ric-sidebar__section-header">
        <span className="ric-sidebar__title">工作空间</span>
        <Button
          size="small"
          type="text"
          icon={<FolderOpenOutlined />}
          aria-label="打开工作空间"
          onClick={props.onOpenDialog}
        >
          打开
        </Button>
      </div>

      {props.workspaces.length === 0 ? (
        <div className="ric-workspaces__empty">尚无工作空间</div>
      ) : (
        <ul className="ric-workspaces__list">
          {props.workspaces.map((workspace) => {
            const active = workspace.path === props.activeWorkspacePath
            const permissionCount = props.permissionCountByWorkspace?.[workspace.path] ?? 0
            return (
              <li
                key={workspace.path}
                className="ric-workspaces__item"
                data-active={active ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className="ric-workspaces__select"
                  data-testid="workspace-item"
                  data-workspace-path={workspace.path}
                  aria-pressed={active}
                  title={workspace.path}
                  onClick={() => props.onSelect(workspace.path)}
                >
                  <span className="ric-workspaces__name">{workspace.name}</span>
                  {permissionCount > 0 ? (
                    <PermissionBadge count={permissionCount} className="ric-workspaces__badge" />
                  ) : null}
                </button>
                <Tooltip title="从最近列表移除">
                  <button
                    type="button"
                    className="ric-icon-button ric-workspaces__remove"
                    aria-label={`移除工作空间 ${workspace.name}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      props.onRemove(workspace.path)
                    }}
                  >
                    <DeleteOutlined />
                  </button>
                </Tooltip>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
