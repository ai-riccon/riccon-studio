/** L4 打包产物运行时探针：启动 dist/win-unpacked/riccon-studio.exe（隔离 userData/XDG/端口）。 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const desktopRoot = path.join(repoRoot, 'apps/desktop')
const { allocateFreePort, readEngineRegistration, waitForProcessExit, isProcessAlive } = await import(
  pathToFileURL(path.join(desktopRoot, 'e2e/fixtures/engine.ts')).href
)

const exe = path.join(desktopRoot, 'dist/win-unpacked/riccon-studio.exe')
const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-pack-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-pack-state-'))
const dataDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-pack-data-'))
const cacheDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-pack-cache-'))
const configDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-pack-config-'))
const startedAt = Date.now()
const app = await _electron.launch({
  executablePath: exe,
  args: [`--user-data-dir=${userDataDir}`],
  env: { ...process.env, XDG_STATE_HOME: stateDir, XDG_DATA_HOME: dataDir, XDG_CACHE_HOME: cacheDir, XDG_CONFIG_HOME: configDir, RICCON_ENGINE_PORT: String(await allocateFreePort()) }
})
const window = await app.firstWindow()
await window.waitForLoadState('domcontentloaded')
const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())
const deadline = Date.now() + 90_000
let status = ''
while (Date.now() < deadline) {
  status = (await window.locator('.ric-status').textContent().catch(() => '')) ?? ''
  if (status.includes('引擎就绪')) break
  await window.waitForTimeout(250)
}
console.log('[L4-pack-probe] title =', title)
console.log('[L4-pack-probe] status =', status.trim())
console.log('[L4-pack-probe] first-window+engine-ready ms =', Date.now() - startedAt)
if (title !== 'Riccon Studio') throw new Error(`unexpected title ${title}`)
if (!status.includes('引擎就绪')) throw new Error('packaged engine not ready')
await app.close().catch(() => undefined)
const reg = await readEngineRegistration(stateDir)
if (reg && isProcessAlive(reg.pid)) {
  try {
    process.kill(reg.pid)
  } catch {}
  await waitForProcessExit(reg.pid, 3000)
}
for (const dir of [userDataDir, stateDir, dataDir, cacheDir, configDir]) {
  for (let i = 0; i < 40; i += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      break
    } catch {
      await new Promise((r) => setTimeout(r, 300))
    }
  }
}
console.log('[L4-pack-probe] cleanup done')
