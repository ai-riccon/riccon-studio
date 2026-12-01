import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { UpdateManifest } from '@riccon/shared'
import {
  SDK_ENGINE_COMPAT,
  compareSemver,
  decideInstallability,
  isEngineVersionCompatible,
  isWithinCompatibilityWindow,
  listCompatibleManifestVersions,
  parseSemver,
  selectManifestVersion
} from '../version'

function makeManifest(): UpdateManifest {
  return {
    channel: 'stable',
    engine: {
      versions: [
        {
          version: '2.4.3',
          platform: 'win32-x64',
          url: 'https://mirror.example.com/2.4.3.zip',
          sha256: 'a'.repeat(64),
          compatMin: '2.4.0',
          compatMax: '2.4.9'
        },
        {
          version: '2.4.5',
          platform: 'win32-x64',
          url: 'https://mirror.example.com/2.4.5.zip',
          sha256: 'b'.repeat(64)
        },
        {
          version: '2.5.0',
          platform: 'win32-x64',
          url: 'https://mirror.example.com/2.5.0.zip',
          sha256: 'c'.repeat(64)
        },
        {
          version: '2.4.4',
          platform: 'darwin-arm64',
          url: 'https://mirror.example.com/2.4.4.zip',
          sha256: 'd'.repeat(64)
        }
      ]
    }
  }
}

describe('semver parsing and comparison', () => {
  it('parses strict semver and rejects loose input', () => {
    expect(parseSemver('2.4.3')).toEqual({ major: 2, minor: 4, patch: 3 })
    expect(parseSemver('2.4.3-beta.1')).toMatchObject({ prerelease: 'beta.1' })
    expect(parseSemver('2.4')).toBeNull()
    expect(parseSemver('v2.4.3')).toBeNull()
    expect(parseSemver('2.4.x')).toBeNull()
    expect(parseSemver('')).toBeNull()
  })

  it('orders versions numerically and treats prerelease as lower', () => {
    expect(compareSemver('2.4.3', '2.4.3')).toBe(0)
    expect(compareSemver('2.4.3', '2.4.10')).toBe(-1)
    expect(compareSemver('2.5.0', '2.4.9')).toBe(1)
    expect(compareSemver('2.4.3-beta', '2.4.3')).toBe(-1)
    expect(compareSemver('garbage', '2.4.3')).toBeNull()
  })
})

describe('SDK compatibility predicate (ensure 主判据)', () => {
  it('accepts engine versions sharing SDK major.minor only', () => {
    expect(SDK_ENGINE_COMPAT).toEqual({ major: 2, minor: 4 })
    expect(isEngineVersionCompatible('2.4.3')).toBe(true)
    expect(isEngineVersionCompatible('2.4.10')).toBe(true)
    expect(isEngineVersionCompatible('2.5.0')).toBe(false)
    expect(isEngineVersionCompatible('3.0.0')).toBe(false)
    expect(isEngineVersionCompatible('not-a-version')).toBe(false)
  })

  it('stays aligned with the installed @opencode/client version (anti-rot dynamic check)', () => {
    const clientPackagePath = join(
      __dirname,
      '../../../../../../node_modules/@opencode/client/package.json'
    )
    const pkg = JSON.parse(readFileSync(clientPackagePath, 'utf8')) as { version: string }
    expect(pkg.version.startsWith(`${SDK_ENGINE_COMPAT.major}.${SDK_ENGINE_COMPAT.minor}.`)).toBe(
      true
    )
  })
})

describe('manifest compatibility window (展示门槛)', () => {
  it('returns null when the manifest provides no bounds', () => {
    expect(isWithinCompatibilityWindow('2.4.3', {})).toBeNull()
  })

  it('treats bounds as inclusive and validates inputs', () => {
    expect(isWithinCompatibilityWindow('2.4.0', { compatMin: '2.4.0' })).toBe(true)
    expect(isWithinCompatibilityWindow('2.3.9', { compatMin: '2.4.0' })).toBe(false)
    expect(isWithinCompatibilityWindow('2.4.9', { compatMax: '2.4.9' })).toBe(true)
    expect(isWithinCompatibilityWindow('2.5.0', { compatMax: '2.4.9' })).toBe(false)
    expect(isWithinCompatibilityWindow('2.4.3', { compatMin: 'bad' })).toBe(false)
    expect(isWithinCompatibilityWindow('bad', { compatMin: '2.4.0' })).toBe(false)
  })
})

describe('installability decision matrix (冲突时 ensure 优先)', () => {
  it('compatible and within window → installable without conflict warnings', () => {
    const decision = decideInstallability('2.4.5', { compatMin: '2.4.0', compatMax: '2.4.9' })
    expect(decision).toMatchObject({
      compatible: true,
      withinManifestWindow: true,
      installable: true,
      warnings: []
    })
  })

  it('compatible but outside manifest window → still installable, with display warning', () => {
    const decision = decideInstallability('2.4.5', { compatMin: '2.4.8' })
    expect(decision.compatible).toBe(true)
    expect(decision.withinManifestWindow).toBe(false)
    expect(decision.installable).toBe(true)
    expect(decision.warnings.join(' ')).toContain('兼容窗口')
    expect(decision.warnings.join(' ')).toContain('以 SDK ensure 校验结果为准')
  })

  it('incompatible even when inside manifest window → not installable (ensure wins)', () => {
    const decision = decideInstallability('2.5.0', { compatMin: '2.0.0', compatMax: '3.0.0' })
    expect(decision.compatible).toBe(false)
    expect(decision.withinManifestWindow).toBe(true)
    expect(decision.installable).toBe(false)
    expect(decision.warnings.join(' ')).toContain('协议不兼容')
  })

  it('incompatible and outside window → not installable, both reasons reported', () => {
    const decision = decideInstallability('3.0.0', { compatMax: '2.9.9' })
    expect(decision.installable).toBe(false)
    expect(decision.warnings).toHaveLength(2)
  })
})

describe('manifest version selection', () => {
  it('filters by platform + predicate and sorts descending', () => {
    const versions = listCompatibleManifestVersions(makeManifest(), 'win32-x64')
    expect(versions.map((entry) => entry.version)).toEqual(['2.4.5', '2.4.3'])
    expect(listCompatibleManifestVersions(makeManifest(), 'darwin-arm64').map((v) => v.version)).toEqual([
      '2.4.4'
    ])
  })

  it('selects explicit version (metadata kept for UI warnings) or latest compatible', () => {
    const manifest = makeManifest()
    expect(selectManifestVersion(manifest, 'win32-x64')?.version).toBe('2.4.5')
    const explicit = selectManifestVersion(manifest, 'win32-x64', '2.5.0')
    expect(explicit?.version).toBe('2.5.0')
    expect(decideInstallability('2.5.0', explicit ?? {}).installable).toBe(false)
    expect(selectManifestVersion(manifest, 'win32-x64', '9.9.9')).toBeNull()
    expect(selectManifestVersion(manifest, 'linux-x64')).toBeNull()
  })
})
