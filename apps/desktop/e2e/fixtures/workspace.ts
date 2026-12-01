import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * E2E 临时工作空间 fixture（research R6 / quickstart §E2E mock provider 配置）：
 * - 每测试独立 mkdtemp 目录（testing-standards §4 隔离）
 * - 写入 opencode.json：providers（OpenAI 兼容 baseURL）/ model / permissions
 * - provider 注册为异步（引擎启动后约 1s 预热，首次 provider.list 可能为空）→
 *   提供轮询等待工具，避免 "No model is available"
 */

export interface MockModelServerRef {
  /** mock server 根地址（可带或不带 /v1；fixture 统一归一为 /v1 结尾） */
  baseURL: string
}

export interface WorkspacePermissionRule {
  action: string
  resource: string
  effect: 'ask' | 'allow' | 'deny'
}

export interface CreateWorkspaceOptions {
  /** 提供后写入 providers/model，模型指向本地 mock provider */
  modelServer?: MockModelServerRef
  /** 默认 riccon-mock */
  providerID?: string
  /** 默认 echo */
  modelID?: string
  /** 默认 [{ action: 'shell', resource: '*', effect: 'ask' }]（触发 permission.asked） */
  permissions?: WorkspacePermissionRule[]
  /** 额外 opencode.json 字段（浅合并覆盖默认） */
  config?: Record<string, unknown>
}

export interface TempWorkspace {
  /** 工作空间绝对路径（引擎 directory / workspaces.json 去重键） */
  path: string
  /** opencode.json 绝对路径 */
  configPath: string
  /** 在工作空间内写文件（自动建父目录）；返回绝对路径 */
  writeFile(relativePath: string, content: string | Uint8Array): Promise<string>
  /** 读取工作空间内文件（utf8） */
  readFile(relativePath: string): Promise<string>
  /** 删除临时目录（幂等） */
  cleanup(): Promise<void>
}

function normalizeBaseUrl(baseURL: string): string {
  const trimmed = baseURL.replace(/\/+$/, '')
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`
}

function resolveInside(root: string, relativePath: string): string {
  const absolute = path.resolve(root, relativePath)
  const rootWithSeparator = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  if (absolute !== root && !absolute.startsWith(rootWithSeparator)) {
    throw new Error(`拒绝访问工作空间外路径: ${relativePath}`)
  }
  return absolute
}

export async function createTempWorkspace(
  options: CreateWorkspaceOptions = {}
): Promise<TempWorkspace> {
  const providerID = options.providerID ?? 'riccon-mock'
  const modelID = options.modelID ?? 'echo'
  const workspacePath = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-workspace-'))
  const configPath = path.join(workspacePath, 'opencode.json')

  const config: Record<string, unknown> = {
    $schema: 'https://opencode.ai/config.json',
    permissions: options.permissions ?? [
      { action: 'shell', resource: '*', effect: 'ask' }
    ],
    ...options.config
  }

  if (options.modelServer !== undefined) {
    config['model'] = `${providerID}/${modelID}`
    config['providers'] = {
      [providerID]: {
        name: 'Riccon Mock',
        package: '@opencode/ai/providers/openai-compatible',
        settings: { baseURL: normalizeBaseUrl(options.modelServer.baseURL) },
        models: {
          [modelID]: {
            name: 'Echo',
            limit: { context: 128000, output: 4096 }
          }
        }
      }
    }
  }

  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')

  return {
    path: workspacePath,
    configPath,
    writeFile: async (relativePath, content) => {
      const absolute = resolveInside(workspacePath, relativePath)
      await mkdir(path.dirname(absolute), { recursive: true })
      await writeFile(absolute, content)
      return absolute
    },
    readFile: async (relativePath) => await readFile(resolveInside(workspacePath, relativePath), 'utf8'),
    cleanup: async () => {
      await rm(workspacePath, { recursive: true, force: true })
    }
  }
}

export interface WaitForProviderOptions {
  /** 返回当前已注册 provider id；空数组视为未就绪 */
  probe: () => Promise<readonly string[]>
  /** 默认 15s（引擎注册异步，spike 实测约 1s） */
  timeoutMs?: number
  /** 默认 250ms */
  intervalMs?: number
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 轮询等待 provider 注册完成；超时抛错（含最后一次探测错误，便于诊断）。
 */
export async function waitForProviderReady(
  options: WaitForProviderOptions
): Promise<string[]> {
  const timeoutMs = options.timeoutMs ?? 15_000
  const intervalMs = options.intervalMs ?? 250
  const deadline = Date.now() + timeoutMs
  let lastError: unknown = null

  for (;;) {
    try {
      const ids = await options.probe()
      if (ids.length > 0) {
        return [...ids]
      }
    } catch (error) {
      lastError = error
    }
    if (Date.now() >= deadline) {
      const suffix = lastError === null ? '' : `；最后一次错误: ${String(lastError)}`
      throw new Error(
        `model provider 未在 ${timeoutMs}ms 内就绪（provider.list 为空）${suffix}`
      )
    }
    await delay(intervalMs)
  }
}

/** SDK `provider.list` 的最小结构（避免 fixture 依赖 @opencode/client 具体实现） */
export interface ProviderListClient {
  provider: {
    list(input: {
      location: { directory: string }
    }): Promise<{ data: ReadonlyArray<{ id: string }> }>
  }
}

/** 适配 SDK provider.list → provider id 列表（供 waitForProviderReady 作 probe）。 */
export async function probeProviderIds(
  client: ProviderListClient,
  directory: string
): Promise<string[]> {
  const result = await client.provider.list({ location: { directory } })
  return result.data.map((provider) => provider.id)
}
