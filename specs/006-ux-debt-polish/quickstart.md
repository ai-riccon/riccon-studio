# Quickstart Validation — 006-ux-debt-polish

> 前置：仓库根已 `npm ci`；引擎二进制可用（`npm run fetch:engine` 或既有缓存）；Windows 桌面环境。所有命令在仓库根执行。

## 1. 静态与单元（批次档位）

```bash
npm run typecheck
npm run lint
npm run test:unit
```

预期：typecheck/lint PASS；L1 全量通过（新增/更新：`model-select`、`models-section`、`file-preview`、`switch-notice` 等）。

## 2. L2 闭包（定向）

```bash
npx --workspace apps/desktop vitest run --config vitest.config.ts src/renderer/models src/renderer/files src/renderer/sessions
```

预期：受影响模块单测全绿。本特性无 IPC/main/shared 变更 → **L2 集成选择集为空**（记录理由，不跑集成）。

## 3. 定向 E2E（真实 Electron + 真实引擎）

```bash
npm run test:e2e --workspace apps/desktop -- --config e2e/playwright.config.ts us8-models-usage file-panel
```

预期：`us8-models-usage` 覆盖切换提示视觉/对比度与选择器回退；`file-panel` 覆盖预览头 title 与 32×32 图片 fixture；连续两次失败按 flake 政策复跑分类。

## 4. 人工检查点（截图入 `.sdd/features/006-ux-debt-polish/acceptance/`）

1. 会话内切换模型与 Agent：提示居中、两侧细线、AA 达标（1280 与 1024 各一张）。
2. 冷启动目录未返回态：选择器文本无 `::`；加载后显示展示名（可用网络/引擎延迟复现或测试注入）。
3. 设置-模型页：说明无过时句；连续保存两次凭证，同文案提示仅 1 条。
4. 1024 展开文件面板：hover 预览头可见「体积 · 修改时间」；图片预览可辨识。
5. `git diff --stat` 校验 003/004 evidence 路径 0 改动。

## 5. Converge 终局（auditor）

`npm run test:all`（L3）+ `npm run build`（L4）+ 全套 E2E（L5，一次）；证据落 `.sdd/features/006-ux-debt-polish/l3-evidence.md` 与 `acceptance/`。

## 失败处理

- 一次性失败复跑 ≥2 判定 flake/缺陷；禁止削弱断言或跳过用例；修改既有测试需在批次报告声明非削弱理由。
