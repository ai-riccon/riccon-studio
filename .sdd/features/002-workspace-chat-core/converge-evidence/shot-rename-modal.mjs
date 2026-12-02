/** 补拍 FR-007-1：重命名弹窗（真实 UI；覆盖同名截图）。 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const fixtures = path.join(repoRoot, 'apps/desktop/e2e/fixtures')
const fixtureUrl = (name) => pathToFileURL(path.join(fixtures, name)).href
const { allocateFreePort, readEngineRegistration, waitForProcessExit, isProcessAlive } = await import(
  fixtureUrl('engine.ts')
)
const { createTempWorkspace } = await import(fixtureUrl('workspace.ts'))

const ws = await createTempWorkspace()
const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-shot-rename-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-shot-rename-state-'))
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
const waitReady = () =>
  waitFor(async () => ((await window.locator('.ric-status').textContent()) ?? '').includes('引擎就绪'), 45_000)
await waitReady()
await window.evaluate(async (p) => await globalThis.riccon.workspaces.add({ path: p }), ws.path)
await window.reload({ waitUntil: 'domcontentloaded' })
await waitReady()
await app.evaluate(({ BrowserWindow }) => {
  BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800)
})
await window.waitForTimeout(300)
await window.getByTestId('workspace-item').first().click()
await window.getByRole('button', { name: '新建会话' }).click()
await window.getByLabel('会话标题').fill('重命名证据会话')
await window.getByRole('button', { name: /确\s*定/ }).click()
await waitFor(async () => (await window.getByTestId('session-item').count()) > 0)
await window.getByLabel('会话操作 重命名证据会话').click()
await window.getByRole('menuitem', { name: '重命名' }).click()
await waitFor(async () => await window.getByRole('dialog').isVisible(), 10_000)
await waitFor(async () => await window.getByLabel('会话标题').isVisible(), 10_000)
const value = await window.getByLabel('会话标题').inputValue()
if (value !== '重命名证据会话') throw new Error(`unexpected modal value ${value}`)
await window.waitForTimeout(400)
await window.screenshot({
  path: path.join(repoRoot, '.sdd/features/002-workspace-chat-core/acceptance/screenshots/FR-007-1.png'),
  scale: 'css'
})
console.log('[shot] FR-007-1.png (rename modal) value =', value)
await window.getByRole('button', { name: /取\s*消/ }).click()
await app.close().catch(() => undefined)
const reg = await readEngineRegistration(stateDir)
if (reg && isProcessAlive(reg.pid)) {
  try {
    process.kill(reg.pid)
  } catch {}
  await waitForProcessExit(reg.pid, 3000)
}
for (const dir of [ws.path, userDataDir, stateDir]) {
  for (let i = 0; i < 40; i += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      break
    } catch {
      await new Promise((r) => setTimeout(r, 300))
    }
  }
}
console.log('[done]')
