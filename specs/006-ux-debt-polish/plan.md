# Implementation Plan: UX 收债专项（003/004 残余 backlog）

**Branch**: `006-ux-debt-polish` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-ux-debt-polish/spec.md`

## Summary

修复 003/004 交付验收遗留的 6 项展示层质量债：切换提示细线居中（CSS 缺失）、模型选择器加载期原始值回退、设置-模型页过时文案、凭证保存提示去重、文件预览窄档 meta 的原生提示、E2E 图片 fixture 可辨识；其余 6 项已关闭（见 spec 与 design-decisions）。纯 renderer + E2E fixture 变更，**不改 IPC / main / shared 契约**，不新增全局 FR/SC；验收以 `LOCAL-DEBT-001..006` 映射真实 Electron 检查点与 L1 断言。

## Technical Context

**Language/Version**: TypeScript 5（strict）+ React 19.3 + Electron 45（electron-vite）
**Primary Dependencies**: Ant Design 5.29（zh_CN）、现有 renderer 模块与 CSS 变量体系（005 中性极简基线）；无新增依赖
**Storage**: N/A（纯展示层，无持久化变更）
**Testing**: Vitest 5（L1 单元 / L2 集成）、Playwright 1.65（Electron E2E，真实引擎）
**Target Platform**: Windows 桌面（Electron）；窗口档位 1280/1024/960
**Project Type**: desktop-app（npm workspaces 单仓）
**Performance Goals**: 无回归；提示/选择器为既有渲染路径的样式与标签调整，不引入额外请求、定时器或轮询
**Constraints**: 不改 IPC/main/shared 契约；不改写 003/004 历史验收证据；实现期 E2E 仅受影响定向；截图 ≤1280（预计无需 1920 例外）
**Scale/Scope**: 6 项修复；预计源码 6 文件 + 测试 5 文件 + fixture 1 文件；任务预计 2 批内完成

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 核对 | 结论 |
|---|---|---|
| I 证据驱动验收 | acceptance-matrix 逐项 + 原始命令输出 + 截图入库 | PASS |
| II 单一事实源 | spec 引用 .sdd FR-014/015/016/017/037（仅引用）；无冲突 | PASS |
| III 人工门与独立审计 | 门①已通过；门②/门③；builder/auditor 隔离 | PASS |
| IV 分层测试与闭包 | 批次 = L1 全量 + L2 闭包；converge = L3 一次 + E2E；映射见 §Testing | PASS |
| V 真实环境验收 | 全部 LOCAL-DEBT 项以真实 Electron + 真实引擎检查点验证（含截图） | PASS |
| VI 代码质量与反脆弱 | 不削弱既有断言；fixture 变更保留 `naturalWidth>0`；无硬编码易腐事实 | PASS |
| VII UX 一致性与性能 | 沿用 005 视觉基线；提示文本 AA ≥4.5:1；无性能路径变化 | PASS |
| VIII 简单性（YAGNI） | 仅最小改动（样式/标签/key/title/fixture），不建抽象 | PASS |
| IX 上游绑定 | 不触碰引擎/SDK/适配层 | PASS |
| 项目条款（安全/证据/部署） | 无密钥/PII 新增；证据入库；无部署形态变化 | PASS |

**Constitution Check: 10/10 PASS（Phase 1 后复检保持）。**

## Project Structure

### Documentation (this feature)

```text
specs/006-ux-debt-polish/
├── spec.md
├── plan.md                  # 本文件
├── research.md              # Phase 0
├── data-model.md            # Phase 1（视图态，无持久化实体）
├── contracts/ui-contract.md # Phase 1（UI 行为契约，无 IPC 变更）
├── quickstart.md            # Phase 1
├── checklists/requirements.md
└── tasks.md                 # /speckit-tasks 生成
```

### Source Code (repository root)

```text
apps/desktop/src/renderer/
├── styles.css                                # LOCAL-DEBT-001：.ric-switch-notice 规则
├── sessions/parts/SwitchNotice.tsx           # 已具备两侧线标记；如需补语义/测试钩子再动
├── models/ModelSelect.tsx                    # LOCAL-DEBT-002：加载期标签回退（labelRender）
├── models/ModelsSection.tsx                  # LOCAL-DEBT-004：message.success 合并 key
├── i18n/zh-CN.ts                             # LOCAL-DEBT-003：模型页签说明文案
└── files/FilePreview.tsx                     # LOCAL-DEBT-005：preview header title（体积 · 修改时间）

