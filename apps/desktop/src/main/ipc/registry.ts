import {
  IPC_INVOKE_CHANNELS,
  isIpcInvokeChannel,
  isRError,
  type IpcInvokeChannel,
  type IpcInvokeMap,
  type RError
} from '@riccon/shared'

/**
 * IPC 注册框架（NFR-002 / contracts/ipc-contract.md）：
 * - 白名单：仅 shared 契约登记过的调用通道可注册；install 仅为白名单通道挂载 transport
 * - 未知/未注册通道 → 结构化 RError（禁止裸异常穿进程边界）
 * - handler 抛错 → normalizeError → RError
 * 本模块不 import electron，便于纯 Node 集成测试注入 transport。
 */

export interface IpcTransport {
  handle(
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<unknown>
  ): void
}

export type IpcHandler<C extends IpcInvokeChannel> = (
  payload: IpcInvokeMap[C]['request'],
  event: unknown
) => IpcInvokeMap[C]['response'] | Promise<IpcInvokeMap[C]['response']>

type AnyInvokeHandler = (payload: unknown, event: unknown) => unknown | Promise<unknown>

function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/** 任意异常 → RError；已是 RError 的原样透传。 */
export function normalizeError(error: unknown): RError {
  if (isRError(error)) {
    return error
  }
  if (error instanceof Error) {
    return { code: 'INTERNAL', message: '内部错误，请重试', detail: error.message }
  }
  return { code: 'INTERNAL', message: '内部错误，请重试', detail: safeStringify(error) }
}

export class IpcRegistry {
  private readonly handlers = new Map<IpcInvokeChannel, AnyInvokeHandler>()
  private installed = false

  constructor(private readonly transport: IpcTransport) {}

  register<C extends IpcInvokeChannel>(channel: C, handler: IpcHandler<C>): void {
    if (!isIpcInvokeChannel(channel)) {
      throw new Error(`拒绝注册非白名单 IPC 通道: ${String(channel)}`)
    }
    if (this.handlers.has(channel)) {
      throw new Error(`IPC 通道重复注册: ${channel}`)
    }
    if (typeof handler !== 'function') {
      throw new Error(`IPC handler 必须为函数: ${channel}`)
    }
    this.handlers.set(channel, handler as AnyInvokeHandler)
  }

  registeredChannels(): IpcInvokeChannel[] {
    return [...this.handlers.keys()]
  }

  /** 为全部白名单通道挂载 transport；未注册 handler 的通道返回结构化错误。 */
  install(): void {
    if (this.installed) {
      throw new Error('IpcRegistry 已安装，禁止重复挂载')
    }
    this.installed = true
    for (const channel of IPC_INVOKE_CHANNELS) {
      this.transport.handle(channel, async (event, payload) =>
        this.dispatch(channel, payload, event)
      )
    }
  }

  /** 统一分发入口（可被测试直接调用，无需 Electron 运行时）。 */
  async dispatch(channel: string, payload: unknown, event?: unknown): Promise<unknown> {
    if (!isIpcInvokeChannel(channel)) {
      return {
        code: 'INTERNAL',
        message: '未知的 IPC 通道',
        detail: channel
      } satisfies RError
    }
    const handler = this.handlers.get(channel)
    if (!handler) {
      return {
        code: 'INTERNAL',
        message: 'IPC 通道未注册',
        detail: channel
      } satisfies RError
    }
    try {
      return await handler(payload, event)
    } catch (error) {
      return normalizeError(error)
    }
  }
}
