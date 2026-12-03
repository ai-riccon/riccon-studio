import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import {
  MAX_SCRATCH_WORKSPACES,
  MAX_WORKSPACES,
  isRError,
  type CreateScratchWorkspaceResult,
  type RError,
  type ScratchWorkspaceRef,
  type WorkspaceRef,
  type WorkspaceStateView
} from '@riccon/shared'

/**
 * 002 工作空间服务（data-model.md §WorkspaceRef / §UIState，research R8）：
 * - userData/workspaces.json：沿用 001 数组格式（无迁移）；去重 + lastOpenedAt 置顶 + ≤MAX_WORKSPACES
 * - userData/ui-state.json：activeWorkspacePath + activeSessionByWorkspace（原子写；损坏回退默认）
 * - 目录校验（存在、可读、目录）→ WORKSPACE_INVALID；目标不在列表 → WORKSPACE_NOT_FOUND
 * - 读取失败不得阻塞启动（回退默认值）
 *
 * 005 scratch（data-model.md §2.1/§2.2/§5，research R2，ADR-010）：
 * - userData/scratch-workspaces.json：{schemaVersion:1, entries:[{path,scratchId,createdAt,lastOpenedAt}]}
 * - createScratchWorkspace：randomUUID → `<userData>/scratch/<YYYY-MM-DD>/<uuid>` → 索引 unshift/裁剪 → 设为活动
 * - remove/setActive/setActiveSession 同时识别 real/scratch；remove 仅删索引与 activeSession，不删目录
 * - 路径 resolve 后必须位于 `<userData>/scratch` 下（Windows 大小写不敏感）；非法/越界条目丢弃
 * - 错误：mkdir/写索引失败 → WORKSPACE_SCRATCH_FAILED
 */

export const UI_STATE_SCHEMA_VERSION = 1
export const SCRATCH_SCHEMA_VERSION = 1
export const SCRATCH_ROOT_DIR = 'scratch'

const SCRATCH_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
  /** 005：创建临时工作空间（mkdir + 索引 + 设为活动）。 */
  createScratchWorkspace(): Promise<CreateScratchWorkspaceResult>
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

/** 005：mkdir/写索引失败（contracts/ipc-contract.md §3）。 */
function scratchFailed(detail: string): RError {
  return { code: 'WORKSPACE_SCRATCH_FAILED', message: '无法创建临时工作空间', detail }
}

