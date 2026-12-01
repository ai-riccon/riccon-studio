# ADR-002 · 前端技术栈与 monorepo 布局

- **状态**：接受
- **日期**：2026-12-01
- **决策者**：用户（grilling Q3/Q4/Q18/Q19 确认）

## 背景

P1 桌面客户端、P2 管理后台、企业服务端共享契约。需要决定 UI 技术栈与仓库布局。

## 决策

- **仓库**：单仓 monorepo（本目录 `D:\Development\riccon-studio`）：`apps/desktop`（P1）、`apps/server`（P2 Java）、`apps/admin`（P2 Web 后台）、`packages/shared`（协议类型与事件映射，TS）。
- **客户端与外后台 UI**：React 19 + TypeScript 5（strict）+ Vite + Ant Design 5（zh_CN）；状态管理 Zustand；客户端单窗口 + 侧边栏会话切换。
- **契约**：企业服务端以 OpenAPI 3（springdoc）为契约源，`openapi-typescript` 生成 TS 类型入 `packages/shared`。

## 后果

- 前后端以类型/契约对齐，不依赖同语言。
- `packages/shared` 保持零运行时依赖（仅类型与纯函数），避免跨进程打包耦合。
- 事件类型映射表（opencode 事件 → 客户端模型）是 shared 的核心资产，变更需同步测试。
