/** 探针：E2E 附件注入路径（RICCON_E2E_ATTACHMENT_MANIFEST）在审计脚本环境中的行为。 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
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
const { createMockModelServer } = await import(fixtureUrl('mock-model-server.ts'))
const { createTempWorkspace } = await import(fixtureUrl('workspace.ts'))

const manifestDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-attach-'))
const manifestPath = path.join(manifestDir, 'attachments.json')
await writeFile(manifestPath, '[]', 'utf8')

const mock = await createMockModelServer()
const ws = await createTempWorkspace({
  modelServer: { baseURL: mock.baseURL },
  permissions: [{ action: 'shell', resource: '*', effect: 'allow' }]
})
const docPath = await ws.writeFile('audit-doc.txt', 'hello attachment')
await writeFile(manifestPath, JSON.stringify([docPath]), 'utf8')
process.env.RICCON_E2E_ATTACHMENT_MANIFEST = manifestPath

const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-attach-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-attach-state-'))
const app = await _electron.launch({
  args: ['.', `--user-data-dir=${userDataDir}`],
  cwd: path.join(repoRoot, 'apps/desktop'),
  env: {
    ...process.env,
    XDG_STATE_HOME: stateDir,
    RICCON_ENGINE_PORT: String(await allocateFreePort())
  }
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
await window.getByLabel('会话标题').fill('附件探针')
await window.getByRole('button', { name: /确\s*定/ }).click()
await waitFor(async () => (await window.getByTestId('session-item').count()) > 0)
const sessionID = await window.getByTestId('chat-pane').getAttribute('data-session-id')
console.log('sessionID =', sessionID)
console.log('defaultApp =', await app.evaluate(() => process.defaultApp))
console.log('manifest env in main =', await app.evaluate(() => process.env.RICCON_E2E_ATTACHMENT_MANIFEST))
const picked = await window.evaluate(async (p) => {
  const res = await globalThis.riccon.chat.pickAttachments({ workspacePath: p })
  return JSON.stringify(res)
}, ws.path)
console.log('pick result =', picked)
await window.getByLabel('添加附件').click()
await window.waitForTimeout(3000)
const composerText = await window.getByTestId('composer').textContent()
console.log('composer text =', composerText)
const attachHtml = await window.getByTestId('attachment-picker').evaluate((el) => el.outerHTML)
console.log('picker html =', attachHtml)

await app.close().catch(() => undefined)
const reg = await readEngineRegistration(stateDir)
if (reg && isProcessAlive(reg.pid)) {
  try {
    process.kill(reg.pid)
  } catch {}
  await waitForProcessExit(reg.pid, 3000)
}
await mock.close().catch(() => undefined)
for (const dir of [manifestDir, ws.path, userDataDir, stateDir]) {
  for (let i = 0; i < 40; i += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      break
    } catch {
      await new Promise((r) => setTimeout(r, 300))
    }
  }
}
