# 门③机检材料索引 — 006-ux-debt-polish

- 阶段：**gate3**（待用户批准）｜执行 HEAD：`f6f4212`｜产品/测试 HEAD：`eed719b`（其后仅 `.sdd`/规格文档）
- speckit_version：1.4.7｜分支：`006-ux-debt-polish`
- 生成：2026-12-03 17:56（spec-lead）｜原始输出均为本目录 `gate3-*.txt`

## 四机检（HEAD f6f4212）

| 机检 | 结果 | 原始输出 |
|---|---|---|
| state-lint | **PASS 0 fail / 0 warn**（state-log/skill-runs 顺序、baseline L3/L4/L5、无「待批」） | `gate3-state-lint.txt` |
| doc-lint | **PASS 0 fail / 0 warn**（6 特性 / 41 FR / 20 SC / 21 NFR；006 引用 FR-014/015/016/017/037 均交付） | `gate3-doc-lint.txt` |
| repo-audit | **PASS 0 fail / 2 WARN**（WARN=私有仓库真实邮箱 1 + 历史受跟踪 PII 23 文件；公开前脱敏/改写历史） | `gate3-repo-audit.txt` |
| skill-audit | **PASS 0 fail / 0 warn / 11 PASS**（lead 6 + builder 2 + auditor 1；批次一调用一匹配） | `gate3-skill-audit.txt` |

## 门③材料清单（R-GAT-06）

| 材料 | 路径/结论 |
|---|---|
| converge-report（Converged） | `.sdd/features/006-ux-debt-polish/converge-report.md`（R1，0 追加；O1 上报） |
| l3-evidence（原始输出） | `l3-evidence.md` + `acceptance/audit/final/{l3,l4,l5}-raw.txt`（L3 986/987、L4 447/898ms、L5 53/53） |
| acceptance-matrix + ux-review | `acceptance/acceptance-matrix.md`（LOCAL-DEBT 6/6、SC 5/5、US AC 9/9、关闭项 5/5、FR 1/1）、`acceptance/ux-review.md`（0C/0H/0M/1L O1 + 观察 2） |
| process-audit | `process-audit.md`（skill-audit/state-lint/doc-lint/repo-audit；pre-final 与 final HEAD 复核） |
| 审计证据 | `acceptance/audit/`（审计驱动 4/4、JSON 5、截图 8、final raw/probe） |
| analyze-report | `.sdd/features/006-ux-debt-polish/analyze-report.md`（0C/0H） |
| 豁免记录 | 无（006 无豁免；`.sdd/state/waivers/` 仅 005） |
| 审计发现处置 | `o1-resolution.md`（O1 裁决 a；O2/O3 关闭） |
| lessons 候选 | `.sdd/lessons.md` L050–L053 |
| 截图预算 | 006 acceptance 13 张（审计 8 + builder 5）/ **770,241 B**（≤100 张、≤20MB）；宽 960/1024/1280（≤1280）；无 1920 例外 |
| 文档批准状态 | constitution v1.0.0（2026-12-01 批准）；testing-standards v1.7.0（2026-12-03 批准）；requirements 无「待批」 |
| FR/SC/NFR 回写 | 006 不新增全局编号；受影响 FR-014/015/016/017/037 状态不变（已交付）；门③交付回写行在用户批准后追加 |
| 上一轮审计发现 | O1 已处置；O2/O3 无需处置 |
| 历史证据冻结 | 003/004/005/002 + 006 builder 证据恢复后 diff=0（`acceptance/audit/SC-005-history-diff.txt`） |
| 工作树 | 干净（本材料提交后） |

## 备注

- repo-audit 2 WARN 为「私有仓库残余风险」（真实邮箱 + 历史 PII），公开前须脱敏/改写历史；不阻断门③。
- 门③批准后：更新 requirements 变更记录（交付回写）、risk_watch 收敛、合并 master、用户授权后 push、最终状态四机检在最终 HEAD 复跑。
