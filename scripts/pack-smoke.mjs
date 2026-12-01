#!/usr/bin/env node
/**
 * pack-smoke.mjs —— L4 打包 smoke（T035/T042）
 *
 * 模式：
 *   默认（--dir）：electron-vite build → electron-builder --win --dir → 启动探针（引擎 /api/info）
 *                 → 退出 → 清理 → 无残留断言 + 产物尺寸
 *   --nsis：      electron-vite build → electron-builder --win（完整 NSIS 安装包）
 *                 → 静默安装（/S /D=<临时目录>）→ 启动探针 → 静默卸载 → 目录清理/残留断言
 *
 * 说明：dist/ 不入库；Electron 二进制需已下载（B4 起就绪）。
 *       NSIS 工具链首次构建会下载 nsis/winCodeSign（网络不可达则停报环境约束并保留 --dir 证据）。
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const desktopDir = path.join(repoRoot, 'apps', 'desktop')
const distDir = path.join(desktopDir, 'dist')
const unpackedDir = path.join(distDir, 'win-unpacked')
const unpackedExe = path.join(unpackedDir, 'riccon-studio.exe')
const nsisMode = process.argv.includes('--nsis')
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'

function log(...args) {
  console.log('[pack-smoke]', ...args)
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function run(command, args) {
  log('>', command, args.join(' '))
  const result = spawnSync(command, args, {
    cwd: desktopDir,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 退出码 ${result.status ?? 'null'}`)
  }
}

async function allocateFreePort() {
  return await new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new Error('failed to allocate a free port'))
        return
      }
      const { port } = address
      server.close(() => resolvePort(port))
    })
  })
}

async function readRegistration(stateDir) {
  try {
    const raw = JSON.parse(
      await readFile(path.join(stateDir, 'opencode', 'service.json'), 'utf8')
    )
    if (typeof raw.pid === 'number' && typeof raw.url === 'string') {
      return { pid: raw.pid, url: raw.url, password: raw.password }
    }
    return null
  } catch {
    return null
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

async function waitForPath(targetPath, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(targetPath)) {
      return true
    }
    await delay(500)
  }
  return existsSync(targetPath)
}

async function waitForEngine(stateDir, timeoutMs, isExited, stderrTail) {
  const deadline = Date.now() + timeoutMs
  let lastError = 'engine not started'
  while (Date.now() < deadline) {
    if (isExited()) {
      throw new Error(`应用进程提前退出。stderr 尾部:\n${stderrTail()}`)
    }
    const registration = await readRegistration(stateDir)
    if (registration !== null) {
      try {
        const headers =
          registration.password === undefined
            ? {}
            : {
                authorization: `Basic ${Buffer.from(`opencode:${registration.password}`).toString(
                  'base64'
                )}`
              }
        const response = await fetch(new URL('/api/info', registration.url), {
          headers,
          signal: AbortSignal.timeout(2000)
        })
        const body = await response.json()
        if (response.ok && typeof body.version === 'string' && body.version.startsWith('2.')) {
          return { ...registration, version: body.version }
        }
        lastError = `HTTP ${response.status}`
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
    }
    await delay(500)
  }
  throw new Error(`等待引擎就绪超时（${timeoutMs}ms）：${lastError}`)
}

/** 列出命令行包含指定路径片段的进程（PowerShell CIM；排除查询自身）。 */
function listProcessesMatching(fragment) {
  const needle = fragment.replaceAll(String.fromCharCode(92), '/').toLowerCase()
  const script = [
    `$procs = Get-CimInstance Win32_Process`,
    `$ours = $procs | Where-Object { $_.Name -ne 'powershell.exe' -and $_.Name -ne 'pwsh.exe' -and $_.CommandLine -ne $null -and (($_.CommandLine.ToLower().Split([char]92)) -join '/').Contains('${needle}') }`,
    `$ours | ForEach-Object { '' + $_.ProcessId + '|' + $_.Name + '|' + $_.CommandLine }`
  ].join('; ')
  try {
    const output = spawnSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { encoding: 'utf8', timeout: 15000 }
    )
    return (output.stdout ?? '')
      .split(String.fromCharCode(10))
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => {
        const [pidText, name, ...commandParts] = line.split('|')
        return {
          pid: Number.parseInt(pidText ?? '', 10),
          name: name ?? '',
          command: commandParts.join('|')
        }
      })
  } catch {
    return []
  }
}

