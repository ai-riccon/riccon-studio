import { describe, expect, it } from 'vitest'
import { zhCN } from '../../i18n/zh-CN'
import { fileNameOf, formatBytes, joinAbsolutePath, splitPathSegments } from '../format'

/**
 * T010 渲染工具（data-model §1；contracts §复制路径无 IPC）：
 * formatBytes 边界、路径段/文件名、复制路径组合（Windows/ POSIX 分隔符风格）。
 */

describe('formatBytes', () => {
  it('returns an em dash for null/invalid values (external mode has no size)', () => {
    expect(formatBytes(null)).toBe('—')
    expect(formatBytes(undefined)).toBe('—')
    expect(formatBytes(Number.NaN)).toBe('—')
    expect(formatBytes(-1)).toBe('—')
  })

  it('formats bytes/KB/MB/GB with one decimal below 10', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(256 * 1024)).toBe('256 KB')
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB')
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
  })
})

describe('path helpers', () => {
  it('splits POSIX and backslash paths into breadcrumb segments', () => {
    expect(splitPathSegments('a/b/c.ts')).toEqual(['a', 'b', 'c.ts'])
    expect(splitPathSegments('a\\b\\c.ts')).toEqual(['a', 'b', 'c.ts'])
    expect(splitPathSegments('/a//b/')).toEqual(['a', 'b'])
    expect(splitPathSegments('')).toEqual([])
  })

  it('extracts the file name', () => {
    expect(fileNameOf('src/main.ts')).toBe('main.ts')
    expect(fileNameOf('src\\nested\\file.txt')).toBe('file.txt')
    expect(fileNameOf('')).toBe('')
  })

  it('joins the absolute copy path using the directory separator style', () => {
    expect(joinAbsolutePath('D:\\ws\\a', 'src/main.ts')).toBe('D:\\ws\\a\\src\\main.ts')
    expect(joinAbsolutePath('D:\\ws\\a\\', 'src\\main.ts')).toBe('D:\\ws\\a\\src\\main.ts')
    expect(joinAbsolutePath('/home/ws', 'src/main.ts')).toBe('/home/ws/src/main.ts')
    expect(joinAbsolutePath('D:/ws/a', 'src/main.ts')).toBe('D:/ws/a/src/main.ts')
    expect(joinAbsolutePath('D:\\ws\\a', '')).toBe('D:\\ws\\a')
    expect(joinAbsolutePath('', 'src/main.ts')).toBe('src/main.ts')
  })
})

describe('files i18n copy (zh-CN)', () => {
  it('documents the panel/preview strings used by the file feature', () => {
    expect(zhCN.files.panelTitle).toBe('工作区文件')
    expect(zhCN.files.filterPlaceholder).toBe('筛选文件…')
    expect(zhCN.files.searchTruncated).toBe('仅显示前 50 条')
    expect(zhCN.files.truncated).toBe('已截断')
    expect(zhCN.files.copyPath).toBe('复制路径')
    expect(zhCN.files.copyRelativePath).toBe('复制相对路径')
    expect(zhCN.files.reveal).toBe('在文件资源管理器中显示')
    expect(zhCN.files.openWithSystem).toBe('用系统应用打开')
    expect(zhCN.files.backToChat).toBe('返回对话')
  })
})
