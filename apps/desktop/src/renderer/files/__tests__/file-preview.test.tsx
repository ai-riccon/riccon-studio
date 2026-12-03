import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type {
  FileImagePreview,
  FilePreviewView,
  FileTextPreview,
  FileUnavailablePreview
} from '@riccon/shared'
import FilePreview, {
  formatModifiedAt,
  type FilePreviewProps
} from '../FilePreview'
import {
  createInitialFilePreviewState,
  type FilePreviewState
} from '../useFiles'

/**
 * 004 T015 中央画布文件预览（FR-016；design-decisions Q4/Q11/Q19；data-model §1 FilePreviewView）：
 * - 面包屑「工作空间 › 相对路径」、行号、等宽不折行（样式契约在 app-shell 测试）
 * - 四态：text / image / binary / too-large；loading / error / idle 生命周期
 * - 截断提示：本地含总量（size 非 null），外部仅前缀（size=null）
 * - 动作：返回/刷新/复制路径/复制相对路径恒有；「用系统应用打开」仅本地（localActions）
 * - 字段覆盖：path/name/kind/size/modifiedAt/text/truncated/encoding/mime/bytes/reason/mimeHint
 */

const TEXT: FileTextPreview = {
  path: 'src/hello.ts',
  name: 'hello.ts',
  kind: 'text',
  size: 1024,
  modifiedAt: 1_700_000_000_000,
  text: 'export const hello = 1\nconsole.log(hello)',
  truncated: false,
  encoding: 'utf-8'
}

function readyState(preview: FilePreviewView, imageUrl: string | null = null): FilePreviewState {
  return {
    ...createInitialFilePreviewState(),
    status: 'ready',
    target: { directory: 'D:/ws', path: preview.path },
    preview,
    requestSeq: 1,
    imageUrl
  }
}

function render(overrides: Partial<FilePreviewProps> = {}): string {
  const props: FilePreviewProps = {
    state: readyState(TEXT),
    localActions: true,
    onClose: () => undefined,
    onRefresh: () => undefined,
    onCopyPath: () => undefined,
    onOpenWithSystem: () => undefined,
    ...overrides
  }
  return renderToStaticMarkup(React.createElement(FilePreview, props))
}

function count(html: string, marker: string): number {
  return html.split(marker).length - 1
}

function headerTag(html: string): string {
  const match = /<header[^>]*>/.exec(html)
  expect(match).not.toBeNull()
  return match?.[0] ?? ''
}