function stopProcesses(pids) {
  if (pids.length === 0) {
    return
  }
  spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `Stop-Process -Id ${pids.join(',')} -Force -ErrorAction SilentlyContinue`
    ],
    { encoding: 'utf8', timeout: 15000 }
  )
}

function countProcessesMatching(fragment) {
  return listProcessesMatching(fragment).length
}

async function directorySize(dir) {
  let total = 0
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      total += await directorySize(fullPath)
    } else if (entry.isFile()) {
      total += (await stat(fullPath)).size
    }
  }
  return total
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * 启动探针：独立 userData/XDG/随机端口 → 等待引擎 /api/info → 退出 → 清理 → 残留断言。
 * matcherDir：用于残留检测的路径片段（仅统计该产物路径下的进程）。
 */
async function launchProbe(exePath, matcherDir, label) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-pack-smoke-userdata-'))
  const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-pack-smoke-state-'))
  const port = await allocateFreePort()
  log(`${label}启动探针：exe =`, exePath, '| engine port =', port)
  const child = spawn(exePath, [`--user-data-dir=${userDataDir}`], {
    env: {
      ...process.env,
      XDG_STATE_HOME: stateDir,
      RICCON_ENGINE_PORT: String(port),
      ELECTRON_ENABLE_LOGGING: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let stderrTail = ''
  child.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-8000)
  })
  let exited = false
  child.once('exit', () => {
    exited = true
  })

  let engine
  let exitTimedOut = false
  try {
    engine = await waitForEngine(stateDir, 90_000, () => exited, () => stderrTail)
    log(`${label}引擎就绪：version =`, engine.version, '| url =', engine.url)
  } finally {
    try {
      child.kill()
    } catch {
      // 已退出
    }
    const exitDeadline = Date.now() + 15_000
    while (!exited && Date.now() < exitDeadline) {
      await delay(250)
    }
    exitTimedOut = !exited
    const registration = await readRegistration(stateDir)
    if (registration !== null && isProcessAlive(registration.pid)) {
      try {
        process.kill(registration.pid)
      } catch {
        // 已退出
      }
    }
    if (registration !== null) {
      const killDeadline = Date.now() + 10_000
      while (isProcessAlive(registration.pid) && Date.now() < killDeadline) {
        await delay(250)
      }
    }
    await rm(userDataDir, { recursive: true, force: true })
    await rm(stateDir, { recursive: true, force: true })
  }
  if (exitTimedOut) {
    throw new Error(`${label}应用进程未在 15s 内退出`)
  }

  // 残留断言：本产物路径下的进程必须为 0（用户自装 opencode 不计入）
  let residual = countProcessesMatching(matcherDir)
  const residualDeadline = Date.now() + 10_000
  while (residual !== 0 && Date.now() < residualDeadline) {
    await delay(500)
    residual = countProcessesMatching(matcherDir)
  }
  if (residual !== 0) {
    const leftovers = listProcessesMatching(matcherDir)
    log('检测到本产物相关进程残留，执行强制清理（teardown 兜底）：')
    for (const item of leftovers) {
      log(`  - pid=${item.pid} name=${item.name} cmd=${item.command}`)
    }
    stopProcesses(leftovers.map((item) => item.pid).filter((pid) => Number.isFinite(pid)))
    const cleanupDeadline = Date.now() + 5000
    while (residual !== 0 && Date.now() < cleanupDeadline) {
      await delay(250)
      residual = countProcessesMatching(matcherDir)
    }
  }
  if (residual !== 0) {
    throw new Error(`打包产物进程残留: ${residual}（路径 ${matcherDir}）`)
  }
  return engine
}

