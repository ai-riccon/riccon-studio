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
  /** 覆盖 opencode.json（多场景复用；调用方负责完整内容） */
  writeConfig(config: Record<string, unknown>): Promise<void>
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
    writeConfig: async (nextConfig) => {
      await writeFile(configPath, `${JSON.stringify(nextConfig, null, 2)}\n`, 'utf8')
    },
    cleanup: async () => {
      await rm(workspacePath, { recursive: true, force: true })
    }
  }
}

/**
 * 多场景 workspace（T042，US2/US4/US5 共用）：
 * - `permissions-ask`：shell=ask（权限/US5 场景）
 * - `permissions-allow`：shell=allow（无审批工具场景）
 * - `plain`：无 mock provider（仅目录/会话场景）
 */
export type WorkspaceScenario = 'permissions-ask' | 'permissions-allow' | 'plain'

export async function createScenarioWorkspace(
  scenario: WorkspaceScenario,
  options: Omit<CreateWorkspaceOptions, 'permissions'> = {}
): Promise<TempWorkspace> {
  switch (scenario) {
    case 'permissions-ask':
      return await createTempWorkspace({
        ...options,
        permissions: [{ action: 'shell', resource: '*', effect: 'ask' }]
      })
    case 'permissions-allow':
      return await createTempWorkspace({
        ...options,
        permissions: [{ action: 'shell', resource: '*', effect: 'allow' }]
      })
    case 'plain':
      return await createTempWorkspace(options)
  }
}

export interface WaitForProviderOptions {
  /** 返回当前已注册 provider id；空数组视为未就绪 */
  probe: () => Promise<readonly string[]>
  /** 默认 20s（引擎注册异步，spike 实测约 1s；冷启动/CI 留余量） */
  timeoutMs?: number
  /** 初始探测间隔（默认 250ms，逐次翻倍） */
  intervalMs?: number
  /** 退避上限（默认 1000ms） */
  maxIntervalMs?: number
  /** 每次探测后回调（诊断预热耗时） */
  onAttempt?: (attempt: number, ids: readonly string[]) => void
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
  const timeoutMs = options.timeoutMs ?? 20_000
  const initialIntervalMs = Math.max(1, options.intervalMs ?? 250)
  const maxIntervalMs = Math.max(initialIntervalMs, options.maxIntervalMs ?? 1000)
  const deadline = Date.now() + timeoutMs
  let intervalMs = initialIntervalMs
  let attempt = 0
  let lastError: unknown = null

  for (;;) {
    attempt += 1
    try {
      const ids = await options.probe()
      options.onAttempt?.(attempt, ids)
      if (ids.length > 0) {
        return [...ids]
      }
      lastError = null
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
    intervalMs = Math.min(maxIntervalMs, intervalMs * 2)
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
