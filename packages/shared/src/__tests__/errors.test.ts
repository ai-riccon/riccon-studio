import { describe, expect, expectTypeOf, it } from 'vitest'
import { isRError, type RError, type RErrorCode } from '../engine'

/**
 * T007：RErrorCode 002 扩展（contracts/ipc-contract.md §错误契约）。
 * 新码为编译期契约；isRError 需继续接受结构化 RError。
 */

const EXTENDED_CODES = [
  'WORKSPACE_INVALID',
  'WORKSPACE_NOT_FOUND',
  'CHAT_ENGINE_UNAVAILABLE',
  'CHAT_SESSION_NOT_FOUND',
  'CHAT_PERMISSION_NOT_FOUND',
  'ATTACHMENT_INVALID',
  'CHAT_INVALID_INPUT'
] as const

/** 003 增量（specs/003-model-and-usage/contracts/ipc-contract.md §错误契约）。 */
const MODEL_CODES = [
  'MODEL_INVALID_INPUT',
  'MODEL_PROVIDER_NOT_FOUND',
  'MODEL_CREDENTIAL_INVALID',
  'MODEL_OAUTH_FAILED',
  'MODEL_NOT_AVAILABLE'
] as const

describe('RErrorCode 002 extension', () => {
  it('accepts every new chat/workspace error code at type level', () => {
    for (const code of EXTENDED_CODES) {
      expectTypeOf(code).toMatchTypeOf<RErrorCode>()
    }
  })

  it('keeps 001 codes assignable', () => {
    expectTypeOf<'ENGINE_START_FAILED'>().toMatchTypeOf<RErrorCode>()
    expectTypeOf<'EXTERNAL_AUTH_FAILED'>().toMatchTypeOf<RErrorCode>()
    expectTypeOf<'SETTINGS_INVALID'>().toMatchTypeOf<RErrorCode>()
    expectTypeOf<'INTERNAL'>().toMatchTypeOf<RErrorCode>()
  })

  it('rejects codes outside the contract', () => {
    expectTypeOf<'NOT_A_REAL_CODE'>().not.toMatchTypeOf<RErrorCode>()
  })

  it('keeps isRError accepting structured errors with new codes', () => {
    for (const code of EXTENDED_CODES) {
      const error: RError = { code, message: `message:${code}` }
      expect(isRError(error)).toBe(true)
    }
    expect(isRError({ code: 'CHAT_INVALID_INPUT' })).toBe(false)
    expect(isRError(null)).toBe(false)
  })
})

describe('RErrorCode 003 model extension', () => {
  it('accepts every model error code at type level', () => {
    for (const code of MODEL_CODES) {
      expectTypeOf(code).toMatchTypeOf<RErrorCode>()
    }
  })

  it('keeps isRError accepting structured errors with model codes', () => {
    for (const code of MODEL_CODES) {
      const error: RError = { code, message: `message:${code}`, action: 'retry' }
      expect(isRError(error)).toBe(true)
    }
  })
})

describe('RErrorCode 005 workspace scratch extension', () => {
  it('accepts WORKSPACE_SCRATCH_FAILED and keeps it structured', () => {
    expectTypeOf<'WORKSPACE_SCRATCH_FAILED'>().toMatchTypeOf<RErrorCode>()
    const error: RError = {
      code: 'WORKSPACE_SCRATCH_FAILED',
      message: '无法创建临时工作空间',
      detail: 'mkdir failed'
    }
    expect(isRError(error)).toBe(true)
  })
})
