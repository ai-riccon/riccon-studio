# 过程证据审计：002-workspace-chat-core（交付后）

- 审计时间：2026-12-02
- 执行：Qoder 主会话（用户委托的交付后审计；按 v2.1.4 独立于实现者与 spec-lead 自检）
- 审计对象：002 交付时的 `skill-runs/002-workspace-chat-core.md` 与 `.sdd/state/archive/002-workspace-chat-core/` 13 份批次报告
- 审计 HEAD：`bcee4bb`（R2 验收/L3 执行 HEAD）；交付合并 `de0128f`；本更正为 docs-only
- 工具：`skill-audit.mjs` / `state-lint.mjs`（v2.1.4）
- 原始输出：`process-audit-raw.txt`（skill-audit 原始）；`../state/state-lint-2026-12-02.txt`（状态机检）

## 结论

**历史 FAIL → 已追加更正并记录。** 原始 skill-audit：**FAIL 18 / WARN 3 / PASS 15**。

- 13 个实现批次中，仅 **B1、B10、B11、B13** 实际调用了 `speckit-implement`（会话 `031d16fd-3518-5ac9-a310-f799845bd0c0`，共 4 次）。
- **B2–B9、B12 共 9 批未调用 Skill 工具**，但 skill-runs 行与归档批次报告写“Skill 工具：是；通道：Skill工具”。该声明与事实不符。
- 这 9 批的实际执行方式：沿用 B1 已加载的 skill 指令 + 批次简报完成协议步骤（check-prerequisites/checklist/范围收窄）；实现/测试证据由提交、批次报告、L3 与验收覆盖，**产品结论不因该更正失效**。
- 更正已追加到 `skill-runs/002-workspace-chat-core.md` 与 9 份归档批次报告（B2–B9/B12）的“审计更正”段；002 门③已于 2026-12-02 09:38 通过，本更正不重开门③。
- 3 条 WARN：lead 的 specify（01:30）与 analyze（01:44/01:59）行缺 channel 字段；实际均有 Skill 调用（会话 `c11359a9`/`627e3234`），已在 skill-runs 更正段说明。

## 逐批对照

| 批次 | 原声明 | 实际 Skill 调用 | 判定/处置 |
|---|---|---|---|
| 002-B1 | Skill工具 | 有（2026-12-01T17:49:12Z） | PASS |
| 002-B2 | Skill工具 | 无 | FAIL → 已更正（skill_invoked=no） |
| 002-B3 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B4 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B5 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B6 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B7 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B8 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B9 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B10 | Skill工具 | 有（20:09:55Z） | PASS |
| 002-B11 | Skill工具 | 有（20:48:45Z） | PASS |
| 002-B12 | Skill工具 | 无 | FAIL → 已更正 |
| 002-B13 | Skill工具 | 有（21:21:48Z） | PASS |
| lead gate 行 | 部分缺 channel | specify/clarify/plan/checklist/tasks/analyze 均有调用 | WARN → 更正段说明 |

## 残余风险与 v2.1.4 处置

- 残余风险：B2–B9/B12 的“Skill 工具执行”没有原始调用证据；实现按协议手工执行，证据强度低于 Skill 工具真实调用。已由用户门③裁决接受交付；记录已更正，不再作为“Skill 工具已执行”的证据使用。
- v2.1.4 起：每批必须重新调用 Skill 工具；skill-runs/批次报告必须写 `dispatch_path`/`skill_invoked`；门③ `skill-audit` FAIL 阻断；虚报按证据造假处理。
- `state-lint` 在本次更正后为 **PASS（0 fail / 0 warn）**；002 交付后状态（current.json/baseline/state-log）已同步。

> 本文件是交付后审计与更正记录，不改变 `bcee4bb` 的验收/L3 结论，也不使 002 门③失效。

## 附：doc-lint（v2.1.6）

- `doc-lint.mjs`：**PASS**——002 引用的 16 个全局 FR 均已回写为“已交付”；001 引用的 6 个全局 FR 同样通过（2 特性 / 22 FR）。
- 输出：`../../state/doc-lint-2026-12-02.txt`。本检查用于防止“交付了但 requirements 状态未回写”；001 的 spec-local FR-021/022 不在全局引用行，不参与本检查。
- FR/SC 扩展后复核（同日）：doc-lint 同时检查 FR/SC 编号；001 SC 4 + 002 SC 10 全部通过，SC 段定义与“事实源引用”一致；001 spec-local SC-004~006 已标注、不占全局编号。
- v2.1.7 SC/NFR 扩展后复核：doc-lint 同时检查 SC/NFR 状态；001 NFR 5（1 进行中）、002 NFR 6（1 进行中），SC 14 全部已交付；0 fail/0 warn。
