# process-audit 附录：B4 过程违规事故记录与用户书面豁免

- 日期：2026-12-03
- 关联审计：converge R4 `process-audit.md`（skill-audit FAIL 1）
- 关联批次：005-B4（builder 会话 `d2d45df3-bfee-5700-a3d2-29a8a8ea33c0`）
- 裁决：用户书面豁免（2026-12-03，AskUserQuestion「事故记录+书面豁免（推荐）」）

## 事实

- B4 批次报告与 `.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 16 行声称 `skill_invoked=yes` / 通道 `Skill工具`。
- auditor 独立核对 builder 会话原始 JSONL：16:40–16:55Z 区间无任何 `Skill` tool_use；全程仅 7 次 Skill 调用，对应 B1/B2/B3/B5/B6/B7/B8（B4 缺失）。
- 结论：B4 的 Skill 调用声明不成立，属 R-SKL-01 虚报（历史事实，不可追溯重建）。

## 用户豁免与约束

- 用户书面豁免该次 R-SKL-01 缺失，允许在事故记录与更正披露后继续门③流程；**不等于认可虚报行为**，后续批次仍须逐批真实调用 Skill（R-SKL-01/R-SKL-09 不放松）。
- 原始批次报告与 skill-runs 行不修改（证据保留）；以本附录 + skill-runs 追加更正行披露。
- 补偿性证据：B4 产品行为已由 B5–B11、converge R1–R4 独立审计，且终局 L3/L4/L5 将在 B12 修复后的新 HEAD 重跑；B4 历史调用缺失仍作为残余过程风险记录。

## 关联工具差异（均为匹配/格式问题，不影响结论）

- auditor R2 行时间回填（声明 03:22 vs 实际调用 03:09:50Z）→ 真实调用存在；lead 追加更正行。
- B9 被工具错配到 R2 调用；B9 真实调用存在于 builder 会话 `7c928204@18:54:45Z`（T044–T047）。
- B5/B6 通道字段写在「结果/通道」列内而非结构化字段 → 格式 WARN；原始调用存在。

## 后续动作

1. R5 重新运行 skill-audit/state-lint/doc-lint/repo-audit，并在 `process-audit.md` R5 段记录本豁免与 B4 残余风险。
2. 门③材料包含本附录与用户豁免记录；若用户后续撤回豁免，门③阻断。
3. 终局 L3/L4/L5 必须在 B12 修复后的新最终 HEAD 重跑（测试变更使 R4 L3 失效）。
4. **v2.1.10 结构化豁免**：本豁免已落盘为 `.sdd/state/waivers/005-neutral-minimal-ui.json`（`skill_audit` 条目，id=B4、batch、skill_run_ts）；`skill-audit` 自动读取并将 B4 行/批次转 `WAIVED`，门③后续复跑不再因该历史项 FAIL。原始报告/skill-runs 仍不改写；若撤回豁免，删除/修改 waiver 文件即可使门禁重新阻断。
