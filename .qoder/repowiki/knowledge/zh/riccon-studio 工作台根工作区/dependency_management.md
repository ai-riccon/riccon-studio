## 一、工具与约定

仓库采用 **npm Workspaces** 组织多包项目，不使用 pnpm/yarn。工作区由根 `package.json` 中的 `workspaces` 字段统一声明（`"apps/*"`, `"packages/*"`），所有第三方 JavaScript/Node 依赖通过各自的 `package.json` 内的 `dependencies`/`devDependencies` 声明，并由根目录的 **`package-lock.json`** 生成并锁定全部解析结果。脚本层通过 `npm run xxx --workspaces --if-present` 在工作区内广播执行构建、测试等命令。

- Node 运行时版本受 `engines.node`：`">=22.12.0"` 约束。
- 未见到 `.npmrc`、私有 registry 配置或 `NODE_ENV=production` 下的 privateRegistry 开关——依赖源为默认公共 npm 源。

## 二、关键文件

- `package.json`（根）— 定义 workspaces、脚本入口及全局 devDependencies（eslint、typescript、@types/node）。
- `apps/desktop/package.json` — Electron 桌面端主/渲染/预加载三方共享包依赖；通过 `"@riccon/shared": "*"` 引用同仓库本地包。
- `packages/shared/package.json` — 零运行时依赖的纯 TS 契约包，以 `exports` 映射同时暴露 types/import/require 指向 `./src/index.ts`，并在自身 `tsconfig.json` 中编译。
- `package-lock.json` — 根级单一 lockfile，固化工作区内所有子包的依赖树。
- `scripts/fetch-engine.mjs` — 独立下载器，负责从 GitHub Releases 或 npm 包获取 **opencode 引擎二进制**，做 HTTPS + SHA256 校验后解压到 `apps/desktop/resources/engine/<platform>/`。

## 三、架构与约定

### 3.1 三方进程的依赖划分
Electron 应用将依赖划分为两类：

- **主进程运行时代码**仅声明真正在 Electron main 进程中运行的包（`electron-updater` 用于应用自动更新）。`electron` 本身作为 `devDependency` 存在，因为构建阶段使用 `electron-vite`，不把它打包进产物。
- **共享契约**放在 `packages/shared`，没有运行时依赖，供主/预加载/渲染三方直接引用，避免跨进程类型漂移。
- 渲染层依赖 React/Vite/AntD 等前端栈（均列为 `devDependencies`，配合 `electron-vite` 构建管线）。