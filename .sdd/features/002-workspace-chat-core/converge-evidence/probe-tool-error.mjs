/** 探针：确认 2.4.3 下 shell 非零退出的 tool 表示（失败卡断言依据）。 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const fixtures = path.join(repoRoot, 'apps/desktop/e2e/fixtures')
const fixtureUrl = (name) => pathToFileURL(path.join(fixtures, name)).href
const { allocateFreePort, waitForProcessExit, readEngineRegistration, isProcessAlive } = await import(
  fixtureUrl('engine.ts')
)
const { createMockModelServer } = await import(fixtureUrl('mock-model-server.ts'))
const { createTempWorkspace } = await import(fixtureUrl('workspace.ts'))

const mock = await createMockModelServer()
const ws = await createTempWorkspace({
  modelServer: { baseURL: mock.baseURL },
  permissions: [{ action: 'shell', resource: '*', effect: 'allow' }]
})
const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-state-'))
const app = await _electron.launch({
  args: ['.', `--user-data-dir=${userDataDir}`],
  cwd: path.join(repoRoot, 'apps/desktop'),
  env: { ...process.env, XDG_STATE_HOME: stateDir, RICCON_ENGINE_PORT: String(await allocateFreePort()) }
})
const window = await app.firstWindow()
await window.waitForLoadState('domcontentloaded')
const waitFor = async (fn, timeout = 20_000, interval = 200) => {
  const deadline = Date.now() + timeout
  for (;;) {
    if (await fn().catch(() => false)) return true
    if (Date.now() > deadline) return false
    await new Promise((r) => setTimeout(r, interval))
  }
}
await waitFor(async () => ((await window.locator('.ric-status').textContent()) ?? '').includes('引擎就绪'), 45_000)
await window.evaluate(async (p) => await globalThis.riccon.workspaces.add({ path: p }), ws.path)
await window.reload({ waitUntil: 'domcontentloaded' })
await waitFor(async () => ((await window.locator('.ric-status').textContent()) ?? '').includes('引擎就绪'), 45_000)
await window.getByTestId('workspace-item').first().click()
await window.getByRole('button', { name: '新建会话' }).click()
await window.getByLabel('会话标题').fill('探针会话')
await window.getByRole('button', { name: /确\s*定/ }).click()
await waitFor(async () => (await window.getByTestId('session-item').count()) > 0)

const sessionID = await window.getByTestId('chat-pane').getAttribute('data-session-id')
mock.enqueue({ kind: 'tool-error' })
mock.enqueue({ kind: 'text', text: '失败后回复' })
const input = window.getByLabel('消息输入')
await input.fill('触发失败工具')
await input.press('Enter')
await waitFor(async () => (await window.getByTestId('message-item').filter({ hasText: '失败后回复' }).count()) > 0, 30_000)

// 变体 A：未知工具名
mock.enqueue({ kind: 'tool-call', tool: 'nonexistent_tool_xyz', input: { foo: 'bar' } })
mock.enqueue({ kind: 'text', text: '未知工具后回复' })
await input.fill('触发未知工具')
await input.press('Enter')
await waitFor(async () => (await window.getByTestId('message-item').filter({ hasText: '未知工具后回复' }).count()) > 0, 30_000)

// 变体 B：read 不存在文件
mock.enqueue({
  kind: 'tool-call',
  tool: 'read',
  input: { filePath: path.join(ws.path, 'definitely-missing-file.txt') }
})
mock.enqueue({ kind: 'text', text: '读取失败后回复' })
await input.fill('触发读取失败')
await input.press('Enter')
await waitFor(async () => (await window.getByTestId('message-item').filter({ hasText: '读取失败后回复' }).count()) > 0, 30_000)

const page = await window.evaluate(async (id) => {
  const res = await globalThis.riccon.chat.listMessages({ sessionID: id, limit: 50 })
  return JSON.stringify(res, null, 2)
}, sessionID)
console.log(page)
const toolText = await window.locator('[data-part="tool"]').allTextContents()
console.log('TOOL-CARD-TEXT:', JSON.stringify(toolText))

await app.close().catch(() => undefined)
if (sessionID) {
  const reg = await readEngineRegistration(stateDir)
  if (reg && isProcessAlive(reg.pid)) {
    try { process.kill(reg.pid) } catch {}
    await waitForProcessExit(reg.pid, 3000)
  }
}
await mock.close().catch(() => undefined)
for (const dir of [ws.path, userDataDir, stateDir]) {
  for (let i = 0; i < 40; i += 1) {
    try { await rm(dir, { recursive: true, force: true }); break } catch { await new Promise((r) => setTimeout(r, 300)) }
  }
}
