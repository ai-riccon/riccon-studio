#!/usr/bin/env node
/**
 * check-test-closure.mjs — 跨特性测试闭包机检（v1.0.0，无第三方依赖，项目只读）
 *
 * 目的：把 `.sdd/testing-standards.md` §3「闭包映射表」变成**真实门禁**——
 *       “受影响旧特性的 E2E spec 到底跑没跑”由机器判定，而不是自述。
 *       对应教训 L013 / L032 / L038（全局壳/主题/主页/设置变更打断旧特性选择器，3 次复发）。
 *
 * 用法：
 *   node check-test-closure.mjs --root <project> (--base <gitRev> | --files <a,b,c>)
 *                               [--reporter <vitest|playwright JSON>] [--map <path>]
 *                               [--check-map] [--gen-map] [--out <path>] [--json]
 *
 *   --base       git diff --name-only <base>...HEAD 计算变更文件
 *   --files      显式变更文件清单（逗号分隔；历史 golden 测试用）
 *   --reporter   实际执行报告（vitest JSON: testResults[].name；Playwright JSON: suites[].specs[].file）
 *                可重复传或逗号分隔多个（L3 vitest + L5 Playwright 合并判定）
 *                给了 reporter → missing = required − executed，非空即 FAIL(exit 1)
 *                不给 reporter → 只输出 required 集合，exit 0，并明确标注“执行未验证”
 *   --map        映射 JSON（默认：脚本同目录 test-closure-map.json）
 *   --gen-map    由 markdown §3 重新生成映射 JSON 并写到脚本同目录（唯一写入点之一）
 *   --check-map  漂移检测：重解析 markdown 与 JSON 对比， drift = WARN（不阻断，exit 0）
 *   --out        输出文件（不得位于 --root 内）
 *
 * 语义保真：
 *   - markdown 仍是人写的事实源，本工具**不修改** testing-standards.md；
 *   - 表格 prose 通过显式规则解析为真实文件（e2e 文件名由扫描 apps/desktop/e2e/*.spec.ts 得到，不臆造）；
 *   - 无法机械解析的 prose 片段记入 unresolved / directives（非文件义务），不静默丢弃；
 *   - `renderer/theme/**` / `app-shell/**` 行的旧特性定向 spec（us1-shell-engine、us3-update-privacy、
 *     us4-permissions、us7、file-panel）按 L038 固定清单纳入必跑集合。
 *
 * 退出码：0 = PASS / 未验证执行 / drift 检查完成；1 = FAIL（missing 非空、缺变更输入）；
 *         2 = 无法检查（reporter 不可解析、markdown 缺失）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const TOOL = 'check-test-closure';
const VERSION = '1.0.0';
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------- args ----------
const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--json') args.json = true;
  else if (a === '--check-map') args.checkMap = true;
  else if (a === '--gen-map') args.genMap = true;
  else if (a === '--root') args.root = argv[++i];
  else if (a === '--base') args.base = argv[++i];
  else if (a === '--files') args.files = argv[++i];
  else if (a === '--reporter') args.reporter = [...(args.reporter || []), ...String(argv[++i]).split(',').map((s) => s.trim()).filter(Boolean)];
  else if (a === '--map') args.map = argv[++i];
  else if (a === '--out') args.out = argv[++i];
  else if (a === '--help' || a === '-h') {
    console.log('用法: node check-test-closure.mjs --root <project> (--base <gitRev> | --files <a,b,c>) [--reporter <json>] [--map <path>] [--check-map] [--gen-map] [--out <path>] [--json]');
    process.exit(0);
  }
}

const root = path.resolve(args.root || process.cwd());
const mapPath = path.resolve(args.map || path.join(HERE, 'test-closure-map.json'));
const standardsPath = path.join(root, '.sdd', 'testing-standards.md');
const results = [];
const add = (level, id, msg, evidence) => results.push({ level, id, msg, evidence: evidence || null });

const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const exists = (p) => fs.existsSync(p);
const toSlash = (p) => String(p).split(path.sep).join('/').replace(/\\/g, '/');
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

function git(gitArgs) {
  try {
    return execFileSync('git', gitArgs, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).toString();
  } catch { return null; }
}

function emit(text) {
  if (args.out) {
    const outPath = path.resolve(args.out);
    if (outPath === root || outPath.startsWith(root + path.sep)) {
      console.error(`TEST-CLOSURE FAIL — --out 不得位于项目内（项目只读）：${outPath}`);
      process.exit(1);
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, text, 'utf8');
    console.log(`TEST-CLOSURE 已写入 ${outPath}`);
  } else process.stdout.write(text);
}

// ---------- glob（自实现，支持 ** 与 *） ----------
function globToRegExp(glob) {
  const g = toSlash(glob);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        // '**/' → 任意层目录（含 0 层）；'**' → 任意字符
        if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2; }
        else { re += '.*'; i += 1; }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('\\^$.|+()[]{}'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}
const globCache = new Map();
function matchGlob(glob, file) {
  let re = globCache.get(glob);
  if (!re) { re = globToRegExp(glob); globCache.set(glob, re); }
  return re.test(toSlash(file));
}

// ---------- 测试文件全集（只读） ----------
function testUniverse() {
  let files = [];
  const ls = git(['ls-files', '*.test.ts', '*.test.tsx', '*.spec.ts']);
  if (ls !== null) files = ls.split(/\r?\n/).filter(Boolean);
  else {
    const walk = (dir, out = []) => {
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
      for (const e of ents) {
        if (e.name === 'node_modules' || e.name === '.git' || e.name === 'out' || e.name === 'dist') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, out);
        else if (/\.(test|spec)\.tsx?$/.test(e.name)) out.push(toSlash(path.relative(root, p)));
      }
      return out;
    };
    files = walk(root);
  }
  // .sdd/ 下是审计证据工装（probe spec），不属产品测试树
  return files.map(toSlash).filter((f) => !f.startsWith('.sdd/')).sort();
}

