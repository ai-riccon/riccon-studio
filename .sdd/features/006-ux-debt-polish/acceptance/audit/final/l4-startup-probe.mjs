/** 006 L4 Electron 启动探针（构建产物 out/）：首窗 + 引擎就绪 + 耗时；隔离 userData/XDG/随机端口。 */
import { mkdtemp, rm, copyFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { _electron } from '@playwright/test'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = process.cwd()
const desktopRoot = path.join(repoRoot, 'apps/desktop')
const fixtures = path.join(desktopRoot, 'e2e/fixtures')
const { allocateFreePort, readEngineRegistration, waitForProcessExit, isProcessAlive } = await import(
  pathToFileURL(path.join(fixtures, 'engine.ts')).href
)

const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot }).toString().trim()
const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-006-l4-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-006-l4-state-'))
const dataDir = await mkdtemp(path.join(tmpdir(), 'riccon-006-l4-data-'))
const cacheDir = await mkdtemp(path.join(tmpdir(), 'riccon-006-l4-cache-'))
const configDir = await mkdtemp(path.join(tmpdir(), 'riccon-006-l4-config-'))
let modelsEnv = {}
const seed = path.join(tmpdir(), 'riccon-e2e-models-seed', 'models.json')
if (existsSync(seed)) {
  const target = path.join(userDataDir, 'models-seed.json')
  await copyFile(seed, target)
  modelsEnv = { OPENCODE_MODELS_PATH: target, OPENCODE_DISABLE_MODELS_FETCH: '1' }
}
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
    ...modelsEnv,
    RICCON_ENGINE_PORT: String(await allocateFreePort()),
    RICCON_E2E_LAUNCH_STARTED_AT: String(startedAt)
  }
})
const window = await app.firstWindow()
await window.waitForLoadState('domcontentloaded')
const windowMs = Date.now() - startedAt
const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())
const readyDeadline = Date.now() + 60_000
let status = ''
while (Date.now() < readyDeadline) {
  status = (await window.locator('.ric-status').textContent().catch(() => '')) ?? ''
  if (status.includes('引擎就绪')) break
  await window.waitForTimeout(250)
}
const engineReadyMs = Date.now() - startedAt
const result = {
  feature: '006-ux-debt-polish',
  task: 'L4 startup probe',
  generatedAt: new Date().toISOString(),
  head,
  title,
  status: status.trim(),
  windowMs,
  engineReadyMs,
  pass: title === 'Riccon Studio' && status.includes('引擎就绪'),
  node: process.version,
  platform: process.platform
}
console.log('[L4-probe]', JSON.stringify(result))
await writeFile(path.join(here, 'l4-startup.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8')
if (!result.pass) throw new Error('L4 probe failed')

await app.close().catch(() => undefined)
const reg = await readEngineRegistration(stateDir)
if (reg && isProcessAlive(reg.pid)) {
  try {
    process.kill(reg.pid)
  } catch {
    /* ignore */
  }
  await waitForProcessExit(reg.pid, 3000)
}
for (const dir of [userDataDir, stateDir, dataDir, cacheDir, configDir]) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      break
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}
console.log('[L4-probe] cleanup done')
