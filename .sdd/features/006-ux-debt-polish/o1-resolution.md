# O1 处置记录（spec-lead 裁决）

- 日期：2026-12-03｜阶段：converge R1 完成后、门③材料整理｜裁决人：spec-lead（用户授权范围内）
- 来源：`.sdd/features/006-ux-debt-polish/converge-report.md` §1.3、`acceptance/acceptance-matrix.md` 备注 O1、`acceptance/ux-review.md` O1（LOW，规格措辞，非视觉缺陷）
- 争议：`LOCAL-DEBT-005`/C5 原写「≥560px 时 meta 照常显示」，但 CSS `@container (max-width:560px)` 含等号；真实 Electron 实测 1280/1920 预览列恰为 **560px** → meta 隐藏（仅 >560px 可见）。

## 裁决

**采用 (a) 澄清条款为「>560px 显示；≤560px（含边界）隐藏」**，不改产品代码。

理由：
1. 与用户 006 Q3-A 裁决「保留 max-width:560px 隐藏策略 + 原生 title」及 005 T026 基线一致（005 `files-1280/1920` 同样隐藏 meta）。
2. 方案 (b)（断点排他化使 560px 显示）属产品行为变更，会改变 005 视觉基线，需重跑 L3/L4/L5，收益仅为边界 1px 场景。
3. `LOCAL-DEBT-005` 的用户价值（窄档信息可达）已由原生 title 满足；宽档视觉与 005 一致。

## 变更（仅规格/计划措辞，无产品/测试/构建变更）

- `specs/006-ux-debt-polish/spec.md`：LOCAL-DEBT-005、US3 AC1/AC3、Edge Cases、Clarifications 增边界口径。
- `specs/006-ux-debt-polish/contracts/ui-contract.md` C5、`data-model.md` 视图状态 3、`plan.md` §Design Outline、`tasks.md` T006 与 Data Model Coverage。
- 历史证据（acceptance/audit、converge-report、acceptance-matrix、ux-review）保持原样（审计产物 append-only）。

## 证据与影响

- 产品/测试/构建零改动（L3 证据有效）：`git diff --name-only a93b8db..HEAD -- apps packages scripts package.json package-lock.json` → **0 行**。
- L3/L4/L5 均在同一产品/测试 HEAD（`eed719b`）执行且 PASS（`l3-evidence.md`）；本次裁决仅文档澄清。
- O2（builder 证据中「没有可用模型」空态入镜）与 O3（观察项）无需处置；不影响证据结论。

**结论：O1 关闭（澄清）；不追加实现任务；不重跑终局。**
