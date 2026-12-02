import {
  CodeOutlined,
  FileImageOutlined,
  FileOutlined,
  FileTextOutlined,
  FolderOutlined,
  LoadingOutlined
} from '@ant-design/icons'
import { Tree, type TreeDataNode } from 'antd'
import React, { useEffect, useMemo, useState } from 'react'
import type { FileEntryView } from '@riccon/shared'
import FileContextMenu, { type FileContextMenuConfig } from './FileContextMenu'

/**
 * 004 T011 工作区文件树（FR-016；design-decisions Q2/Q5/Q6）：
 * - AntD Tree virtual + 懒加载：仅渲染已加载层；目录节点按需触发 onToggleExpand（useFiles 负责拉取）
 * - 目录优先、名称 localeCompare（不区分大小写）；隐藏 `.git`/`node_modules`（其余 dotfiles 可见）
 * - 类型图标（目录/图片/代码/文本/二进制 5 类，仅辅助不单靠颜色）；选中态；键盘由 Tree 原生支持
 * - 纯数据构建函数导出，供单测在 node 环境断言行为（无声称的 DOM 依赖）
 */

export type FileIconKind = 'directory' | 'image' | 'code' | 'text' | 'file'

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'avif'
])

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'mts',
  'cts',
  'json',
  'jsonc',
  'css',
  'scss',
  'less',
  'html',
  'py',
  'java',
  'kt',
  'go',
  'rs',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'rb',
  'php',
  'swift',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'bat',
  'cmd',
  'yml',
  'yaml',
  'toml',
  'xml',
  'sql',
  'gradle'
])

const TEXT_EXTENSIONS = new Set([
  'md',
  'markdown',
  'txt',
  'log',
  'csv',
  'tsv',
  'env',
  'ini',
  'conf',
  'properties',
  'lock'
])

const ICON_BY_KIND: Record<FileIconKind, typeof FileOutlined> = {
  directory: FolderOutlined,
  image: FileImageOutlined,
  code: CodeOutlined,
  text: FileTextOutlined,
  file: FileOutlined
}

export function toPosixPath(path: string): string {
  return path.replace(/\\/g, '/')
}

/** 隐藏规则（Q5）：任一路径段为 `.git` / `node_modules` 时隐藏；其余 dotfiles 可见。 */
export function isHiddenFilePath(path: string): boolean {
  const normalized = toPosixPath(path)
  if (normalized.length === 0) {
    return false
  }
  return normalized
    .split('/')
    .some((segment) => segment === '.git' || segment === 'node_modules')
}

/** 排序（data-model §FileEntryView）：目录优先；同类按名称 localeCompare（不区分大小写）。 */
export function sortFileEntries(entries: readonly FileEntryView[]): FileEntryView[] {
  return [...entries].sort((left, right) => {
    if (left.type !== right.type) {
      return left.type === 'directory' ? -1 : 1
    }
    return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })
  })
}

/** 渲染前过滤 + 排序（main 已处理；renderer 复核对未知来源/竞态防御）。 */
export function filterVisibleEntries(entries: readonly FileEntryView[]): FileEntryView[] {
  return sortFileEntries(entries.filter((entry) => !isHiddenFilePath(entry.path)))
}

/** 类型图标分类（Q6，5 类；扩展名仅辅助，不用于预览 MIME 判定）。 */
export function fileIconKind(entry: Pick<FileEntryView, 'name' | 'type'>): FileIconKind {
  if (entry.type === 'directory') {
    return 'directory'
  }
  const dotIndex = entry.name.lastIndexOf('.')
  const extension = dotIndex >= 0 ? entry.name.slice(dotIndex + 1).toLowerCase() : ''
  if (IMAGE_EXTENSIONS.has(extension)) {
    return 'image'
  }
  if (CODE_EXTENSIONS.has(extension)) {
    return 'code'
  }
  if (TEXT_EXTENSIONS.has(extension)) {
    return 'text'
  }
  return 'file'
}

export interface BuildFileTreeOptions {
  /** 加载中的目录相对路径（行内细 spinner）。 */
  loadingPaths?: readonly string[]
  /** 当前选中文件相对路径。 */
  selectedPath?: string | null
  /** T022 右键菜单配置（缺省不挂载，保持纯树渲染）。 */
  contextMenu?: FileContextMenuConfig
}

interface FileNodeTitleProps {
  entry: FileEntryView
  selected: boolean
  loading: boolean
}

function FileNodeTitle(props: FileNodeTitleProps): React.JSX.Element {
  const kind = fileIconKind(props.entry)
  const Icon = ICON_BY_KIND[kind]
  return (
    <span
      className="ric-file-tree__row"
      data-path={props.entry.path}
      data-file-type={props.entry.type}
      data-selected={props.selected ? 'true' : 'false'}
    >
      <Icon className={`ric-file-tree__icon ric-file-tree__icon--${kind}`} aria-hidden="true" />
      <span className="ric-file-tree__name">{props.entry.name}</span>
      {props.loading ? (
        <LoadingOutlined className="ric-file-tree__spinner" aria-label="加载中" />
      ) : null}
    </span>
  )
}

/**
 * FilePanelState.childrenByPath → AntD TreeDataNode。
 * 未加载目录的 children 为空数组且 isLeaf=false（显示展开箭头，点击后由 controller 拉取）。
 */
