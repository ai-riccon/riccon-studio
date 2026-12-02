import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { MenuProps } from 'antd'
import type { FileEntryView } from '@riccon/shared'
import FileContextMenu, {
  buildFileContextMenuItems,
  fileContextCopyText,
  fileContextMenuActions,
  toFileActionInput,
  type FileContextMenuConfig
} from '../FileContextMenu'

/**
 * 004 T022 文件/目录右键菜单（FR-016；design-decisions Q11b；data-model §FileActionInput）：
 * - 复制路径/复制相对路径恒有；资源管理器显示/系统打开仅本地模式；系统打开仅文件
 * - 只读：菜单不提供编辑/新建/删除/重命名入口
 * - FileActionInput.action：reveal/open 携带 directory/path/action
 * - 复制口径：绝对 = 工作空间绝对路径 + 相对路径；相对 = 展示相对路径
 */

const FILE: FileEntryView = { path: 'src/hello.ts', name: 'hello.ts', type: 'file' }
const DIRECTORY: FileEntryView = { path: 'src', name: 'src', type: 'directory' }

function makeConfig(overrides: Partial<FileContextMenuConfig> = {}): FileContextMenuConfig {
  return {
    directory: 'D:\\ws',
    localActions: true,
    onAction: () => undefined,
    ...overrides
  }
}

function itemKeys(items: NonNullable<MenuProps['items']>): string[] {
  return items.map((item) => {
    if (item === null) return 'null'
    if (item.type === 'divider') return 'divider'
    return String(item.key)
  })
}

function itemLabels(items: NonNullable<MenuProps['items']>): string[] {
  const labels: string[] = []
  for (const item of items) {
    if (item === null || item.type === 'divider') {
      continue
    }
    if (typeof item.label === 'string') {
      labels.push(item.label)
    }
  }
  return labels
}

function clickItem(
  items: NonNullable<MenuProps['items']>,
  key: string,
  stopPropagation: () => void = () => undefined
): void {
  for (const item of items) {
    if (item === null || item.type === 'divider' || String(item.key) !== key) {
      continue
    }
    const clickable = item as unknown as {
      onClick?: (info: { domEvent: { stopPropagation: () => void } }) => void
    }
    clickable.onClick?.({ domEvent: { stopPropagation } })
  }
}

describe('FileContextMenu — action visibility (Q11b)', () => {
  it('keeps copy actions and offers reveal/open for files in local mode', () => {
    expect(fileContextMenuActions(FILE, true)).toEqual([
      'copyPath',
      'copyRelativePath',
      'reveal',
      'open'
    ])
  })

  it('hides reveal/open in external mode but keeps copy actions', () => {
    expect(fileContextMenuActions(FILE, false)).toEqual(['copyPath', 'copyRelativePath'])
  })

  it('offers reveal but not open for directories (system open is file-only)', () => {
    expect(fileContextMenuActions(DIRECTORY, true)).toEqual([
      'copyPath',
      'copyRelativePath',
      'reveal'
    ])
  })
})

describe('FileContextMenu — menu items', () => {
  it('builds labels in order with a divider before the local actions', () => {
    const items = buildFileContextMenuItems(makeConfig(), FILE)
    expect(itemKeys(items)).toEqual([
      'copyPath',
      'copyRelativePath',
      'divider',
      'reveal',
      'open'
    ])
    expect(itemLabels(items)).toEqual([
      '复制路径',
      '复制相对路径',
      '在文件资源管理器中显示',
      '用系统应用打开'
    ])
  })

  it('omits the divider when no local action is visible (external mode)', () => {
    const items = buildFileContextMenuItems(makeConfig({ localActions: false }), FILE)
    expect(itemKeys(items)).toEqual(['copyPath', 'copyRelativePath'])
  })

  it('exposes no write entry (read-only: edit/new/delete/rename)', () => {
    const labels = itemLabels(buildFileContextMenuItems(makeConfig(), FILE))
    for (const forbidden of ['编辑', '新建', '删除', '重命名']) {
      expect(labels.some((label) => label.includes(forbidden))).toBe(false)
    }
  })

  it('dispatches the clicked action together with the entry and stops portal bubbling', () => {
    const onAction = vi.fn<FileContextMenuConfig['onAction']>()
    const stopPropagation = vi.fn()
    const items = buildFileContextMenuItems(makeConfig({ onAction }), FILE)
    clickItem(items, 'reveal', stopPropagation)
    expect(stopPropagation).toHaveBeenCalledTimes(1)
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onAction).toHaveBeenCalledWith('reveal', FILE)
    clickItem(items, 'copyRelativePath')
    expect(onAction).toHaveBeenLastCalledWith('copyRelativePath', FILE)
  })
})

describe('FileContextMenu — copy semantics and FileActionInput', () => {
  it('copies workspace-absolute and relative paths per action', () => {
    expect(fileContextCopyText('D:\\ws', 'src/hello.ts', false)).toBe('D:\\ws\\src\\hello.ts')
    expect(fileContextCopyText('/home/ws', 'src/hello.ts', false)).toBe('/home/ws/src/hello.ts')
    expect(fileContextCopyText('D:\\ws', 'src/hello.ts', true)).toBe('src/hello.ts')
  })

  it('builds FileActionInput with directory/path/action for reveal and open', () => {
    expect(toFileActionInput('D:\\ws', 'src/hello.ts', 'reveal')).toEqual({
      directory: 'D:\\ws',
      path: 'src/hello.ts',
      action: 'reveal'
    })
    expect(toFileActionInput('D:\\ws', 'src/hello.ts', 'open')).toEqual({
      directory: 'D:\\ws',
      path: 'src/hello.ts',
      action: 'open'
    })
  })

  it('renders the wrapped row as the dropdown trigger', () => {
    const html = renderToStaticMarkup(
      React.createElement(FileContextMenu, {
        entry: FILE,
        config: makeConfig(),
        children: React.createElement('span', { 'data-row': 'src/hello.ts' }, 'hello.ts')
      })
    )
    expect(html).toContain('data-row="src/hello.ts"')
    expect(html).toContain('hello.ts')
  })
})
