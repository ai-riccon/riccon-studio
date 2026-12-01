import type { EnginePlatform, UpdateManifest, UpdateManifestVersion } from '@riccon/shared'

/**
 * 引擎版本校验（T019，research R6 / ADR-003）：
 * - ensure version 谓词为主判据：SDK 与 opencode server 同协议发版（ADR-003），
 *   要求引擎 major.minor 与 SDK（@opencode/client）一致
 * - UpdateManifest.engine.versions[].compatMin/compatMax 为「展示门槛」：不满足时给出可读提示，
 *   但 installable 始终以 ensure 谓词结论为准（冲突时 ensure 优先）
 */

/** SDK 兼容窗口（major.minor）。必须与安装的 @opencode/client 版本一致（单测动态核对）。 */
export const SDK_ENGINE_COMPAT = { major: 2, minor: 4 } as const

export interface SemverParts {
  major: number
  minor: number
  patch: number
  prerelease?: string
}

/** 严格 semver 解析（x.y.z[-pre]）；非法返回 null。 */
export function parseSemver(input: string): SemverParts | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(input.trim())
  if (match === null) {
    return null
  }
  const [, major, minor, patch, prerelease] = match
  if (major === undefined || minor === undefined || patch === undefined) {
    return null
  }
  const parsed: SemverParts = {
    major: Number.parseInt(major, 10),
    minor: Number.parseInt(minor, 10),
    patch: Number.parseInt(patch, 10)
  }
  if (prerelease !== undefined) {
    parsed.prerelease = prerelease
  }
  return parsed
}

/** semver 比较（忽略构建元数据；prerelease 视为低于同版本正式版）。任一非法返回 null。 */
export function compareSemver(a: string, b: string): number | null {
  const left = parseSemver(a)
  const right = parseSemver(b)
  if (left === null || right === null) {
    return null
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) {
      return left[key] < right[key] ? -1 : 1
    }
  }
  if (left.prerelease === right.prerelease) {
    return 0
  }
  if (left.prerelease === undefined) {
    return 1
  }
  if (right.prerelease === undefined) {
    return -1
  }
  return left.prerelease < right.prerelease ? -1 : 1
}

/** ensure 谓词（主判据）：引擎 major.minor 与 SDK 兼容窗口一致。 */
export function isEngineVersionCompatible(version: string): boolean {
  const parsed = parseSemver(version)
  if (parsed === null) {
    return false
  }
  return parsed.major === SDK_ENGINE_COMPAT.major && parsed.minor === SDK_ENGINE_COMPAT.minor
}

export interface CompatibilityWindow {
  compatMin?: string
  compatMax?: string
}

/**
 * 清单兼容窗口判定（展示门槛；边界含端点）。
 * 返回 null 表示清单未提供任何边界（无法判定展示门槛）。
 */
export function isWithinCompatibilityWindow(
  version: string,
  window: CompatibilityWindow
): boolean | null {
  if (window.compatMin === undefined && window.compatMax === undefined) {
    return null
  }
  if (parseSemver(version) === null) {
    return false
  }
  if (window.compatMin !== undefined) {
    const comparison = compareSemver(version, window.compatMin)
    if (comparison === null || comparison < 0) {
      return false
    }
  }
  if (window.compatMax !== undefined) {
    const comparison = compareSemver(version, window.compatMax)
    if (comparison === null || comparison > 0) {
      return false
    }
  }
  return true
}

export interface InstallabilityDecision {
  version: string
  /** ensure 谓词结论（主判据） */
  compatible: boolean
  /** 清单窗口展示门槛；null=清单未给边界 */
  withinManifestWindow: boolean | null
  /** 冲突时以 ensure 为准：installable === compatible */
  installable: boolean
  warnings: string[]
}

function describeWindow(window: CompatibilityWindow): string {
  const parts: string[] = []
  if (window.compatMin !== undefined) {
    parts.push(`>= ${window.compatMin}`)
  }
  if (window.compatMax !== undefined) {
    parts.push(`<= ${window.compatMax}`)
  }
  return parts.join(' 且 ')
}

export function decideInstallability(
  version: string,
  window: CompatibilityWindow = {}
): InstallabilityDecision {
  const compatible = isEngineVersionCompatible(version)
  const withinManifestWindow = isWithinCompatibilityWindow(version, window)
  const warnings: string[] = []
  if (!compatible) {
    warnings.push(
      `引擎 ${version} 与当前 SDK（${SDK_ENGINE_COMPAT.major}.${SDK_ENGINE_COMPAT.minor}.x）协议不兼容，需升级客户端`
    )
  }
  if (withinManifestWindow === false) {
    warnings.push(`引擎 ${version} 超出发布清单兼容窗口（${describeWindow(window)}）`)
  }
  if (compatible && withinManifestWindow === false) {
    warnings.push('发布清单窗口与 SDK 谓词冲突，以 SDK ensure 校验结果为准')
  }
  return { version, compatible, withinManifestWindow, installable: compatible, warnings }
}

/** 从清单中筛选指定平台的兼容版本（按版本号降序）。 */
export function listCompatibleManifestVersions(
  manifest: UpdateManifest,
  platform: EnginePlatform
): UpdateManifestVersion[] {
  return manifest.engine.versions
    .filter(
      (entry) => entry.platform === platform && isEngineVersionCompatible(entry.version)
    )
    .sort((left, right) => {
      const comparison = compareSemver(right.version, left.version)
      return comparison ?? 0
    })
}

/** 在清单中定位指定版本（默认取该平台最高兼容版本）。 */
export function selectManifestVersion(
  manifest: UpdateManifest,
  platform: EnginePlatform,
  version?: string
): UpdateManifestVersion | null {
  if (version !== undefined) {
    return (
      manifest.engine.versions.find(
        (entry) => entry.platform === platform && entry.version === version
      ) ?? null
    )
  }
  return listCompatibleManifestVersions(manifest, platform)[0] ?? null
}
