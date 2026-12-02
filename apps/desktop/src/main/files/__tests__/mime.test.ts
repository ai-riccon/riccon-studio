import { describe, expect, it } from 'vitest'
import { FILE_TEXT_PREVIEW_MAX_BYTES } from '@riccon/shared'
import {
  BINARY_PROBE_BYTES,
  buildTextPreview,
  detectImageMime,
  isLikelyBinary
} from '../mime'

/**
 * T003 MIME/二进制/截断工具（research R3/R4）：
 * magic bytes 识别、8KB 探测、256KB 截断且不破坏多字节序列。
 */

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values)
}

const encoder = new TextEncoder()

describe('detectImageMime (magic bytes)', () => {
  it('recognizes png/jpeg/gif/webp signatures', () => {
    expect(detectImageMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00))).toBe(
      'image/png'
    )
    expect(detectImageMime(bytes(0xff, 0xd8, 0xff, 0xe0, 0x00))).toBe('image/jpeg')
    expect(detectImageMime(bytes(0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 0x00))).toBe('image/gif')
    expect(detectImageMime(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x00))).toBe('image/gif')
    expect(
      detectImageMime(
        bytes(0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50)
      )
    ).toBe('image/webp')
  })

  it('returns null for non-image content and truncated signatures', () => {
    expect(detectImageMime(encoder.encode('hello world'))).toBeNull()
    expect(detectImageMime(bytes(0x89, 0x50))).toBeNull()
    // RIFF 容器但不是 WEBP（如 WAV）
    expect(
      detectImageMime(
        bytes(0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45)
      )
    ).toBeNull()
    expect(detectImageMime(new Uint8Array(0))).toBeNull()
  })
})

describe('isLikelyBinary (first 8KB NUL / UTF-8 failure)', () => {
  it('treats valid UTF-8 text as text', () => {
    expect(isLikelyBinary(new Uint8Array(0))).toBe(false)
    expect(isLikelyBinary(encoder.encode('你好，世界\nline2'))).toBe(false)
  })

  it('treats NUL bytes in the probe window as binary', () => {
    expect(isLikelyBinary(bytes(0x68, 0x69, 0x00))).toBe(true)
    expect(isLikelyBinary(new Uint8Array(64))).toBe(true)
  })

  it('treats invalid UTF-8 sequences as binary', () => {
    expect(isLikelyBinary(bytes(0xff, 0xfe, 0x80, 0x81))).toBe(true)
    // 0xC3 后缺续字节且流结束：单字节非法
    expect(isLikelyBinary(bytes(0x61, 0xc3))).toBe(true)
  })

  it('only probes the first 8KB (documented window)', () => {
    const buffer = new Uint8Array(BINARY_PROBE_BYTES + 1).fill(0x61)
    buffer[BINARY_PROBE_BYTES] = 0x00
    expect(isLikelyBinary(buffer)).toBe(false)
  })
})

describe('buildTextPreview (256KB truncation metadata)', () => {
  it('returns decoded text without truncation for complete small content', () => {
    const preview = buildTextPreview(encoder.encode('line1\n第二行'))
    expect(preview).toEqual({ text: 'line1\n第二行', truncated: false, encoding: 'utf-8' })
  })

  it('marks truncated when bytes exceed the limit and slices to it', () => {
    const preview = buildTextPreview(encoder.encode('abcdefghij'), { limitBytes: 5 })
    expect(preview.truncated).toBe(true)
    expect(preview.text).toBe('abcde')
    expect(preview.encoding).toBe('utf-8')
  })

  it('marks truncated when the caller signals an incomplete read', () => {
    const preview = buildTextPreview(encoder.encode('partial'), { complete: false })
    expect(preview).toEqual({ text: 'partial', truncated: true, encoding: 'utf-8' })
  })

  it('does not corrupt multi-byte characters at the truncation boundary', () => {
    // '你好' = E4 BD A0 E5 A5 BD；limit=4 落在第二个字符中间
    const preview = buildTextPreview(encoder.encode('你好'), { limitBytes: 4 })
    expect(preview.truncated).toBe(true)
    expect(preview.text).toBe('你')
    expect(preview.text).not.toContain('\uFFFD')
  })

  it('defaults to the 256KB contract limit', () => {
    const big = new Uint8Array(FILE_TEXT_PREVIEW_MAX_BYTES + 1).fill(0x61)
    const preview = buildTextPreview(big)
    expect(preview.truncated).toBe(true)
    expect(preview.text.length).toBe(FILE_TEXT_PREVIEW_MAX_BYTES)
  })
})