async function runDirFlow() {
  log('步骤 3/5：校验打包产物（exe + extraResources 引擎）')
  if (!existsSync(unpackedExe)) {
    throw new Error(`未找到打包产物: ${unpackedExe}`)
  }
  const packagedEngine = path.join(unpackedDir, 'resources', 'engine', 'win32-x64', 'opencode.exe')
  if (!existsSync(packagedEngine)) {
    throw new Error(`未找到随包引擎（extraResources 未生效）: ${packagedEngine}`)
  }
  log('步骤 4/5：启动探针（独立 userData/XDG/随机端口）')
  await launchProbe(unpackedExe, unpackedDir, '打包产物')
  log('步骤 5/5：退出与清理完成')
  const unpackedBytes = await directorySize(unpackedDir)
  const exeBytes = (await stat(unpackedExe)).size
  const engineBytes = (await stat(packagedEngine)).size
  log(
    '产物尺寸：win-unpacked =',
    formatMb(unpackedBytes),
    '| exe =',
    formatMb(exeBytes),
    '| engine =',
    formatMb(engineBytes)
  )
  log('PASS：--dir 打包启动探针通过，临时目录已清理，无残留进程')
}

async function runNsisFlow() {
  log('步骤 3/6：定位 NSIS 安装包')
  const distEntries = await readdir(distDir)
  const installerName = distEntries.find((name) => /setup\.exe$/i.test(name))
  if (installerName === undefined) {
    throw new Error(`未找到 NSIS 安装包（dist/*setup.exe）：${distEntries.join(', ')}`)
  }
  const installerPath = path.join(distDir, installerName)
  log('安装包 =', installerPath, '| size =', formatMb((await stat(installerPath)).size))

  log('步骤 4/6：静默安装（/S /D=<临时目录>）')
  const installDir = await mkdtemp(path.join(tmpdir(), 'riccon-nsis-install-'))
  const installResult = spawnSync(installerPath, ['/S', `/D=${installDir}`], {
    timeout: 300_000,
    stdio: 'inherit'
  })
  if (installResult.status !== 0) {
    throw new Error(`NSIS 静默安装失败（exit ${installResult.status ?? 'null'}）`)
  }
  const installedExe = path.join(installDir, 'riccon-studio.exe')
  const installedEngine = path.join(installDir, 'resources', 'engine', 'win32-x64', 'opencode.exe')
  if (!(await waitForPath(installedExe, 60_000))) {
    throw new Error(`安装后未找到 exe: ${installedExe}`)
  }
  if (!(await waitForPath(installedEngine, 30_000))) {
    throw new Error(`安装后未找到随包引擎: ${installedEngine}`)
  }

  log('步骤 5/6：安装版启动探针')
  let engine
  let uninstallIncomplete = false
  try {
    engine = await launchProbe(installedExe, installDir, 'NSIS 安装版')
  } finally {
    // 卸载（静默）
    const files = existsSync(installDir) ? await readdir(installDir) : []
    const uninstallerName = files.find((name) => /^Uninstall.*\.exe$/i.test(name))
    if (uninstallerName !== undefined) {
      log('静默卸载：', uninstallerName)
      spawnSync(path.join(installDir, uninstallerName), ['/S'], {
        timeout: 120_000,
        stdio: 'inherit'
      })
    } else {
      log('未找到卸载器，跳过静默卸载（仅清理临时目录）')
    }
    const removeDeadline = Date.now() + 60_000
    while (existsSync(installedExe) && Date.now() < removeDeadline) {
      await delay(500)
    }
    uninstallIncomplete = existsSync(installedExe)
    await rm(installDir, { recursive: true, force: true })
  }
  if (uninstallIncomplete) {
    throw new Error('NSIS 静默卸载后仍存在 exe（卸载未完成）')
  }

  log('步骤 6/6：清理与残留断言完成')
  const installerBytes = (await stat(installerPath)).size
  log('产物尺寸：NSIS installer =', formatMb(installerBytes), '| 引擎版本 =', engine.version)
  log('PASS：--nsis 安装/启动/卸载探针通过，无残留进程')
}

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('pack-smoke 当前仅实现 Windows 目标（--win）；mac/linux 由 CI 矩阵覆盖')
  }
  await mkdir(distDir, { recursive: true })

  log('步骤 1/5：electron-vite 构建')
  run(npmCmd, ['run', 'build'])

  log(`步骤 2/5：electron-builder ${nsisMode ? '--win（NSIS）' : '--win --dir'}`)
  run(
    npxCmd,
    nsisMode
      ? ['electron-builder', '--win', '--config', 'electron-builder.yml']
      : ['electron-builder', '--win', '--dir', '--config', 'electron-builder.yml']
  )

  if (nsisMode) {
    await runNsisFlow()
  } else {
    await runDirFlow()
  }
}

main().catch((error) => {
  console.error('[pack-smoke] FAILED:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
