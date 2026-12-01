import { isRError, type RError } from '@riccon/shared'

/**
 * safeStorage 封装：凭证加解密唯一入口。
 * 硬性不变式（data-model.md §更新原子性与失败模式）：safeStorage 不可用或加解密失败
 * → 返回 SETTINGS_INVALID 并拒绝保存，禁止明文降级。
 */

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export interface SecureStorage {
  isAvailable(): boolean
  /** 返回 base64 密文；不可用/失败时抛出 RError（SETTINGS_INVALID）。 */
  encrypt(plainText: string): string
  /** 接受 base64 密文；不可用/失败时抛出 RError（SETTINGS_INVALID）。 */
  decrypt(cipherText: string): string
}

export function settingsInvalid(detail: string, message = '设置无效'): RError {
  return { code: 'SETTINGS_INVALID', message, detail }
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return typeof error === 'string' ? error : JSON.stringify(error)
}

function assertInitialized(storage: SecureStorage): void {
  if (!storage.isAvailable()) {
    throw settingsInvalid('safeStorage 不可用（OS 安全存储未就绪）', '系统安全存储不可用，无法处理凭证')
  }
}

/** 将 Electron safeStorage 适配为可注入的 SecureStorage（测试可注入 fake）。 */
export function createSecureStorage(safeStorage: SafeStorageLike): SecureStorage {
  const storage: SecureStorage = {
    isAvailable: () => {
      try {
        return safeStorage.isEncryptionAvailable()
      } catch {
        return false
      }
    },
    encrypt: (plainText: string) => {
      assertInitialized(storage)
      try {
        const encrypted = safeStorage.encryptString(plainText)
        const encoded = encrypted.toString('base64')
        if (encoded.length === 0) {
          throw new Error('empty ciphertext')
        }
        return encoded
      } catch (error) {
        if (isRError(error)) {
          throw error
        }
        throw settingsInvalid(`凭证加密失败: ${describeError(error)}`, '凭证加密失败，未保存')
      }
    },
    decrypt: (cipherText: string) => {
      assertInitialized(storage)
      try {
        return safeStorage.decryptString(Buffer.from(cipherText, 'base64'))
      } catch (error) {
        if (isRError(error)) {
          throw error
        }
        throw settingsInvalid(`凭证解密失败: ${describeError(error)}`, '凭证解密失败')
      }
    }
  }
  return storage
}
