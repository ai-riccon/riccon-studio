import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import {
  MAX_WORKSPACES,
  isRError,
  type RError,
  type WorkspaceRef,
  type WorkspaceStateView
} from '@riccon/shared'

/**
 * 002 工作空间服务（data-model.md §WorkspaceRef / §UIState，research R8）：
 * - userData/workspaces.json：沿用 001 数组格式（无迁移）；去重 + lastOpenedAt 置顶 + ≤MAX_WORKSPACES
 * - userData/ui-state.json：activeWorkspacePath + activeSessionByWorkspace（原子写；损坏回退默认）
 * - 目录校验（存在、可读、目录）→ WORKSPACE_INVALID；目标不在列表 → WORKSPACE_NOT_FOUND
 * - 读取失败不得阻塞启动（回退默认值）
 */

export const UI_STATE_SCHEMA_VERSION = 1

export interface UIState {
  schemaVersion: number
  activeWorkspacePath: string | null
  activeSessionByWorkspace: Record<string, string | null>
}

export function createDefaultUIState(): UIState {
  return {
    schemaVersion: UI_STATE_SCHEMA_VERSION,
    activeWorkspacePath: null,
    activeSessionByWorkspace: {}
  }
}

export interface WorkspaceServiceOptions {
  userDataDir: string
  maxWorkspaces?: number
  /** 可注入时钟（测试确定性；lastOpenedAt 用）。 */
  now?: () => Date
}

export interface WorkspaceService {
  getState(): Promise<WorkspaceStateView>
  /** 校验目录 → 入列表/置顶/设为活动（契约 workspaces:add）。 */
  addWorkspace(workspacePath: string): Promise<WorkspaceStateView>
  removeWorkspace(workspacePath: string): Promise<WorkspaceStateView>
  setActiveWorkspace(workspacePath: string): Promise<WorkspaceStateView>
  setActiveSession(
    workspacePath: string,
    sessionID: string | null
  ): Promise<{ ok: boolean }>
}

type JsonObject = Record<string, unknown>

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function workspaceInvalid(detail: string): RError {
  return { code: 'WORKSPACE_INVALID', message: '工作空间目录无效或不可访问', detail }
}

function workspaceNotFound(detail: string): RError {
  return { code: 'WORKSPACE_NOT_FOUND', message: '工作空间不在最近列表中', detail }
}

/** 路径比较键：绝对化；Windows 大小写不敏感。 */
function pathKey(value: string): string {
  const resolved = resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function normalizeWorkspaces(raw: unknown): WorkspaceRef[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const seen = new Set<string>()
  const workspaces: WorkspaceRef[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) {
      continue
    }
    const { path, name, lastOpenedAt } = entry
    if (typeof path !== 'string' || path.length === 0) {
      continue
    }
    if (typeof name !== 'string' || typeof lastOpenedAt !== 'string') {
      continue
    }
    if (Number.isNaN(Date.parse(lastOpenedAt)) || seen.has(path)) {
      continue
    }
    seen.add(path)
    workspaces.push({ path, name, lastOpenedAt })
  }
  return workspaces.sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt))
}

export function normalizeUIState(raw: unknown): UIState {
  if (!isPlainObject(raw)) {
    return createDefaultUIState()
  }
  const activeWorkspacePath =
    typeof raw['activeWorkspacePath'] === 'string' ? raw['activeWorkspacePath'] : null
  const sourceMap = isPlainObject(raw['activeSessionByWorkspace'])
    ? raw['activeSessionByWorkspace']
    : {}
  const activeSessionByWorkspace: Record<string, string | null> = {}
  for (const [workspacePath, sessionID] of Object.entries(sourceMap)) {
    if (typeof sessionID === 'string' || sessionID === null) {
      activeSessionByWorkspace[workspacePath] = sessionID
    }
  }
  return {
    schemaVersion: UI_STATE_SCHEMA_VERSION,
    activeWorkspacePath,
    activeSessionByWorkspace
  }
}

async function readJson(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath, 'utf8')) as unknown
  } catch {
    // 缺失/损坏：回退默认值，不阻塞启动；下一次保存时修复
    return undefined
  }
}

