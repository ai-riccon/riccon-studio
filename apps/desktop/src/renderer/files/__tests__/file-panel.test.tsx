import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FileEntryView } from '@riccon/shared'
import FilePanel, { type FilePanelProps } from '../FilePanel'
import { createInitialFilePanelState, type FilePanelState } from '../useFiles'

/**
 * T012 文件面板壳：标题/筛选输入/刷新/空态/错误+重试/状态字段
 * （mode/expandedPaths/childrenByPath/loadingPaths/error；data-model §3）。
 */

function makeView(overrides: Partial<FilePanelState> = {}): FilePanelState {
  return { ...createInitialFilePanelState(), ...overrides }
}

function render(overrides: Partial<FilePanelProps> = {}): string {
  const props: FilePanelProps = {
    view: makeView(),
    workspacePath: 'D:/ws',
    onRefresh: () => undefined,
    onToggleExpand: () => undefined,
    onSelect: () => undefined,
    onQueryChange: () => undefined,
    ...overrides
  }
  return renderToStaticMarkup(React.createElement(FilePanel, props))
}

const README: FileEntryView = { path: 'README.md', name: 'README.md', type: 'file' }

describe('FilePanel — shell and toolbar', () => {
  it('renders the panel heading, filter input and refresh action', () => {
    const html = render({ view: makeView({ childrenByPath: { '': [README] } }) })
    expect(html).toContain('aria-label="工作区文件"')
    expect(html).toContain('筛选文件…')
    expect(html).toContain('aria-label="刷新"')
    expect(html).toContain('ric-file-tree')
  })

  it('keeps the filter input controlled and disabled without a workspace', () => {
    const withQuery = render({
      view: makeView({ query: 'needle', childrenByPath: { '': [README] } })
    })
    expect(withQuery).toContain('value="needle"')

    const noWorkspace = render({ workspacePath: null })
    expect(noWorkspace).toContain('尚未打开工作空间')
    expect(noWorkspace).toContain('disabled=""')
    expect(noWorkspace).not.toContain('ric-file-tree')
  })
})

describe('FilePanel — search view (T020)', () => {
  const MATCHES: FileEntryView[] = [
    { path: 'many/match-a.txt', name: 'match-a.txt', type: 'file' },
    { path: 'src/nested/match-b.ts', name: 'match-b.ts', type: 'file' }
  ]

  it('replaces the tree with flat relative-path results', () => {
    const html = render({
      view: makeView({
        mode: 'search',
        query: 'match',
        searchResults: MATCHES,
        selectedPath: 'many/match-a.txt'
      })
    })
    expect(html).toContain('aria-label="搜索结果"')
    expect(html).toContain('data-path="many/match-a.txt"')
    expect(html).toContain('data-path="src/nested/match-b.ts"')
    expect(html).toContain('data-selected="true"')
    expect(html).not.toContain('class="ric-file-tree"')
  })

  it('shows the over-limit hint when results are truncated', () => {
    const html = render({
      view: makeView({
        mode: 'search',
        query: 'match',
        searchResults: MATCHES,
        searchTruncated: true
      })
    })
    expect(html).toContain('仅显示前 50 条，请细化关键词')
  })

  it('shows the empty-result guidance', () => {
    const html = render({
      view: makeView({ mode: 'search', query: 'zzz', searchResults: [] })
    })
    expect(html).toContain('无匹配文件')
    expect(html).toContain('尝试其他关键词，或清空筛选恢复文件树')
    expect(html).not.toContain('ric-file-search')
  })

  it('shows a non-blocking spinner while the initial search is pending', () => {
    const html = render({
      view: makeView({
        mode: 'search',
        query: 'needle',
        searching: true,
        searchResults: []
      })
    })
    expect(html).toContain('正在搜索…')
    expect(html).toContain('aria-busy="true"')
  })

  it('keeps previous results visible while a newer query is in flight', () => {
    const html = render({
      view: makeView({
        mode: 'search',
        query: 'match-x',
        searching: true,
        searchResults: MATCHES
      })
    })
    expect(html).toContain('data-path="many/match-a.txt"')
    expect(html).toContain('aria-busy="true"')
  })

  it('shows the search error with a retry action', () => {
    const html = render({
      view: makeView({
        mode: 'search',
        query: 'match',
        error: { code: 'FILE_ENGINE_UNAVAILABLE', message: '引擎不可用' }
      })
    })
    expect(html).toContain('搜索文件失败')
    expect(html).toContain('引擎不可用')
    expect(html).toMatch(/重\s*试/)
  })
})

describe('FilePanel — loading/empty/error states', () => {
  it('shows a loading state while the root directory is pending', () => {
    const html = render({ view: makeView({ loadingPaths: [''] }) })
    expect(html).toContain('正在加载文件…')
    expect(html).toContain('aria-busy="true"')
  })

  it('shows the empty-directory guidance', () => {
    const html = render({ view: makeView({ childrenByPath: { '': [] } }) })
    expect(html).toContain('暂无文件')
    expect(html).toContain('工作空间为空或尚未加载')
    expect(html).toContain('aria-busy="false"')
  })

  it('surfaces the engine-unavailable error with a retry action (T025)', () => {
    const html = render({
      view: makeView({
        error: {
          code: 'FILE_ENGINE_UNAVAILABLE',
          message: '无法从引擎读取文件，请稍后重试',
          action: 'retry'
        }
      })
    })
    expect(html).toContain('加载文件失败')
    expect(html).toContain('无法从引擎读取文件，请稍后重试')
    expect(html).toContain('重试')
  })

  it('shows the error alert with a retry action', () => {
    const html = render({
      view: makeView({
        error: { code: 'FILE_ENGINE_UNAVAILABLE', message: '外部引擎不可用' }
      })
    })
    expect(html).toContain('加载文件失败')
    expect(html).toContain('外部引擎不可用')
    expect(html).toMatch(/重\s*试/)
    expect(html).not.toContain('ric-file-tree')
  })

  it('keeps the loaded tree mounted while a refresh is pending', () => {
    const html = render({
      view: makeView({ childrenByPath: { '': [README] }, loadingPaths: [''] })
    })
    expect(html).toContain('ric-file-tree')
    expect(html).toContain('aria-busy="true"')
  })
})