describe('FilePreview — text preview', () => {
  it('renders breadcrumb, line numbers, encoding and file meta', () => {
    const html = render()
    expect(html).toContain('文件预览')
    expect(html).toContain('工作空间')
    expect(html).toContain('src')
    expect(html).toContain('hello.ts')
    expect(html).toContain('UTF-8')
    expect(html).toContain('1 KB')
    expect(html).toContain('修改于')
    expect(html).toMatch(/修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    // 行号与内容逐行渲染（不折行由样式契约保障）
    expect(count(html, 'ric-file-preview__line-number')).toBe(2)
    expect(html).toContain('export const hello = 1')
    expect(html).toContain('console.log(hello)')
    // 未截断不显示提示
    expect(html).not.toContain('已截断')
  })

  it('exposes size · modified time as the header native title (006 LOCAL-DEBT-005)', () => {
    const header = headerTag(render())
    // 契约 C5：header title = 体积 · 修改时间（窄档隐藏 meta 后仍可获知）
    expect(header).toContain('title="1 KB · 修改于 ')
    expect(header).toMatch(/title="1 KB · 修改于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}"/)
  })

  it('omits the header title when metadata is unavailable', () => {
    const header = headerTag(render({ state: readyState({ ...TEXT, size: null, modifiedAt: null }) }))
    expect(header).not.toContain('title=')
  })

  it('shows the local truncation notice with the total size', () => {
    const html = render({
      state: readyState({ ...TEXT, size: 300 * 1024, truncated: true })
    })
    expect(html).toContain('已截断：仅显示前 256KB')
    expect(html).toContain('共 300 KB')
  })

  it('hides size/modifiedAt and total size in external mode (null metadata)', () => {
    const html = render({
      state: readyState({
        ...TEXT,
        size: null,
        modifiedAt: null,
        truncated: true
      })
    })
    expect(html).not.toContain('修改于')
    expect(html).toContain('已截断：仅显示前 256KB')
    expect(html).not.toContain('共 ')
  })

  it('keeps one row for empty text and preserves trailing empty lines', () => {
    const single = render({ state: readyState({ ...TEXT, text: '' }) })
    expect(count(single, 'ric-file-preview__line-number')).toBe(1)
    const trailing = render({ state: readyState({ ...TEXT, text: 'a\n' }) })
    expect(count(trailing, 'ric-file-preview__line-number')).toBe(2)
  })
})

describe('FilePreview — image preview', () => {
  it('renders the image from the blob URL with mime meta', () => {
    const image: FileImagePreview = {
      path: 'assets/logo.png',
      name: 'logo.png',
      kind: 'image',
      size: 68,
      modifiedAt: 1_700_000_000_000,
      mime: 'image/png',
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    }
    const html = render({ state: readyState(image, 'blob:test-1') })
    expect(html).toContain('<img')
    expect(html).toContain('src="blob:test-1"')
    expect(html).toContain('alt="logo.png"')
    expect(html).toContain('image/png')
    expect(html).not.toContain('已截断')
  })

  it('shows a loading hint while the blob URL is not ready', () => {
    const image: FileImagePreview = {
      path: 'logo.png',
      name: 'logo.png',
      kind: 'image',
      size: 68,
      modifiedAt: null,
      mime: 'image/png',
      bytes: new Uint8Array()
    }
    const html = render({ state: readyState(image, null) })
    expect(html).not.toContain('<img')
    expect(html).toContain('正在加载预览')
  })
})

describe('FilePreview — binary and too-large states', () => {
  it('renders the binary reason, mime hint and size', () => {
    const binary: FileUnavailablePreview = {
      path: 'tool.exe',
      name: 'tool.exe',
      kind: 'binary',
      size: 14,
      modifiedAt: 1_700_000_000_000,
      reason: '二进制文件，暂不支持预览',
      mimeHint: 'application/octet-stream'
    }
    const html = render({ state: readyState(binary) })
    expect(html).toContain('二进制文件，暂不支持预览')
    expect(html).toContain('application/octet-stream')
    expect(html).toContain('14 B')
    expect(html).not.toContain('ric-file-preview__code')
    expect(html).not.toContain('<img')
  })

  it('renders the too-large reason and hides local actions in external mode', () => {
    const tooLarge: FileUnavailablePreview = {
      path: 'huge.png',
      name: 'huge.png',
      kind: 'too-large',
      size: null,
      modifiedAt: null,
      reason: '图片超过 10MB，暂不支持预览',
      mimeHint: 'image/png'
    }
    const html = render({ state: readyState(tooLarge), localActions: false })
    expect(html).toContain('图片超过 10MB，暂不支持预览')
    expect(html).toContain('image/png')
    expect(html).not.toContain('用系统应用打开')
    // 005 T021：复制绝对路径在外部模式仍可用；相对路径复制移至树/右键菜单
    expect(html).toContain('aria-label="复制路径"')
    expect(html).not.toContain('aria-label="复制相对路径"')
    // 非文本状态栏：类型 + 只读（无编码/换行）
    expect(html).toContain('data-testid="preview-statusbar"')
    expect(html).toContain('只读')
  })
})

describe('FilePreview — actions and lifecycle states', () => {
  it('offers close/refresh/copy-absolute and the local system-open action', () => {
    const html = render()
    expect(html).toContain('aria-label="关闭预览"')
    expect(html).toContain('aria-label="刷新"')
    expect(html).toContain('aria-label="复制路径"')
    expect(html).toContain('aria-label="用系统应用打开"')
    // 相对路径复制不在预览头保留（FR-037(d)）
    expect(html).not.toContain('aria-label="复制相对路径"')
    // 文本状态栏：语言/编码/换行/只读
    expect(html).toContain('data-testid="preview-statusbar"')
    expect(html).toContain('TypeScript')
    expect(html).toContain('UTF-8')
    expect(html).toContain('LF')
    expect(html).toContain('只读')
  })

  it('renders a loading state with the pending target breadcrumb', () => {
    const html = render({
      state: {
        ...createInitialFilePreviewState(),
        status: 'loading',
        target: { directory: 'D:/ws', path: 'src/nested/deep/deep.txt' },
        requestSeq: 2
      }
    })
    expect(html).toContain('正在加载预览')
    expect(html).toContain('nested')
    expect(html).toContain('deep.txt')
    expect(html).not.toContain('ric-file-preview__code')
  })

  it('renders an error state with retry and no preview body', () => {
    const html = render({
      state: {
        ...createInitialFilePreviewState(),
        status: 'error',
        target: { directory: 'D:/ws', path: 'missing.txt' },
        error: { code: 'FILE_NOT_FOUND', message: '文件不存在' },
        requestSeq: 3
      }
    })
    expect(html).toContain('预览失败')
    expect(html).toContain('文件不存在')
    expect(html).toMatch(/重\s*试/)
    expect(html).not.toContain('ric-file-preview__line-number')
  })

  it('renders the engine-unavailable error with a retry action (T025)', () => {
    const html = render({
      state: {
        ...createInitialFilePreviewState(),
        status: 'error',
        target: { directory: 'D:/ws', path: 'README.md' },
        error: {
          code: 'FILE_ENGINE_UNAVAILABLE',
          message: '无法从引擎读取文件，请稍后重试',
          action: 'retry'
        },
        requestSeq: 4
      }
    })
    expect(html).toContain('预览失败')
    expect(html).toContain('无法从引擎读取文件，请稍后重试')
    expect(html).toMatch(/重\s*试/)
  })

  it('renders an honest idle hint without a target', () => {
    const html = render({ state: createInitialFilePreviewState() })
    expect(html).toContain('选择文件以查看预览')
    expect(html).not.toContain('ric-file-preview__line-number')
    expect(html).not.toContain('<img')
  })
})

describe('formatModifiedAt — local metadata formatting', () => {
  it('formats epoch ms and tolerates null/invalid values', () => {
    expect(formatModifiedAt(null)).toBeNull()
    expect(formatModifiedAt(Number.NaN)).toBeNull()
    expect(formatModifiedAt(1_700_000_000_000)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })
})
