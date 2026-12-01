#!/usr/bin/env node
/**
 * fetch-engine.mjs —— opencode 引擎二进制获取（T009）
 *
 * 能力：从 npm 平台包或 GitHub Releases 下载指定版本 → SHA256 校验 → 解包 →
 *       注入 apps/desktop/resources/engine/<platform>/ → 生成 NOTICE-opencode.md。
 *
 * 用法：
 *   node scripts/fetch-engine.mjs --version <semver> --sha256 <hex64> [--platform win32-x64]
 *        [--source github|npm] [--out apps/desktop/resources/engine] [--dry-run]
 *   node scripts/fetch-engine.mjs --self-test   # 本地 fixture 全链路自检（不联网）
 *
 * 安全：远程 URL 强制 HTTPS；仅 localhost 允许 http（E2E 镜像例外）；SHA256 缺失即拒绝（生产）。
 * 平台：win32-x64 / darwin-x64 / darwin-arm64 / linux-x64；Linux musl/baseline 变体见 research R1（deferred）。
 */

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const DEFAULT_GITHUB_BASE = 'https://github.com/anomalyco/opencode/releases/download'
export const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org'

export const PLATFORM_TARGETS = {
  'win32-x64': {
    npmPackage: '@opencode/cli-windows-x64',
    githubAsset: 'opencode-windows-x64.zip',
    archiveExt: '.zip',
    binName: 'opencode.exe'
  },
  'darwin-x64': {
    npmPackage: '@opencode/cli-darwin-x64',
    githubAsset: 'opencode-darwin-x64.zip',
    archiveExt: '.zip',
    binName: 'opencode'
  },
  'darwin-arm64': {
    npmPackage: '@opencode/cli-darwin-arm64',
    githubAsset: 'opencode-darwin-arm64.zip',
    archiveExt: '.zip',
    binName: 'opencode'
  },
  'linux-x64': {
    npmPackage: '@opencode/cli-linux-x64',
    githubAsset: 'opencode-linux-x64.tar.gz',
    archiveExt: '.tar.gz',
    binName: 'opencode'
  }
}

