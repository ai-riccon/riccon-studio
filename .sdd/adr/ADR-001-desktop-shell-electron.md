# ADR-001 · 桌面壳选型：Electron

- **状态**：接受
- **日期**：2026-12-01
- **决策者**：用户（grilling Q1 确认）

## 背景

需要类 Qoder 的桌面客户端；opencode 引擎为本地进程（`opencode serve`），客户端需管理其生命周期、操作本地文件系统、转发 SSE、打包内置二进制。备选：Electron / Tauri 2 / 纯 Web。

## 决策

采用 **Electron + electron-builder**。

理由：① 已完成 demo（`workbuddy-like-agent-client`）的服务层是 Node/Express 代码，Electron 主进程可直接承载并演进；② 团队资产为 Node/React/TS（`D:\Development` 无 Rust 项目），Tauri 的 sidecar/Rust 引入新工具链与人力成本；③ 本地进程 spawn、文件系统、safeStorage、autoUpdater 均为 Electron 一等能力；④ 跨平台打包成熟，满足投产时 macOS/Linux 必须出包的要求。

## 后果

- 安装包体积与内存占用高于 Tauri（接受，企业桌面工具可承受）。
- 必须执行 Electron 安全基线（contextIsolation、sandbox、IPC 白名单、CSP，见宪法与 NFR-002）。
- 主进程承担引擎管理、更新、本地持久化；renderer 仅经 preload 类型化 API 通信。