/** 路径比较键：绝对化；Windows 大小写不敏感。 */
function pathKey(value: string): string {
  const resolved = resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** `<userData>/scratch` 安全根。 */
export function scratchRootPath(userDataDir: string): string {
  return resolve(userDataDir, SCRATCH_ROOT_DIR)
}

/** candidate resolve 后必须位于 scratch 根之下（不含根本身）；Windows 大小写不敏感。 */
function isInsideScratchRoot(userDataDir: string, candidate: string): boolean {
  const root = pathKey(scratchRootPath(userDataDir))
  const resolved = pathKey(candidate)
  return resolved !== root && resolved.startsWith(`${root}${sep}`)
}

function isIsoTimestamp(value: string): boolean {
  return !Number.isNaN(Date.parse(value))
}

/**
 * scratch 索引归一化（data-model §2.2）：
 * 丢弃非对象/字段非法/scratchId 非 UUID/目录末段与 scratchId 不一致/路径越界/重复条目；
 * 按 lastOpenedAt desc 排序并裁剪至 MAX_SCRATCH_WORKSPACES。
 */
export function normalizeScratchWorkspaces(
  raw: unknown,
  userDataDir: string
): ScratchWorkspaceRef[] {
  const entries =
    isPlainObject(raw) && Array.isArray(raw['entries']) ? raw['entries'] : []
  const seenPaths = new Set<string>()
  const seenIds = new Set<string>()
  const scratchWorkspaces: ScratchWorkspaceRef[] = []
  for (const entry of entries) {
    if (!isPlainObject(entry)) {
      continue
    }
    const { path, scratchId, createdAt, lastOpenedAt } = entry
    if (typeof path !== 'string' || path.length === 0) {
      continue
    }
    if (typeof scratchId !== 'string' || !SCRATCH_ID_PATTERN.test(scratchId)) {
      continue
    }
    if (typeof createdAt !== 'string' || !isIsoTimestamp(createdAt)) {
      continue
    }
    if (typeof lastOpenedAt !== 'string' || !isIsoTimestamp(lastOpenedAt)) {
      continue
    }
    if (basename(path) !== scratchId || !isInsideScratchRoot(userDataDir, path)) {
      continue
    }
    const key = pathKey(path)
    if (seenPaths.has(key) || seenIds.has(scratchId)) {
      continue
    }
    seenPaths.add(key)
    seenIds.add(scratchId)
    scratchWorkspaces.push({ path, scratchId, createdAt, lastOpenedAt })
  }
  return scratchWorkspaces
    .sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt))
    .slice(0, MAX_SCRATCH_WORKSPACES)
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
  const scratchWorkspacesPath = join(options.userDataDir, 'scratch-workspaces.json')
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

  async function listScratch(): Promise<ScratchWorkspaceRef[]> {
    return normalizeScratchWorkspaces(await readJson(scratchWorkspacesPath), options.userDataDir)
  }

  async function writeScratch(entries: ScratchWorkspaceRef[]): Promise<void> {
    await writeJsonAtomic(scratchWorkspacesPath, {
      schemaVersion: SCRATCH_SCHEMA_VERSION,
      entries
    })
  }

  async function readUIState(): Promise<UIState> {
    return normalizeUIState(await readJson(uiStatePath))
  }

  function toState(
    workspaces: WorkspaceRef[],
    scratchWorkspaces: ScratchWorkspaceRef[],
    uiState: UIState
  ): WorkspaceStateView {
    // 活动空间可为 real 或 scratch；不在两列表 → 回退 null（data-model §2.3）
    const pathKeys = new Set<string>([
      ...workspaces.map((item) => pathKey(item.path)),
      ...scratchWorkspaces.map((item) => pathKey(item.path))
    ])
    const activeWorkspacePath =
      uiState.activeWorkspacePath !== null &&
      pathKeys.has(pathKey(uiState.activeWorkspacePath))
        ? uiState.activeWorkspacePath
        : null
    return {
      workspaces,
      scratchWorkspaces,
      activeWorkspacePath,
      activeSessionByWorkspace: { ...uiState.activeSessionByWorkspace }
    }
  }

  function findScratch(
    scratchWorkspaces: ScratchWorkspaceRef[],
    workspacePath: string
  ): ScratchWorkspaceRef {
    const key = pathKey(workspacePath)
    const found = scratchWorkspaces.find((item) => pathKey(item.path) === key)
    if (found === undefined) {
      throw workspaceNotFound(workspacePath)
    }
    return found
  }

  return {
    async getState() {
      const [workspaces, scratchWorkspaces, uiState] = await Promise.all([
        listWorkspaces(),
        listScratch(),
        readUIState()
      ])
      return toState(workspaces, scratchWorkspaces, uiState)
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
        const scratchWorkspaces = await listScratch()
        return toState(normalizeWorkspaces(workspaces), scratchWorkspaces, uiState)
      })
    },

    async removeWorkspace(workspacePath) {
      return await enqueue(async () => {
        const [existing, scratchWorkspaces, uiState] = await Promise.all([
          listWorkspaces(),
          listScratch(),
          readUIState()
        ])
        const key = pathKey(workspacePath)
        const real = existing.find((item) => pathKey(item.path) === key)
        if (real !== undefined) {
          const workspaces = existing.filter((item) => item.path !== real.path)
          await writeJsonAtomic(workspacesPath, workspaces)
          delete uiState.activeSessionByWorkspace[real.path]
          if (uiState.activeWorkspacePath === real.path) {
            uiState.activeWorkspacePath = null
          }
          await writeJsonAtomic(uiStatePath, uiState)
          return toState(workspaces, scratchWorkspaces, uiState)
        }

        // 005：scratch 移除仅删索引与 activeSession 条目，不删除目录内容（FR-040(d)）
        const scratch = findScratch(scratchWorkspaces, workspacePath)
        const remaining = scratchWorkspaces.filter((item) => pathKey(item.path) !== key)
        await writeScratch(remaining)
        delete uiState.activeSessionByWorkspace[scratch.path]
        if (
          uiState.activeWorkspacePath !== null &&
          pathKey(uiState.activeWorkspacePath) === key
        ) {
          uiState.activeWorkspacePath = null
        }
        await writeJsonAtomic(uiStatePath, uiState)
        return toState(existing, remaining, uiState)
      })
    },

    async setActiveWorkspace(workspacePath) {
      return await enqueue(async () => {
        const [workspaces, scratchWorkspaces, uiState] = await Promise.all([
          listWorkspaces(),
          listScratch(),
          readUIState()
        ])
        const key = pathKey(workspacePath)
        const real = workspaces.find((item) => pathKey(item.path) === key)
        if (real !== undefined) {
          uiState.activeWorkspacePath = real.path
          await writeJsonAtomic(uiStatePath, uiState)
          return toState(workspaces, scratchWorkspaces, uiState)
        }

        // 005：scratch 激活更新 lastOpenedAt 并置顶（data-model §5.1）
        const scratch = findScratch(scratchWorkspaces, workspacePath)
        const opened: ScratchWorkspaceRef = {
          ...scratch,
          lastOpenedAt: now().toISOString()
        }
        const updated = scratchWorkspaces
          .map((item) => (pathKey(item.path) === key ? opened : item))
          .sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt))
        try {
          await writeScratch(updated)
        } catch (error) {
          throw scratchFailed(error instanceof Error ? error.message : String(error))
        }
        uiState.activeWorkspacePath = opened.path
        await writeJsonAtomic(uiStatePath, uiState)
        return toState(workspaces, updated, uiState)
      })
    },

    async setActiveSession(workspacePath, sessionID) {
      return await enqueue(async () => {
        const [workspaces, scratchWorkspaces, uiState] = await Promise.all([
          listWorkspaces(),
          listScratch(),
          readUIState()
        ])
        const key = pathKey(workspacePath)
        const real = workspaces.find((item) => pathKey(item.path) === key)
        const scratch =
          real === undefined ? findScratch(scratchWorkspaces, workspacePath) : undefined
        if (sessionID !== null && typeof sessionID !== 'string') {
          throw {
            code: 'CHAT_INVALID_INPUT',
            message: 'sessionID 必须为字符串或 null'
          } satisfies RError
        }
        const targetPath = real !== undefined ? real.path : (scratch as ScratchWorkspaceRef).path
        uiState.activeSessionByWorkspace[targetPath] = sessionID
        await writeJsonAtomic(uiStatePath, uiState)
        return { ok: true }
      })
    },

    async createScratchWorkspace() {
      return await enqueue(async () => {
        const timestamp = now()
        const scratchId = randomUUID()
        const datePart = timestamp.toISOString().slice(0, 10)
        const scratchPath = join(scratchRootPath(options.userDataDir), datePart, scratchId)
        const entry: ScratchWorkspaceRef = {
          path: scratchPath,
          scratchId,
          createdAt: timestamp.toISOString(),
          lastOpenedAt: timestamp.toISOString()
        }
        try {
          await mkdir(scratchPath, { recursive: true })
        } catch (error) {
          throw scratchFailed(error instanceof Error ? error.message : String(error))
        }
        try {
          const scratchWorkspaces = [entry, ...(await listScratch())].slice(
            0,
            MAX_SCRATCH_WORKSPACES
          )
          await writeScratch(scratchWorkspaces)
          const uiState = await readUIState()
          uiState.activeWorkspacePath = entry.path
          await writeJsonAtomic(uiStatePath, uiState)
          const workspaces = await listWorkspaces()
          return { state: toState(workspaces, scratchWorkspaces, uiState), workspace: entry }
        } catch (error) {
          if (isRError(error)) {
            throw error
          }
          throw scratchFailed(error instanceof Error ? error.message : String(error))
        }
      })
    }
  }
}

