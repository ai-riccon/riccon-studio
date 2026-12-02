## 1. 构建系统总览

项目以 **npm workspaces**（根 `package.json` 中声明 `"apps/*"`、`"packages/*"`）组织单体工程，统一编排 Electron 桌面端与应用内共享契约包。顶层脚本通过 `--workspaces --if-present` 转发到各子包，形成「单仓库 → 多产物」的统一入口。

| 层次 | 工具 | 职责 |
| --- | --- | --- |
| 依赖安装 | npm（Node >=22.12.0，见根 `engines`） | `npm ci` / `npm install`，缓存按 workspace 传播 |
| 类型检查 | TypeScript (`tsc`) | 每个包独立 `tsconfig.*`，根脚本聚合执行 |
| 代码质量 | ESLint v9 + typescript-eslint | 单文件 `eslint.config.mjs` |
| 构建 | electron-vite + Vite (`apps/desktop/electron.vite.config.ts`) | 三进程（main/preload/renderer）分别产出 |
| 测试 | Vitest（unit/integration）、Playwright（e2e） | 每包自建配置文件 |
| 打包分发 | electron-builder + electron-updater | 生成 Windows NSIS、macOS dmg/zip、Linux AppImage/deb |
| CI | GitHub Actions (`.github/workflows/build.yml`) | 三平台矩阵：windows-latest / macos-latest / ubuntu-latest |
| 二进制注入 | `scripts/fetch-engine.mjs` | 从 npm/GitHub Releases 拉取 opencode 引擎二进制并校验 SHA256 |

## 2. 关键文件与职责边界

- `package.json`（根）：workspace 注册、根级 `typecheck/lint/test:*:build/fetch:engine` 脚本分发。
- `apps/desktop/package.json`：Electron 应用包，暴露 `dev`/`build`/`start`/`test:*` 等命令，声明 `electron`、`electron-vite`、`electron-builder`、`@riccon/shared` 等依赖。
- `packages/shared/package.json`：纯类型契约包，`type: "module"`，`main`/`types`/`exports` 全部指向 `.ts` 源文件（编译期消费）。无运行时依赖。
- `apps/desktop/electron.vite.config.ts`：electron-vite 三进程装配。
- `apps/desktop/electron-builder.yml`：打包目标矩阵（NSIS/dmg/zip/AppImage/deb）、asar 解包（`@opencode/client` 因 ESM-only 必须解包）、`extraResources.engine` 注入引擎目录、签名/公证提示注释。
- `.github/workflows/build.yml`：workflow_dispatch 触发的三平台矩阵，顺序为 checkout → setup-node@4 (cache: npm) → `npm ci` → `npm run typecheck` → `lint` → `test:unit` → `build` → `npx electron-builder --publish never`。
- `scripts/fetch-engine.mjs`：引擎二进制获取与校验工具，导出 `PLATFORM_TARGETS`、`resolveDefaultPlatform`、`buildDownloadPlan`、`assertSafeRemoteUrl`、`verifySha256` 等能力；默认来源 GitHub Releases，可选 `--source npm`。

## 3. 架构与约定

### 3.1 工作区与版本策略
- 根 `package.json` 的 `version` 与 `apps/desktop/package.json`、`packages/shared/package.json` 各自维护版本号（当前均为 `0.1.0`），未做 workspace 引用统一版本；electron-builder 显式通过 `electronVersion: 45.5.0` 固定构建时 Electron 二进制版本。
- 跨包引用通过 `"@riccon/shared": "*"` 在工作区内解析，`packages/shared` 通过 `exports` 字段直接导出 `.ts` 源供 IDE/tsc 使用。

### 3.2 构建链路
- 开发：`npm run dev`（→ `electron-vite dev`）热重载主/预加载/渲染三进程。
- 构建：`npm run build`（→ `electron-vite build`）先编译出 `apps/desktop/out/`，再由 `electron-builder` 在 `dist/` 产出安装包。
- 测试分层：
  - unit: `vitest run --config vitest.config.ts`
  - integration: `vitest run --config vitest.integration.config.ts`
  - e2e: `playwright test --config e2e/playwright.config.ts`

