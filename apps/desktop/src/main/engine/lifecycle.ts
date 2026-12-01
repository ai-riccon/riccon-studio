import { isRError, type EngineRuntimeState, type RError } from '@riccon/shared'
import type { EngineLocation } from './locate'
import { isEngineVersionCompatible } from './version'

/**
 * 引擎生命周期（data-model.md EngineRuntimeState / research R2/R6）：
 * - 经 @opencode/client/service 的 Service.ensure（动态 import，ESM-only）拉起/复用本地引擎
 * - 就绪判据：ensure 返回 endpoint 且 /api/info 报告 version（health 协议）
 * - 20s 启动超时；失败重试 ≤2 次（总计 ≤3 次尝试）
 * - ready 后周期探活：异常退出自动重启 1 次，再失败进入 failed 等待手动
 * - 状态转换通过 subscribe 广播；本模块不 import electron，可纯 Node 测试（注入 Service 模块）
 */

const DEFAULT_STARTUP_TIMEOUT_MS = 20_000
const DEFAULT_MAX_START_ATTEMPTS = 3 // 首次 + 2 次重试
const DEFAULT_MONITOR_INTERVAL_MS = 5_000
const DEFAULT_PROBE_TIMEOUT_MS = 2_000

export interface ServiceEndpoint {
  url: string
  auth?: { type: 'basic'; username: string; password: string }
}

export interface ServiceEnsureOptions {
  command?: readonly string[]
  env?: Record<string, string>
  version?: string | ((version: string) => boolean)
  onStart?: (reason: string, previousVersion?: string) => void
}

export interface ServiceModuleLike {
  Service: {
    ensure(options?: ServiceEnsureOptions): Promise<ServiceEndpoint>
    stop(options?: { pty?: 'clear' | 'handoff' }): Promise<void>
  }
}

export interface EngineInfo {
  version: string
  pid: number
}

export type EngineInfoFetcher = (
  endpoint: ServiceEndpoint,
  timeoutMs: number
) => Promise<EngineInfo>

export interface EngineLifecycleOptions {
  locate: () => Promise<EngineLocation>
  loadServiceModule?: () => Promise<ServiceModuleLike>
  fetchInfo?: EngineInfoFetcher
  startupTimeoutMs?: number
  maxStartAttempts?: number
  monitorIntervalMs?: number
  monitorProbeTimeoutMs?: number
  versionPredicate?: (version: string) => boolean
}

/** ensure 谓词默认取 version.ts 的 SDK 兼容窗口判定（T019；主判据）。 */
export async function defaultLoadServiceModule(): Promise<ServiceModuleLike> {
  const mod = (await import('@opencode/client/service')) as { Service: ServiceModuleLike['Service'] }
  return { Service: mod.Service }
}

