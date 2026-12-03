import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { credentialSavedMessage } from '../ModelsSection'

/**
 * 006 T005（LOCAL-DEBT-004）：凭证保存成功提示使用固定 key，合并同文案；
 * 不同文案提示（外部凭证/默认模型）保持独立。不 mock AntD，直接断言 helper 参数契约。
 */

describe('credentialSavedMessage (LOCAL-DEBT-004)', () => {
  it('returns the saved-key copy with the fixed merge key', () => {
    expect(credentialSavedMessage()).toEqual({
      content: '凭证已保存并激活',
      key: 'ric-credentials-saved'
    })
  })

  it('wires the merged toast into the save path while other copy stays independent (source contract)', async () => {
    const source = await readFile(new URL('../ModelsSection.tsx', import.meta.url), 'utf8')
    expect(source).toContain('void message.success(credentialSavedMessage())')
    // 其余提示使用各自文案（不同文案不受合并 key 影响）
    expect(source).toContain('void message.success(zhCN.credentials.savedExternal)')
    expect(source).toContain('void message.success(zhCN.models.setDefaultSuccess(model.name))')
  })
})