### 3.3 引擎二进制注入流程
`fetch-engine.mjs` 是构建期的前置步骤：指定 `--version` + `--sha256` 后，根据目标平台从 GitHub Releases 或 npm 包下载对应 tarball/zip，完成 SHA256 校验（要求严格 64 位 hex），解包到 `apps/desktop/resources/engine/<platform>/`，并生成 `NOTICE-opencode.md`。平台矩阵由 `PLATFORM_TARGETS` 常量表驱动（win32-x64 / darwin-x64 / darwin-arm64 / linux-x64），未支持的 platform/arch 组合会直接抛错。

远程 URL 安全策略：`assertSafeRemoteUrl` 强制 `https:`，仅允许 `localhost`/`127.0.0.1`/`::1` 上的明文 http（用于 E2E 镜像）；非 HTTPS 且非本地地址一律拒绝。

### 3.4 打包产物与签名约定
`electron-builder.yml` 明确：
- 产物目录 `dist/`，appId `com.riccon.studio`。
- Windows：NSIS 安装器，`artifactName: riccon-studio-${version}-setup.${ext}`（避开 `@riccon/desktop` 中的斜杠）。
- macOS：dmg（x64/arm64）+ zip（供 electron-updater 增量更新），启用 `hardenedRuntime`；签名/公证需 CI 注入 `CSC_LINK/CSC_KEY_PASSWORD`、`APPLE_ID/APPLE_APP_SPECIFIC_PASSWORD/APPLE_TEAM_ID`（文件中以注释标注）。
- Linux：AppImage 与 deb。
- `asarUnpack` 中包含 `node_modules/@opencode/client/**`，因为它是 ESM-only 且会被动态 import。

### 3.5 CI 约束
`.github/workflows/build.yml` 的 job 注释指出该矩阵目前“不随本特性自动触发”，仅在 `workflow_dispatch` 时手动运行；mac 投产需额外注入 secrets。流水线中 `electron-builder --publish never` 表示仅产出 artifact，不做自动发布。

## 4. 已观察到的约定与规则

- **Node 版本门槛**：根 `package.json` 通过 `engines.node: ">=22.12.0"` 声明最小版本，CI 的 `setup-node` 固定为 `node-version: 22`。
- **Workspace 脚本转发**：所有横切任务在根 `scripts` 中统一用 `--workspaces --if-present` 派发（`typecheck`、`lint`、`test:*`、`build`）。
- **TypeScript 多配置**：桌面端同时维护 `tsconfig.json`（main + preload）、`tsconfig.web.json`（renderer/web）、`tsconfig.tests.json`（测试），根 `typecheck` 依次对三个配置 `tsc --noEmit`。
- **共享包零运行时依赖**：`packages/shared` 的 `description` 明确其为“零运行时依赖”纯类型包，`main`/`types` 直链 `.ts`。
- **引擎二进制必须经 fetch-engine 注入**：`electron-builder.yml` 的 `files` 排除列表中显式排除了 `resources/engine/**`，并通过 `extraResources` 注入，避免重复 asar 打包。
- **SHA256 校验强约束**：`scripts/fetch-engine.mjs` 中 `verifySha256` 校验失败即抛错；生产构建必须提供 64 位 hex 形式的 sha256。
- **平台目标由常量表驱动**：新增平台需同步修改 `PLATFORM_TARGETS`，否则 `resolveDefaultPlatform` 抛错。
- **构建时 Electron 版本显式固定**：`electronBuilder.yml` 中 `electronVersion: 45.5.0`，以消除 semver range 带来的构建不确定性。
- **发布开关**：`electron-builder.yml` 设置 `publish: null`，CI 传入 `--publish never`，当前实现上不执行自动发布。