export async function defaultFetchEngineInfo(
  endpoint: ServiceEndpoint,
  timeoutMs: number
): Promise<EngineInfo> {
  const headers: Record<string, string> = {}
  if (endpoint.auth !== undefined) {
    headers['authorization'] = `Basic ${Buffer.from(
      `${endpoint.auth.username}:${endpoint.auth.password}`
    ).toString('base64')}`
  }
  const response = await fetch(new URL('/api/info', endpoint.url), {
    headers,
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!response.ok) {
    throw new Error(`引擎 /api/info 返回 HTTP ${response.status}`)
  }
  const body = (await response.json()) as unknown
  if (typeof body !== 'object' || body === null) {
    throw new Error('引擎 /api/info 响应非法')
  }
  const { version, pid } = body as { version?: unknown; pid?: unknown }
  if (typeof version !== 'string' || version.length === 0) {
    throw new Error('引擎 /api/info 缺少 version')
  }
  return { version, pid: typeof pid === 'number' ? pid : -1 }
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return typeof error === 'string' ? error : JSON.stringify(error)
}

function toStartError(error: unknown): RError {
  if (isRError(error)) {
    return error
  }
  return {
    code: 'ENGINE_START_FAILED',
    message: '引擎启动失败',
    detail: describeError(error),
    action: 'retry'
  }
}

/** data-model.md：EngineRuntimeState.error 仅含 code/message/action（detail 留日志）。 */
function toRuntimeError(error: RError): Pick<RError, 'code' | 'message' | 'action'> {
  return {
    code: error.code,
    message: error.message,
    ...(error.action !== undefined ? { action: error.action } : {})
  }
}

export class EngineLifecycle {
  private state: EngineRuntimeState = { status: 'stopped', mode: 'bundled', restarts: 0 }
  private readonly listeners = new Set<(state: EngineRuntimeState) => void>()
  private startPromise: Promise<EngineRuntimeState> | null = null
  private serviceModule: ServiceModuleLike | null = null
  private endpoint: ServiceEndpoint | null = null
  private autoRestartUsed = false
  private monitor: ReturnType<typeof setInterval> | null = null

  constructor(private readonly options: EngineLifecycleOptions) {}

  getState(): EngineRuntimeState {
    return {
      ...this.state,
      ...(this.state.error !== undefined ? { error: { ...this.state.error } } : {})
    }
  }

  /**
   * 只读端点（T006）：仅 ready 时返回 Service.ensure 的 url + auth 副本；
   * 供 main/chat 连接解析构建 headers（秘密不出主进程）。
   */
  getEndpoint(): ServiceEndpoint | null {
    if (this.state.status !== 'ready' || this.endpoint === null) {
      return null
    }
    const { url, auth } = this.endpoint
    return auth === undefined ? { url } : { url, auth: { ...auth } }
  }

  subscribe(listener: (state: EngineRuntimeState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 幂等启动：ready 直接返回；并发调用共享同一 Promise。 */
  async start(): Promise<EngineRuntimeState> {
    if (this.state.status === 'ready') {
      return this.getState()
    }
    if (this.startPromise !== null) {
      return await this.startPromise
    }
    const promise = this.startInternal(this.options.maxStartAttempts ?? DEFAULT_MAX_START_ATTEMPTS)
    this.startPromise = promise
    try {
      return await promise
    } finally {
      this.startPromise = null
    }
  }

  /** 手动重启/失败重试：先停旧服务再启动；重置自动重启额度。restarts 计数 +1。 */
  async restart(): Promise<EngineRuntimeState> {
    if (this.state.status === 'starting') {
      return this.getState()
    }
    this.autoRestartUsed = false
    this.setState({ ...this.state, restarts: this.state.restarts + 1 })
    await this.stopServiceQuietly()
    // 关键：stopServiceQuietly 不改状态；若维持 ready，start() 会 early-return 旧状态（B9/T037 缺陷）
    this.setState({ status: 'stopped', mode: 'bundled', restarts: this.state.restarts })
    return await this.start()
  }

  async stop(): Promise<void> {
    this.stopMonitor()
    await this.stopServiceQuietly()
    this.setState({ status: 'stopped', mode: 'bundled', restarts: this.state.restarts })
  }

  private setState(next: EngineRuntimeState): void {
    this.state = next
    const snapshot = this.getState()
    for (const listener of [...this.listeners]) {
      listener(snapshot)
    }
  }

  private async getServiceModule(): Promise<ServiceModuleLike> {
    if (this.serviceModule !== null) {
      return this.serviceModule
    }
    const loader = this.options.loadServiceModule ?? defaultLoadServiceModule
    this.serviceModule = await loader()
    return this.serviceModule
  }

  private async startInternal(maxAttempts: number): Promise<EngineRuntimeState> {
    this.stopMonitor()
    this.endpoint = null
    this.setState({
      status: 'starting',
      mode: 'bundled',
      restarts: this.state.restarts
    })

    let module: ServiceModuleLike
    try {
      module = await this.getServiceModule()
    } catch (error) {
      console.warn('[engine] SDK 模块加载失败:', describeError(error))
      this.setState({
        status: 'failed',
        mode: 'bundled',
        restarts: this.state.restarts,
        error: {
          code: 'ENGINE_START_FAILED',
          message: '引擎组件加载失败',
          action: 'retry'
        }
      })
      return this.getState()
    }

    let location: EngineLocation
    try {
      location = await this.options.locate()
    } catch (error) {
      // 二进制缺失/平台不支持属确定性失败，不做重试（避免无意义等待）
      const rerror = toStartError(error)
      console.warn('[engine] 引擎定位失败:', rerror.detail ?? rerror.message)
      this.setState({
        status: 'failed',
        mode: 'bundled',
        restarts: this.state.restarts,
        error: toRuntimeError(rerror)
      })
      return this.getState()
    }

    let lastError: RError | null = null
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const endpoint = await this.ensureWithTimeout(module, location)
        const info = await (this.options.fetchInfo ?? defaultFetchEngineInfo)(
          endpoint,
          this.options.monitorProbeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
        )
        this.endpoint = endpoint
        this.setState({
          status: 'ready',
          mode: 'bundled',
          url: endpoint.url,
          version: info.version,
          restarts: this.state.restarts
        })
        this.startMonitor()
        return this.getState()
      } catch (error) {
        lastError = toStartError(error)
        await this.stopServiceQuietly()
      }
    }

    if (lastError !== null) {
      console.warn('[engine] 启动失败:', lastError.detail ?? lastError.message)
    }
    this.setState({
      status: 'failed',
      mode: 'bundled',
      restarts: this.state.restarts,
      error:
        lastError !== null
          ? toRuntimeError(lastError)
          : {
              code: 'ENGINE_START_FAILED',
              message: '引擎启动失败',
              action: 'retry'
            }
    })
    return this.getState()
  }

  private async ensureWithTimeout(
    module: ServiceModuleLike,
    location: EngineLocation
  ): Promise<ServiceEndpoint> {
    const timeoutMs = this.options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | null = null
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`启动超时（${Math.round(timeoutMs / 1000)}s）`))
      }, timeoutMs)
    })
    try {
      return await Promise.race([
        module.Service.ensure({
          command: location.command,
          env: location.spawnEnv,
          version: this.options.versionPredicate ?? isEngineVersionCompatible,
          onStart: () => {
            this.setState({
              ...this.state,
              status: 'starting',
              mode: 'bundled'
            })
          }
        }),
        timeout
      ])
    } finally {
      if (timer !== null) {
        clearTimeout(timer)
      }
    }
  }

  private startMonitor(): void {
    this.stopMonitor()
    const intervalMs = this.options.monitorIntervalMs ?? DEFAULT_MONITOR_INTERVAL_MS
    this.monitor = setInterval(() => {
      void this.checkHealth()
    }, intervalMs)
    const monitor = this.monitor
    if (typeof monitor === 'object' && monitor !== null && 'unref' in monitor) {
      const unref = monitor.unref
      if (typeof unref === 'function') {
        unref.call(monitor)
      }
    }
  }

  private stopMonitor(): void {
    if (this.monitor !== null) {
      clearInterval(this.monitor)
      this.monitor = null
    }
  }

  private async checkHealth(): Promise<void> {
    if (this.state.status !== 'ready' || this.endpoint === null) {
      return
    }
    const endpoint = this.endpoint
    try {
      await (this.options.fetchInfo ?? defaultFetchEngineInfo)(
        endpoint,
        this.options.monitorProbeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
      )
    } catch {
      await this.handleUnexpectedExit()
    }
  }

  /** ready 状态异常退出：自动重启 1 次；再失败进入 failed 等待手动。 */
  private async handleUnexpectedExit(): Promise<void> {
    if (this.state.status !== 'ready') {
      return
    }
    this.stopMonitor()
    this.endpoint = null
    if (this.autoRestartUsed) {
      this.setState({
        status: 'failed',
        mode: 'bundled',
        restarts: this.state.restarts,
        error: {
          code: 'ENGINE_START_FAILED',
          message: '引擎意外退出，自动重启后仍不可用，请手动重试',
          action: 'retry'
        }
      })
      return
    }
    this.autoRestartUsed = true
    this.setState({ ...this.state, restarts: this.state.restarts + 1 })
    await this.startInternal(1)
  }

  private async stopServiceQuietly(): Promise<void> {
    this.stopMonitor()
    this.endpoint = null
    const module = this.serviceModule
    if (module === null) {
      return
    }
    try {
      await module.Service.stop({ pty: 'clear' })
    } catch {
      // 停止失败不阻塞状态机（迟到进程由下次 ensure 复用/替换）
    }
  }
}
