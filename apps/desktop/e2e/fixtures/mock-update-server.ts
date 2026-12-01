import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'

/**
 * 更新通道测试基座（L2 集成 + E2E 共用）：
 * - createZipFixture：生成小体积「引擎包」zip（内含假二进制，不真跑）+ 计算 SHA256
 * - startMockUpdateServer：localhost mock 清单/下载服务器（HTTP 例外口径，quickstart 场景 5–7）
 */

export interface ZipFixture {
  version: string
  zipPath: string
  sha256: string
  size: number
}

function escapePowerShell(value: string): string {
  return value.replace(/'/g, "''")
}

export async function createZipFixture(options: {
  workDir: string
  version: string
  binName?: string
  payload?: string
}): Promise<ZipFixture> {
  const binName = options.binName ?? 'opencode.exe'
  const stageDir = join(options.workDir, `stage-${options.version}`)
  await mkdir(stageDir, { recursive: true })
  const binPath = join(stageDir, binName)
  await writeFile(binPath, options.payload ?? `fake-engine-${options.version}`, 'utf8')
  const zipPath = join(options.workDir, `opencode-${options.version}.zip`)
  const script = `Compress-Archive -LiteralPath '${escapePowerShell(binPath)}' -DestinationPath '${escapePowerShell(zipPath)}' -Force`
  const result = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { stdio: 'ignore' }
  )
  if (result.status !== 0) {
    throw new Error(`创建 zip fixture 失败: ${zipPath}`)
  }
  const buffer = await readFile(zipPath)
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return { version: options.version, zipPath, sha256, size: buffer.length }
}

/** 从既有文件（如可执行 fixture）打 zip + 计算 SHA256（T037 可运行假引擎包）。 */
export async function createZipFromFile(options: {
  workDir: string
  version: string
  sourceFile: string
  binName?: string
}): Promise<ZipFixture> {
  const binName = options.binName ?? 'opencode.exe'
  const stageDir = join(options.workDir, `stage-${options.version}`)
  await mkdir(stageDir, { recursive: true })
  const binPath = join(stageDir, binName)
  await copyFile(options.sourceFile, binPath)
  const zipPath = join(options.workDir, `opencode-${options.version}.zip`)
  const script = `Compress-Archive -LiteralPath '${escapePowerShell(binPath)}' -DestinationPath '${escapePowerShell(zipPath)}' -Force`
  const result = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { stdio: 'ignore' }
  )
  if (result.status !== 0) {
    throw new Error(`创建 zip fixture 失败: ${zipPath}`)
  }
  const buffer = await readFile(zipPath)
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return { version: options.version, zipPath, sha256, size: buffer.length }
}

export interface ManifestEntryInput {
  version: string
  sha256: string
  platform?: string
  compatMin?: string
  compatMax?: string
  notes?: string
  url?: string
}

/** 生成清单 JSON（data-model UpdateManifest）。 */
export function buildManifest(baseUrl: string, entries: ManifestEntryInput[]): unknown {
  return {
    channel: 'stable',
    engine: {
      versions: entries.map((entry) => ({
        version: entry.version,
        platform: entry.platform ?? 'win32-x64',
        url: entry.url ?? `${baseUrl}/opencode-${entry.version}.zip`,
        sha256: entry.sha256,
        ...(entry.compatMin !== undefined ? { compatMin: entry.compatMin } : {}),
        ...(entry.compatMax !== undefined ? { compatMax: entry.compatMax } : {}),
        ...(entry.notes !== undefined ? { notes: entry.notes } : {})
      }))
    }
  }
}

export interface MockUpdateServer {
  baseUrl: string
  addZip(version: string, data: Buffer): void
  setManifest(manifest: unknown): void
  close(): Promise<void>
}

export async function startMockUpdateServer(): Promise<MockUpdateServer> {
  const zips = new Map<string, Buffer>()
  let manifest: unknown = { channel: 'stable', engine: { versions: [] } }
  const server: Server = createServer((request, response) => {
    const url = request.url ?? '/'
    if (url === '/manifest.json') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(manifest))
      return
    }
    const match = /^\/opencode-(.+)\.zip$/.exec(url)
    if (match !== null) {
      const data = zips.get(match[1] ?? '')
      if (data !== undefined) {
        response.writeHead(200, { 'content-type': 'application/zip' })
        response.end(data)
        return
      }
    }
    response.writeHead(404)
    response.end('not found')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    server.close()
    throw new Error('mock 服务器端口获取失败')
  }
  const baseUrl = `http://127.0.0.1:${address.port}`
  return {
    baseUrl,
    addZip: (version, data) => {
      zips.set(version, data)
    },
    setManifest: (next) => {
      manifest = next
    },
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    }
  }
}
