# Implementation Plan: 桌面应用壳与引擎管理（Desktop Shell）

**Branch**: `001-desktop-shell` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-desktop-shell/spec.md`

## Summary

交付 P1 M1 基座：Electron 单窗口应用壳 + opencode 引擎全生命周期管理。技术路径：主进程内置 opencode 官方二进制并按平台定位、通过 PATH 注入供 `@opencode/client` 的 Service 层 spawn/探活/复用；版本以 SDK 兼容谓词校验；更新走「发布清单 + SHA256」校验通道（可配置源、N-1 回滚）；外部 server 模式支持 Basic 与 Bearer 凭证（safeStorage 加密）；客户端自身可控更新；遥测默认关闭、崩溃日志仅本地。本特性不含任何会话/对话能力（002 特性实现），首次启动提供工作空间入口空态。

## Technical Context

**Language/Version**: TypeScript 5.7+（strict）/ Node 20+（Electron 内置运行时）/ React 19

**Primary Dependencies**: Electron（stable，构建时锁定主版本）、electron-builder、electron-updater、@opencode/client 2.4.x（ESM-only，main 进程 externalize + 动态 import）、React 19 + Ant Design 5 + `@ant-design/v5-patch-for-react-19` + Zustand、Vite 6

**Storage**: 本地 JSON（userData：settings.json / workspaces.json，原子写）；凭证经 Electron safeStorage（OS keychain/DPAPI）；引擎注册复用 opencode `service.json`（XDG 状态目录）

**Testing**: Vitest + Testing Library（L1 单元/组件）；Playwright（L5 E2E 驱动真实 Electron + 真实 opencode 引擎）；tsc/eslint（L0）

**Target Platform**: Windows 10/11 x64 为本特性交付基线；electron-builder 配置三平台矩阵（macOS Intel/ARM、Linux）预留，投产必须出包（NFR-006）

**Project Type**: desktop-app（monorepo：apps/desktop + packages/shared）

**Performance Goals**: 冷启动至可交互 ≤3s（SC-001）；引擎就绪与 UI 加载并行（不阻塞首屏）；IPC 往返与状态更新无感（<100ms 本地）

**Constraints**: 离线安装可用（引擎随包，MIT 许可，随包保留版权声明）；无遥测默认（NFR-009）；升级受 SDK 协议兼容窗口约束（ADR-003）；Electron 安全基线（contextIsolation/sandbox/CSP/IPC 白名单，NFR-002）；SDK ESM-only → main 侧 externalize + 动态 import（research R2）；macOS 自动更新要求签名+公证（投产前置，research R4）

**Scale/Scope**: 单用户单窗口；≤10 个最近工作空间；千级会话（由 opencode 托管，本特性无会话 UI）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 核对结论 | 证据/实现方式 |
|---|---|---|
| I. 证据驱动验收 | PASS | 批次报告+L2 核验+converge L3/E2E 证据落盘（.sdd/state、acceptance） |
| II. 单一事实源 | PASS | spec/plan 引用 .sdd FR/NFR/SC 与 ADR-001/003；不另立口径 |
| III. 评审门与独立审计 | PASS | 本计划将提交门②；收敛与验收由 spec-auditor 独立执行 |
| IV. 分层测试与闭包 | PASS | 按 .sdd/testing-standards.md：批次 L1+L2 闭包；终局 L3+E2E 一次 |
| V. 真实环境验收 | PASS | Playwright 驱动真实 Electron + 真实引擎（独立 XDG 状态目录/临时 userData） |
| VI. 代码质量与反脆弱 | PASS | TS strict、eslint；测试隔离与动态断言（testing-standards §4） |
| VII. UX 与性能基线 | PASS | 三态（loading/就绪/失败）齐全；SC-001 冷启动指标纳入 E2E 测量 |
| VIII. 简单性（YAGNI） | PASS | 单窗口；外部 server 模式为明确需求（FR-004）；无多窗口/多引擎并存抽象 |
| IX. 上游绑定与薄业务层 | PASS | 不 fork opencode；引擎管理仅做进程/版本/分发外壳，能力全部经 SDK/HTTP |
| 项目特有条款（安全/边界） | PASS | safeStorage+掩码、IPC 白名单、CSP；P1 无服务端、无域名依赖 |

**结论：无违规，Complexity Tracking 为空。**

## Project Structure

### Documentation (this feature)

```text
specs/001-desktop-shell/
├── plan.md              # 本文件
├── research.md          # Phase 0：发布渠道/许可/SDK 模块格式/更新器能力
├── data-model.md        # Phase 1：实体与状态机
├── contracts/
│   └── ipc-contract.md  # Phase 1：renderer↔main IPC 契约
├── quickstart.md        # Phase 1：可运行验证场景
├── checklists/          # G2 输出（下一步）
└── tasks.md             # /speckit-tasks 生成
```

### Source Code (repository root)

```text
apps/desktop/
├── src/
│   ├── main/                    # Electron 主进程（CJS/ESM 由构建决定，见 research）
│   │   ├── index.ts             # 入口：单实例锁、窗口、生命周期编排
│   │   ├── menu/                # 应用菜单与关于页
│   │   ├── engine/              # 引擎管理
│   │   │   ├── locate.ts        #   内置二进制解析（平台/架构/PATH 注入）
│   │   │   ├── lifecycle.ts     #   启动/探活/复用/重启（经 Service.ensure）
│   │   │   ├── version.ts       #   版本谓词校验与兼容窗口
│   │   │   └── external.ts      #   外部 server 配置与连通测试
│   │   ├── updater/             # 客户端与引擎更新
│   │   │   ├── manifest.ts      #   发布清单拉取与 SHA256 校验
│   │   │   ├── engine-update.ts #   引擎下载/替换/N-1 回滚
│   │   │   └── app-update.ts    #   客户端更新（electron-updater 或等价）
│   │   ├── settings/            # settings.json 原子读写 + safeStorage 封装
│   │   ├── workspace/           # workspaces.json（最近列表，供 002 使用）
│   │   └── ipc/                 # 通道注册、白名单、错误规范化
│   ├── preload/index.ts         # contextBridge 类型化 API（window.riccon）
│   └── renderer/
│       ├── app-shell/           # 布局、空态引导、状态指示
│       ├── settings/            # 设置页：引擎/更新/隐私/外部 server
│       └── shared-ui/           # 主题与通用组件
├── resources/engine/            # 构建时注入的开源引擎二进制（按平台目录）
├── e2e/                         # Playwright Electron 套件与 fixtures
├── electron-builder.yml
├── vitest.config.ts / vitest.integration.config.ts
└── package.json
packages/shared/
└── src/                         # ipc-contract.ts、engine.ts（类型与纯函数，零运行时依赖）
```

**Structure Decision**: 采用 monorepo（ADR-002），本特性仅创建 `apps/desktop` 与 `packages/shared`；`apps/server`、`apps/admin` 属 P2，本特性不建目录。主进程/预加载/渲染进程三段式隔离，renderer 不得直接触达 Node/引擎（NFR-002）。

## Complexity Tracking

无违规项，空。
