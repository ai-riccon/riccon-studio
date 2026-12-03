import type { TempWorkspace } from './workspace'

/**
 * 004 T014 E2E 文件样本种子（quickstart §E2E / research R10）：
 * - 深层目录（src/nested/deep）验证懒加载逐层展开
 * - >256KB 文本（big.txt）与 32×32 PNG（image.png，006 T007 起可辨识彩色样本）、
 *   二进制（tool.exe）供 US2 预览截断/图片/二进制态
 * - 唯一文件名（unique-needle.txt）与 >50 匹配样本（many/match-file-*.txt）供 US3 搜索/超限
 * - .git / node_modules 隐藏规则样本（其余 dotfiles 不隐藏）
 * 仅写入本用例临时工作空间，不触碰真实用户目录（003 PII 教训）。
 */

/**
 * 006 T007（LOCAL-DEBT-006）：32×32 不透明确定性双色 PNG（左橙 #E8590C / 右绿 #0E9F6E）。
 * 生成方式：8-bit RGBA（color type 6）+ zlib level 9，固定扫描线 → 字节稳定可入库；
 * 替代原 1×1 透明样本（验收截图不可辨识）。
 */
export const PNG_32X32_BYTES: Uint8Array = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAOElEQVR42u3OMREAIAgAQAJ49rOElahnCwzBwPLD7x/vrOrYeVtCQEBAQEBAQEBAQEBAQEBgOvAB3sbMea6etbYAAAAASUVORK5CYII=',
  'base64'
)

/** 伪二进制（MZ 头 + NUL 字节；US2 判 binary 用）。 */
export const BINARY_FILE_BYTES: Uint8Array = Buffer.from([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfe, 0x00, 0x00
])

export interface SeedFilesOptions {
  /** big.txt 字节数（默认 300KB，>256KB 截断阈值）。 */
  bigTextBytes?: number
  /** 搜索样本数量（默认 55，>50 超限）。 */
  searchSampleCount?: number
}

export interface FilesFixtureSummary {
  bigTextBytes: number
  searchSampleCount: number
  uniqueNeedlePath: string
}

/** 向临时工作空间写入 US1–US4 所需文件样本（幂等：重复调用覆盖同名文件）。 */
export async function seedFilesWorkspace(
  workspace: TempWorkspace,
  options: SeedFilesOptions = {}
): Promise<FilesFixtureSummary> {
  const bigTextBytes = options.bigTextBytes ?? 300 * 1024
  const searchSampleCount = options.searchSampleCount ?? 55

  // 根层：文本/图片/二进制/README（目录优先排序断言样本）
  await workspace.writeFile('README.md', '# Riccon files fixture\n\n用于 US1 浏览与后续预览。\n')
  await workspace.writeFile('big.txt', 'a'.repeat(bigTextBytes))
  await workspace.writeFile('image.png', PNG_32X32_BYTES)
  await workspace.writeFile('tool.exe', BINARY_FILE_BYTES)

  // 深层目录：懒加载逐层展开（src → nested → deep → deep.txt）
  await workspace.writeFile('src/hello.ts', 'export const hello = 1\n')
  await workspace.writeFile('src/nested/deep/deep.txt', 'deep file\n')

  // 隐藏规则样本
  await workspace.writeFile('.git/config', '[core]\n\trepositoryformatversion = 0\n')
  await workspace.writeFile('node_modules/pkg/index.js', 'module.exports = 1\n')

  // 搜索样本：唯一文件名 + >50 匹配
  await workspace.writeFile('unique-needle.txt', 'needle\n')
  for (let index = 0; index < searchSampleCount; index += 1) {
    const suffix = String(index).padStart(2, '0')
    await workspace.writeFile(`many/match-file-${suffix}.txt`, `match ${suffix}\n`)
  }

  return { bigTextBytes, searchSampleCount, uniqueNeedlePath: 'unique-needle.txt' }
}