export function resolveDefaultPlatform(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`
  if (!(key in PLATFORM_TARGETS)) {
    throw new Error(`不支持的平台: ${key}（支持: ${Object.keys(PLATFORM_TARGETS).join(', ')}）`)
  }
  return key
}

export function buildDownloadPlan({
  version,
  platform,
  source = 'github',
  githubBase = DEFAULT_GITHUB_BASE,
  registryBase = DEFAULT_NPM_REGISTRY
} = {}) {
  const target = PLATFORM_TARGETS[platform]
  if (!target) {
    throw new Error(`不支持的平台: ${platform}（支持: ${Object.keys(PLATFORM_TARGETS).join(', ')}）`)
  }
  if (typeof version !== 'string' || version.trim().length === 0) {
    throw new Error('缺少 --version（引擎版本号）')
  }
  if (source === 'github') {
    return {
      source,
      version,
      platform,
      url: `${githubBase}/v${version}/${target.githubAsset}`,
      archiveExt: target.archiveExt,
      binName: target.binName
    }
  }
  if (source === 'npm') {
    return {
      source,
      version,
      platform,
      metadataUrl: `${registryBase}/${target.npmPackage}/${version}`,
      archiveExt: '.tgz',
      binName: target.binName
    }
  }
  throw new Error(`未知 --source: ${source}（支持 github | npm）`)
}

/** 远程下载 URL 安全策略：仅 HTTPS；http 仅限 localhost（E2E/镜像例外）。 */
export function assertSafeRemoteUrl(rawUrl) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`非法 URL: ${rawUrl}`)
  }
  if (parsed.protocol === 'https:') {
    return
  }
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return
    }
    throw new Error(`远程下载必须使用 HTTPS（非 localhost 的 http 被拒绝）: ${rawUrl}`)
  }
  throw new Error(`不支持的协议 ${parsed.protocol}（仅 https / localhost-http）: ${rawUrl}`)
}

export async function sha256File(filePath) {
  const hash = createHash('sha256')
  const data = await readFile(filePath)
  hash.update(data)
  return hash.digest('hex')
}

export function verifySha256(actual, expected) {
  const normalizedExpected = String(expected ?? '')
    .trim()
    .toLowerCase()
  const normalizedActual = String(actual ?? '').toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    throw new Error(`期望的 SHA256 非法（需 64 位 hex）: ${expected}`)
  }
  if (normalizedActual !== normalizedExpected) {
    throw new Error(`SHA256 不匹配: 期望 ${normalizedExpected} 实际 ${normalizedActual}`)
  }
}

async function downloadToFile(url, destPath) {
  if (url.startsWith('file:')) {
    await copyFile(fileURLToPath(url), destPath)
    return
  }
  assertSafeRemoteUrl(url)
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok || !response.body) {
    throw new Error(`下载失败 HTTP ${response.status}: ${url}`)
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destPath))
}

async function fetchJson(url) {
  assertSafeRemoteUrl(url)
  const response = await fetch(url, { headers: { accept: 'application/json' }, redirect: 'follow' })
  if (!response.ok) {
    throw new Error(`元数据获取失败 HTTP ${response.status}: ${url}`)
  }
  return await response.json()
}

function escapePowerShell(value) {
  return value.replace(/'/g, "''")
}

/**
 * 解包：跨环境兼容。
 * - tar.gz：cwd 相对路径调用 tar（规避 Git-Bash GNU tar 对 `C:\` 的 remote 误判）
 * - zip：Windows 优先 PowerShell Expand-Archive；其余尝试 bsdtar / unzip
 */
async function extractArchive(archivePath, destDir, archiveExt) {
  if (archiveExt === '.zip') {
    if (process.platform === 'win32') {
      const script = `Expand-Archive -LiteralPath '${escapePowerShell(archivePath)}' -DestinationPath '${escapePowerShell(destDir)}' -Force`
      const result = spawnSync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
        { stdio: 'inherit' }
      )
      if (!result.error && result.status === 0) {
        return
      }
    }
    const tarResult = spawnSync('tar', ['-xf', archivePath, '-C', destDir], { stdio: 'inherit' })
    if (!tarResult.error && tarResult.status === 0) {
      return
    }
    const unzipResult = spawnSync('unzip', ['-o', archivePath, '-d', destDir], {
      stdio: 'inherit'
    })
    if (!unzipResult.error && unzipResult.status === 0) {
      return
    }
    throw new Error(`zip 解包失败: ${archivePath}`)
  }

  const archiveDir = path.dirname(archivePath)
  const archiveName = path.basename(archivePath)
  const destRelative = path.relative(archiveDir, destDir) || '.'
  for (const args of [
    ['-xzf', archiveName, '-C', destRelative],
    ['-xf', archiveName, '-C', destRelative]
  ]) {
    const result = spawnSync('tar', args, { cwd: archiveDir, stdio: 'inherit' })
    if (!result.error && result.status === 0) {
      return
    }
  }
  throw new Error(`tar.gz 解包失败: ${archivePath}`)
}

async function findBinaryPath(dir, binName) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = await findBinaryPath(fullPath, binName)
      if (found) {
        return found
      }
    } else if (entry.isFile() && entry.name === binName) {
      return fullPath
    }
  }
  return null
}

export function buildNotice({ version, platform, sourceUrl, sha256 }) {
  return [
    '# NOTICE：第三方组件 opencode',
    '',
    `- 组件：opencode（OpenCode CLI）`,
    `- 版本：${version}`,
    `- 平台：${platform}`,
    `- 来源：${sourceUrl}`,
    `- 归档 SHA256：${sha256}`,
    `- 许可证：MIT（npm registry 元数据，research R1）`,
    `- 版权：Copyright (c) opencode contributors`,
    '',
    '本文件由 scripts/fetch-engine.mjs 生成；随安装包分发以保留 MIT 许可要求的版权与许可声明。',
    ''
  ].join('\n')
}

export function defaultOutRoot() {
  return fileURLToPath(new URL('../apps/desktop/resources/engine', import.meta.url))
}

export async function fetchEngine({
  version,
  platform = resolveDefaultPlatform(),
  source = 'github',
  expectedSha256,
  outRoot = defaultOutRoot(),
  archiveUrl,
  githubBase,
  registryBase,
  dryRun = false
} = {}) {
  if (!archiveUrl) {
    const plan = buildDownloadPlan({ version, platform, source, githubBase, registryBase })
    if (dryRun) {
      console.log(JSON.stringify({ ...plan, outRoot }, null, 2))
      return { dryRun: true, plan }
    }
    if (!expectedSha256) {
      throw new Error('生产下载必须提供 --sha256（来自发布清单），拒绝未校验安装')
    }
    const workDir = await mkdtemp(path.join(tmpdir(), 'riccon-engine-'))
    try {
      const archivePath = path.join(workDir, `download${plan.archiveExt}`)
      let sourceUrl
      if (plan.source === 'npm') {
        const metadata = await fetchJson(plan.metadataUrl)
        const tarball = metadata?.dist?.tarball
        if (typeof tarball !== 'string') {
          throw new Error(`npm 元数据缺少 dist.tarball: ${plan.metadataUrl}`)
        }
        sourceUrl = tarball
      } else {
        sourceUrl = plan.url
      }
      await downloadToFile(sourceUrl, archivePath)
      const actualSha256 = await sha256File(archivePath)
      verifySha256(actualSha256, expectedSha256)
      const extractDir = path.join(workDir, 'extract')
      await mkdir(extractDir, { recursive: true })
      await extractArchive(archivePath, extractDir, plan.archiveExt)
      const binaryPath = await findBinaryPath(extractDir, plan.binName)
      if (!binaryPath) {
        throw new Error(`归档中未找到二进制 ${plan.binName}: ${sourceUrl}`)
      }
      const targetDir = path.join(outRoot, platform)
      await mkdir(targetDir, { recursive: true })
      const targetBinary = path.join(targetDir, plan.binName)
      await copyFile(binaryPath, targetBinary)
      if (process.platform !== 'win32') {
        await chmod(targetBinary, 0o755)
      }
      const noticePath = path.join(outRoot, 'NOTICE-opencode.md')
      await writeFile(
        noticePath,
        buildNotice({ version, platform, sourceUrl, sha256: actualSha256 }),
        'utf8'
      )
      return { version, platform, source, sha256: actualSha256, binaryPath: targetBinary, noticePath }
    } finally {
      await rm(workDir, { recursive: true, force: true })
    }
  }

  // 显式 archiveUrl（file: 或 https:）——面向自检与受控镜像导入
  if (!expectedSha256) {
    throw new Error('显式 archiveUrl 模式同样必须提供 expectedSha256')
  }
  const workDir = await mkdtemp(path.join(tmpdir(), 'riccon-engine-'))
  try {
    const archiveExt = archiveUrl.endsWith('.zip') ? '.zip' : '.tar.gz'
    const archivePath = path.join(workDir, `download${archiveExt}`)
    await downloadToFile(archiveUrl, archivePath)
    const actualSha256 = await sha256File(archivePath)
    verifySha256(actualSha256, expectedSha256)
    const extractDir = path.join(workDir, 'extract')
    await mkdir(extractDir, { recursive: true })
    await extractArchive(archivePath, extractDir, archiveExt)
    const target = PLATFORM_TARGETS[platform]
    const binaryPath = await findBinaryPath(extractDir, target.binName)
    if (!binaryPath) {
      throw new Error(`归档中未找到二进制 ${target.binName}: ${archiveUrl}`)
    }
    const targetDir = path.join(outRoot, platform)
    await mkdir(targetDir, { recursive: true })
    const targetBinary = path.join(targetDir, target.binName)
    await copyFile(binaryPath, targetBinary)
    const noticePath = path.join(outRoot, 'NOTICE-opencode.md')
    await writeFile(
      noticePath,
      buildNotice({ version, platform, sourceUrl: archiveUrl, sha256: actualSha256 }),
      'utf8'
    )
    return { version, platform, sha256: actualSha256, binaryPath: targetBinary, noticePath }
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

export function parseArgs(argv) {
  const options = { source: 'github', dryRun: false, selfTest: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    switch (arg) {
      case '--version':
        options.version = argv[++index]
        break
      case '--platform':
        options.platform = argv[++index]
        break
      case '--source':
        options.source = argv[++index]
        break
      case '--sha256':
        options.expectedSha256 = argv[++index]
        break
      case '--out':
        options.outRoot = argv[++index]
        break
      case '--github-base':
        options.githubBase = argv[++index]
        break
      case '--registry-base':
        options.registryBase = argv[++index]
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '--self-test':
        options.selfTest = true
        break
      case '--help':
        options.help = true
        break
      default:
        throw new Error(`未知参数: ${arg}`)
    }
  }
  return options
}

async function runSelfTest() {
  const checks = []
  const check = (name, condition) => {
    if (!condition) {
      throw new Error(`自检失败: ${name}`)
    }
    checks.push(name)
  }

  // 1. 平台映射与下载计划
  const githubPlan = buildDownloadPlan({ version: '1.2.3', platform: 'win32-x64', source: 'github' })
  check(
    'github win32-x64 URL',
    githubPlan.url === `${DEFAULT_GITHUB_BASE}/v1.2.3/opencode-windows-x64.zip`
  )
  const npmPlan = buildDownloadPlan({ version: '1.2.3', platform: 'darwin-arm64', source: 'npm' })
  check(
    'npm darwin-arm64 metadata URL',
    npmPlan.metadataUrl === `${DEFAULT_NPM_REGISTRY}/@opencode/cli-darwin-arm64/1.2.3`
  )
  check('linux 变体占位存在', 'linux-x64' in PLATFORM_TARGETS)
  let threw = false
  try {
    buildDownloadPlan({ version: '1.2.3', platform: 'aix-ppc64', source: 'github' })
  } catch {
    threw = true
  }
  check('不支持平台被拒绝', threw)

  // 2. URL 安全策略
  assertSafeRemoteUrl('https://mirror.example.com/engine.zip')
  assertSafeRemoteUrl('http://127.0.0.1:8080/engine.zip')
  threw = false
  try {
    assertSafeRemoteUrl('http://mirror.example.com/engine.zip')
  } catch {
    threw = true
  }
  check('非 localhost http 被拒绝', threw)
  threw = false
  try {
    assertSafeRemoteUrl('ftp://mirror.example.com/engine.zip')
  } catch {
    threw = true
  }
  check('ftp 被拒绝', threw)

  // 3. SHA256
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'riccon-fetch-engine-selftest-'))
  try {
    const helloPath = path.join(fixtureRoot, 'hello.txt')
    await writeFile(helloPath, 'hello', 'utf8')
    const helloHash = await sha256File(helloPath)
    check(
      'sha256 已知向量',
      helloHash === '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    )
    verifySha256(helloHash, helloHash.toUpperCase())
    threw = false
    try {
      verifySha256(helloHash, '0'.repeat(64))
    } catch {
      threw = true
    }
    check('sha256 不匹配被拒绝', threw)
    threw = false
    try {
      verifySha256(helloHash, 'not-hex')
    } catch {
      threw = true
    }
    check('非法期望哈希被拒绝', threw)

    // 4. 本地 fixture 全链路：打包 → file:// 下载 → 校验 → 解包 → 注入 → NOTICE
    const pkgDir = path.join(fixtureRoot, 'pkg')
    await mkdir(pkgDir, { recursive: true })
    await writeFile(path.join(pkgDir, 'opencode.exe'), 'fixture-binary-payload', 'utf8')
    const archivePath = path.join(fixtureRoot, 'fixture.tar.gz')
    const tarResult = spawnSync('tar', ['-czf', 'fixture.tar.gz', 'pkg'], {
      cwd: fixtureRoot,
      stdio: 'inherit'
    })
    check('fixture 归档创建成功', tarResult.status === 0)
    const archiveSha = await sha256File(archivePath)
    const outRoot = path.join(fixtureRoot, 'resources', 'engine')
    const result = await fetchEngine({
      version: '0.0.0-fixture',
      platform: 'win32-x64',
      archiveUrl: pathToFileURL(archivePath).href,
      expectedSha256: archiveSha,
      outRoot
    })
    check('注入二进制存在', (await stat(result.binaryPath)).isFile())
    check('二进制内容一致', (await readFile(result.binaryPath, 'utf8')) === 'fixture-binary-payload')
    const notice = await readFile(result.noticePath, 'utf8')
    check('NOTICE 含版本', notice.includes('0.0.0-fixture'))
    check('NOTICE 含哈希', notice.includes(archiveSha))
    check('NOTICE 声明 MIT', notice.includes('MIT'))

    threw = false
    try {
      await fetchEngine({
        version: '0.0.0-fixture',
        platform: 'win32-x64',
        archiveUrl: pathToFileURL(archivePath).href,
        expectedSha256: 'f'.repeat(64),
        outRoot: path.join(fixtureRoot, 'bad-out')
      })
    } catch {
      threw = true
    }
    check('全链路哈希不符被拒绝且未注入', threw)

    // 5. zip 变体（Windows 主目标发布资产格式）：PowerShell 解包路径
    if (process.platform === 'win32') {
      const zipPath = path.join(fixtureRoot, 'fixture.zip')
      const zipScript = `Compress-Archive -LiteralPath '${escapePowerShell(
        path.join(pkgDir, 'opencode.exe')
      )}' -DestinationPath '${escapePowerShell(zipPath)}' -Force`
      const zipCreate = spawnSync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', zipScript],
        { stdio: 'inherit' }
      )
      check('fixture zip 创建成功', zipCreate.status === 0)
      const zipSha = await sha256File(zipPath)
      const zipOutRoot = path.join(fixtureRoot, 'resources-zip', 'engine')
      const zipInjected = await fetchEngine({
        version: '0.0.0-fixture-zip',
        platform: 'win32-x64',
        archiveUrl: pathToFileURL(zipPath).href,
        expectedSha256: zipSha,
        outRoot: zipOutRoot
      })
      check(
        'zip 解包注入成功',
        (await readFile(zipInjected.binaryPath, 'utf8')) === 'fixture-binary-payload'
      )
    }
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true })
  }

  console.log(`[self-test] PASS ${checks.length} 项:`)
  for (const name of checks) {
    console.log(`  ✓ ${name}`)
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(
      '用法: node scripts/fetch-engine.mjs --version <semver> --sha256 <hex64> [--platform win32-x64] [--source github|npm] [--out <dir>] [--dry-run] | --self-test'
    )
    return
  }
  if (options.selfTest) {
    await runSelfTest()
    return
  }
  const result = await fetchEngine({
    version: options.version,
    platform: options.platform,
    source: options.source,
    expectedSha256: options.expectedSha256,
    outRoot: options.outRoot,
    githubBase: options.githubBase,
    registryBase: options.registryBase,
    dryRun: options.dryRun
  })
  console.log(JSON.stringify(result, null, 2))
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (entryPath && entryPath === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[fetch-engine] 失败: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
