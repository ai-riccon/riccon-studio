import { describe, expect, it } from 'vitest'
import type {
  FileImagePreview,
  FileTextPreview,
  FileUnavailablePreview
} from '@riccon/shared'
import { detectEol, detectLanguage, previewStatusMeta } from '../format'

/**
 * 005 T021 预览状态栏派生（data-model §4.4）：
 * 语言（扩展名映射，未知=纯文本）、编码（文本固定 UTF-8）、EOL（首个换行；无=LF）、只读；
 * 图片/二进制/超限仅显示类型与只读（不显示编码/换行）。
 */

const TEXT: FileTextPreview = {
  path: 'src/hello.ts',
  name: 'hello.ts',
  kind: 'text',
  size: 42,
  modifiedAt: null,
  text: 'const a = 1\nconst b = 2',
  truncated: false,
  encoding: 'utf-8'
}

describe('detectLanguage', () => {
  it('maps common extensions to display names', () => {
    expect(detectLanguage('src/main.ts')).toBe('TypeScript')
    expect(detectLanguage('App.tsx')).toBe('TypeScript')
    expect(detectLanguage('index.js')).toBe('JavaScript')
    expect(detectLanguage('data.json')).toBe('JSON')
    expect(detectLanguage('README.md')).toBe('Markdown')
    expect(detectLanguage('style.css')).toBe('CSS')
    expect(detectLanguage('page.html')).toBe('HTML')
    expect(detectLanguage('script.py')).toBe('Python')
    expect(detectLanguage('run.sh')).toBe('Shell')
  })

  it('falls back to 纯文本 for unknown/missing extensions', () => {
    expect(detectLanguage('LICENSE')).toBe('纯文本')
    expect(detectLanguage('notes.unknown')).toBe('纯文本')
    expect(detectLanguage('')).toBe('纯文本')
  })
})

describe('detectEol', () => {
  it('detects CRLF vs LF from the first newline', () => {
    expect(detectEol('a\r\nb')).toBe('CRLF')
    expect(detectEol('a\nb')).toBe('LF')
    // 无换行 / 空文本 → LF
    expect(detectEol('single line')).toBe('LF')
    expect(detectEol('')).toBe('LF')
    // 首个换行是 LF（即使后续有 CRLF）→ LF
    expect(detectEol('a\nb\r\nc')).toBe('LF')
  })
})

describe('previewStatusMeta', () => {
  it('returns language/UTF-8/EOL/read-only for text', () => {
    expect(previewStatusMeta(TEXT)).toEqual({
      language: 'TypeScript',
      encoding: 'UTF-8',
      eol: 'LF',
      readOnly: true
    })
    expect(previewStatusMeta({ ...TEXT, text: 'a\r\nb' }).eol).toBe('CRLF')
  })

  it('returns type + read-only (no encoding/EOL) for image/binary/too-large', () => {
    const image: FileImagePreview = {
      path: 'assets/logo.png',
      name: 'logo.png',
      kind: 'image',
      size: 100,
      modifiedAt: null,
      mime: 'image/png',
      bytes: new Uint8Array([0x89, 0x50])
    }
    expect(previewStatusMeta(image)).toEqual({
      language: 'image/png',
      encoding: null,
      eol: null,
      readOnly: true
    })

    const binary: FileUnavailablePreview = {
      path: 'bin/app.exe',
      name: 'app.exe',
      kind: 'binary',
      size: 10,
      modifiedAt: null,
      reason: '二进制文件，暂不支持预览',
      mimeHint: 'application/octet-stream'
    }
    expect(previewStatusMeta(binary).language).toBe('application/octet-stream')
    expect(previewStatusMeta(binary).encoding).toBeNull()

    const tooLarge: FileUnavailablePreview = {
      path: 'huge.png',
      name: 'huge.png',
      kind: 'too-large',
      size: null,
      modifiedAt: null,
      reason: '图片超过 10MB，暂不支持预览',
      mimeHint: null
    }
    expect(previewStatusMeta(tooLarge)).toEqual({
      language: '二进制',
      encoding: null,
      eol: null,
      readOnly: true
    })
  })
})
