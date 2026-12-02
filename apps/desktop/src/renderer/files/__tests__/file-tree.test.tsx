import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FileEntryView } from '@riccon/shared'
import FileTree, {
  buildFileTreeData,
  fileIconKind,
  filterVisibleEntries,
  isHiddenFilePath,
  sortFileEntries
} from '../FileTree'

/**
 * T011 文件树：排序/隐藏/图标分类/懒加载数据构建/选中态（渲染字段 FileEntryView.path/.name/.type）。
 * 虚拟列表的真实滚动与键盘交互归 E2E（T014）；此处断言纯数据行为与静态结构。
 */

function entry(path: string, type: 'file' | 'directory'): FileEntryView {
  return { path, name: path.split('/').at(-1) ?? path, type }
}

describe('FileTree — sorting and hidden rules', () => {
  it('sorts directories first, then names case-insensitively', () => {
    const sorted = sortFileEntries([
      entry('zeta.txt', 'file'),
      entry('src', 'directory'),
      entry('Alpha.md', 'file'),
      entry('many', 'directory'),
      entry('beta.ts', 'file')
    ])
    expect(sorted.map((item) => item.path)).toEqual([
      'many',
      'src',
      'Alpha.md',
      'beta.ts',
      'zeta.txt'
    ])
  })

  it('hides .git and node_modules at any depth but keeps other dotfiles', () => {
    expect(isHiddenFilePath('.git')).toBe(true)
    expect(isHiddenFilePath('.git/config')).toBe(true)
    expect(isHiddenFilePath('src/node_modules/pkg/index.js')).toBe(true)
    expect(isHiddenFilePath('node_modules')).toBe(true)
    expect(isHiddenFilePath('.env')).toBe(false)
    expect(isHiddenFilePath('src/.github/workflow.yml')).toBe(false)
    expect(isHiddenFilePath('src\\node_modules\\pkg')).toBe(true)

    const visible = filterVisibleEntries([
      entry('.git', 'directory'),
      entry('node_modules', 'directory'),
      entry('.env', 'file'),
      entry('src', 'directory')
    ])
    expect(visible.map((item) => item.path)).toEqual(['src', '.env'])
  })
})

describe('FileTree — icon kinds (Q6 five categories)', () => {
  it('classifies directory/image/code/text/binary by name', () => {
    expect(fileIconKind({ name: 'src', type: 'directory' })).toBe('directory')
    expect(fileIconKind({ name: 'photo.PNG', type: 'file' })).toBe('image')
    expect(fileIconKind({ name: 'app.tsx', type: 'file' })).toBe('code')
    expect(fileIconKind({ name: 'README.md', type: 'file' })).toBe('text')
    expect(fileIconKind({ name: 'tool.exe', type: 'file' })).toBe('file')
    expect(fileIconKind({ name: 'no-extension', type: 'file' })).toBe('file')
  })
})

describe('FileTree — lazy tree data', () => {
  const childrenByPath: Record<string, FileEntryView[]> = {
    '': [
      entry('README.md', 'file'),
      entry('src', 'directory'),
      entry('node_modules', 'directory'),
      entry('.git', 'directory')
    ],
    src: [entry('src/nested', 'directory'), entry('src/hello.ts', 'file')]
  }

  it('builds root nodes with hidden entries filtered and directories expandable', () => {
    const nodes = buildFileTreeData(childrenByPath)
    expect(nodes.map((node) => node.key)).toEqual(['src', 'README.md'])
    const [srcNode, readmeNode] = nodes
    expect(srcNode?.isLeaf).toBe(false)
    expect(srcNode?.selectable).toBe(false)
    // 已加载层返回全部条目（目录优先）；更深层未加载时 children 为空数组
    expect(srcNode?.children).toHaveLength(2)
    expect((srcNode?.children?.[0] as { key: string }).key).toBe('src/nested')
    expect((srcNode?.children?.[0] as { children: unknown[] }).children).toEqual([])
    expect(readmeNode?.isLeaf).toBe(true)
    expect(readmeNode?.selectable).toBe(true)
  })

  it('marks loading directories and the selected file in node titles', () => {
    const nodes = buildFileTreeData(childrenByPath, {
      loadingPaths: ['src'],
      selectedPath: 'README.md'
    })
    type TitleProps = {
      entry: FileEntryView
      selected: boolean
      loading: boolean
    }
    const srcTitle = nodes[0]?.title as unknown as React.ReactElement<TitleProps>
    expect(srcTitle.props.entry.path).toBe('src')
    expect(srcTitle.props.loading).toBe(true)
    expect(srcTitle.props.selected).toBe(false)
    const readmeTitle = nodes[1]?.title as unknown as React.ReactElement<TitleProps>
    expect(readmeTitle.props.selected).toBe(true)
    expect(readmeTitle.props.loading).toBe(false)
  })

  it('uses empty children for directories that were never loaded', () => {
    const nodes = buildFileTreeData({ '': [entry('empty', 'directory')] })
    expect(nodes[0]?.children).toEqual([])
    expect(nodes[0]?.isLeaf).toBe(false)
  })
})

describe('FileTree — boundary hardening (T025)', () => {
  it('maps a large directory without truncation or reordering', () => {
    const entries: FileEntryView[] = []
    for (let index = 0; index < 400; index += 1) {
      entries.push(entry(`large/file-${String(index).padStart(3, '0')}.txt`, 'file'))
    }
    entries.push(entry('large/dir-a', 'directory'))
    entries.push(entry('large/dir-b', 'directory'))

    const nodes = buildFileTreeData({ '': entries })
    expect(nodes).toHaveLength(entries.length)
    expect(nodes[0]?.key).toBe('large/dir-a')
    expect(nodes[1]?.key).toBe('large/dir-b')
    expect(nodes.at(-1)?.key).toBe('large/file-399.txt')
  })

  it('walks a deep nested chain (24 levels) and keeps leaf selectable', () => {
    const childrenByPath: Record<string, FileEntryView[]> = {}
    const segments: string[] = []
    for (let depth = 0; depth < 24; depth += 1) {
      const parent = segments.join('/')
      segments.push(`d${depth}`)
      childrenByPath[parent] = [entry(segments.join('/'), 'directory')]
    }
    childrenByPath[segments.join('/')] = [entry(`${segments.join('/')}/leaf.txt`, 'file')]

    let nodes = buildFileTreeData(childrenByPath)
    let expectedPath = ''
    for (let depth = 0; depth < 24; depth += 1) {
      expectedPath = expectedPath === '' ? `d${depth}` : `${expectedPath}/d${depth}`
      expect(nodes).toHaveLength(1)
      expect(nodes[0]?.key).toBe(expectedPath)
      expect(nodes[0]?.selectable).toBe(false)
      nodes = (nodes[0]?.children as typeof nodes) ?? []
    }
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.key).toBe(`${expectedPath}/leaf.txt`)
    expect(nodes[0]?.isLeaf).toBe(true)
    expect(nodes[0]?.selectable).toBe(true)
  })
})

describe('FileTree — static structure', () => {
  it('renders an accessible tree container', () => {
    const html = renderToStaticMarkup(
      <FileTree
        childrenByPath={{}}
        expandedPaths={[]}
        onToggleExpand={() => undefined}
        onSelect={() => undefined}
      />
    )
    expect(html).toContain('ric-file-tree')
    expect(html).toContain('aria-label="工作区文件树"')
    expect(html).toContain('role="tree"')
  })
})