apps/desktop/src/renderer/{models,files,sessions}/__tests__/   # L1：选择器两态/提示渲染/预览 title/文案
apps/desktop/e2e/fixtures/files.ts            # LOCAL-DEBT-006：32×32 确定性 PNG
apps/desktop/e2e/{us8-models-usage,file-panel}.spec.ts          # 定向 E2E 断言（不跑全套）
```

**Structure Decision**: 维持单仓桌面端现有结构；仅修改 renderer 展示层与 E2E 测试资产，不新增模块、不触碰 main/preload/shared。

## Design Outline（按 LOCAL-DEBT 映射）

- **LOCAL-DEBT-001**：`styles.css` 追加 `.ric-switch-notice`（flex 行、居中、`gap`）与 `__line`（`flex:1; height:1px; background:var(--ric-divider)`）、`__text`（`var(--ric-text-secondary)`、`var(--ric-font-size-meta)`、不换行）；消息流既有间距不变。验收：computed style + AA 对比度 + 1280/1024 截图。
- **LOCAL-DEBT-002**：`ModelSelect` 使用 AntD `labelRender`：目录未含该模型时显示 `ref.id`（无 `providerID::` 前缀）；`value`/选项值协议不变；加载完成后显示展示名。L1 覆盖空目录与已加载两态。
- **LOCAL-DEBT-003**：`zh-CN.ts` 模型页签说明删除「模型列表与默认模型在后续提供」，改为准确描述（Provider 凭证 + 模型列表 + 默认模型均在此页管理）。
- **LOCAL-DEBT-004**：凭证保存成功提示使用固定 key（命名空间 `ric-credentials-saved`）合并同名文案；其它提示（默认模型/外部凭证）内容不同，不受影响。L1 断言调用参数含 key。
- **LOCAL-DEBT-005**：`FilePreview` header 增加 `title` = `体积 · 修改时间`（meta 为空则不加）；窄档（≤560px，含恰 560px 边界）隐藏策略与 >560px 显示均保持（O1 裁决 a）。L1 断言 title；E2E 1024 展开面板断言 title 可取。
- **LOCAL-DEBT-006**：`fixtures/files.ts` 1×1 → 32×32 不透明确定性彩色 PNG（新常量名，注释同步）；file-panel 既有 `naturalWidth>0` 断言保留；本轮验收截图展示可辨识图像。

## Testing & Evidence Plan

- **L2 闭包（批次）**：变更文件 → `renderer/models/**` 映射：模型组件/store 单测 + `renderer/events` 相关 + chat E2E 冒烟（切换/默认模型，定向 `us8-models-usage`）；`renderer/files/**` 映射：files 组件测试 + `app-shell` 测试 + `file-panel` E2E 定向 + 1280/1024 截图；`styles.css`（仅新增 `.ric-switch-notice` 选择器）→ `sessions` 测试 + `us8` 切换提示视觉；`e2e/fixtures/files.ts` 消费者扫描仅 `file-panel.spec.ts` → 该 spec 定向。**本特性无 IPC/main/shared 变更 → L2 集成选择集为空（记录理由，不跑集成）。**
- **横切判定（R-TST-03 机械对照）**：未命中迁移/安全矩阵/错误包/依赖构建/ArchUnit/共享测试基座（fixtures 仅新增局部导出，不改变基座接口）→ 不触发中途 L3；`styles.css` 属全局样式单，但新增选择器互斥，按影响面将 `us8-models-usage` 与 `file-panel` 纳入同批定向，`neutral-ui` 仅在需要壳层视觉证据时定向运行。
- **E2E 预算**：实现期仅受影响 spec/用例；**全套 E2E 仅 converge 终局一次**；不写「全量 E2E/两轮」。
- **证据**：`.sdd/features/006-ux-debt-polish/acceptance/`（LOCAL-DEBT 矩阵 + 截图 1280/1024 + AA 结果）；截图预算 ≤100 张且 ≤20MB（R-E2E-08），宽度 ≤1280，无 1920 例外；003/004 历史证据零改动（差异比对）。
- **计划测试文件**：`models/__tests__/model-select.test.tsx`（两态标签）、`models/__tests__/models-section.test.tsx`（如无则新增 toast key 用例）、`files/__tests__/file-preview.test.tsx`（title）、`sessions/__tests__/switch-notice.test.tsx`（渲染保持）、`e2e/us8-models-usage.spec.ts`（提示视觉/选择器）、`e2e/file-panel.spec.ts`（title/图片）。

## Risks & Mitigations

- 样式补充影响消息流间距 → 仅新增选择器规则；1280/1024 截图 + computed style 断言。
- `labelRender` 行为随 AntD 小版本 → 依赖已锁定 `antd ^5.29`；以 L1 两态断言兜底。
- toast key 冲突 → 命名空间 key；L1 断言参数。
- 历史证据误改 → 门③前执行 `git diff --stat` 校验 003/004 evidence 路径 0 改动（LOCAL-DEBT-SC-005）。

## Complexity Tracking

> 无 Constitution Check 违规；无需论证复杂度。
