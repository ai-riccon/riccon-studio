# Research: 桌面应用壳与引擎管理（001）

> Phase 0 输出：解决 Technical Context 的全部未知项。证据来源：本地文件实读 + 官方文档/registry 核查（子代理执行，2026-12-01）。

## R1 · opencode 二进制分发渠道与许可

**Decision**: 构建时从官方 npm 平台包获取二进制并注入安装包；更新通道用「自建静态清单 + SHA256」。

- 官方 npm v2：`@opencode/cli`，postinstall 从 optionalDependencies 平台包（`@opencode/cli-windows-x64` 等）取二进制；旧名 `opencode-ai`。
- GitHub Releases（`github.com/anomalyco/opencode`）资产：`opencode-windows-x64.zip`、`opencode-darwin-arm64.zip`、Linux `.tar.gz`（含 `-baseline`/`-musl` 变体）——作为镜像与备用渠道。变体选择规则：Windows/macOS 用标准版；Linux 在投产出包时按 glibc/musl 运行时判定（本特性不交付 Linux，记为 deferred）。
- 官方版本查询 API：`https://opencode.ai/update/api/latest/cli/npm` 返回 `{version, package}`。
- **许可证 MIT**（npm registry 元数据）→ 可再分发，须随包保留版权与许可声明（NOTICE 文件）。

**Rationale**: npm 平台包版本化明确、可离线镜像；MIT 允许随客户端分发。企业镜像可复制 Releases 资产 + 自建清单。

**Alternatives considered**: 仅 GitHub Releases（网络受限场景不可靠）；运行时下载（破坏离线安装，违反 SC-001 与内网要求）。

## R2 · @opencode/client 在 Electron main 的集成方式

**Decision**: main 进程构建为 CJS（electron-vite 默认），对 `@opencode/client` 采用 **externalize + 动态 `import()`** 加载。

- 事实：`@opencode/client` 2.4.3 为 **ESM-only**（`type: module`，exports 仅 `import` 条件，无 main/module），含 `./service` 子路径；无原生依赖，仅用 Node 内置模块。
- 打包器（electron-vite/esbuild/rollup）不得 bundle 它；运行时动态 import 获取 `OpenCode` 与 `Service`。

**Rationale**: 动态 import 在 CJS 产物下可靠加载 ESM 依赖，规避打包器 ESM/CJS 互操作陷阱；externalize 保证版本与安装包一致。

**Alternatives considered**: main 整体 ESM（Electron 28+ 支持，但与 electron-builder/preload 工具链摩擦多）；强行 bundle（ESM-only 依赖易被转换破坏）。

## R3 · React 19 + Ant Design 5 兼容

**Decision**: 引入 `@ant-design/v5-patch-for-react-19`，并在 renderer 入口首行 import。

- 证据：riccon-projects/frontend 使用 react/react-dom `^19.2.0` + antd `^5.27.0` + vite `^7.2.0`，已在 `src/main.tsx` 第一行 import 该 patch；测试栈 vitest `^5.1.2` + @testing-library/react `^16.3.3` + @playwright/test `1.65.1`。

**Rationale**: 团队已验证同栈组合；patch 是 AntD 官方对 React 19 的过渡方案。

**Alternatives considered**: 降级 React 18（与团队资产分叉）；换组件库（成本大、无必要）。

## R4 · 客户端更新机制

**Decision**: 客户端更新用 **electron-updater generic provider**（自定义 URL 可配 / 不配置即禁用）；引擎更新用自研清单通道；两者共用「HTTPS + SHA256」校验原则。

- electron-updater 6.8.11（MIT）：支持 `provider: 'generic'` + 自定义 `url` 或 `setFeedURL(...)`；未配置 publish/未调用 checkForUpdates 即不更新（等价禁用开关）。
- Windows NSIS：代码签名非强制但推荐；设置 `publisherName` 会强制 Authenticode 校验，可用 `win.verifyUpdateCodeSignature:false` 关闭（内测期）。
- **macOS：自动更新要求应用已签名；站外分发需公证**（投产前置条件，见风险）。
- 企业镜像须同时镜像两类产物：electron-updater 通道文件（latest.yml 等）与自建引擎清单 + 引擎 zip（研究结论落地为镜像目录规范，见 quickstart 备注）。

**Rationale**: 复用 electron-builder 生态的下载/差分/安装能力；引擎二进制不在 NSIS 更新范围，自研清单更可控（N-1 回滚语义明确）。

**Alternatives considered**: 全部自研（客户端 NSIS 差分包能力重造）；只做手动下载（违背 FR-019 可控自动更新）。

## R5 · 单实例与用户级隔离

**Decision**: `app.requestSingleInstanceLock()`（用户级数据目录语义）+ 引擎集成测试/ E2E 使用独立 `userData` 与 `XDG_STATE_HOME`。

**Rationale**: 满足 Clarifications Q4（每 OS 用户单实例）；隔离 state 目录避免污染真实 `service.json`（testing-standards §4）。

## R6 · 引擎版本谓词与兼容窗口

**Decision**: 以 SDK `Service.ensure({ version })` 的谓词校验为主判据（事实：ensure 支持精确值/谓词并按 `/api/info` 校验 health 协议），清单的 `compatMin/compatMax` 作为展示与安装门槛的双重防线。

**Rationale**: 上游校验逻辑权威；清单门槛给用户可读的"为何不可安装"。两者不一致时以 ensure 实际校验结果为准（converge 必查项）。

## 风险登记（plan 层）

| 风险 | 影响 | 缓解 |
|---|---|---|
| macOS 签名/公证证书缺失 | 投产无法更新 | 投产计划前置采购证书；CI 签名步骤在 005 前完成 |
| Windows 未签名内测包 SmartScreen 提示 | 内测体验 | 文档说明；投产前签名 |
| @opencode/client 与内置二进制版本漂移 | 启动失败 | 构建脚本锁定配对版本并在 CI 校验 `/api/info` |
| 官方更新 API 变更 | 更新通道失效 | 清单由企业镜像自管；官方渠道仅作上游同步 |
