import { describe, expect, expectTypeOf, it } from 'vitest'
import type { RErrorCode } from '../engine'
import {
  FILE_ERROR_CODES,
  FILE_FIND_MAX_RESULTS,
  FILE_IMAGE_PREVIEW_MAX_BYTES,
  FILE_TEXT_PREVIEW_MAX_BYTES,
  type AssertFileErrorCodesAreRErrorCodes,
  type FileActionInput,
  type FileEntryView,
  type FileErrorCode,
  type FileFindResult,
  type FileListResult,
  type FilePreviewView,
  type FileTarget,
  type FileUnavailablePreview
} from '../files'

/**
 * T001 共享文件视图类型与错误码（data-model.md §1/§2）：
 * 判别联合可窄化、错误码与 RErrorCode 同源、上限常量与契约一致。
 */

describe('file view types (data-model §1)', () => {
  it('declares entry/list/find/target/action shapes', () => {
    const entry: FileEntryView = { path: 'src/main.ts', name: 'main.ts', type: 'file' }
    const dir: FileEntryView = { path: 'src', name: 'src', type: 'directory' }
    const list: FileListResult = { directory: '', entries: [dir, entry] }
    const find: FileFindResult = { query: 'main', entries: [entry], truncated: false }
    const target: FileTarget = { directory: 'D:/ws/a', path: 'src/main.ts' }
    const action: FileActionInput = { ...target, action: 'reveal' }

    expect(list.directory).toBe('')
    expect(list.entries.map((item) => item.type)).toEqual(['directory', 'file'])
    expect(find.query).toBe('main')
    expect(find.truncated).toBe(false)
    expect(action.action).toBe('reveal')
    expect(action.directory).toBe('D:/ws/a')

    expectTypeOf<FileEntryView['type']>().toEqualTypeOf<'file' | 'directory'>()
    expectTypeOf<FileActionInput['action']>().toEqualTypeOf<'reveal' | 'open'>()
  })

  it('narrows FilePreviewView by kind and exposes branch-specific fields', () => {
    const text: FilePreviewView = {
      path: 'README.md',
      name: 'README.md',
      kind: 'text',
      size: 12,
      modifiedAt: 1_700_000_000_000,
      text: '# 标题',
      truncated: false,
      encoding: 'utf-8'
    }
    const image: FilePreviewView = {
      path: 'assets/logo.png',
      name: 'logo.png',
      kind: 'image',
      size: 4,
      modifiedAt: null,
      mime: 'image/png',
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    }
    const binary: FilePreviewView = {
      path: 'bin/app.exe',
      name: 'app.exe',
      kind: 'binary',
      size: 1024,
      modifiedAt: null,
      reason: '二进制文件',
      mimeHint: 'application/octet-stream'
    }
    const tooLarge: FilePreviewView = {
      path: 'assets/huge.jpg',
      name: 'huge.jpg',
      kind: 'too-large',
      size: 20 * 1024 * 1024,
      modifiedAt: null,
      reason: '图片超过 10MB',
      mimeHint: 'image/jpeg'
    }

    const previews: FilePreviewView[] = [text, image, binary, tooLarge]
    const kinds = previews.map((preview) => preview.kind)
    expect(kinds).toEqual(['text', 'image', 'binary', 'too-large'])

    const textPreview = previews[0]
    expect(textPreview?.kind).toBe('text')
    if (textPreview?.kind === 'text') {
      expect(textPreview.text).toBe('# 标题')
      expect(textPreview.truncated).toBe(false)
      expectTypeOf(textPreview.encoding).toEqualTypeOf<'utf-8'>()
    }

    const imagePreview = previews[1]
    if (imagePreview?.kind === 'image') {
      expect(imagePreview.mime).toBe('image/png')
      expect(imagePreview.bytes.byteLength).toBe(4)
      expectTypeOf(imagePreview.mime).toEqualTypeOf<
        'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
      >()
    }

    const unavailable = previews.filter(
      (preview): preview is FileUnavailablePreview =>
        preview.kind === 'binary' || preview.kind === 'too-large'
    )
    expect(unavailable.map((preview) => preview.reason)).toEqual([
      '二进制文件',
      '图片超过 10MB'
    ])
    expect(unavailable.map((preview) => preview.mimeHint)).toEqual([
      'application/octet-stream',
      'image/jpeg'
    ])
  })
})

describe('file error codes (data-model §2)', () => {
  it('lists exactly the five contract error codes without duplicates', () => {
    expect([...FILE_ERROR_CODES]).toEqual([
      'FILE_INVALID_INPUT',
      'FILE_PATH_DENIED',
      'FILE_NOT_FOUND',
      'FILE_UNSUPPORTED',
      'FILE_ENGINE_UNAVAILABLE'
    ])
    expect(new Set(FILE_ERROR_CODES).size).toBe(FILE_ERROR_CODES.length)
  })

  it('keeps error codes inside RErrorCode (compile-time assertion)', () => {
    expectTypeOf<AssertFileErrorCodesAreRErrorCodes>().toBeNever()
    expectTypeOf<FileErrorCode>().toMatchTypeOf<RErrorCode>()
  })
})

describe('file preview limits (data-model §FilePreviewView 校验)', () => {
  it('matches the contract byte/result limits', () => {
    expect(FILE_TEXT_PREVIEW_MAX_BYTES).toBe(256 * 1024)
    expect(FILE_IMAGE_PREVIEW_MAX_BYTES).toBe(10 * 1024 * 1024)
    expect(FILE_FIND_MAX_RESULTS).toBe(50)
  })
})
