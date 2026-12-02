import { CopyOutlined, ExportOutlined, FolderOpenOutlined } from '@ant-design/icons'
import { Dropdown, type MenuProps } from 'antd'
import React, { type ReactElement } from 'react'
import type { FileActionInput, FileEntryView } from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import { joinAbsolutePath } from './format'

/**
 * 004 T022 文件/目录右键菜单（FR-016；design-decisions Q11b；data-model §FileActionInput）：
 * - 复制路径 / 复制相对路径恒有（renderer Clipboard，无 IPC）
 * - 「在文件资源管理器中显示」「用系统应用打开」仅本地（bundled）模式展示；
 *   系统打开仅文件（目录无「用系统应用打开」）
 * - 只读：不提供编辑/新建/删除/重命名入口
 * - 展示与动作分离：菜单项构建为纯函数（node 环境可测），动作由容器经 onAction 执行
 */

export type FileContextMenuAction = 'copyPath' | 'copyRelativePath' | 'reveal' | 'open'

export interface FileContextMenuConfig {
  /** 活动工作空间绝对路径（复制绝对路径与本地动作使用）。 */
  directory: string
  /** bundled 本地模式才展示资源管理器/系统打开（外部模式由 main 拒绝）。 */
  localActions: boolean
  /** 菜单动作（复制/本地动作均由容器执行）。 */
  onAction: (action: FileContextMenuAction, entry: FileEntryView) => void
}

export type FileContextMenuItem = NonNullable<MenuProps['items']>[number]

const ACTION_LABELS: Record<FileContextMenuAction, string> = {
  copyPath: zhCN.files.copyPath,
  copyRelativePath: zhCN.files.copyRelativePath,
  reveal: zhCN.files.reveal,
  open: zhCN.files.openWithSystem
}

const ACTION_ICONS: Record<FileContextMenuAction, React.ReactNode> = {
  copyPath: <CopyOutlined />,
  copyRelativePath: <CopyOutlined />,
  reveal: <FolderOpenOutlined />,
  open: <ExportOutlined />
}

/** 菜单动作集合（Q11b）：复制恒有；本地动作按模式隐藏；系统打开仅文件。 */
export function fileContextMenuActions(
  entry: Pick<FileEntryView, 'type'>,
  localActions: boolean
): FileContextMenuAction[] {
  const actions: FileContextMenuAction[] = ['copyPath', 'copyRelativePath']
  if (localActions) {
    actions.push('reveal')
    if (entry.type === 'file') {
      actions.push('open')
    }
  }
  return actions
}

/** 复制内容口径（data-model §FileActionInput 复制语义）：绝对 = directory + path；相对 = path。 */
export function fileContextCopyText(directory: string, path: string, relative: boolean): string {
  return relative ? path : joinAbsolutePath(directory, path)
}

/** reveal/open → FileActionInput（FileActionInput.action）。 */
export function toFileActionInput(
  directory: string,
  path: string,
  action: 'reveal' | 'open'
): FileActionInput {
  return { directory, path, action }
}

/** 构建 AntD 菜单项：复制组与本地动作组之间插入分隔线。 */
export function buildFileContextMenuItems(
  config: FileContextMenuConfig,
  entry: FileEntryView
): FileContextMenuItem[] {
  const items: FileContextMenuItem[] = []
  let localSectionStarted = false
  for (const action of fileContextMenuActions(entry, config.localActions)) {
    const isLocalAction = action === 'reveal' || action === 'open'
    if (isLocalAction && !localSectionStarted) {
      items.push({ type: 'divider', key: 'context-menu-local-divider' })
      localSectionStarted = true
    }
    items.push({
      key: action,
      icon: ACTION_ICONS[action],
      label: ACTION_LABELS[action],
      onClick: (info) => {
        // 菜单经 React Portal 渲染：点击会沿 React 树冒泡到树行（误触发行点击），必须截断
        info.domEvent.stopPropagation()
        config.onAction(action, entry)
      }
    })
  }
  return items
}

export interface FileContextMenuProps {
  entry: FileEntryView
  config: FileContextMenuConfig
  /** 触发元素（树行/搜索结果行）。 */
  children: ReactElement
}

/** 包裹行元素：右键（contextMenu）打开菜单；左键行为保持由行元素自身处理。 */
export default function FileContextMenu(props: FileContextMenuProps): React.JSX.Element {
  // contextMenu 触发不会因菜单项点击自动关闭（rc-dropdown 语义）：受控 open + 动作后关闭
  const [open, setOpen] = React.useState(false)
  const items = buildFileContextMenuItems(
    {
      ...props.config,
      onAction: (action, entry) => {
        setOpen(false)
        props.config.onAction(action, entry)
      }
    },
    props.entry
  )
  return (
    <Dropdown
      trigger={['contextMenu']}
      open={open}
      onOpenChange={setOpen}
      menu={{ items }}
    >
      {props.children}
    </Dropdown>
  )
}
