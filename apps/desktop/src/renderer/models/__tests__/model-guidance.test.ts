import { describe, expect, it } from 'vitest'
import type { RError } from '@riccon/shared'
import { modelUnavailableGuidance } from '../model-guidance'

/**
 * 003 T042：无可用模型的可操作引导（仅 MODEL_NOT_AVAILABLE；文案指向「设置 → 模型」）。
 */

describe('modelUnavailableGuidance', () => {
  it('returns guidance for MODEL_NOT_AVAILABLE only', () => {
    const modelError: RError = {
      code: 'MODEL_NOT_AVAILABLE',
      message: '当前没有可用模型',
      action: 'openSettings'
    }
    const guidance = modelUnavailableGuidance(modelError)
    expect(guidance).not.toBeNull()
    expect(guidance).toContain('设置')
    expect(guidance).toContain('模型')

    expect(modelUnavailableGuidance({ code: 'INTERNAL', message: 'x' })).toBeNull()
    expect(modelUnavailableGuidance(null)).toBeNull()
    expect(modelUnavailableGuidance(undefined)).toBeNull()
  })
})
