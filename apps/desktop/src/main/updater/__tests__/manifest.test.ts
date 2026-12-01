import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRError, type RError } from '@riccon/shared'
import {
  assertAllowedRemoteUrl,
  computeSha256File,
  fetchUpdateManifest,
  findManifestEntry,
  isAllowedRemoteUrl,
  isSha256Hex,
  parseUpdateManifest,
  verifySha256File
} from '../manifest'

const VALID_SHA = '4b78df40b66b70bb1f7c02690294d4a0467c38f4563b2f35309b402bc77ad92d'

function makeRawManifest(overrides: Record<string, unknown> = {}): unknown {
  return {
    channel: 'stable',
    engine: {
      versions: [
        {
          version: '2.4.3',
          platform: 'win32-x64',
          url: 'https://mirror.example.com/opencode-2.4.3.zip',
          sha256: VALID_SHA,
          compatMin: '2.4.0',
          compatMax: '2.4.9',
          notes: 'bugfix'
        }
      ]
    },
    ...overrides
  }
}

async function asRError(promise: Promise<unknown> | (() => unknown)): Promise<RError> {
  try {
    if (typeof promise === 'function') {
      await promise()
    } else {
      await promise
    }
  } catch (error) {
    expect(isRError(error)).toBe(true)
    return error as RError
  }
  throw new Error('expected rejection')
}

describe('remote URL safety (HTTPS 强制 + localhost 例外)', () => {
  it('allows https anywhere and http only on localhost', () => {
    expect(isAllowedRemoteUrl('https://mirror.example.com/engine.zip')).toBe(true)
    expect(isAllowedRemoteUrl('http://localhost:8443/engine.zip')).toBe(true)
    expect(isAllowedRemoteUrl('http://127.0.0.1:8443/engine.zip')).toBe(true)
    expect(isAllowedRemoteUrl('http://[::1]:8443/engine.zip')).toBe(true)
    expect(isAllowedRemoteUrl('http://mirror.example.com/engine.zip')).toBe(false)
    expect(isAllowedRemoteUrl('ftp://mirror.example.com/engine.zip')).toBe(false)
    expect(isAllowedRemoteUrl('file:///C:/engine.zip')).toBe(false)
    expect(isAllowedRemoteUrl('not-a-url')).toBe(false)
  })

  it('assertAllowedRemoteUrl throws UPDATE_CHECK_FAILED for insecure URLs', async () => {
    expect(() => assertAllowedRemoteUrl('https://mirror.example.com/x.zip')).not.toThrow()
    const rerror = await asRError(() => assertAllowedRemoteUrl('http://mirror.example.com/x.zip'))
    expect(rerror.code).toBe('UPDATE_CHECK_FAILED')
    expect(rerror.detail).toContain('HTTPS')
  })
})

describe('manifest schema validation', () => {
  it('accepts a valid manifest and preserves fields', () => {
    const manifest = parseUpdateManifest(makeRawManifest())
    expect(manifest.channel).toBe('stable')
    expect(manifest.engine.versions).toHaveLength(1)
    expect(manifest.engine.versions[0]).toMatchObject({
      version: '2.4.3',
      platform: 'win32-x64',
      compatMin: '2.4.0',
      compatMax: '2.4.9'
    })
  })

  it('rejects structural problems with aggregated details', async () => {
    const nullManifest = await asRError(() => parseUpdateManifest(null))
    expect(nullManifest.code).toBe('UPDATE_CHECK_FAILED')
    const missingVersions = await asRError(() =>
      parseUpdateManifest({ channel: 'stable', engine: {} })
    )
    expect(missingVersions.detail).toContain('engine.versions')

    const emptyVersions = await asRError(() =>
      parseUpdateManifest({ channel: 'stable', engine: { versions: [] } })
    )
    expect(emptyVersions.detail).toContain('非空数组')
  })

  it('rejects invalid entry fields (platform/semver/sha/url/compat bounds)', async () => {
    const cases: Array<{ mutate: (entry: Record<string, unknown>) => void; expected: string }> = [
      { mutate: (entry) => (entry['platform'] = 'aix-ppc64'), expected: 'platform' },
      { mutate: (entry) => (entry['version'] = 'latest'), expected: 'semver' },
      { mutate: (entry) => (entry['sha256'] = 'abc'), expected: 'sha256' },
      { mutate: (entry) => (entry['url'] = 'http://mirror.example.com/x.zip'), expected: 'HTTPS' },
      { mutate: (entry) => (entry['compatMin'] = '2.4'), expected: 'compatMin' }
    ]
    for (const testCase of cases) {
      const raw = makeRawManifest() as { engine: { versions: Array<Record<string, unknown>> } }
      testCase.mutate(raw.engine.versions[0] ?? {})
      const rerror = await asRError(() => parseUpdateManifest(raw))
      expect(rerror.detail).toContain(testCase.expected)
    }
  })

  it('rejects duplicate platform@version entries', async () => {
    const raw = makeRawManifest() as { engine: { versions: unknown[] } }
    raw.engine.versions.push(raw.engine.versions[0])
    const rerror = await asRError(() => parseUpdateManifest(raw))
    expect(rerror.detail).toContain('重复')
  })
})

