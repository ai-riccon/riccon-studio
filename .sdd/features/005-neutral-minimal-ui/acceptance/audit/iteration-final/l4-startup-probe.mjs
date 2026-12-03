/** 005 UX backlog 迭代 R2 终局 L4 启动探针（构建产物 out/；隔离 userData/XDG；随机端口）。 */
import { mkdtemp, rm, copyFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire('D:/Development/riccon-studio/apps/desktop/package.json')
const { _electron } = require('playwright')
const repoRoot = 'D:/Development/riccon-studio'
const desktopRoot = path.join(repoRoot, 'apps/desktop')
const outPath = path.join(
  repoRoot,
  '.sdd/features/005-neutral-minimal-ui/acceptance/audit/iteration-final/l4-startup.json'
)
const { readEngineRegistration, waitForProcessExit, isProcessAlive } = await import(
  pathToFileURL(path.join(desktopRoot, 'e2e/fixtures/engine.ts')).href
)

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })

const userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-iter-r2-l4-userdata-'))
const stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-iter-r2-l4-state-'))
const dataDir = await mkdtemp(path.join(tmpdir(), 'riccon-iter-r2-l4-data-'))
const cacheDir = await mkdtemp(path.join(tmpdir(), 'riccon-iter-r2-l4-cache-'))
const configDir = await mkdtemp(path.join(tmpdir(), 'riccon-iter-r2-l4-config-'))
let modelsEnv = {}
const seed = path.join(tmpdir(), 'riccon-e2e-models-seed', 'models.json')
if (existsSync(seed)) {
  const target = path.join(userDataDir, 'models-seed.json')
  await copyFile(seed, target)
  modelsEnv = { OPENCODE_MODELS_PATH: target, OPENCODE_DISABLE_MODELS_FETCH: '1' }
}
const startedAt = Date.now()
const result = { startedAtIso: new Date(startedAt).toISOString(), head: '7ad720e', pass: false }
let app = null
try {
  app = await _electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    cwd: desktopRoot,
    env: {
      ...process.env,
      XDG_STATE_HOME: stateDir,
      XDG_DATA_HOME: dataDir,
      XDG_CACHE_HOME: cacheDir,
      XDG_CONFIG_HOME: configDir,
      ...modelsEnv,
      RICCON_ENGINE_PORT: String(await freePort())
    }
  })
  const window = await app.firstWindow()
  await window.waitForLoadState('domcontentloaded')
  result.windowMs = Date.now() - startedAt
  result.title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())
  const deadline = Date.now() + 60000
  let status = ''
  while (Date.now() < deadline) {
    status = (await window.locator('.ric-status').textContent().catch(() => '')) ?? ''
    if (status.includes('引擎就绪')) break
    await window.waitForTimeout(250)
  }
  result.engineReadyMs = Date.now() - startedAt
  result.status = status.trim()
  result.pass = result.title === 'Riccon Studio' && status.includes('引擎就绪')
  result.node = process.version
  result.platform = process.platform
} finally {
  if (app !== null) {
    await app.close().catch(() => undefined)
    const registration = await readEngineRegistration(stateDir).catch(() => null)
    if (registration !== null && isProcessAlive(registration.pid)) {
      try { process.kill(registration.pid) } catch { /* ignore */ }
      await waitForProcessExit(registration.pid, 3000).catch(() => undefined)
    }
  }
  for (const dir of [userDataDir, stateDir, dataDir, cacheDir, configDir]) {
    for (let i = 0; i < 40; i += 1) {
      try { await rm(dir, { recursive: true, force: true }); break } catch { await new Promise((r) => setTimeout(r, 300)) }
    }
  }
  result.finishedAtIso = new Date().toISOString()
  result.cleanup = 'done'
  await writeFile(outPath, JSON.stringify(result, null, 2) + '\n', 'utf8')
  console.log('[L4-probe]', JSON.stringify(result))
  process.exit(result.pass ? 0 : 1)
}