/** 原子写：临时文件 + rename。 */
async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${randomUUID()}.tmp`
  try {
    await writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await rename(tmpPath, filePath)
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined)
    throw error
  }
}

/** 目录校验：存在、可读、目录；返回 canonical realpath。 */
export async function resolveWorkspaceDirectory(workspacePath: unknown): Promise<string> {
  if (typeof workspacePath !== 'string' || workspacePath.trim().length === 0) {
    throw workspaceInvalid('路径为空')
  }
  try {
    const canonical = await realpath(workspacePath)
    const stats = await stat(canonical)
    if (!stats.isDirectory()) {
      throw workspaceInvalid('不是目录')
    }
    await access(canonical, fsConstants.R_OK)
    return canonical
  } catch (error) {
    if (isRError(error) && error.code === 'WORKSPACE_INVALID') {
      throw error
    }
    throw workspaceInvalid(error instanceof Error ? error.message : String(error))
  }
}

export function createWorkspaceService(options: WorkspaceServiceOptions): WorkspaceService {
  const workspacesPath = join(options.userDataDir, 'workspaces.json')
  const uiStatePath = join(options.userDataDir, 'ui-state.json')
  const maxWorkspaces = options.maxWorkspaces ?? MAX_WORKSPACES
  const now = options.now ?? (() => new Date())
  let queue: Promise<unknown> = Promise.resolve()

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  async function listWorkspaces(): Promise<WorkspaceRef[]> {
    return normalizeWorkspaces(await readJson(workspacesPath))
  }

  async function readUIState(): Promise<UIState> {
    return normalizeUIState(await readJson(uiStatePath))
  }

  function toState(workspaces: WorkspaceRef[], uiState: UIState): WorkspaceStateView {
    const paths = new Set(workspaces.map((item) => item.path))
    const activeWorkspacePath =
      uiState.activeWorkspacePath !== null && paths.has(uiState.activeWorkspacePath)
        ? uiState.activeWorkspacePath
        : null
    return {
      workspaces,
      // 005：scratch 索引读写/识别由 T006 实现；本批保持既有行为不变（空列表）。
      scratchWorkspaces: [],
      activeWorkspacePath,
      activeSessionByWorkspace: { ...uiState.activeSessionByWorkspace }
    }
  }

  function findWorkspace(workspaces: WorkspaceRef[], workspacePath: string): WorkspaceRef {
    const key = pathKey(workspacePath)
    const found = workspaces.find((item) => pathKey(item.path) === key)
    if (found === undefined) {
      throw workspaceNotFound(workspacePath)
    }
    return found
  }

  return {
    async getState() {
      const [workspaces, uiState] = await Promise.all([listWorkspaces(), readUIState()])
      return toState(workspaces, uiState)
    },

    async addWorkspace(workspacePath) {
      const canonical = await resolveWorkspaceDirectory(workspacePath)
      return await enqueue(async () => {
        const existing = await listWorkspaces()
        const entry: WorkspaceRef = {
          path: canonical,
          name: basename(canonical),
          lastOpenedAt: now().toISOString()
        }
        const workspaces = [entry, ...existing.filter((item) => item.path !== canonical)].slice(
          0,
          maxWorkspaces
        )
        await writeJsonAtomic(workspacesPath, workspaces)
        const uiState = await readUIState()
        uiState.activeWorkspacePath = canonical
        await writeJsonAtomic(uiStatePath, uiState)
        return toState(normalizeWorkspaces(workspaces), uiState)
      })
    },

    async removeWorkspace(workspacePath) {
      return await enqueue(async () => {
        const existing = await listWorkspaces()
        const target = findWorkspace(existing, workspacePath)
        const workspaces = existing.filter((item) => item.path !== target.path)
        await writeJsonAtomic(workspacesPath, workspaces)

        const uiState = await readUIState()
        delete uiState.activeSessionByWorkspace[target.path]
        if (uiState.activeWorkspacePath === target.path) {
          uiState.activeWorkspacePath = null
        }
        await writeJsonAtomic(uiStatePath, uiState)
        return toState(workspaces, uiState)
      })
    },

    async setActiveWorkspace(workspacePath) {
      return await enqueue(async () => {
        const workspaces = await listWorkspaces()
        const target = findWorkspace(workspaces, workspacePath)
        const uiState = await readUIState()
        uiState.activeWorkspacePath = target.path
        await writeJsonAtomic(uiStatePath, uiState)
        return toState(workspaces, uiState)
      })
    },

    async setActiveSession(workspacePath, sessionID) {
      return await enqueue(async () => {
        const workspaces = await listWorkspaces()
        const target = findWorkspace(workspaces, workspacePath)
        if (sessionID !== null && typeof sessionID !== 'string') {
          throw {
            code: 'CHAT_INVALID_INPUT',
            message: 'sessionID 必须为字符串或 null'
          } satisfies RError
        }
        const uiState = await readUIState()
        uiState.activeSessionByWorkspace[target.path] = sessionID
        await writeJsonAtomic(uiStatePath, uiState)
        return { ok: true }
      })
    }
  }
}
