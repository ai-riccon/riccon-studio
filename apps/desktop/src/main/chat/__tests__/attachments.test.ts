import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from '@riccon/shared'
import {
  createAttachmentService,
  toFileUri,
  type AttachmentDialog
} from '../attachments'

/**
 * T010 附件校验（data-model.md §AttachmentRef / §常量.MAX_ATTACHMENTS/MAX_ATTACHMENT_BYTES）：
 * 原生多选（可注入 dialog）+ realpath 工作空间前缀 + 普通文件 + 数量/大小校验 + file:// URI。
 * E2E 路径注入钩子属 T026；本批只覆盖纯逻辑。
 */

let root: string
let workspace: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'riccon-attach-test-'))
  workspace = path.join(root, 'ws')
  await mkdir(workspace, { recursive: true })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

interface DialogSpec {
  canceled?: boolean
  filePaths: string[]
}

function makeDialog(spec: DialogSpec): AttachmentDialog & {
  showOpenDialog: ReturnType<typeof vi.fn>
} {
  return {
    showOpenDialog: vi.fn(async () => ({
      canceled: spec.canceled ?? false,
      filePaths: spec.filePaths
    }))
  }
}

async function writeWorkspaceFile(relativePath: string, content: string): Promise<string> {
  const file = path.join(workspace, relativePath)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content)
  return file
}

describe('attachment service — dialog + validation', () => {
  it('returns an empty list when the dialog is canceled', async () => {
    const dialog = makeDialog({ canceled: true, filePaths: [] })
    const service = createAttachmentService({ dialog })
    await expect(service.pick(workspace)).resolves.toEqual([])
    expect(dialog.showOpenDialog).toHaveBeenCalledTimes(1)
    expect(dialog.showOpenDialog.mock.calls[0]?.[0]).toMatchObject({
      properties: ['openFile', 'multiSelections']
    })
  })

  it('returns canonical refs for regular files inside the workspace', async () => {
    const file = await writeWorkspaceFile('docs/note.txt', 'hello')
    const dialog = makeDialog({ filePaths: [file] })
    const service = createAttachmentService({ dialog })

    const refs = await service.pick(workspace)

    expect(refs).toEqual([
      {
        path: await realpath(file),
        name: 'note.txt',
        size: 5
      }
    ])
  })

  it('rejects files outside the workspace (including prefix siblings)', async () => {
    const evilSibling = path.join(root, 'ws-evil')
    await mkdir(evilSibling, { recursive: true })
    const outside = path.join(evilSibling, 'secret.txt')
    await writeFile(outside, 'x')

    const service = createAttachmentService({
      dialog: makeDialog({ filePaths: [outside] })
    })
    await expect(service.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })
  })

  it('rejects directories, missing paths and traversal attempts', async () => {
    const dir = path.join(workspace, 'subdir')
    await mkdir(dir)
    const service = createAttachmentService({
      dialog: makeDialog({ filePaths: [dir] })
    })
    await expect(service.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })

    const missing = createAttachmentService({
      dialog: makeDialog({ filePaths: [path.join(workspace, 'missing.txt')] })
    })
    await expect(missing.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })

    const traversal = createAttachmentService({
      dialog: makeDialog({
        filePaths: [path.join(workspace, '..', 'escape.txt')]
      })
    })
    await writeFile(path.join(root, 'escape.txt'), 'x')
    await expect(traversal.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })
  })

  it('enforces the attachment count limit', async () => {
    const files = [
      await writeWorkspaceFile('a.txt', 'a'),
      await writeWorkspaceFile('b.txt', 'b'),
      await writeWorkspaceFile('c.txt', 'c')
    ]
    const service = createAttachmentService({
      dialog: makeDialog({ filePaths: files }),
      maxAttachments: 2
    })
    await expect(service.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })
  })

  it('enforces the per-file size limit (boundary inclusive)', async () => {
    const big = await writeWorkspaceFile('big.bin', 'x'.repeat(11))
    const service = createAttachmentService({
      dialog: makeDialog({ filePaths: [big] }),
      maxBytes: 10
    })
    await expect(service.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })

    const exact = await writeWorkspaceFile('exact.bin', 'x'.repeat(10))
    const okService = createAttachmentService({
      dialog: makeDialog({ filePaths: [exact] }),
      maxBytes: 10
    })
    await expect(okService.pick(workspace)).resolves.toMatchObject([
      { name: 'exact.bin', size: 10 }
    ])
  })

  it('defaults to the shared MAX_* limits', async () => {
    expect(MAX_ATTACHMENTS).toBe(10)
    expect(MAX_ATTACHMENT_BYTES).toBe(20_000_000)

    const files: string[] = []
    for (let index = 0; index < MAX_ATTACHMENTS + 1; index += 1) {
      files.push(await writeWorkspaceFile(`many-${index}.txt`, 'x'))
    }
    const service = createAttachmentService({ dialog: makeDialog({ filePaths: files }) })
    await expect(service.pick(workspace)).rejects.toMatchObject({
      code: 'ATTACHMENT_INVALID'
    })
  })
})

describe('attachment service — file:// URI', () => {
  it('converts absolute paths to file URLs with encoding', () => {
    const uri = toFileUri(path.join(workspace, 'with space.txt'))
    expect(uri.startsWith('file:///')).toBe(true)
    expect(uri).toContain('with%20space.txt')
  })
})
