/** L4 Electron 启动探针（构建产物 out/）：首窗 + 顶栏引擎就绪 + 耗时；隔离 userData/XDG/随机端口。 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../../..')
const desktopRoot = path.join(repoRoot, 'apps/desktop')
const engines = path.join(desktopRoot, 'e2e/fixtures')
const { allocateFreePort, readEngineRegistration, waitForProcessExit, isProcessAlive } = await import(
  pathToFileURL(path.join(engines, 'engine.ts')).href
)

const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-l4-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-l4-state-'))
const dataDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-l4-data-'))
const cacheDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-l4-cache-'))
const configDir = await mkdtemp(path.join(tmpdir(), 'riccon-probe-l4-config-'))
const startedAt = Date.now()
const app = await _electron.launch({
  args: ['.', `--user-data-dir=${userDataDir}`],
  cwd: desktopRoot,
  env: {
    ...process.env,
    XDG_STATE_HOME: stateDir,
    XDG_DATA_HOME: dataDir,
    XDG_CACHE_HOME: cacheDir,
    XDG_CONFIG_HOME: configDir,
    RICCON_ENGINE_PORT: String(await allocateFreePort())
  }
})
const window = await app.firstWindow()
await window.waitForLoadState('domcontentloaded')
const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())
const readyDeadline = Date.now() + 60_000
let status = ''
while (Date.now() < readyDeadline) {
  status = (await window.locator('.ric-status').textContent().catch(() => '')) ?? ''
  if (status.includes('引擎就绪')) break
  await window.waitForTimeout(250)
}
const readyMs = Date.now() - startedAt
console.log('[L4-probe] title =', title)
console.log('[L4-probe] status =', status.trim())
console.log('[L4-probe] first-window+engine-ready ms =', readyMs)
if (title !== 'Riccon Studio') throw new Error(`unexpected title ${title}`)
if (!status.includes('引擎就绪')) throw new Error('engine not ready in probe')

await app.close().catch(() => undefined)
const reg = await readEngineRegistration(stateDir)
if (reg && isProcessAlive(reg.pid)) {
  try {
    process.kill(reg.pid)
  } catch {
    // ignore
  }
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
console.log('[L4-probe] cleanup done')
