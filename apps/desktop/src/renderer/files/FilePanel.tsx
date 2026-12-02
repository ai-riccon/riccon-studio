import {
  CodeOutlined,
  FileImageOutlined,
  FileOutlined,
  FileTextOutlined,
  FolderOutlined,
  LoadingOutlined,
  ReloadOutlined,
  SearchOutlined
} from '@ant-design/icons'
import { Alert, Button, Input } from 'antd'
import React from 'react'
import type { FileEntryView } from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import EmptyState from '../sessions/EmptyState'
import FileContextMenu, {
  type FileContextMenuAction,
  type FileContextMenuConfig
} from './FileContextMenu'
import FileTree, { fileIconKind, type FileIconKind } from './FileTree'
import type { FilePanelState } from './useFiles'

/**
 * 004 T012/T020/T022 右栏「工作区文件」面板壳（FR-016；design-decisions Q11b/Q12/Q13/Q19）：
 * - 标题（视觉标题由 AppShell 面板头承载；此处 h2 仅供可访问性）+「筛选文件…」输入 + 刷新
 * - T020 搜索视图：结果平铺相对路径替换树；超 50 提示；空结果引导；失败错误 + 重试（复用 onRefresh）
 * - 搜索中细 spinner（输入后缀 + 空态）不遮罩；清空恢复树
 * - 空态：无活动工作空间 / 加载中 / 空目录；错误态：错误说明 + 重试（复用 EmptyState 基座）
 * - 工作空间切换重置由 useFiles 编排（setDirectory），本组件只消费状态
 */

export interface FilePanelProps {
  /** useFiles 控制器状态（data-model §3 FilePanelState）。 */
  view: FilePanelState
  /** 活动工作空间绝对路径；null=无（引导选择）。 */
  workspacePath: string | null
  /** 手动刷新（重载根目录，作废在途请求）。 */
  onRefresh: () => void
  /** 展开/折叠目录（懒加载由 useFiles 编排）。 */
  onToggleExpand: (path: string) => void
  /** 点击文件（树或搜索结果 → 打开预览）。 */
  onSelect: (entry: FileEntryView) => void
  /** 搜索输入变化（300ms 防抖由 useFiles 编排）。 */
  onQueryChange: (query: string) => void
  /** T022：bundled 本地模式才展示资源管理器/系统打开（缺省 false）。 */
  localActions?: boolean
  /** T022：右键菜单动作（复制/本地动作由容器执行；缺省不挂载菜单）。 */
  onFileAction?: (action: FileContextMenuAction, entry: FileEntryView) => void
}

/** 输入事件取值（测试 tsconfig 无 DOM lib；与 models 组件同口径）。 */
function readInputValue(event: { target: unknown }): string {
  const target = event.target as { value?: unknown }
  return typeof target.value === 'string' ? target.value : ''
}

/** 搜索结果行图标（与 FileTree 同一分类口径，仅作辅助）。 */
const RESULT_ICON_BY_KIND: Record<FileIconKind, typeof FileOutlined> = {
  directory: FolderOutlined,
  image: FileImageOutlined,
  code: CodeOutlined,
  text: FileTextOutlined,
  file: FileOutlined
}

interface SearchResultsProps {
  entries: readonly FileEntryView[]
  selectedPath: string | null
  truncated: boolean
  onSelect: (entry: FileEntryView) => void
  /** T022：搜索结果行右键菜单（与树行同一配置）。 */
  contextMenu?: FileContextMenuConfig
}

