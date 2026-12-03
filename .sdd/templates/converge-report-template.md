# 审计报告模板（spec-auditor converge + 终局验证）

> 路径：`.sdd/features/NNN/converge-report.md`（每轮 converge 更新或追加轮次段）；全量证据单独 `.sdd/features/NNN/l3-evidence.md`；过程证据（Skill 调用/通道/state-lint/doc-lint/repo-audit）单独 `.sdd/features/NNN/process-audit.md`。
> 硬规则：本文件是唯一凭据；对话文本不算。门③复用条件：数字与原始输出一致、其后 HEAD 未变。v2.1.9：记录本轮 `speckit_version`、`gate3.approved_at`/`delivery.merged_at`/`remote.pushed_at`（如已 push）与 repo-audit 结论。v2.1.10：process-audit 的 FAIL/WARN/PASS/WAIVED 计数必须从最终 raw 生成；结构化豁免见 `.sdd/state/waivers/<feature>.json`；不得沿用旧轮计数。v2.1.11：计数标注阶段/HEAD（converge 快照 vs gate3/delivered）；最终以最终 HEAD 的 raw 为准；最终 state-only 提交后更新 head 并复跑 state-lint（0 WARN）。

```
# converge 审计报告：<feature>

- 审计会话：sessionId <id>（轮次 R<n>，新开/接续：<依据>）
- 执行 HEAD：<sha>（开工时记录；结束时复核一致：是/否）
- 分支：<branch>
- 任务范围：converge ｜ 终局全量 ｜ E2E 验收 ｜ **process-audit/state-lint** ｜ bug-test

## 1. converge 结果
- skill 真实执行：是（Skill 工具 / 降级说明）｜skill-runs 记录：第 N 行
- 终态：**Converged**（tasks.md 逐字节未变：是）｜**Tasks appended**（<count> 项）
- 行为复核摘要：<按 spec/plan/宪法逐域：已满足 / 未满足清单>

### 发现明细
| # | severity | 发现 | 证据（文件:行 / 命令输出） | 追加任务 |
|---|---|---|---|---|
| 1 | CRITICAL/HIGH/MEDIUM | … | … | T0xx |

## 2. 终局全量回归（l3-evidence.md 摘要）
- 命令：<cmd> ｜ 开始/结束：<ts> ｜ HEAD：<sha>
- 结果：<passed>/<total>（原始输出见 l3-evidence.md）
- flake 复跑：<无 / 现象 + 次数 + 结论>
- 资源清理：<容器/卷/临时文件 已清理：是>

## 3. E2E 验收（acceptance/ 摘要）
- L5a 套件：<journeys passed>/<total> ｜ 耗时 <t>
- L5b 智能体验收：检查点 <n> 个 ｜ 截图 <n> 张 ｜ 矩阵覆盖 FR <n>/<n>、SC <n>/<n>（空行：0）
- UX 评审：CRITICAL <n> / HIGH <n> / MEDIUM <n> / LOW <n>（详见 ux-review.md）
- 阻断判定：CRITICAL/HIGH 存在 → 阻断门③：是/否

## 4. 证据路径
- .sdd/features/NNN/acceptance/acceptance-matrix.md
- .sdd/features/NNN/acceptance/ux-review.md
- .sdd/features/NNN/acceptance/screenshots/*.png（n 张）
- .sdd/features/NNN/l3-evidence.md
- .sdd/features/NNN/process-audit.md（PASS/WARN/FAIL/UNVERIFIED）

## 5. 自检
- 未修改产品/测试/事实源/spec/plan：是
- 未执行修复：是
- 结论均区分实测/推断：是
- 未夸大：是（partial/blocked 均标注）
- **process-audit 结论：PASS/WARN/FAIL/UNVERIFIED（FAIL 阻断门③：是/否）**
- **final block：E2E→L3→L4/L5（同一 HEAD）；验收证据可在 L3 前/后，L3 后仅 `.sdd/` docs-only：是/否**
```
