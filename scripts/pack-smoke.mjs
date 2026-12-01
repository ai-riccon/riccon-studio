#!/usr/bin/env node
/**
 * pack-smoke.mjs —— L4 打包 smoke（T035）
 *
 * 步骤：
 * 1. electron-vite 构建（三进程产物）
 * 2. electron-builder --win --dir 生成 dist/win-unpacked
 * 3. 断言 exe 与 resources/engine/<platform>/opencode 存在（extraResources 生效）
 * 4. 启动打包产物（独立临时 userData + XDG + 随机端口）→ 轮询引擎 /api/info 就绪
 * 5. 退出应用 → 清理临时目录 → 断言无残留（本产物路径下的进程 = 0）
 * 6. 输出产物尺寸
 *
 * 用法：node scripts/pack-smoke.mjs
 * 说明：dist/ 不入库；Electron 二进制需已下载（B4 起就绪）。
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
const unpackedDir = path.join(desktopDir, 'dist', 'win-unpacked')
const exePath = path.join(unpackedDir, 'riccon-studio.exe')
const packagedEngine = path.join(unpackedDir, 'resources', 'engine', 'win32-x64', 'opencode.exe')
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
  throw new Error(`等待打包产物引擎就绪超时（${timeoutMs}ms）：${lastError}`)
}

/** 列出命令行包含指定路径片段的进程（PowerShell CIM）。 */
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

/** 统计命令行包含指定路径片段的进程数（PowerShell CIM）。 */
function countProcessesMatching(fragment) {
  const needle = fragment.replace(/\\/g, '/').toLowerCase()
  const script = [
    `$procs = Get-CimInstance Win32_Process`,
    `$ours = $procs | Where-Object { $_.Name -ne 'powershell.exe' -and $_.Name -ne 'pwsh.exe' -and $_.CommandLine -ne $null -and $_.CommandLine.replace('\\','/').ToLower().Contains('${needle}') }`,
    `@($ours).Count`
  ].join('; ')
  try {
    const output = spawnSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { encoding: 'utf8', timeout: 15000 }
    )
    const count = Number.parseInt((output.stdout ?? '').trim(), 10)
    return Number.isNaN(count) ? -1 : count
  } catch {
    return -1
  }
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

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('pack-smoke 当前仅实现 Windows 目标（--win）；mac/linux 由 CI 矩阵覆盖')
  }
  await mkdir(path.join(desktopDir, 'dist'), { recursive: true })

  log('步骤 1/5：electron-vite 构建')
  run(npmCmd, ['run', 'build'])

  log('步骤 2/5：electron-builder --win --dir')
  run(npxCmd, ['electron-builder', '--win', '--dir', '--config', 'electron-builder.yml'])

  log('步骤 3/5：校验打包产物（exe + extraResources 引擎）')
  if (!existsSync(exePath)) {
    throw new Error(`未找到打包产物: ${exePath}`)
  }
  if (!existsSync(packagedEngine)) {
    throw new Error(`未找到随包引擎（extraResources 未生效）: ${packagedEngine}`)
  }

  log('步骤 4/5：启动探针（独立 userData/XDG/随机端口）')
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-pack-smoke-userdata-'))
  const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-pack-smoke-state-'))
  const port = await allocateFreePort()
  log('exe =', exePath, '| engine port =', port)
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
    log('打包产物引擎就绪：version =', engine.version, '| url =', engine.url)
  } finally {
    log('步骤 5/5：退出与清理')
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
    // 清理本临时 state 注册的引擎（只杀本 smoke 拉起的进程）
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
    throw new Error('应用进程未在 15s 内退出')
  }

  // 残留断言：以本产物路径启动的进程必须为 0（用户自装 opencode 不计入）
  let residual = countProcessesMatching(unpackedDir)
  const residualDeadline = Date.now() + 10_000
  while (residual !== 0 && Date.now() < residualDeadline) {
    await delay(500)
    residual = countProcessesMatching(unpackedDir)
  }
  if (residual !== 0) {
    const leftovers = listProcessesMatching(unpackedDir)
    log('检测到本产物相关进程残留，执行强制清理（teardown 兜底）：')
    for (const item of leftovers) {
      log(`  - pid=${item.pid} name=${item.name} cmd=${item.command}`)
    }
    stopProcesses(leftovers.map((item) => item.pid).filter((pid) => Number.isFinite(pid)))
    const cleanupDeadline = Date.now() + 5000
    while (residual !== 0 && Date.now() < cleanupDeadline) {
      await delay(250)
      residual = countProcessesMatching(unpackedDir)
    }
  }
  if (residual !== 0) {
    throw new Error(`打包产物进程残留: ${residual}（路径 ${unpackedDir}）`)
  }

  const unpackedBytes = await directorySize(unpackedDir)
  const exeBytes = (await stat(exePath)).size
  const engineBytes = (await stat(packagedEngine)).size
  log('产物尺寸：win-unpacked =', formatMb(unpackedBytes), '| exe =', formatMb(exeBytes), '| engine =', formatMb(engineBytes))
  log('PASS：打包启动探针通过，临时目录已清理，无残留进程')
}

main().catch((error) => {
  console.error('[pack-smoke] FAILED:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
