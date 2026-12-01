import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'

/**
 * 引擎进程/端口辅助（E2E 与集成测试共用）：
 * - 随机端口分配（每用例隔离，符合 testing-standards §4）
 * - 仅通过「临时 XDG_STATE_HOME 中的 service.json」识别本测试拉起的引擎（禁止误杀用户进程）
 * - 进程存活/清理断言
 */

export async function allocateFreePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new Error('failed to allocate a free TCP port'))
        return
      }
      const { port } = address
      server.close(() => resolvePort(port))
    })
  })
}

/** 读取临时 XDG_STATE_HOME 下本测试引擎的注册信息（opencode service.json）。 */
export async function readEngineRegistration(
  stateDir: string
): Promise<{ pid: number; url: string } | null> {
  const file = path.join(stateDir, 'opencode', 'service.json')
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as { pid?: unknown; url?: unknown }
    if (typeof raw.pid === 'number' && typeof raw.url === 'string') {
      return { pid: raw.pid, url: raw.url }
    }
    return null
  } catch {
    return null
  }
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export async function waitForEnginePid(
  stateDir: string,
  options: { timeoutMs?: number; excludePid?: number } = {}
): Promise<number | null> {
  const timeoutMs = options.timeoutMs ?? 15000
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const registration = await readEngineRegistration(stateDir)
    if (registration !== null && registration.pid !== options.excludePid) {
      return registration.pid
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 200))
  }
  return null
}

export async function waitForProcessExit(pid: number, timeoutMs = 10000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) {
      return true
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 200))
  }
  return false
}

/**
 * 统计「以本仓库引擎二进制启动」的进程数。
 * 仅匹配包含 resources/engine/<platform>/opencode.exe 的命令行，用户自装 opencode 不计入。
 */
export function countEngineProcesses(binaryPath: string): number {
  const normalized = binaryPath.replace(/\\/g, '/').toLowerCase()
  const script = [
    `$procs = Get-CimInstance Win32_Process -Filter "Name='opencode.exe'"`,
    `$ours = $procs | Where-Object { $_.CommandLine -ne $null -and $_.CommandLine.replace('\\','/').ToLower().Contains('${normalized}') }`,
    `@($ours).Count`
  ].join('; ')
  try {
    const output = execFileSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { encoding: 'utf8', timeout: 15000 }
    ).trim()
    const count = Number.parseInt(output, 10)
    return Number.isNaN(count) ? 0 : count
  } catch {
    // 环境无 PowerShell 时视为无法统计；由调用方决定是否放宽（本机 Windows 具备）
    return -1
  }
}
