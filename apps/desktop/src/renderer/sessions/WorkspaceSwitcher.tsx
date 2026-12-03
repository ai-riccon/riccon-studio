import { DeleteOutlined, FolderOpenOutlined } from '@ant-design/icons'
import { Button, Tooltip } from 'antd'
import React from 'react'
import type { WorkspaceRef } from '@riccon/shared'
import PermissionBadge from '../permissions/PermissionBadge'

/**
 * 工作空间切换器（T017；005 T026）：最近列表（≤10）/ 当前选中 pill / 打开与移除；
 * 临时空间独立分组（显示会话标题或时间戳兜底，不显示绝对路径；可移除、可重建）。
 * 纯展示组件（回调注入）；权限角标由跨空间计数传入。
 */

export interface WorkspaceSwitcherScratchItem {
  path: string
  title: string
}

export interface WorkspaceSwitcherProps {
  workspaces: WorkspaceRef[]
  activeWorkspacePath: string | null
  permissionCountByWorkspace?: Record<string, number>
  /** 005 T026：临时空间条目（标题已由上层派生；不含路径展示）。 */
  scratchWorkspaces?: WorkspaceSwitcherScratchItem[]
  onSelect(path: string): void
  onRemove(path: string): void
  onOpenDialog(): void
  /** 005 T026：选中临时空间（setActive + 打开其最新会话）。 */
  onSelectScratch?(path: string): void
  /** 005 T026：移除临时空间（仅索引，不删目录）。 */
  onRemoveScratch?(path: string): void
}

export default function WorkspaceSwitcher(props: WorkspaceSwitcherProps): React.JSX.Element {
  const scratchItems = props.scratchWorkspaces ?? []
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

      {props.workspaces.length === 0 && scratchItems.length === 0 ? (
        <div className="ric-workspaces__empty">尚无工作空间</div>
      ) : null}

      {props.workspaces.length > 0 ? (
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
      ) : null}

      {scratchItems.length > 0 ? (
        <div className="ric-workspaces__group" data-testid="scratch-workspace-group">
          <div className="ric-workspaces__group-title">临时空间</div>
          <ul className="ric-workspaces__list">
            {scratchItems.map((item) => {
              const active = item.path === props.activeWorkspacePath
              return (
                <li
                  key={item.path}
                  className="ric-workspaces__item"
                  data-active={active ? 'true' : 'false'}
                >
                  <button
                    type="button"
                    className="ric-workspaces__select"
                    data-testid="scratch-workspace-item"
                    aria-pressed={active}
                    aria-label={`临时空间 ${item.title}`}
                    onClick={() => props.onSelectScratch?.(item.path)}
                  >
                    <span className="ric-workspaces__name">{item.title}</span>
                  </button>
                  <Tooltip title="移除临时空间（不删除目录）">
                    <button
                      type="button"
                      className="ric-icon-button ric-workspaces__remove"
                      aria-label={`移除临时空间 ${item.title}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onRemoveScratch?.(item.path)
                      }}
                    >
                      <DeleteOutlined />
                    </button>
                  </Tooltip>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
