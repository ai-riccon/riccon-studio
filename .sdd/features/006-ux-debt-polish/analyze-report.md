# Analyze Report — 006-ux-debt-polish（G3）

> 执行：2026-12-03 17:10｜角色：spec-lead（analyze skill 协议，只读分析；报告落盘由 lead 执行）｜输入：spec/plan/research/data-model/contracts/ui-contract/tasks + checklists + .sdd/requirements.md
> 结论：**0 CRITICAL / 0 HIGH / 0 MEDIUM（遗留 1 LOW 说明）** → 允许进入 implement。

## Specification Analysis Report

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|---|---|---|---|---|---|
| F1 | Inconsistency（已修复） | MEDIUM | tasks.md 批次计划 | B1 原含 T003（E2E 断言），与「B1 展示层+单测 / B2 E2E+证据」批次语义冲突 | 调整为 B1=T001/T002/T004/T005；B2=T003/T006–T009（已回写） |
| F2 | Clarity（已修复） | LOW | tasks.md T004 | 「更新引用该文案的测试（如有）」定位含糊 | 固定为 `settings/__tests__/settings-modal.test.tsx` ModelsSection describe，并给出断言内容（已回写） |
| F3 | Testability（已修复） | LOW | tasks.md T005 | 「或新增测试」二选一 + 需 mock AntD，测试路径不唯一；且与 T004 同文件并行冲突 | 固定导出纯函数 `credentialSavedMessage()` + 新增独立 `models/__tests__/models-section.test.tsx`（不 mock AntD；已回写） |
| F4 | Coverage（已修复） | LOW | tasks.md T007 | 未显式引用 `data-model.md 视图状态 5` 的 fixture 约束 | 补 `视图状态 5（尺寸/不透明/内容/既有断言）` 引用（已回写） |
| F5 | Clarity（遗留说明） | LOW | spec SC-003 | 「同文案提示 = 1 条」最终由 AntD key 语义保障；自动化以 L1 key 断言 + 审计真实环境探针兜底，未设专门 E2E 双保存用例（引擎多 provider 依赖隔离种子，易 flake） | 接受；终局审计以真实 Electron 探针复核，E2E 双保存不纳入（避免 flake 与预算） |

**Duplication**: 无（T001 样式断言与 T003 E2E 断言互补，非重复）。
**Ambiguity**: 无未量化形容词（"可辨识" = 32×32 不透明彩色；"可读回退" = id，无前缀/无占位）。
**Underspecification**: 无（每项含文件路径、验证命令与契约引用）。
**Constitution Alignment**: 无冲突（详见下）。

## Coverage Summary Table

| Requirement | Has Task? | Task IDs | Notes |
|---|---|---|---|
| LOCAL-DEBT-001 | ✅ | T001、T003 | 样式 + E2E 视觉/AA |
| LOCAL-DEBT-002 | ✅ | T002 | L1 两态（空目录回退 id / 已加载展示名） |
| LOCAL-DEBT-003 | ✅ | T004 | 文案 + 断言 |
| LOCAL-DEBT-004 | ✅ | T005 | key 合并 + helper 断言 |
| LOCAL-DEBT-005 | ✅ | T006、T008 | L1 title + 1024 E2E |
| LOCAL-DEBT-006 | ✅ | T007、T008 | fixture + file-panel 断言 |
| LOCAL-DEBT-SC-001 | ✅ | T001、T003 | computed style + 对比度 + 截图 |
| LOCAL-DEBT-SC-002 | ✅ | T002 | 两态自动化断言 |
| LOCAL-DEBT-SC-003 | ✅ | T004、T005 | 文案断言 + key 语义（F5 说明） |
| LOCAL-DEBT-SC-004 | ✅ | T007、T008、T009 | title + 图片 + 证据 |
| LOCAL-DEBT-SC-005 | ✅ | T009 | 003/004 evidence diff=0 |
| 关闭项（6） | ✅（无任务） | — | 记录于 spec §明确关闭项 + design-decisions，正确无任务 |

## Constrained-Field Coverage

| Field（data-model.md 视图状态） | Canonical Location | Implementing Task IDs | Coverage / Consistency |
|---|---|---|---|
| 视图状态 1 · ModelSelectDisplay（loading/loaded；ref.id 回退；value 协议不变） | data-model.md | T002 | 一致（无冲突约束） |
| 视图状态 2 · SwitchNotice.kind/target/视觉 | data-model.md | T001、T003 | 一致 |
| 视图状态 3 · FilePreviewHeader.meta/title | data-model.md | T006、T008 | 一致 |
| 视图状态 4 · CredentialToast.content/key | data-model.md | T005 | 一致 |
| 视图状态 5 · 图片 fixture（32×32/不透明/确定性/既有断言） | data-model.md | T007、T008 | 一致（F4 已补引用） |

## Unmapped Tasks

无（T001–T009 均映射至 LOCAL-DEBT 或 SC）。

## Constitution Alignment

- I 证据驱动：T003/T008/T009 产出原始断言与截图；门③材料含原始输出。
- II 单一事实源：spec 仅引用全局 FR，无矛盾。
- III 门禁与审计：门①/门②已过；converge 由 auditor 独立执行。
- IV 分层测试：批次 L1+L2 闭包；converge L3 一次；未预置全量 E2E。
- V 真实环境：UI 项均由真实 Electron 检查点覆盖（定向）。
- VI 反脆弱：非削弱声明明确（T001/T002/T004/T005/T006/T007/T008 均标注）。
- VII UX/性能：AA ≥4.5:1；无新增请求/定时器/轮询。
- VIII YAGNI：最小改动，无抽象。
- IX 上游绑定：不触碰引擎/适配层。
- 结论：无 CRITICAL 违规。

## Metrics

- Total Requirements: 6（LOCAL-DEBT）+ 5（SC）
- Total Tasks: 9（B1 4 / B2 5）
- Coverage: 11/11（100%）
- Ambiguity Count: 0
- Duplication Count: 0
- Critical Issues Count: 0（High 0 / Medium 0；LOW 1 说明 F5）

## Next Actions

- 可进入 implement：按 tasks.md 批次 B1（T001/T002/T004/T005）→ B2（T003/T006–T009）。
- 派发前：spec-lead 按 R-LEAD-06 建立开工基线（L1 全量 + build）并写入 `current.json.baseline`。
- 提醒：实现期禁止 L3/全套 E2E；converge 终局由 auditor 执行 L3/L4/L5 各一次。
