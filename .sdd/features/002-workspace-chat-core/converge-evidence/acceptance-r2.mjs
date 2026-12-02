/**
 * 002 终局 E2E 验收脚本（spec-auditor R2，仅产出证据；不修改产品/测试代码）
 *
 * 运行：node .sdd/features/002-workspace-chat-core/converge-evidence/acceptance-r2.mjs
 * 依赖：apps/desktop/e2e/fixtures/*（Node 24 原生 TS 类型剥离导入）
 * 隔离：临时 userData + XDG_STATE_HOME + 随机端口 + 临时工作空间；不触碰用户既有 opencode。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const fixtures = path.join(repoRoot, 'apps/desktop/e2e/fixtures')
const fixtureUrl = (name) => pathToFileURL(path.join(fixtures, name)).href

const {
  allocateFreePort,
  readEngineRegistration,
  waitForEnginePid,
  waitForProcessExit,
  isProcessAlive
} = await import(fixtureUrl('engine.ts'))
const { createMockModelServer } = await import(fixtureUrl('mock-model-server.ts'))
const { createTempWorkspace } = await import(fixtureUrl('workspace.ts'))

const desktopRoot = path.join(repoRoot, 'apps/desktop')

async function retryCleanup(task, attempts = 40, delayMs = 300) {
  let lastError = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await task()
      return
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

async function createAttachmentManifest() {
  const dir = await mkdtemp(path.join(tmpdir(), 'riccon-audit-attachment-'))
  const manifestPath = path.join(dir, 'attachments.json')
  await writeFile(manifestPath, '[]', 'utf8')
  process.env['RICCON_E2E_ATTACHMENT_MANIFEST'] = manifestPath
  return {
    dir,
    path: manifestPath,
    set: async (paths) => {
      await writeFile(manifestPath, JSON.stringify(paths), 'utf8')
    },
    cleanup: async () => {
      delete process.env['RICCON_E2E_ATTACHMENT_MANIFEST']
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  }
}

async function launchElectronApp(options) {
  return await _electron.launch({
    args: ['.', `--user-data-dir=${options.userDataDir}`],
    cwd: desktopRoot,
    env: {
      ...process.env,
      XDG_STATE_HOME: options.stateDir,
      RICCON_ENGINE_PORT: String(options.enginePort),
      RICCON_E2E_LAUNCH_STARTED_AT: String(Date.now()),
      ELECTRON_ENABLE_LOGGING: '1'
    }
  })
}

async function stopElectronApp(electronApp, stateDir) {
  const beforeClose = await readEngineRegistration(stateDir)
  let electronProcess = null
  try {
    electronProcess = electronApp.process()
  } catch {
    // ignore
  }
  const electronPid = electronProcess?.pid
  await electronApp.close().catch(() => undefined)
  if (electronProcess !== null && electronPid !== undefined) {
    if (electronProcess.exitCode === null && electronProcess.signalCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 5_000)
        electronProcess?.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
    await waitForProcessExit(electronPid, 5_000)
  }
  if (beforeClose !== null && isProcessAlive(beforeClose.pid)) {
    try {
      process.kill(beforeClose.pid)
    } catch {
      // ignore
    }
    await waitForProcessExit(beforeClose.pid, 5_000)
  }
  let lastPid = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const registration = await readEngineRegistration(stateDir)
    if (registration === null) return
    if (registration.pid === lastPid && !isProcessAlive(registration.pid)) return
    lastPid = registration.pid
    if (isProcessAlive(registration.pid)) {
      try {
        process.kill(registration.pid)
      } catch {
        // ignore
      }
      await waitForProcessExit(registration.pid, 3_000)
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

const acceptanceDir = path.join(repoRoot, '.sdd/features/002-workspace-chat-core/acceptance')
const shotsDir = path.join(acceptanceDir, 'screenshots')
await mkdir(shotsDir, { recursive: true })

const logLines = []
function log(...args) {
  const line = args
    .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ')
  logLines.push(line)
  console.log(line)
}

async function waitFor(fn, { timeout = 15_000, interval = 150, message = 'condition' } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    let value
    try {
      value = await fn()
      if (value) return value
    } catch {
      // retry
    }
    if (Date.now() >= deadline) {
      throw new Error(`timeout waiting for ${message}`)
    }
    await new Promise((r) => setTimeout(r, interval))
  }
}

function basename(p) {
  return path.basename(p)
}

const mock = await createMockModelServer()
const manifest = await createAttachmentManifest()
const allowWs = await createTempWorkspace({
  modelServer: { baseURL: mock.baseURL },
  permissions: [{ action: 'shell', resource: '*', effect: 'allow' }]
})
const askWs = await createTempWorkspace({
  modelServer: { baseURL: mock.baseURL }
})
const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-audit-r2-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-audit-r2-state-'))
const allowName = basename(allowWs.path)
const askName = basename(askWs.path)

let app
try {
  app = await launchElectronApp({
    userDataDir,
    stateDir,
    enginePort: await allocateFreePort()
  })
  const window = await app.firstWindow()
  await window.waitForLoadState('domcontentloaded')

  const waitEngineReady = async (timeout = 45_000) => {
    await waitFor(
      async () => (await window.locator('.ric-status').textContent())?.includes('引擎就绪'),
      { timeout, message: 'engine ready' }
    )
  }

  const resize = async (width, height) => {
    await app.evaluate(({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0]
      win?.setContentSize(size.width, size.height)
    }, { width, height })
    await waitFor(
      async () => (await window.evaluate(() => globalThis.innerWidth)) === width,
      { timeout: 10_000, message: `resize ${width}` }
    )
    await window.waitForTimeout(150)
  }

  const shot = async (name) => {
    await window.screenshot({ path: path.join(shotsDir, name), scale: 'css' })
    log('[shot]', name)
  }

  const expandToolCard = async (textFilter) => {
    const card = window.locator('details[data-part="tool"]').filter({ hasText: textFilter }).last()
    await card.scrollIntoViewIfNeeded().catch(() => undefined)
    const activity = window.locator('details.ric-tool-activity').filter({ has: card })
    const activitySummary = activity.locator('summary').first()
    const cardSummary = card.locator('summary').first()
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (await cardSummary.isVisible().catch(() => false)) break
      if ((await activitySummary.count()) > 0) {
        await activitySummary.click().catch(() => undefined)
        await window.waitForTimeout(150)
      }
    }
    if (await cardSummary.isVisible().catch(() => false)) {
      const open = await card.getAttribute('open')
      if (open === null) await cardSummary.click().catch(() => undefined)
    }
    await window.waitForTimeout(150)
  }

  const workspaceItem = (name) => window.getByTestId('workspace-item').filter({ hasText: name })
  const sessionItem = (title) => window.getByTestId('session-item').filter({ hasText: title })

  const selectWorkspace = async (name) => {
    await waitFor(async () => await workspaceItem(name).isVisible(), {
      timeout: 15_000,
      message: `workspace ${name} visible`
    })
    await waitFor(
      async () => {
        await workspaceItem(name).click()
        return (await workspaceItem(name).getAttribute('aria-pressed')) === 'true'
      },
      { timeout: 15_000, interval: 250, message: `workspace ${name} selected` }
    )
  }

  const createSessionViaUi = async (title) => {
    await window.getByRole('button', { name: '新建会话' }).click()
    await window.getByLabel('会话标题').fill(title)
    await window.getByRole('button', { name: /确\s*定/ }).click()
    await waitFor(async () => (await sessionItem(title).count()) > 0, {
      timeout: 15_000,
      message: `session ${title} created`
    })
    await waitFor(async () => !(await window.locator('.ant-modal').isVisible()), {
      timeout: 10_000,
      message: 'modal closed'
    })
  }

  const openSessionMenu = async (title) => {
    await window.getByLabel(`会话操作 ${title}`).click()
  }

  const sendMessage = async (text) => {
    const input = window.getByLabel('消息输入')
    await input.fill(text)
    await input.press('Enter')
  }

  const messageItem = (role, text) =>
    window.locator(`[data-testid="message-item"][data-role="${role}"]`).filter({ hasText: text })

  await waitEngineReady()
  await resize(1280, 800)

  // 通过 preload 注入目录（原生对话框不可驱动；其余全部走真实 UI）
  for (const target of [allowWs.path, askWs.path]) {
    const res = await window.evaluate(
      async (p) => await globalThis.riccon.workspaces.add({ path: p }),
      target
    )
    if (res && res.code) throw new Error(`workspaces.add failed: ${JSON.stringify(res)}`)
  }
  await window.reload({ waitUntil: 'domcontentloaded' })
  await waitEngineReady()
  await resize(1280, 800)
  await selectWorkspace(allowName)

  // ---------- FR-005 工作空间 ----------
  const wsCount = await window.getByTestId('workspace-item').count()
  if (wsCount !== 2) throw new Error(`expected 2 workspaces, got ${wsCount}`)
  await shot('FR-005-1.png')
  const invalid = await window.evaluate(
    async (p) => await globalThis.riccon.workspaces.add({ path: p }),
    path.join(path.dirname(allowWs.path), 'missing-dir-audit')
  )
  log('[FR-005] invalid-dir code =', invalid?.code)
  if (invalid?.code !== 'WORKSPACE_INVALID') throw new Error('invalid dir not rejected')

  // ---------- FR-006 会话列表/搜索 ----------
  await createSessionViaUi('验收会话 A')
  await createSessionViaUi('验收会话 B')
  await window.getByLabel('搜索会话').fill('验收会话 B')
  await waitFor(async () => (await sessionItem('验收会话 A').count()) === 0, {
    timeout: 10_000,
    message: 'search filters A'
  })
  await shot('FR-006-1.png')
  await window.getByLabel('搜索会话').fill('无结果的检索词')
  await waitFor(async () => await window.getByText('未找到匹配会话').isVisible(), {
    timeout: 10_000,
    message: 'search empty state'
  })
  await shot('FR-006-2.png')
  await window.getByLabel('搜索会话').fill('')
  await waitFor(async () => (await sessionItem('验收会话 A').count()) > 0, {
    timeout: 10_000,
    message: 'search cleared'
  })
  await selectWorkspace(askName)
  await waitFor(async () => await window.getByText('尚无会话').isVisible(), {
    timeout: 10_000,
    message: 'workspace isolation empty state'
  })
  await shot('FR-006-3.png')
  await selectWorkspace(allowName)

  // ---------- FR-007 生命周期 ----------
  await openSessionMenu('验收会话 B')
  await window.getByRole('menuitem', { name: '重命名' }).click()
  await waitFor(async () => await window.locator('.ant-modal').isVisible(), {
    timeout: 10_000,
    message: 'rename modal'
  })
  await shot('FR-007-1.png')
  await window.getByLabel('会话标题').fill('验收会话 B2')
  await window.getByRole('button', { name: /确\s*定/ }).click()
  await waitFor(async () => (await sessionItem('验收会话 B2').count()) > 0, {
    timeout: 10_000,
    message: 'renamed'
  })
  await sessionItem('验收会话 B2').click()
  await waitFor(
    async () => (await sessionItem('验收会话 B2').getAttribute('aria-current')) === 'true',
    { timeout: 10_000, message: 'B2 selected' }
  )
  await openSessionMenu('验收会话 B2')
  await window.getByRole('menuitem', { name: '归档' }).click()
  await waitFor(async () => (await sessionItem('验收会话 B2').count()) === 0, {
    timeout: 15_000,
    message: 'archived hidden'
  })
  await waitFor(
    async () => (await sessionItem('验收会话 A').getAttribute('aria-current')) === 'true',
    { timeout: 10_000, message: 'archive-current fallback to A' }
  )
  await shot('FR-007-2.png')
  await window.getByLabel('显示已归档').click()
  await waitFor(async () => (await sessionItem('验收会话 B2').count()) > 0, {
    timeout: 15_000,
    message: 'archived visible in filter'
  })
  await shot('FR-007-3.png')
  await openSessionMenu('验收会话 B2')
  await window.getByRole('menuitem', { name: '取消归档' }).click()
  await waitFor(async () => (await sessionItem('验收会话 B2').count()) === 0, {
    timeout: 15_000,
    message: 'unarchived removed from archived view'
  })
  await window.getByLabel('显示已归档').click()
  await waitFor(async () => (await sessionItem('验收会话 B2').count()) > 0, {
    timeout: 15_000,
    message: 'unarchived back to main list'
  })
  await openSessionMenu('验收会话 A')
  await window.getByRole('menuitem', { name: '删除' }).click()
  await waitFor(async () => await window.locator('.ant-modal-confirm-title').isVisible(), {
    timeout: 10_000,
    message: 'delete confirm'
  })
  await shot('FR-007-4.png')
  await window.locator('.ant-modal-confirm').getByRole('button', { name: /取\s*消/ }).click()
  log('[FR-007] archive-current fallback + confirm modal ok')

  // ---------- FR-008 / FR-009 / SC-005 ----------
  await sessionItem('验收会话 A').click()
  mock.enqueue({ kind: 'text', text: '验收回复一' })
  await sendMessage('验收消息一')
  await waitFor(async () => (await messageItem('assistant', '验收回复一').count()) > 0, {
    timeout: 20_000,
    message: 'reply one'
  })
  const userItem = messageItem('user', '验收消息一')
  const assistantItem = messageItem('assistant', '验收回复一')
  const userHasRole = (await userItem.textContent())?.includes('你') === true
  const assistantHasRole = (await assistantItem.textContent())?.includes('助手') === true
  const userTime = await userItem.getByTestId('message-time').isVisible()
  const assistantTime = await assistantItem.getByTestId('message-time').isVisible()
  log('[FR-008] role user/assistant =', userHasRole, assistantHasRole, 'time =', userTime, assistantTime)
  if (!userHasRole || !assistantHasRole || !userTime || !assistantTime) {
    throw new Error('FR-008 role/time missing')
  }
  await shot('FR-008-1.png')

  mock.enqueue({ kind: 'text', text: 'S'.repeat(80), chunkSize: 1, chunkDelayMs: 40 })
  await sendMessage('验收流式步骤')
  await waitFor(async () => await window.getByTestId('step-status').isVisible(), {
    timeout: 20_000,
    message: 'step status visible'
  })
  const stepPhase = await window.getByTestId('step-status').getAttribute('data-phase')
  log('[FR-009] step phase =', stepPhase)
  await shot('FR-009-1.png')
  await waitFor(async () => (await window.getByLabel('中断生成').count()) === 0, {
    timeout: 40_000,
    message: 'stream finished'
  })

  mock.enqueue({ kind: 'text', text: 'ZZSTART' + '填充'.repeat(20), chunkSize: 8 })
  const firstDeltaStart = Date.now()
  await sendMessage('验收首增量计时')
  await waitFor(
    async () =>
      (await window
        .locator('[data-testid="message-item"][data-role="assistant"]')
        .filter({ hasText: 'ZZSTART' })
        .count()) > 0,
    { timeout: 20_000, interval: 30, message: 'first delta' }
  )
  const firstDeltaMs = Date.now() - firstDeltaStart
  log('[SC-005] first-delta ms =', firstDeltaMs)
  if (firstDeltaMs > 1_000) throw new Error(`first delta ${firstDeltaMs}ms > 1000ms`)

  // ---------- FR-010 工具卡 ----------
  mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo audit-tool-ok' } })
  mock.enqueue({ kind: 'text', text: '工具成功回复' })
  await sendMessage('验收工具成功')
  await waitFor(
    async () => (await window.locator('[data-part="tool"]').filter({ hasText: '完成' }).count()) > 0,
    { timeout: 30_000, message: 'tool completed' }
  )
  const toolCardOk = window.locator('[data-part="tool"]').filter({ hasText: 'audit-tool-ok' })
  if ((await toolCardOk.count()) === 0) throw new Error('tool output missing')
  await waitFor(async () => (await messageItem('assistant', '工具成功回复').count()) > 0, {
    timeout: 20_000,
    message: 'tool success reply'
  })
  await expandToolCard('audit-tool-ok')
  await shot('FR-010-1.png')

  // 真实工具失败（2.4.3：未知工具 → session.tool.failed；shell 非零退出仍为 completed + Exit code 输出）
  mock.enqueue({ kind: 'tool-call', tool: 'nonexistent_tool_audit', input: { probe: true } })
  mock.enqueue({ kind: 'text', text: '工具失败后回复' })
  await sendMessage('验收工具失败')
  await waitFor(
    async () =>
      (await window
        .locator('details[data-part="tool"]')
        .filter({ hasText: 'No tool named' })
        .count()) > 0,
    { timeout: 30_000, message: 'tool failed card' }
  )
  const failedCardText =
    (await window.locator('details[data-part="tool"]').filter({ hasText: 'No tool named' }).textContent()) ??
    ''
  if (!failedCardText.includes('失败') || !failedCardText.includes('错误')) {
    throw new Error('tool failure card lacks status/error text')
  }
  log('[FR-010] failing tool card text =', failedCardText.trim().slice(0, 120))
  await waitFor(async () => (await messageItem('assistant', '工具失败后回复').count()) > 0, {
    timeout: 30_000,
    message: 'tool failure follow-up'
  })
  await expandToolCard('No tool named')
  await shot('FR-010-2.png')

  // ---------- FR-011 中断收敛 ----------
  mock.enqueue({ kind: 'text', text: 'X'.repeat(200), chunkSize: 1, chunkDelayMs: 50 })
  await sendMessage('验收中断')
  await waitFor(async () => await window.getByLabel('中断生成').isVisible(), {
    timeout: 20_000,
    message: 'interrupt button'
  })
  const interruptStart = Date.now()
  await window.getByLabel('中断生成').click()
  await waitFor(async () => await window.getByTestId('message-status').isVisible(), {
    timeout: 20_000,
    message: 'interrupted status'
  })
  const interruptMs = Date.now() - interruptStart
  log('[FR-011] interrupt convergence ms =', interruptMs)
  if (interruptMs > 3_000) throw new Error(`interrupt ${interruptMs}ms > 3000ms`)
  await shot('FR-011-1.png')

  // ---------- FR-012 queue / steer ----------
  mock.enqueue({ kind: 'text', text: 'Y'.repeat(150), chunkSize: 1, chunkDelayMs: 50 })
  mock.enqueue({ kind: 'text', text: '排队完成回复' })
  mock.enqueue({ kind: 'text', text: '插话完成回复' })
  await sendMessage('验收慢任务')
  await waitFor(async () => await window.getByLabel('中断生成').isVisible(), {
    timeout: 20_000,
    message: 'slow task running'
  })
  await sendMessage('验收排队消息')
  await waitFor(async () => await window.getByTestId('composer-queue').isVisible(), {
    timeout: 10_000,
    message: 'queue chip'
  })
  await shot('FR-012-1.png')
  await window.getByLabel('插话投递').click()
  await waitFor(
    async () => (await window.getByLabel('插话投递').getAttribute('aria-pressed')) === 'true',
    { timeout: 10_000, message: 'steer mode' }
  )
  await sendMessage('验收插话消息')
  await waitFor(async () => (await messageItem('user', '验收插话消息').count()) > 0, {
    timeout: 20_000,
    message: 'steer delivered'
  })
  await shot('FR-012-2.png')
  await waitFor(async () => (await window.getByTestId('composer-queue').count()) === 0, {
    timeout: 40_000,
    message: 'queue drained'
  })
  await waitFor(async () => (await window.getByLabel('中断生成').count()) === 0, {
    timeout: 40_000,
    message: 'generation finished'
  })
  const input = window.getByLabel('消息输入')
  await input.fill('第一行')
  await input.press('Shift+Enter')
  await input.pressSequentially('第二行')
  const draft = await input.inputValue()
  if (!draft.includes('\n')) throw new Error('Shift+Enter did not insert newline')
  await input.fill('')
  log('[FR-012] shift-enter newline ok')

  // ---------- FR-031 附件 ----------
  const docPath = await allowWs.writeFile('audit-doc.txt', 'hello attachment')
  await manifest.set([docPath])
  await window.getByLabel('添加附件').click()
  await waitFor(
    async () =>
      (await window
        .getByTestId('attachment-picker')
        .locator('.ric-attach__chip')
        .filter({ hasText: 'audit-doc.txt' })
        .count()) > 0,
    { timeout: 15_000, message: 'attachment chip' }
  )
  await shot('FR-031-1.png')
  mock.enqueue({ kind: 'text', text: '附件回复' })
  await sendMessage('验收附件消息')
  await waitFor(async () => (await messageItem('user', '验收附件消息').count()) > 0, {
    timeout: 20_000,
    message: 'attachment message'
  })
  const filePart = messageItem('user', '验收附件消息').locator('[data-part="file"]')
  if ((await filePart.count()) === 0) throw new Error('attachment not shown in message')
  const many = []
  for (let index = 0; index < 11; index += 1) {
    many.push(await allowWs.writeFile(`audit-many/f${index}.txt`, 'x'))
  }
  const composerAlert = () => window.getByTestId('composer').getByRole('alert')
  await manifest.set(many)
  await window.getByLabel('添加附件').click()
  await waitFor(async () => await composerAlert().isVisible(), {
    timeout: 15_000,
    message: 'attachment count alert'
  })
  const alertText = (await composerAlert().textContent()) ?? ''
  log('[FR-031] count alert =', alertText.trim())
  if (!alertText.includes('最多 10 个附件')) throw new Error('count alert text missing')
  await shot('FR-031-2.png')
  const bigPath = await allowWs.writeFile('audit-big.bin', Buffer.alloc(20_000_001, 0x61))
  await manifest.set([bigPath])
  await window.getByLabel('添加附件').click()
  await waitFor(
    async () => {
      const text = (await composerAlert().textContent()) ?? ''
      return text.includes('不得超过 20MB')
    },
    { timeout: 15_000, message: 'attachment size alert' }
  )
  await shot('FR-031-3.png')
  await manifest.set([])

  // ---------- FR-013 / SC-014 权限 ----------
  await selectWorkspace(askName)
  await createSessionViaUi('验收权限会话')
  await mock.enqueue({ kind: 'text', text: '预热回复' })
  await sendMessage('验收预热')
  await waitFor(async () => (await messageItem('assistant', '预热回复').count()) > 0, {
    timeout: 20_000,
    message: 'permission warmup'
  })
  mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo audit-permission' } })
  mock.enqueue({ kind: 'text', text: '权限通过回复' })
  const permissionStart = Date.now()
  await sendMessage('验收权限触发')
  await waitFor(async () => (await window.getByTestId('permission-card').count()) > 0, {
    timeout: 5_000,
    interval: 50,
    message: 'permission card'
  })
  const permissionMs = Date.now() - permissionStart
  log('[SC-014] permission card ms =', permissionMs)
  if (permissionMs > 1_000) throw new Error(`permission card ${permissionMs}ms > 1000ms`)
  const cardText = (await window.getByTestId('permission-card').textContent()) ?? ''
  if (!cardText.includes('shell') || !cardText.includes('audit-permission')) {
    throw new Error('permission card content missing')
  }
  await shot('FR-013-1.png')
  await window.getByLabel('权限允许一次').click()
  await waitFor(async () => (await window.getByTestId('permission-card').count()) === 0, {
    timeout: 15_000,
    message: 'card dismissed'
  })
  await waitFor(async () => (await messageItem('assistant', '权限通过回复').count()) > 0, {
    timeout: 20_000,
    message: 'once decision applied'
  })
  mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo audit-always' } })
  mock.enqueue({ kind: 'text', text: 'always 回复' })
  await sendMessage('验收 always')
  await waitFor(async () => (await window.getByTestId('permission-card').count()) > 0, {
    timeout: 15_000,
    message: 'always card'
  })
  await window.getByLabel('权限总是允许').click()
  await waitFor(async () => (await window.getByTestId('permission-card').count()) === 0, {
    timeout: 15_000,
    message: 'always dismissed'
  })
  await window.getByRole('button', { name: /设\s*置/ }).click()
  await window.getByRole('tab', { name: '权限规则' }).click()
  await waitFor(async () => await window.getByLabel('已保存的权限规则').isVisible(), {
    timeout: 15_000,
    message: 'saved rules panel'
  })
  await waitFor(
    async () =>
      ((await window.getByLabel('已保存的权限规则').textContent()) ?? '').includes('shell'),
    { timeout: 15_000, message: 'saved shell rule' }
  )
  await shot('FR-013-2.png')
  await window.getByLabel(/^撤销规则 shell/).click()
  await waitFor(async () => await window.locator('.ant-modal-confirm-title').isVisible(), {
    timeout: 10_000,
    message: 'revoke confirm'
  })
  await shot('FR-013-3.png')
  await window.locator('.ant-modal-confirm').getByRole('button', { name: /^撤\s*销$/ }).click()
  await waitFor(
    async () =>
      ((await window.getByLabel('已保存的权限规则').textContent()) ?? '').includes(
        '暂无已保存的权限规则'
      ),
    { timeout: 15_000, message: 'rule revoked' }
  )
  await window.locator('.ant-drawer-close').click()
  await waitFor(async () => !(await window.getByRole('tab', { name: '权限规则' }).isVisible()), {
    timeout: 10_000,
    message: 'settings closed'
  })
  mock.enqueue({ kind: 'tool-call', tool: 'shell', input: { command: 'echo audit-reask' } })
  mock.enqueue({ kind: 'text', text: '重问回复' })
  await sendMessage('验收撤销后重问')
  await waitFor(async () => (await window.getByTestId('permission-card').count()) > 0, {
    timeout: 20_000,
    message: 're-ask card'
  })
  await window.getByLabel('权限拒绝').click()
  await waitFor(async () => (await window.getByTestId('permission-card').count()) === 0, {
    timeout: 15_000,
    message: 'reject dismissed'
  })
  log('[FR-013] once/always/reject + saved rule revoke + re-ask ok')

  // ---------- FR-018 / SC-009 连接韧性 ----------
  await selectWorkspace(allowName)
  await sessionItem('验收会话 A').click()
  await waitFor(async () => (await messageItem('assistant', '附件回复').count()) > 0, {
    timeout: 20_000,
    message: 'history reload'
  })
  const enginePid = await waitForEnginePid(stateDir, { timeoutMs: 15_000 })
  if (enginePid === null) throw new Error('engine pid not found')
  const killedAt = Date.now()
  process.kill(enginePid)
  await waitFor(async () => await window.getByTestId('connection-banner').isVisible(), {
    timeout: 5_000,
    interval: 50,
    message: 'connection banner'
  })
  const bannerMs = Date.now() - killedAt
  log('[SC-009] banner visible ms =', bannerMs)
  if (bannerMs > 1_000) throw new Error(`banner ${bannerMs}ms > 1000ms`)
  const bannerStatus = await window.getByTestId('connection-banner').getAttribute('data-status')
  log('[SC-009] banner status =', bannerStatus)
  await shot('FR-018-1.png')
  await waitEngineReady(25_000)
  await waitFor(async () => (await window.getByTestId('connection-banner').count()) === 0, {
    timeout: 15_000,
    message: 'banner hidden after reconnect'
  })
  const restoreMs = Date.now() - killedAt
  log('[SC-009] restored ms =', restoreMs)
  if (restoreMs > 10_000) throw new Error(`restore ${restoreMs}ms > 10000ms`)
  await waitFor(async () => (await messageItem('assistant', '附件回复').count()) === 1, {
    timeout: 20_000,
    message: 'no duplicated messages'
  })
  await shot('FR-018-2.png')

  // ---------- FR-035 键盘/焦点 + 缩放 ----------
  await window.reload({ waitUntil: 'domcontentloaded' })
  await waitEngineReady()
  await waitFor(async () => (await messageItem('assistant', '附件回复').count()) === 1, {
    timeout: 20_000,
    message: 'messages after reload'
  })
  await window.evaluate(() => globalThis.document.body.focus())
  await window.keyboard.press('Tab')
  const focusInfo = await window.evaluate(() => {
    const active = globalThis.document.activeElement
    return {
      label: active?.getAttribute('aria-label') ?? null,
      outline: active === null ? '' : getComputedStyle(active).outlineWidth
    }
  })
  log('[FR-035] first tab =', focusInfo)
  if (focusInfo.label !== '收起侧栏' || focusInfo.outline !== '2px') {
    throw new Error('keyboard focus check failed')
  }
  await shot('FR-035-1.png')
  await window.getByRole('button', { name: /设\s*置/ }).click()
  await waitFor(async () => await window.getByRole('tab', { name: '权限规则' }).isVisible(), {
    timeout: 10_000,
    message: 'settings open'
  })
  await window.keyboard.press('Escape')
  await waitFor(async () => !(await window.getByRole('tab', { name: '权限规则' }).isVisible()), {
    timeout: 10_000,
    message: 'settings closed'
  })
  for (const zoom of [1.25, 1.5]) {
    await app.evaluate(({ BrowserWindow }, factor) => {
      const win = BrowserWindow.getAllWindows()[0]
      win?.webContents.setZoomFactor(factor)
    }, zoom)
    await window.waitForTimeout(300)
    const overflow = await window.evaluate(() => ({
      scrollWidth: globalThis.document.documentElement.scrollWidth,
      innerWidth: globalThis.innerWidth
    }))
    log('[zoom]', zoom, overflow)
    if (overflow.scrollWidth > overflow.innerWidth + 1) {
      throw new Error(`horizontal overflow at zoom ${zoom}`)
    }
  }
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.webContents.setZoomFactor(1)
  })
  await window.waitForTimeout(200)

  log('[DONE] acceptance script completed')
} catch (error) {
  log('[FAIL]', error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
} finally {
  try {
    if (app) await stopElectronApp(app, stateDir)
  } catch (error) {
    log('[cleanup] app stop failed', String(error))
  }
  await mock.close().catch(() => undefined)
  await retryCleanup(() => allowWs.cleanup(), 60).catch((error) =>
    log('[cleanup] allowWs', String(error))
  )
  await retryCleanup(() => askWs.cleanup(), 60).catch((error) =>
    log('[cleanup] askWs', String(error))
  )
  await manifest.cleanup().catch(() => undefined)
  for (const dir of [userDataDir, stateDir]) {
    await retryCleanup(async () => {
      await rm(dir, { recursive: true, force: true })
    }, 40).catch((error) => log('[cleanup] tmp', String(error)))
  }
  const { writeFile: writeLog } = await import('node:fs/promises')
  await writeLog(
    path.join(here, 'acceptance-r2-exec-log.txt'),
    `${logLines.join('\n')}\n`,
    'utf8'
  )
}
