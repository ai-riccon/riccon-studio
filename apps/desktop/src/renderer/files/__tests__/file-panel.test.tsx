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