// ---------- shared 引用闭包（直接 + 传递） ----------
function sharedImporters(universe) {
  const sourceFiles = [];
  const walk = (dir, out = []) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const e of ents) {
      if (e.name === 'node_modules' || e.name === 'out' || e.name === 'dist') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (/\.tsx?$/.test(e.name)) out.push(toSlash(path.relative(root, p)));
    }
    return out;
  };
  for (const d of ['apps', 'packages']) {
    const abs = path.join(root, d);
    if (exists(abs)) walk(abs, sourceFiles);
  }
  const fileSet = new Set(sourceFiles);
  const importersOf = new Map(); // target → Set(source)
  const direct = new Set();
  const resolveRel = (spec, fromFile) => {
    const base = path.posix.dirname(fromFile);
    const p = path.posix.normalize(path.posix.join(base, spec));
    for (const cand of [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`]) {
      if (fileSet.has(cand)) return cand;
    }
    return null;
  };
  for (const f of sourceFiles) {
    const text = read(path.join(root, f));
    if (!text) continue;
    const specs = new Set();
    for (const re of [/(?:from|require)\s*\(?\s*['"]([^'"]+)['"]/g, /import\s*['"]([^'"]+)['"]/g]) {
      for (const m of text.matchAll(re)) specs.add(m[1]);
    }
    for (const s of specs) {
      if (s === '@riccon/shared' || s.startsWith('@riccon/shared/') || s.includes('packages/shared/src')) { direct.add(f); continue; }
      if (!s.startsWith('.')) continue;
      const target = resolveRel(s, f);
      if (!target) continue;
      if (target.startsWith('packages/shared/src')) direct.add(f);
      if (!importersOf.has(target)) importersOf.set(target, new Set());
      importersOf.get(target).add(f);
    }
  }
  // 反向传播：引用了 shared 依赖者的文件也算引用者
  const reach = new Set(direct);
  const queue = [...direct];
  while (queue.length) {
    const cur = queue.shift();
    for (const src of importersOf.get(cur) || []) {
      if (!reach.has(src)) { reach.add(src); queue.push(src); }
    }
  }
  const set = new Set(universe);
  return {
    importers: universe.filter((f) => reach.has(f)).sort(),
    direct_count: [...direct].filter((f) => set.has(f)).length,
    source_files_scanned: sourceFiles.length,
  };
}

// ---------- markdown §3 表格解析 ----------
function parseSection3(text) {
  if (!text) return null;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s*3[.、]/.test(lines[i]) && /闭包映射表/.test(lines[i])) { start = i; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) { end = i; break; }
  }
  const rows = [];
  let headerLine = null;
  for (let i = start; i < end; i++) {
    const line = lines[i];
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').map((s) => s.trim()).slice(1, -1);
    if (cells.length < 3) continue;
    if (headerLine === null) { headerLine = i + 1; continue; } // 表头
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;     // 分隔行
    rows.push({ line: i + 1, pattern_cell: cells[0], required_text: cells[1], closure_text: cells[2] });
  }
  const version = (text.match(/^#\s*[^\n]*?(v\d+\.\d+\.\d+)/m) || [])[1] || null;
  return { section_start_line: start + 1, table_header_line: headerLine, rows, standards_version: version };
}

// ---------- 模式提取（backtick + prose 提示） ----------
const PROSE_HINTS = [
  { re: /引擎管理/, patterns: ['apps/desktop/src/main/engine/**', 'apps/desktop/src/main/updater/**'], note: 'prose「engine/updater/service 探测」→ main/engine/** + main/updater/**（service 探测/locate/smoke 位于 engine 下）' },
  { re: /打包脚本|原生依赖|electron-builder/, patterns: ['scripts/**', 'package.json', 'package-lock.json', '**/package.json', '**/package-lock.json', '**/electron-builder.*'], note: 'prose「打包脚本/原生依赖」+ `electron-builder.*` → scripts/** + 依赖清单（含 workspace 级）+ 任意层 electron-builder 配置（实际位于 apps/desktop/electron-builder.yml）' },
  { re: /E2E 基座/, patterns: ['apps/desktop/e2e/fixtures/**', '**/global-setup.*', '**/global-teardown.*', '**/playwright*.config.ts', '**/vitest*.config.ts'], note: 'prose「fixtures/global-setup」→ e2e/fixtures/** + global-setup/teardown + 测试基座配置' },
];

function extractPatterns(cell) {
  const notes = [];
  const out = [];
  const ticks = [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
  let lastAbsBase = null;
  for (const t of ticks) {
    if (!/[*?]/.test(t) && !/\.[a-z*]+$/i.test(t)) continue;
    if (/^(apps|packages|scripts|specs|\.sdd)\//.test(t) || t.startsWith('**/') || /^[^/]+$/.test(t)) {
      out.push(t);
      if (t.includes('/')) lastAbsBase = t.endsWith('/**') ? t.slice(0, -3) : path.posix.dirname(t);
    } else if (lastAbsBase) {
      // 相对模式（如 `app-shell/**` 跟在 `renderer/theme/**` 之后）→ 用前一条的父目录补全
      const parent = path.posix.dirname(lastAbsBase);
      const resolved = `${parent}/${t}`;
      out.push(resolved);
      notes.push(`相对模式 \`${t}\` 按前一条模式父目录补全为 \`${resolved}\``);
    } else {
      out.push(t);
      notes.push(`相对模式 \`${t}\` 无上下文，按字面保留`);
    }
  }
  for (const hint of PROSE_HINTS) {
    if (hint.re.test(cell)) { out.push(...hint.patterns); notes.push(hint.note); }
  }
  const source = ticks.length ? (notes.some((n) => n.startsWith('prose')) ? 'backtick+prose-hint' : 'backtick') : 'prose-hint';
  return { patterns: [...new Set(out)], pattern_source: source, pattern_notes: notes };
}

// ---------- prose → 真实测试选择集（显式规则，全部可审计） ----------
const IPC_FULL = [
  'apps/desktop/tests/integration/ipc-contract.test.ts',
  'apps/desktop/src/main/ipc/__tests__/*.test.ts',
  'packages/shared/src/__tests__/ipc-contract.test.ts',
];
const RULES = [
  { id: 'ipc-full', re: /IPC 契约(测试)?全集/g, out: IPC_FULL },
  { id: 'ipc-workspaces', re: /IPC 契约（`workspaces:\*`）/g, out: ['apps/desktop/src/main/ipc/__tests__/workspace.test.ts', 'apps/desktop/tests/integration/ipc-contract.test.ts', 'apps/desktop/tests/integration/workspace-session.test.ts'] },
  { id: 'ipc-files', re: /IPC 契约全集（`files:\*`）/g, out: ['apps/desktop/src/main/ipc/__tests__/files.test.ts', 'apps/desktop/tests/integration/ipc-contract.test.ts'] },
  { id: 'ipc-settings', re: /设置 IPC 契约/g, out: ['apps/desktop/src/main/ipc/__tests__/contract.test.ts', 'apps/desktop/src/main/ipc/__tests__/registry.test.ts', 'apps/desktop/tests/integration/ipc-contract.test.ts'] },
  { id: 'ipc-events', re: /IPC 事件契约/g, out: ['apps/desktop/src/main/ipc/__tests__/contract.test.ts', 'apps/desktop/src/main/ipc/__tests__/registry.test.ts'] },
  { id: 'shared-unit', re: /shared 单测/g, out: ['packages/shared/src/__tests__/*.test.ts'] },
  { id: 'shared-importers', re: /全部引用该包的测试/g, out: ['@shared-importers'] },
  { id: 'renderer-events', re: /renderer\/events/g, out: ['apps/desktop/src/renderer/events/__tests__/*.test.ts'] },
  { id: 'renderer-models', re: /renderer\/models/g, out: ['apps/desktop/src/renderer/models/__tests__/*.test.ts*'] },
  { id: 'renderer-files', re: /renderer\/files/g, out: ['apps/desktop/src/renderer/files/__tests__/*.test.ts*'] },
  { id: 'app-shell-tests', re: /app-shell/g, out: ['apps/desktop/src/renderer/app-shell/__tests__/*.test.ts*'] },
  { id: 'sessions-tests', re: /sessions 测试/g, out: ['apps/desktop/src/renderer/sessions/__tests__/*.test.ts*'] },
  { id: 'settings-store', re: /settings store 测试/g, out: ['apps/desktop/src/main/settings/__tests__/store.test.ts'] },
  { id: 'settings-ui', re: /002 设置抽屉组件测试|settings 视觉测试|设置模态\/导航\/Provider 行组件测试/g, out: ['apps/desktop/src/renderer/settings/__tests__/*.test.tsx'] },
  { id: 'e2e-file-panel', re: /file-panel/g, out: ['apps/desktop/e2e/file-panel.spec.ts'] },
  { id: 'e2e-neutral-ui', re: /neutral-ui/g, out: ['apps/desktop/e2e/neutral-ui.spec.ts'] },
  { id: 'e2e-us8', re: /us8/g, out: ['apps/desktop/e2e/us8-models-usage.spec.ts'] },
  { id: 'e2e-us7', re: /us7/g, out: ['apps/desktop/e2e/us7-ui-ux.spec.ts'] },
  { id: 'e2e-us1-shell-engine', re: /us1-shell-engine/g, out: ['apps/desktop/e2e/us1-shell-engine.spec.ts'] },
  { id: 'e2e-us3-update-privacy', re: /us3-update-privacy/g, out: ['apps/desktop/e2e/us3-update-privacy.spec.ts'] },
  { id: 'e2e-us4-permissions', re: /us4-permissions/g, out: ['apps/desktop/e2e/us4-permissions.spec.ts'] },
  { id: 'e2e-permissions', re: /权限 E2E/g, out: ['apps/desktop/e2e/us4-permissions.spec.ts'] },
  { id: 'e2e-chat', re: /chat E2E/g, out: ['apps/desktop/e2e/us2-chat-streaming.spec.ts', 'apps/desktop/e2e/us3-composer.spec.ts'] },
  { id: 'e2e-model-switch', re: /切换\/默认模型/g, out: ['apps/desktop/e2e/us8-models-usage.spec.ts'] },
  { id: 'event-store', re: /事件 store 测试|事件流全局 store/g, out: ['apps/desktop/src/renderer/events/__tests__/*.test.ts'] },
  { id: 'event-consumers', re: /所有消费该事件族的组件\/store 测试/g, out: ['apps/desktop/src/renderer/**/__tests__/*.test.ts*'] },
  { id: 'chat-integration', re: /chat-gateway\/event-bridge 集成测试/g, out: ['apps/desktop/src/main/chat/__tests__/*.test.ts', 'apps/desktop/tests/integration/messages-prompt.test.ts'] },
  { id: 'models-integration', re: /models-gateway\/oauth 集成测试/g, out: ['apps/desktop/src/main/models/__tests__/*.test.ts'] },
  { id: 'workspace-unit', re: /workspace service 单测/g, out: ['apps/desktop/src/main/workspace/__tests__/*.test.ts'] },
  { id: 'files-unit', re: /file-service\/path-guard\/mime\/local-backend\/engine-backend 单测/g, out: ['apps/desktop/src/main/files/__tests__/*.test.ts'] },
  { id: 'menu-unit', re: /菜单模板单测/g, out: ['apps/desktop/src/main/menu/__tests__/*.test.ts'] },
  { id: 'preload-unit', re: /preload 契约测试/g, out: ['apps/desktop/src/preload/__tests__/*.test.ts'] },
  { id: 'theme-layout', re: /theme\/布局组件测试/g, out: ['apps/desktop/src/renderer/theme/__tests__/*.test.ts', 'apps/desktop/src/renderer/app-shell/__tests__/*.test.ts*'] },
  { id: 'breakpoint-pure', re: /005 断点纯函数六档边界/g, out: ['apps/desktop/src/renderer/app-shell/__tests__/layout.test.ts', 'apps/desktop/src/renderer/app-shell/__tests__/responsive.test.tsx'] },
  { id: 'home-topbar-overlay', re: /主页\/顶栏\/覆盖树/g, out: ['apps/desktop/src/renderer/home/__tests__/*.test.ts*', 'apps/desktop/src/renderer/app-shell/__tests__/*.test.ts*'] },
  { id: 'home-unit', re: /主页\/建议卡\/Composer 状态单测/g, out: ['apps/desktop/src/renderer/home/__tests__/*.test.ts*', 'apps/desktop/src/renderer/sessions/__tests__/composer*.test.ts*'] },
  { id: 'files-renderer-unit', re: /树\/预览\/搜索\/错误态组件与 store 单测/g, out: ['apps/desktop/src/renderer/files/__tests__/*.test.ts*'] },
  { id: 'permissions-unit', re: /权限卡片\/角标组件测试/g, out: ['apps/desktop/src/renderer/permissions/__tests__/*.test.ts*'] },
  { id: 'events-reducer', re: /事件映射\/归并 reducer 单测全部/g, out: ['apps/desktop/src/renderer/events/__tests__/*.test.ts'] },
  { id: 'models-renderer-unit', re: /组件\/store 单测/g, out: ['apps/desktop/src/renderer/models/__tests__/*.test.ts*'] },
  { id: 'main-sibling', re: /对应 `\*\.test\.ts`（main）/g, out: ['@dynamic:sibling-tests'] },
  { id: 'settings-store-unit', re: /settings store 单测/g, out: ['apps/desktop/src/main/settings/__tests__/*.test.ts'] },
  { id: 'files-statusbar-guard', re: /005 状态栏\/预览守门/g, out: ['apps/desktop/src/renderer/files/__tests__/*.test.ts*'] },
  { id: 'renderer-store-affected', re: /受该通道影响的 renderer store 测试/g, out: ['apps/desktop/src/renderer/events/__tests__/*.test.ts'] },
  { id: 'engine-integration', re: /引擎集成测试/g, out: ['apps/desktop/tests/integration/engine-lifecycle.test.ts', 'apps/desktop/tests/integration/engine-update.test.ts', 'apps/desktop/tests/integration/external-server.test.ts', 'apps/desktop/tests/integration/update-restart.test.ts'] },
  { id: 'spawn-integration', re: /含 spawn\/探活的全部集成测试/g, out: ['apps/desktop/tests/integration/*.test.ts'] },
  { id: 'pack-smoke', re: /打包 smoke/g, out: ['scripts/pack-smoke.mjs'] },
  { id: 'fixture-selfcheck', re: /基座自检/g, out: ['apps/desktop/e2e/fixtures/__tests__/*.test.ts'] },
  { id: 'all-e2e', re: /全部使用该基座的 E2E 套件/g, out: ['@all-e2e'] },
  { id: 'visual-3tier', re: /1280\/1024\/960 三档视觉 E2E/g, out: ['apps/desktop/e2e/neutral-ui.spec.ts'] },
  // 非文件义务（命令/证据/条件触发）→ directives，不计入 missing 文件集
  { id: 'd-vitest-related', re: /`vitest related <files>`/g, out: ['@directive:vitest related <变更文件>（L1 相关集）'] },
  { id: 'd-typecheck', re: /typecheck/g, out: ['@directive:npm run typecheck'] },
  { id: 'd-l4-probe', re: /L4 启动探针/g, out: ['@directive:L4 build + Electron 启动探针'] },
  { id: 'd-screenshots', re: /截图/g, out: ['@directive:截图证据（宽度/预算按 testing-standards §0）'] },
  { id: 'd-1920', re: /1920 四栏/g, out: ['@directive:1920 四栏证据需用户书面批准并记录例外'] },
  { id: 'd-platform-matrix', re: /目标平台矩阵 smoke/g, out: ['@directive:目标平台矩阵 smoke'] },
  { id: 'd-conditional-smoke', re: /冒烟 E2E/g, out: ['@directive:事件流全局 store/Provider 变更时 → 冒烟 E2E（条件触发）'] },
  { id: 'd-p2-module', re: /模块内 `\*Test`\/`\*IT`/g, out: ['@directive:P2 模块内 *Test/*IT（apps/server 尚未建立）'] },
  { id: 'd-archunit', re: /ArchUnit 全部/g, out: ['@directive:P2 ArchUnit 全部'] },
  { id: 'd-migration', re: /迁移测试/g, out: ['@directive:P2 迁移测试'] },
  { id: 'd-db-it', re: /全部依赖 DB 基座的 IT/g, out: ['@directive:P2 全部依赖 DB 基座的 IT'] },
  { id: 'd-module-it', re: /依赖模块 IT/g, out: ['@directive:P2 依赖模块 IT'] },
];

function resolveCell(cell) {
  const selectors = new Set();
  const directives = new Set();
  const matched = [];
  let residual = cell;
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    const ms = [...cell.matchAll(rule.re)];
    if (!ms.length) continue;
    matched.push(rule.id);
    for (const o of rule.out) {
      if (o.startsWith('@directive:')) directives.add(o.slice('@directive:'.length));
      else selectors.add(o);
    }
    residual = residual.replace(rule.re, ' ');
  }
  // 残留 prose：去掉标点/括注噪声后仍有实词 → 记为 unresolved（不静默丢弃、不臆造映射）
  const unresolved = residual
    .split(/[+＋；;、，,]|→/)
    .map((s) => s.replace(/[（(][^）)]*[）)]/g, ' ').replace(/[*`*\s]/g, ' ').trim())
    .filter((s) => s.length > 1 && /[\u4e00-\u9fa5A-Za-z]{2,}/.test(s));
  return { selectors: [...selectors].sort(), directives: [...directives].sort(), matched_rules: matched, unresolved: [...new Set(unresolved)] };
}

// ---------- 生成映射 ----------
function buildMap() {
  const text = read(standardsPath);
  const parsed = parseSection3(text);
  if (!parsed) return null;
  const universe = testUniverse();
  const shared = sharedImporters(universe);
  const e2e = universe.filter((f) => /^apps\/desktop\/e2e\/[^/]+\.spec\.ts$/.test(f));
  const rows = parsed.rows.map((r) => {
    const pat = extractPatterns(r.pattern_cell);
    const req = resolveCell(r.required_text);
    const clo = resolveCell(r.closure_text);
    return {
      line: r.line,
      pattern_cell: r.pattern_cell,
      patterns: pat.patterns,
      pattern_source: pat.pattern_source,
      pattern_notes: pat.pattern_notes,
      required_text: r.required_text,
      closure_text: r.closure_text,
      required: req.selectors,
      closure: clo.selectors,
      directives: [...new Set([...req.directives, ...clo.directives])].sort(),
      matched_rules: { required: req.matched_rules, closure: clo.matched_rules },
      unresolved: { required: req.unresolved, closure: clo.unresolved },
    };
  });
  return {
    tool: TOOL,
    version: VERSION,
    source: {
      file: '.sdd/testing-standards.md',
      section: 3,
      section_start_line: parsed.section_start_line,
      table_header_line: parsed.table_header_line,
      row_count: rows.length,
      standards_version: parsed.standards_version,
      source_md5: md5(text.replace(/\r\n/g, '\n')),
    },
    repo: {
      test_universe_count: universe.length,
      e2e_specs: e2e,
      shared_importers: shared.importers,
      shared_importers_direct: shared.direct_count,
      source_files_scanned: shared.source_files_scanned,
    },
    special_sets: {
      '@all-e2e': e2e,
      '@shared-importers': shared.importers,
      ipc_full: IPC_FULL,
    },
    rows,
  };
}

// ---------- 运行时选择集展开 ----------
function siblingTests(changedFile, universe) {
  const out = new Set();
  const f = toSlash(changedFile);
  if (/\.(test|spec)\.tsx?$/.test(f) && universe.includes(f)) out.add(f);
  let dir = path.posix.dirname(f);
  for (let i = 0; i < 6 && dir && dir !== '.'; i++) {
    const prefix = `${dir}/__tests__/`;
    for (const t of universe) if (t.startsWith(prefix)) out.add(t);
    if (out.size) break;
    dir = path.posix.dirname(dir);
  }
  return [...out];
}

function expandEntry(entry, ctx) {
  const { universe, universeSet, changedFiles, row, shared, e2e } = ctx;
  if (entry === '@dynamic:sibling-tests') {
    const out = new Set();
    for (const f of changedFiles) {
      if (row.patterns.some((p) => matchGlob(p, f))) siblingTests(f, universe).forEach((t) => out.add(t));
    }
    return { files: [...out], directives: [] };
  }
  if (entry === '@shared-importers') return { files: shared.importers, directives: [] };
  if (entry === '@all-e2e') return { files: e2e, directives: [] };
  if (entry.startsWith('@directive:')) return { files: [], directives: [entry.slice('@directive:'.length)] };
  if (entry.includes('*') || entry.includes('?')) {
    return { files: universe.filter((t) => matchGlob(entry, t)), directives: [] };
  }
  if (universeSet.has(entry)) return { files: [entry], directives: [] };
  // 非测试文件义务（如 scripts/pack-smoke.mjs）：存在则保留为文件义务
  if (exists(path.join(root, entry))) return { files: [entry], directives: [] };
  return { files: [], directives: [], stale: entry };
}

// ---------- reporter 解析 ----------
function normalizeReported(raw, universe, universeSet) {
  if (!raw) return null;
  let p = toSlash(String(raw).trim());
  if (!p) return null;
  if (path.isAbsolute(p)) {
    const r = toSlash(path.relative(root, p));
    if (!r.startsWith('..') && universeSet.has(r)) return r;
  }
  p = p.replace(/^\.\//, '');
  if (universeSet.has(p)) return p;
  // 相对 rootDir 的文件名（Playwright suite.file）：只在**唯一**命中时归一化，多义不猜
  const dirs = [...new Set(universe.map((f) => path.posix.dirname(f)))];
  const dirHits = dirs.map((d) => `${d}/${p}`).filter((c) => universeSet.has(c));
  if (dirHits.length === 1) return dirHits[0];
  if (dirHits.length > 1) return { ambiguous: p, candidates: dirHits };
  const base = path.posix.basename(p);
  const byBase = universe.filter((f) => path.posix.basename(f) === base);
  if (byBase.length === 1) return byBase[0];
  const suffix = universe.filter((f) => f.endsWith('/' + p));
  if (suffix.length === 1) return suffix[0];
  return null;
}

function parseReporter(json, universe, universeSet) {
  const executed = new Set();
  const unrecognized = [];
  const ambiguous = [];
  let shape = null;
  const push = (raw) => {
    const n = normalizeReported(raw, universe, universeSet);
    if (typeof n === 'string') executed.add(n);
    else if (n && n.ambiguous) ambiguous.push(n);
    else if (raw) unrecognized.push(String(raw));
  };
  if (Array.isArray(json.testResults)) {
    shape = 'vitest';
    for (const tr of json.testResults) {
      push(tr && (tr.name || tr.filepath || tr.file));
    }
  } else if (Array.isArray(json.suites)) {
    shape = 'playwright';
    const walkSuite = (s) => {
      if (!s || typeof s !== 'object') return;
      if (s.file) push(s.file);
      for (const sp of s.specs || []) {
        if (sp && sp.file) push(sp.file);
        if (sp && sp.tests) for (const t of sp.tests) if (t && t.file) push(t.file);
      }
      for (const child of s.suites || []) walkSuite(child);
    };
    for (const s of json.suites) walkSuite(s);
    // 兜底：某些 reporter 顶层直接给 tests/results 数组
    if (!executed.size && Array.isArray(json.tests)) for (const t of json.tests) push(t && (t.file || t.name));
  } else if (Array.isArray(json.numTotalTests) || typeof json.numTotalTests === 'number') {
    shape = 'vitest-empty';
  }
  return { shape, executed: [...executed].sort(), unrecognized, ambiguous };
}

// ---------- 主流程 ----------
const standardsText = read(standardsPath);
if (!standardsText) {
  add('FAIL', 'standards.missing', `.sdd/testing-standards.md 缺失（闭包映射事实源）`, standardsPath);
  finish(2);
}

let map = null;
const mapText = read(mapPath);
if (mapText) {
  try { map = JSON.parse(mapText); } catch (e) { add('FAIL', 'map.parse', `映射 JSON 解析失败：${e.message}`, mapPath); }
}

// --gen-map：重新生成并写到脚本同目录（不写项目）
if (args.genMap) {
  const fresh = buildMap();
  if (!fresh) {
    add('FAIL', 'map.section', 'testing-standards.md 中找不到 §3 闭包映射表', standardsPath);
    finish(2);
  }
  const target = args.map ? path.resolve(args.map) : path.join(HERE, 'test-closure-map.json');
  if (target === root || target.startsWith(root + path.sep)) {
    add('FAIL', 'map.inside_repo', `--map 目标不得位于项目内（项目只读）：${target}`, target);
    finish(1);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(fresh, null, 2) + '\n', 'utf8');
  console.log(`TEST-CLOSURE map 已生成 ${target}（${fresh.source.row_count} 行 / e2e ${fresh.repo.e2e_specs.length} / shared 引用 ${fresh.repo.shared_importers.length}）`);
  if (!args.checkMap && !args.base && !args.files) process.exit(0);
  map = fresh;
}

if (!map) {
  map = buildMap();
  if (!map) {
    add('FAIL', 'map.section', 'testing-standards.md 中找不到 §3 闭包映射表', standardsPath);
    finish(2);
  }
  add('WARN', 'map.missing', `映射 JSON 不存在（${mapPath}）：本次由 markdown 即时解析；建议运行 --gen-map 固化`, mapPath);
}

const universe = testUniverse();
const universeSet = new Set(universe);
const shared = sharedImporters(universe);
const e2e = universe.filter((f) => /^apps\/desktop\/e2e\/[^/]+\.spec\.ts$/.test(f));

// ---------- --check-map：漂移检测（WARN，不阻断） ----------
if (args.checkMap) {
  const fresh = buildMap();
  const drift = [];
  if (!fresh) drift.push({ kind: 'source', msg: 'markdown §3 不可解析' });
  else {
    if (!mapText) drift.push({ kind: 'map-missing', msg: `映射 JSON 不存在：${mapPath}` });
    else {
      if (fresh.source.source_md5 !== map.source?.source_md5) drift.push({ kind: 'source-changed', msg: `testing-standards.md 内容变化（md5 ${map.source?.source_md5} → ${fresh.source.source_md5}）` });
      if (fresh.source.row_count !== map.source?.row_count) drift.push({ kind: 'row-count', msg: `行数 ${map.source?.row_count} → ${fresh.source.row_count}` });
      const oldRows = map.rows || [];
      const newRows = fresh.rows;
      for (const nr of newRows) {
        const or = oldRows.find((x) => x.line === nr.line);
        if (!or) { drift.push({ kind: 'row-added', msg: `新增行 ${nr.line}: ${nr.pattern_cell}` }); continue; }
        for (const k of ['pattern_cell', 'required_text', 'closure_text']) {
          if (or[k] !== nr[k]) drift.push({ kind: 'row-text', msg: `行 ${nr.line} ${k} 变化` });
        }
        for (const k of ['patterns', 'required', 'closure', 'directives']) {
          const a = JSON.stringify(or[k] || []); const b = JSON.stringify(nr[k] || []);
          if (a !== b) drift.push({ kind: 'resolution', msg: `行 ${nr.line} ${k} 解析结果变化（markdown 或测试树漂移）` });
        }
      }
      for (const or of oldRows) if (!newRows.find((x) => x.line === or.line)) drift.push({ kind: 'row-removed', msg: `删除行 ${or.line}: ${or.pattern_cell}` });
      const oldShared = JSON.stringify(map.repo?.shared_importers || []);
      const newShared = JSON.stringify(fresh.repo.shared_importers);
      if (oldShared !== newShared) drift.push({ kind: 'shared-closure', msg: `shared 引用闭包变化（${(map.repo?.shared_importers || []).length} → ${fresh.repo.shared_importers.length} 文件）` });
      const oldE2e = JSON.stringify(map.repo?.e2e_specs || []);
      if (oldE2e !== JSON.stringify(fresh.repo.e2e_specs)) drift.push({ kind: 'e2e-set', msg: 'e2e spec 文件集合变化' });
    }
  }
  for (const d of drift) add('WARN', `map.drift.${d.kind}`, d.msg, standardsPath);
  if (!drift.length) add('INFO', 'map.drift', '映射与 markdown §3 一致：0 drift', mapPath);
  const payload = {
    tool: TOOL, version: VERSION, root: toSlash(root), mode: 'check-map',
    map_path: toSlash(mapPath), standards: toSlash(standardsPath),
    drift_count: drift.length, drift, status: drift.length ? 'DRIFT' : 'IN-SYNC', results,
  };
  if (args.json) emit(JSON.stringify(payload, null, 2) + '\n');
  else {
    const L = [`TEST-CLOSURE ${drift.length ? 'DRIFT' : 'IN-SYNC'} — ${drift.length} drift  (@${toSlash(root)})`];
    for (const r of results) L.push(`- [${r.level}] ${r.id}: ${r.msg}`);
    L.push('');
    L.push('说明：markdown 是人写事实源，本工具不修改它；drift 为 WARN（不阻断），请由 spec-lead 决定重生成映射或更正表格。');
    emit(L.join('\n') + '\n');
  }
  process.exit(0);
}

// ---------- 变更文件 ----------
let changedFiles = [];
let changeSource = null;
if (args.files) {
  changedFiles = args.files.split(',').map((s) => toSlash(s.trim().replace(/^\.\//, ''))).filter(Boolean);
  changeSource = 'explicit-files';
} else if (args.base) {
  const out = git(['diff', '--name-only', `${args.base}...HEAD`]);
  if (out === null) {
    add('FAIL', 'base.invalid', `git diff --name-only ${args.base}...HEAD 失败（rev 不存在？）`, null);
    finish(1);
  }
  changedFiles = out.split(/\r?\n/).map((s) => toSlash(s.trim())).filter(Boolean);
  changeSource = `git diff --name-only ${args.base}...HEAD`;
} else {
  add('FAIL', 'changes.required', '需要 --base <gitRev> 或 --files <a,b,c> 之一（不猜测变更面）', null);
  finish(1);
}
if (!changedFiles.length) add('WARN', 'changes.empty', '变更文件清单为空（无命中 → required 为空）', null);

// ---------- 匹配 + 展开 ----------
const ctx = { universe, universeSet, changedFiles, shared, e2e };
const matchedRows = [];
const requiredSet = new Set();
const directives = new Set();
const stale = [];
const perFile = {};
for (const row of map.rows || []) {
  const hits = changedFiles.filter((f) => (row.patterns || []).some((p) => matchGlob(p, f)));
  if (!hits.length) continue;
  const entries = [...(row.required || []), ...(row.closure || [])];
  const rowFiles = new Set();
  for (const entry of entries) {
    const r = expandEntry(entry, { ...ctx, row });
    r.files.forEach((f) => { requiredSet.add(f); rowFiles.add(f); });
    (r.directives || []).forEach((d) => directives.add(d));
    if (r.stale) stale.push({ line: row.line, entry: r.stale });
  }
  for (const d of row.directives || []) directives.add(d);
  matchedRows.push({ line: row.line, pattern_cell: row.pattern_cell, patterns: row.patterns, matched_files: hits, required_union: [...rowFiles].sort() });
  for (const f of hits) {
    if (!perFile[f]) perFile[f] = [];
    perFile[f].push({ line: row.line, pattern_cell: row.pattern_cell });
  }
}
for (const s of stale) add('WARN', 'map.stale', `映射条目在测试树中不存在：${s.entry}（行 ${s.line}）`, mapPath);

// 兜底（testing-standards §3 末句“映射缺失时按模块级保守选择”）：
// 变更文件本身就是测试文件 → 它必须跑。表格无 `apps/desktop/e2e/**` 行，此为显式兜底而非新增表行。
const selfTests = changedFiles.filter((f) => universeSet.has(f));
for (const t of selfTests) requiredSet.add(t);
if (selfTests.length) add('INFO', 'closure.self-tests', `兜底：${selfTests.length} 个变更文件本身是测试 → 纳入必跑（${selfTests.join(', ')}）`, standardsPath);

const required = [...requiredSet].sort();
const NON_PRODUCT_RE = /^(\.sdd\/|specs\/|\.github\/|\.specify\/|\.qoder\/|\.codegraph\/)/;
const unmatchedAll = changedFiles.filter((f) => !perFile[f] && !universeSet.has(f));
const unmatched = unmatchedAll.filter((f) => !NON_PRODUCT_RE.test(f) && !/\.(md|txt|png|json|ya?ml)$/i.test(f));
const unmatchedDocs = unmatchedAll.filter((f) => !unmatched.includes(f));
if (unmatchedDocs.length) add('INFO', 'closure.docs-only', `${unmatchedDocs.length} 个变更文件为文档/状态/证据类（.sdd/specs/.github/*.md 等），映射表无对应行 → 不产生测试义务`, standardsPath);
if (unmatched.length) add('WARN', 'closure.unmatched', `${unmatched.length} 个产品变更文件未命中任何映射行 → 按 §3 兜底“模块级保守选择”人工补全：${unmatched.slice(0, 12).join(', ')}`, standardsPath);

// ---------- reporter ----------
let execution = { verified: false };
if (args.reporter && args.reporter.length) {
  // 支持多个 reporter（可重复 --reporter 或逗号分隔）：L3 vitest + L5 Playwright 合并判定
  const executedSet = new Set();
  const shapes = [];
  const reporters = [];
  const unrecognized = [];
  const ambiguous = [];
  for (const raw of args.reporter) {
    const rp = path.resolve(raw);
    const text = read(rp);
    if (text === null) {
      add('FAIL', 'reporter.missing', `--reporter 文件不可读：${rp}`, rp);
      finish(2);
    }
    let json;
    try { json = JSON.parse(text); } catch (e) {
      add('FAIL', 'reporter.parse', `--reporter JSON 解析失败：${e.message}`, rp);
      finish(2);
    }
    const parsed = parseReporter(json, universe, universeSet);
    if (!parsed.shape) {
      add('FAIL', 'reporter.shape', 'reporter 既非 vitest（testResults[]）也非 Playwright（suites[]）形状；无法验证执行', rp);
      finish(2);
    }
    parsed.executed.forEach((f) => executedSet.add(f));
    shapes.push(parsed.shape);
    reporters.push({ path: toSlash(rp), shape: parsed.shape, executed: parsed.executed.length });
    for (const u of parsed.unrecognized) { unrecognized.push(u); add('WARN', 'reporter.unrecognized', `reporter 中的文件无法归一化到仓库测试树：${u}`, rp); }
    for (const a of parsed.ambiguous) { ambiguous.push(a); add('WARN', 'reporter.ambiguous', `reporter 文件名多义（不猜归属）：${a.ambiguous} → ${a.candidates.join(' | ')}`, rp); }
  }
  const executed = [...executedSet].sort();
  const missing = required.filter((f) => !executedSet.has(f));
  const extra = executed.filter((f) => !requiredSet.has(f));
  execution = {
    verified: true,
    reporter: reporters.map((r) => r.path).join(', '),
    reporters,
    shape: shapes.join('+'),
    executed_count: executed.length,
    executed,
    missing,
    missing_count: missing.length,
    executed_not_required: extra,
    unrecognized,
    ambiguous,
  };
  if (missing.length) add('FAIL', 'closure.missing', `${missing.length} 个必跑测试未在 reporter 中出现（required − executed）：${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ' …' : ''}`, execution.reporter);
  else add('INFO', 'closure.executed', `required ${required.length} 全部在 reporter 中命中（executed ${executed.length}）`, execution.reporter);
} else {
  add('INFO', 'closure.unverified', '未提供 --reporter：仅输出 required 集合，**执行未验证**（不构成“已跑”证据）', null);
}

// ---------- 输出 ----------
const missingCount = execution.verified ? execution.missing_count : 0;
const fails = results.filter((r) => r.level === 'FAIL').length;
const warns = results.filter((r) => r.level === 'WARN').length;
const status = fails ? 'FAIL' : (execution.verified ? 'PASS' : 'UNVERIFIED');
const payload = {
  tool: TOOL, version: VERSION, root: toSlash(root), status,
  change_source: changeSource, changed_files: changedFiles,
  map_path: toSlash(mapPath),
  map_source: map.source,
  matched_rows: matchedRows,
  per_file: perFile,
  required, required_count: required.length,
  self_test_fallback: selfTests,
  directives: [...directives].sort(),
  unmatched_files: unmatched,
  unmatched_doc_files: unmatchedDocs,
  execution,
  fails, warns, results,
};

function markdown(p) {
  const L = [];
  L.push(`TEST-CLOSURE ${p.status} — required ${p.required_count}, ${p.execution.verified ? `executed ${p.execution.executed_count}, missing ${p.execution.missing_count}` : '执行未验证'}  (@${p.root})`);
  L.push('');
  L.push(`- 变更来源：${p.change_source}`);
  L.push(`- 变更文件（${p.changed_files.length}）：${p.changed_files.join(', ') || '（空）'}`);
  L.push(`- 映射：${p.map_path}（源 ${p.map_source.file} §${p.map_source.section}，${p.map_source.row_count} 行，${p.map_source.standards_version || '?'}）`);
  L.push(`- 命中映射行：${p.matched_rows.map((r) => r.line).join(', ') || '无'}`);
  L.push('');
  L.push('## 命中行');
  L.push('');
  for (const r of p.matched_rows) {
    L.push(`- L${r.line} \`${r.pattern_cell}\` ← ${r.matched_files.join(', ')}`);
    L.push(`  - 选择集 ${r.required_union.length}：${r.required_union.slice(0, 8).join(', ')}${r.required_union.length > 8 ? ' …' : ''}`);
  }
  if (!p.matched_rows.length) L.push('- 无');
  L.push('');
  L.push(`## 必跑集合（required ∪ closure，${p.required_count}）`);
  L.push('');
  for (const f of p.required) L.push(`- ${f}`);
  if (!p.required.length) L.push('- （空）');
  L.push('');
  if (p.directives.length) {
    L.push('## 非文件义务（directives，需人工/命令证据）');
    L.push('');
    for (const d of p.directives) L.push(`- ${d}`);
    L.push('');
  }
  if (p.execution.verified) {
    L.push(`## 执行核验（${p.execution.shape} reporter）`);
    L.push('');
    L.push(`- reporter：${p.execution.reporter}`);
    L.push(`- 实际执行文件：${p.execution.executed_count}`);
    L.push(`- **missing（required − executed）：${p.execution.missing_count}**`);
    for (const f of p.execution.missing) L.push(`  - MISSING ${f}`);
    if (p.execution.executed_not_required.length) L.push(`- 额外执行（不在 required 内， informational）：${p.execution.executed_not_required.length}`);
    L.push('');
  } else {
    L.push('## 执行核验');
    L.push('');
    L.push('- **未提供 --reporter：执行未验证。** 本输出只是“应跑清单”，不是“已跑证据”。');
    L.push('');
  }
  L.push('## 说明 / 告警');
  L.push('');
  for (const r of p.results) L.push(`- [${r.level}] ${r.id}: ${r.msg}`);
  if (!p.results.length) L.push('- 无');
  L.push('');
  return L.join('\n');
}

function finish(code) {
  const f = results.filter((x) => x.level === 'FAIL').length;
  const w = results.filter((x) => x.level === 'WARN').length;
  if (code === 2 || code === 1) {
    if (args.json) emit(JSON.stringify({ tool: TOOL, version: VERSION, root: toSlash(root), status: code === 2 ? 'UNABLE' : 'FAIL', fails: f, warns: w, results }, null, 2) + '\n');
    else {
      const L = [`TEST-CLOSURE ${code === 2 ? 'UNABLE' : 'FAIL'} — ${f} fail, ${w} warn  (@${toSlash(root)})`];
      for (const r of results) L.push(`- [${r.level}] ${r.id}: ${r.msg}${r.evidence ? ` — ${r.evidence}` : ''}`);
      emit(L.join('\n') + '\n');
    }
    process.exit(code);
  }
  if (args.json) emit(JSON.stringify(payload, null, 2) + '\n');
  else emit(markdown(payload));
  process.exit(fails ? 1 : 0);
}

finish(0);