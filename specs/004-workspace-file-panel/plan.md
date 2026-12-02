# Implementation Plan: 工作区文件面板

**Branch**: `004-workspace-file-panel` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-workspace-file-panel/spec.md`

## Summary

只读工作区文件面板：右栏「工作区文件」视图（懒加载目录树 + 文件名搜索）+ 中央画布文件预览（文本 UTF-8/256KB 截断、图片 png/jpeg/gif/webp ≤10MB、二进制/超限说明、面包屑/行号）。技术路径：main 新增 `main/files` 薄服务——本地工作空间用原生 fs（stat/按上限部分读取/realpath 防逃逸），外部 server 模式经引擎 `client.file.list/read/find`；新增 `files:*` IPC 白名单与 shared 契约；renderer 新增 `renderer/files` 组件域并扩展 AppShell 视图切换；不新增依赖、不写文件、不订阅文件变化事件。

## Technical Context

**Language/Version**: TypeScript 5（strict）；Electron main/preload（Node 24）+ renderer（React 19）

**Primary Dependencies**: Electron/electron-vite；Ant Design 5 + @ant-design/icons；@opencode/client 2.4.3（仅 main）；Vitest/Playwright（既有）。**无新增运行时依赖**

**Storage**: 不新增持久化；文件树/预览状态仅会话内内存。读取来源：本地工作空间 → Node fs；外部 server → 引擎 fs API

**Testing**: Vitest（L1/L2）+ Playwright Electron（L5）；档位遵循 `.sdd/testing-standards.md` v1.5.0（004 新增映射）

**Target Platform**: Windows/macOS 桌面（P1）；最小窗口 960×640

**Project Type**: desktop-app monorepo（`apps/desktop` + `packages/shared`）

**Performance Goals**: 根目录可见 ≤1s；目录展开 ≤500ms；≤256KB 文本预览 ≤1s；≤10MB 图片 ≤1.5s；搜索 ≤1s（本地引擎基线）

**Constraints**: 只读；仅活动工作空间相对路径；拒绝绝对路径/盘符/UNC/`..`/符号链接逃逸；IPC 白名单；文件内容不入日志/遥测；文本上限 256KB、图片上限 10MB；面板宽度 360–400px

**Scale/Scope**: 工作空间 ≤10；目录懒加载 + 虚拟滚动；搜索结果 ≤50；单文件预览；无语法高亮/Markdown 渲染

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 结论 | 证据/说明 |
|---|---|---|
| I. 证据驱动验收 | PASS | quickstart 可执行；SC-008 检查点由 E2E + 截图 + L3 原始输出支撑；批次报告落盘 |
| II. 单一事实源 | PASS | spec/plan 引用 `.sdd` FR-016/SC-008；architecture/ADR-009/testing-standards 由 spec-lead 回写 |
| III. 人工评审门与独立审计 | PASS | 门①已通过（含 R3 修订）；门②/门③材料与独立审计按协议执行 |
| IV. 分层测试与选择集闭包 | PASS | testing-standards v1.5.0 新增 `main/files/**`、`renderer/files/**` 映射；批次 L1+闭包 L2，converge L3；E2E 全套仅终局 |
| V. 真实环境行为验收 | PASS | 真实 Electron + 真实引擎 + 仓库内 fixture；SC-008 每检查点截图入库 |
| VI. 代码质量与测试反脆弱 | PASS | TS strict/ESLint；路径/截断/二进制用行为断言；无固定数量断言 |
| VII. UX 一致性与性能基线 | PASS | 沿用暖纸 tokens/三栏；性能目标写入 SC-008；1280/1024 截图 + UX checklist |
| VIII. 简单性与边界诚实 | PASS | 无新依赖；不做语法高亮/Markdown/实时刷新；双后端理由见 Complexity Tracking |
| IX. 上游绑定与薄业务层 | PASS | 文件能力使用引擎 fs API，不重复实现；本地 fs 仅为性能/元数据优化 |
| 项目条款（安全/数据/部署） | PASS | 只读、无凭证；预览不落盘；内容不入日志/遥测；单机私有化边界不变 |

**Post-Design 复评**: 10/10 PASS（Phase 1 设计未引入新违规）。

## 架构设计（Phase 1 结论）

### main 进程

- `main/files/service.ts`（新增）：`FileService` 统一入口；输入校验（directory/path/query）→ 路径守卫 → 按后端读取 → 视图映射与错误规范化（`FILE_*` RError）。只读，不提供写方法。
- `main/files/path.ts`（新增）：路径守卫——拒绝绝对路径/盘符/UNC/`..`；`normalize` 后 `resolve(workspaceRoot, rel)` 必须位于根内；本地后端 `realpath` 复核（符号链接逃逸拒绝）；外部模式仅允许相对路径并固定 `location.directory`。
- `main/files/local-backend.ts`（新增）：Node fs 实现——`readdir(withFileTypes)`、`stat/lstat`、按需读取（文本 ≤256KB、图片 ≤10MB，读取前 size 预检）、`realpath`；返回条目/预览视图；不写盘。
- `main/files/engine-backend.ts`（新增）：引擎 fs 实现——注入 `getConnection` 与 `createClient`（默认 `@opencode/client` ESM 动态 import）；`client.file.list/find/read`；`read` 全量字节后按上限截断/判定；错误映射 `FILE_NOT_FOUND`/`FILE_ENGINE_UNAVAILABLE`。
- `main/files/mime.ts`（新增）：按 magic bytes 识别 png/jpeg/gif/webp；NUL/UTF-8 解码失败判二进制；文本预览截断元数据。
- `main/ipc/files.ts`（新增）：注册 `files:list` / `files:read` / `files:find` / `files:reveal` / `files:open`（白名单 + 契约测试）；`reveal/open` 仅本地模式，经 `shell.showItemInFolder/openPath`，路径再次校验。
- `main/menu/app-menu.ts`（扩展）：视图菜单新增「打开工作区文件」`CmdOrCtrl+Shift+E`，点击向 renderer 发送 `app:navigateFiles` 或复用 `app:navigateSettings` 模式新增轻量事件。
- `main/workspace/service.ts`（复用）：提供 active workspace 校验口径；`files:*` 的 `directory` 必须等于活动工作空间 canonical path。

### renderer

- `renderer/files/FilePanel.tsx`（新增）：右栏「工作区文件」视图——标题 + 「筛选文件…」输入 + 刷新/折叠全部；组合 FileTree 与搜索态。
- `renderer/files/FileTree.tsx`（新增）：AntD Tree（virtual）懒加载；目录优先排序、隐藏 `.git`/`node_modules`、类型图标；选中/展开；右键菜单（复制路径/复制相对路径/在资源管理器显示/系统打开）。
- `renderer/files/FilePreview.tsx`（新增）：中央画布预览——面包屑、行号、等宽不折行；文本/图片/二进制/超限四态；返回对话；刷新；外部模式隐藏本地动作。
- `renderer/files/useFiles.ts`（新增）：请求编排——树节点懒加载缓存、300ms 搜索防抖、请求序号防过期、工作空间切换清空；仅内存状态。
- `renderer/app-shell/AppShell.tsx`（扩展）：右栏视图模式 `'context' | 'files'`；新增文件预览主视图状态（返回恢复对话/滚动位置）；文件面板宽度 360–400；断点行为沿用。
- `renderer/i18n/zh-CN.ts`（扩展）：文件面板/预览/错误文案。

### packages/shared

- `shared/src/files.ts`（新增）：`FileEntryView`、`FileListResult`、`FilePreviewView`（text/image/binary/too-large）、`FileFindResult`、`FileTarget`、`FileActionInput`；错误码常量。
- `shared/src/ipc-contract.ts`（扩展）：`files:*` 5 通道 + 常量清单 + 编译期断言；新增事件 `app:navigateFiles`（无载荷）。

### 测试与证据

- L1：`main/files/__tests__/*`（路径守卫、mime/截断、local backend、engine backend fake）、`renderer/files/__tests__/*`、`app-shell` 视图切换、preload 契约、shared 契约。
- L2：`ipc/__tests__/files.test.ts`（白名单/错误规范化/本地与外部路由）；真实引擎桥接冒烟（file.list/find/read）。
- L5：`e2e/file-panel.spec.ts`（SC-008 全项）+ fixture 文件种子；截图 `.sdd/features/004-workspace-file-panel/acceptance/screenshots/`。
- 横切：IPC 契约/共享类型/AppShell 全局壳变更 → 批次闭包加宽并跑受影响既有 spec（002 壳/会话定向），不跑全套；converge 必查。

## Project Structure

### Documentation (this feature)

```text
specs/004-workspace-file-panel/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   └── ipc-contract.md
├── checklists/
│   └── requirements.md  # specify 质量清单
└── tasks.md             # /speckit-tasks 生成
```

### Source Code (repository root)

```text
apps/desktop/src/
├── main/
│   ├── files/
│   │   ├── service.ts          # FileService（只读统一入口）
│   │   ├── path.ts             # 路径守卫
│   │   ├── local-backend.ts    # 本地 fs 后端
│   │   ├── engine-backend.ts   # 引擎 fs API 后端
│   │   ├── mime.ts             # magic bytes/二进制/截断
│   │   └── __tests__/
│   ├── ipc/
│   │   ├── files.ts            # files:* 注册
│   │   └── __tests__/files.test.ts
│   ├── menu/app-menu.ts        # 「打开工作区文件」菜单项
│   └── index.ts                # FileService 装配（模式/连接注入）
├── preload/
│   ├── bridge.ts               # files 命名空间
│   └── __tests__/
└── renderer/
    ├── files/
    │   ├── FilePanel.tsx
    │   ├── FileTree.tsx
    │   ├── FilePreview.tsx
    │   ├── FileContextMenu.tsx
    │   ├── format.ts
    │   ├── useFiles.ts
    │   └── __tests__/
    ├── app-shell/AppShell.tsx  # 右栏视图切换 + 文件预览视图
    └── i18n/zh-CN.ts
packages/shared/src/
├── files.ts                    # 文件视图类型
├── ipc-contract.ts             # files:* 通道/事件
└── __tests__/files.test.ts
apps/desktop/e2e/
├── file-panel.spec.ts          # SC-008 E2E
└── fixtures/files.ts           # fixture 文件种子
```

**Structure Decision**: 沿用 001/002 三段式（main/preload/renderer）+ shared 契约；新增 `main/files` 与 `renderer/files` 两个模块域（architecture 模块表回写）；AppShell 仅增量视图状态，不改三栏骨架；renderer 不直连引擎、不持有 Node API。

## Complexity Tracking

> Constitution Check 无违规；以下为必要的复杂度说明。

| 复杂度 | 为什么需要 | 更简单方案为何不足 |
|---|---|---|
| 本地 fs + 引擎 fs API 双后端 | 本地模式需要 size/mtime 并避免大文件全量入内存；外部 server 模式文件在服务端，只能走引擎 API | 纯引擎 API：无 size/mtime、大文件全量下载；纯本地 fs：外部 server 模式不可用（与 FR-004/P1 能力冲突） |
| 中央画布文件预览视图（AppShell 新视图状态） | Qoder 实窗参照（用户 2026-12-02 截图）与 340px 右栏的宽度约束 | 抽屉方案在 340px 右栏内不可读，且与参照布局不一致（门① R3 已裁决） |