export function buildFileTreeData(
  childrenByPath: Readonly<Record<string, FileEntryView[]>>,
  options: BuildFileTreeOptions = {}
): TreeDataNode[] {
  const loadingPaths = options.loadingPaths ?? []
  const selectedPath = options.selectedPath ?? null
  const contextMenu = options.contextMenu
  const build = (directoryPath: string): TreeDataNode[] =>
    filterVisibleEntries(childrenByPath[directoryPath] ?? []).map((entry) => {
      const isDirectory = entry.type === 'directory'
      const children = isDirectory ? build(entry.path) : undefined
      const title = (
        <FileNodeTitle
          entry={entry}
          selected={!isDirectory && entry.path === selectedPath}
          loading={isDirectory && loadingPaths.includes(entry.path)}
        />
      )
      return {
        key: entry.path,
        title:
          contextMenu !== undefined ? (
            // Dropdown 克隆子元素并挂事件：锚点必须是 DOM 节点（不能是函数组件元素）
            <FileContextMenu entry={entry} config={contextMenu}>
              <span className="ric-file-tree__menu-anchor">{title}</span>
            </FileContextMenu>
          ) : (
            title
          ),
        isLeaf: !isDirectory,
        selectable: !isDirectory,
        checkable: false,
        children
      }
    })
  return build('')
}

/** 虚拟列表高度（Electron 窗口内：视口高度减去顶栏/工具栏余量；SSR 测试取默认值）。 */
function defaultTreeHeight(): number {
  const innerHeight = (globalThis as { innerHeight?: number }).innerHeight
  const viewport = typeof innerHeight === 'number' ? innerHeight : 720
  return Math.max(240, viewport - 280)
}

export interface FileTreeProps {
  /** 已加载目录缓存（key=目录相对路径；根为 ''）。 */
  childrenByPath: Readonly<Record<string, FileEntryView[]>>
  /** 已展开目录相对路径。 */
  expandedPaths: readonly string[]
  /** 加载中目录相对路径。 */
  loadingPaths?: readonly string[]
  /** 选中文件相对路径。 */
  selectedPath?: string | null
  /** 展开/折叠目录（controller 负责懒加载与缓存）。 */
  onToggleExpand: (path: string) => void
  /** 点击文件（选中；预览由容器在后续任务接线）。 */
  onSelect: (entry: FileEntryView) => void
  /** T022 文件/目录右键菜单配置（缺省不挂载）。 */
  contextMenu?: FileContextMenuConfig
}

export default function FileTree(props: FileTreeProps): React.JSX.Element {
  const [height, setHeight] = useState(defaultTreeHeight)

  useEffect(() => {
    const target = globalThis as {
      addEventListener?: (type: 'resize', listener: () => void) => void
      removeEventListener?: (type: 'resize', listener: () => void) => void
    }
    const update = (): void => {
      setHeight(defaultTreeHeight())
    }
    target.addEventListener?.('resize', update)
    return () => {
      target.removeEventListener?.('resize', update)
    }
  }, [])

  const treeData = useMemo(
    () =>
      buildFileTreeData(props.childrenByPath, {
        loadingPaths: props.loadingPaths,
        selectedPath: props.selectedPath,
        contextMenu: props.contextMenu
      }),
    [props.childrenByPath, props.loadingPaths, props.selectedPath, props.contextMenu]
  )

  const entryByPath = useMemo(() => {
    const map = new Map<string, FileEntryView>()
    for (const entries of Object.values(props.childrenByPath)) {
      for (const entry of entries) {
        map.set(entry.path, entry)
      }
    }
    return map
  }, [props.childrenByPath])

  const handleExpand = (nextKeys: React.Key[]): void => {
    const next = new Set(nextKeys.map(String))
    const current = new Set(props.expandedPaths)
    for (const path of next) {
      if (!current.has(path)) {
        props.onToggleExpand(path)
      }
    }
    for (const path of current) {
      if (!next.has(path)) {
        props.onToggleExpand(path)
      }
    }
  }

  const handleClick = (_event: React.MouseEvent, node: { key: React.Key }): void => {
    const key = String(node.key)
    const entry = entryByPath.get(key)
    if (entry !== undefined && entry.type === 'directory') {
      props.onToggleExpand(key)
    }
    // 文件点击由 onSelect 处理（鼠标与键盘 Enter 共用同一路径，T026）
  }

  const handleSelect = (
    _selectedKeys: React.Key[],
    info: { node: { key: React.Key } }
  ): void => {
    const key = String(info.node.key)
    const entry = entryByPath.get(key)
    if (entry !== undefined && entry.type === 'file') {
      props.onSelect(entry)
    }
  }

  return (
    <div className="ric-file-tree" role="group" aria-label="工作区文件树">
      <Tree
        virtual
        height={height}
        treeData={treeData}
        expandedKeys={[...props.expandedPaths]}
        selectedKeys={props.selectedPath !== null && props.selectedPath !== undefined ? [props.selectedPath] : []}
        onExpand={handleExpand}
        onClick={handleClick}
        onSelect={handleSelect}
        blockNode
        selectable
        tabIndex={0}
      />
    </div>
  )
}