function SearchResults(props: SearchResultsProps): React.JSX.Element {
  return (
    <div className="ric-file-search">
      {props.truncated ? (
        <div className="ric-file-search__notice" role="status">
          {zhCN.files.searchTruncatedHint}
        </div>
      ) : null}
      <ul className="ric-file-search__list" aria-label={zhCN.files.searchResultsAria}>
        {props.entries.map((entry) => {
          const kind = fileIconKind(entry)
          const Icon = RESULT_ICON_BY_KIND[kind]
          const row = (
            <button
              type="button"
              className="ric-file-search__row"
              data-path={entry.path}
              data-file-type={entry.type}
              data-selected={entry.path === props.selectedPath ? 'true' : 'false'}
              title={entry.path}
              onClick={() => {
                props.onSelect(entry)
              }}
            >
              <Icon
                className={`ric-file-tree__icon ric-file-tree__icon--${kind}`}
                aria-hidden="true"
              />
              <span className="ric-file-search__path">{entry.path}</span>
            </button>
          )
          return (
            <li key={entry.path}>
              {props.contextMenu !== undefined ? (
                <FileContextMenu entry={entry} config={props.contextMenu}>
                  {row}
                </FileContextMenu>
              ) : (
                row
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default function FilePanel(props: FilePanelProps): React.JSX.Element {
  const rootEntries = props.view.childrenByPath['']
  const rootLoading = props.view.loadingPaths.includes('')
  const searchMode = props.view.mode === 'search'
  const contextMenu: FileContextMenuConfig | undefined =
    props.workspacePath !== null && props.onFileAction !== undefined
      ? {
          directory: props.workspacePath,
          localActions: props.localActions === true,
          onAction: props.onFileAction
        }
      : undefined
  const busy =
    props.workspacePath !== null &&
    props.view.error === null &&
    (searchMode ? props.view.searching : rootLoading || rootEntries === undefined)

  const tree = (
    <FileTree
      childrenByPath={props.view.childrenByPath}
      expandedPaths={props.view.expandedPaths}
      loadingPaths={props.view.loadingPaths}
      selectedPath={props.view.selectedPath}
      onToggleExpand={props.onToggleExpand}
      onSelect={props.onSelect}
      contextMenu={contextMenu}
    />
  )

  let body: React.JSX.Element
  if (props.workspacePath === null) {
    body = (
      <EmptyState
        title={zhCN.files.noWorkspace}
        description="从左侧打开或切换工作空间后浏览文件"
      />
    )
  } else if (props.view.error !== null) {
    body = (
      <Alert
        type="error"
        showIcon
        message={searchMode ? zhCN.files.searchError : zhCN.files.loadError}
        description={props.view.error.message}
        action={
          <Button size="small" danger onClick={props.onRefresh}>
            {zhCN.files.retry}
          </Button>
        }
      />
    )
  } else if (searchMode) {
    if (props.view.searching && props.view.searchResults.length === 0) {
      body = <EmptyState tone="loading" title={zhCN.files.searching} />
    } else if (props.view.searchResults.length === 0) {
      body = (
        <EmptyState title={zhCN.files.searchEmpty} description={zhCN.files.searchEmptyHint} />
      )
    } else {
      body = (
        <SearchResults
          entries={props.view.searchResults}
          selectedPath={props.view.selectedPath}
          truncated={props.view.searchTruncated}
          onSelect={props.onSelect}
          contextMenu={contextMenu}
        />
      )
    }
  } else if (rootEntries === undefined) {
    body = <EmptyState tone="loading" title={zhCN.files.loading} />
  } else if (rootEntries.length === 0) {
    body = <EmptyState title={zhCN.files.empty} description={zhCN.files.emptyHint} />
  } else {
    body = tree
  }

  return (
    <section className="ric-files" aria-label={zhCN.files.panelTitle}>
      <h2 className="ric-visually-hidden">{zhCN.files.panelTitle}</h2>
      <div className="ric-files__toolbar">
        <Input
          size="small"
          allowClear
          prefix={<SearchOutlined />}
          placeholder={zhCN.files.filterPlaceholder}
          aria-label={zhCN.files.filterPlaceholder}
          value={props.view.query}
          disabled={props.workspacePath === null}
          suffix={
            props.view.searching ? (
              <LoadingOutlined
                className="ric-files__search-spinner"
                aria-label={zhCN.files.searching}
              />
            ) : undefined
          }
          onChange={(event) => {
            props.onQueryChange(readInputValue(event))
          }}
        />
        <Button
          size="small"
          type="text"
          icon={<ReloadOutlined />}
          aria-label={zhCN.files.refresh}
          title={zhCN.files.refresh}
          loading={rootLoading}
          disabled={props.workspacePath === null}
          onClick={props.onRefresh}
        />
      </div>
      <div className="ric-files__body" aria-busy={busy}>
        {body}
      </div>
    </section>
  )
}