describe('fetchUpdateManifest', () => {
  it('fetches and validates via injected fetch', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(makeRawManifest()), { status: 200 }))
    const manifest = await fetchUpdateManifest('https://mirror.example.com/manifest.json', {
      fetchImpl: fetchImpl as unknown as typeof fetch
    })
    expect(manifest.engine.versions[0]?.version).toBe('2.4.3')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('rejects insecure manifest URL before any network call', async () => {
    const fetchImpl = vi.fn()
    const rerror = await asRError(() =>
      fetchUpdateManifest('http://mirror.example.com/manifest.json', {
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    )
    expect(rerror.code).toBe('UPDATE_CHECK_FAILED')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('maps HTTP failures and network errors to UPDATE_CHECK_FAILED', async () => {
    const httpError = await asRError(() =>
      fetchUpdateManifest('https://mirror.example.com/manifest.json', {
        fetchImpl: (async () => new Response('oops', { status: 500 })) as unknown as typeof fetch
      })
    )
    expect(httpError.detail).toContain('500')

    const networkError = await asRError(() =>
      fetchUpdateManifest('https://mirror.example.com/manifest.json', {
        fetchImpl: (async () => {
          throw new Error('ECONNREFUSED')
        }) as unknown as typeof fetch
      })
    )
    expect(networkError.detail).toContain('ECONNREFUSED')
  })
})

describe('SHA256 utilities', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'riccon-manifest-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('computes and verifies SHA256 known vector', async () => {
    const filePath = join(dir, 'hello.txt')
    await writeFile(filePath, 'hello', 'utf8')
    const hash = await computeSha256File(filePath)
    expect(hash).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
    expect(await verifySha256File(filePath, hash.toUpperCase())).toBe(hash)
  })

  it('rejects hash mismatch and malformed expected hash', async () => {
    const filePath = join(dir, 'payload.bin')
    await writeFile(filePath, 'payload', 'utf8')
    const mismatch = await asRError(() => verifySha256File(filePath, '0'.repeat(64)))
    expect(mismatch.code).toBe('UPDATE_HASH_MISMATCH')
    expect(mismatch.detail).toContain('不匹配')

    const malformed = await asRError(() => verifySha256File(filePath, 'zzz'))
    expect(malformed.code).toBe('UPDATE_HASH_MISMATCH')
  })

  it('recognizes hex format and locates manifest entries', () => {
    expect(isSha256Hex(VALID_SHA)).toBe(true)
    expect(isSha256Hex('xyz')).toBe(false)
    const manifest = parseUpdateManifest(makeRawManifest())
    expect(findManifestEntry(manifest, 'win32-x64', '2.4.3')?.sha256).toBe(VALID_SHA)
    expect(findManifestEntry(manifest, 'win32-x64', '9.9.9')).toBeNull()
  })
})
