import { describe, expect, it } from 'vitest'
import { isRError, type RError } from '@riccon/shared'
import { createSecureStorage, type SafeStorageLike } from '../secure'

function makeSafeStorage(overrides: Partial<SafeStorageLike> = {}): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    // 模拟 DPAPI：密文以 enc: 前缀包裹明文，便于断言 roundtrip 与异常路径
    encryptString: (plainText) => Buffer.from(`enc:${plainText}`, 'utf8'),
    decryptString: (encrypted) => {
      const text = encrypted.toString('utf8')
      if (!text.startsWith('enc:')) {
        throw new Error('bad ciphertext')
      }
      return text.slice('enc:'.length)
    },
    ...overrides
  }
}

async function expectSettingsInvalid(action: () => unknown): Promise<RError> {
  try {
    await action()
  } catch (error) {
    expect(isRError(error)).toBe(true)
    const rerror = error as RError
    expect(rerror.code).toBe('SETTINGS_INVALID')
    return rerror
  }
  throw new Error('expected SETTINGS_INVALID to be thrown')
}

describe('secure storage (safeStorage wrapper)', () => {
  it('round-trips secrets as base64 ciphertext without plaintext leakage', () => {
    const storage = createSecureStorage(makeSafeStorage())
    const cipher = storage.encrypt('sk-topsecret')
    expect(cipher).not.toContain('sk-topsecret')
    expect(Buffer.from(cipher, 'base64').toString('utf8')).toBe('enc:sk-topsecret')
    expect(storage.decrypt(cipher)).toBe('sk-topsecret')
  })

  it('rejects encrypt/decrypt when safeStorage is unavailable (no plaintext fallback)', async () => {
    const storage = createSecureStorage(makeSafeStorage({ isEncryptionAvailable: () => false }))
    expect(storage.isAvailable()).toBe(false)
    await expectSettingsInvalid(() => storage.encrypt('sk-x'))
    await expectSettingsInvalid(() => storage.decrypt('Y2lwaGVy'))
  })

  it('maps encrypt failures to SETTINGS_INVALID with diagnostic detail', async () => {
    const storage = createSecureStorage(
      makeSafeStorage({
        encryptString: () => {
          throw new Error('dpapi locked')
        }
      })
    )
    const rerror = await expectSettingsInvalid(() => storage.encrypt('sk-x'))
    expect(rerror.detail).toContain('dpapi locked')
  })

  it('treats isEncryptionAvailable throwing as unavailable', async () => {
    const storage = createSecureStorage(
      makeSafeStorage({
        isEncryptionAvailable: () => {
          throw new Error('probe failed')
        }
      })
    )
    expect(storage.isAvailable()).toBe(false)
    await expectSettingsInvalid(() => storage.encrypt('sk-x'))
  })

  it('maps decrypt failures to SETTINGS_INVALID', async () => {
    const storage = createSecureStorage(makeSafeStorage())
    await expectSettingsInvalid(() => storage.decrypt('not-a-cipher'))
  })
})
