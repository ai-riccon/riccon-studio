# 过程证据审计：003-model-and-usage（R4 / 门③材料）

- 审计 HEAD：`805396b9460ddb494974635b514b0c93583c0218`
- 审计人：spec-auditor（sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a）
- 机检命令与原始输出：
  - `node ~/.qoder-cn/sdd-rules/rules/tools/skill-audit.mjs --root . --feature 003-model-and-usage` → `converge-evidence/skill-audit-raw.txt`
  - `node ~/.qoder-cn/sdd-rules/rules/tools/state-lint.mjs --root .` → `converge-evidence/state-lint-raw.txt`
  - `node ~/.qoder-cn/sdd-rules/rules/tools/doc-lint.mjs --root .` → `converge-evidence/doc-lint-raw.txt`
- **总判定：FAIL**（skill-audit FAIL 6；doc-lint FAIL 3 / WARN 1；state-lint PASS）→ **阻断门③**，待 lead 更正/回写或用户书面豁免。

## 1. skill-audit（结论 FAIL：FAIL 6 / WARN 0 / PASS 37 / UNVERIFIED 0）

### 1.1 FAIL 行逐条

| # | 行（ts/角色/skill） | 声明 | 真实匹配 | 判定与处置建议 |
|---|---|---|---|---|
| 1 | 2026-12-02 16:10 auditor / speckit-converge（R2） | Skill工具 / skill_invoked=yes | 会话无匹配调用 | **auditor 流程偏差（已自报）**：R2 接续 R1 已加载协议执行，未重新调用 Skill 工具，违反 R-SKL-01；已在 skill-runs 追加「更正段」（17:42），该行应读作 `skill_invoked=no`。R2 结论内容（F9 发现、定向测试 96/96）证据独立，不受影响。需 lead 记录更正或用户豁免。 |
| 2 | 2026-12-02 16:18 auditor / speckit-converge（更正） | Skill工具 | 无匹配调用 | 同上（R2b 更正行）；应读作 no。 |
| 3 | 2026-12-02 17:00 auditor / speckit-converge（R3） | Skill工具 | 无匹配调用 | 同上（R3 发现 F10）；应读作 no。 |
| 4 | 2026-12-02 17:06 auditor / speckit-converge（更正） | Skill工具 | 无匹配调用 | 同上（R3b）。 |
| 5 | 2026-12-02 16:25 builder / speckit-implement（B13） | Skill工具 / skill_invoked=yes（B13 报告 §skill 执行证据） | 会话无匹配调用 | **builder 行待 lead 核验/裁决**：B13 报告称 16:25 真实调用 Skill 且通道 Skill工具；skill-audit 未匹配到会话记录（B13 为旧 builder 会话 d65dde53，报告描述上下文压缩后执行）。若无法取证，应更正为 no 并评估是否需补做/豁免。 |
| 6 | 批次报告 `003-model-and-usage-builder-B13.md` | 声称 Skill 工具已调用 | 无匹配调用 | 同 #5（报告与行同源）。B11/B12/B14/B15 均 PASS。 |

- 说明：R4（17:26 行）在 17:35 补做真实 Skill 调用后被 skill-audit 匹配为 PASS（`R4-retro`，见 skill-runs 与 17:41 行）；R1（15:48）PASS。**真实 Skill 调用记录：R1 15:48、R4-retro 17:35；R2/R3 无**。
- 通道核验：全部行 `dispatch_path=MCP`、通道 `Skill工具`；无 `degraded` 声明，无虚构降级；`skill_invoked` 字段除上述更正项外与真实调用一致。
- 更正留痕：`.sdd/state/skill-runs/003-model-and-usage.md` 追加「更正段（auditor 2026-12-02 17:42）」+ R4-retro 行（未改原始行）。

### 1.2 批次报告抽查

- B1–B12、B14、B15：报告声称 Skill 工具调用且会话有匹配 → PASS（35 项 PASS 含 lead 阶段与 builder 批次）。
- B13：FAIL（见 #6）。
- 每批重新调用（R-SKL-01）：B15 新 builder 会话（2181c4d0）首个动作调用 Skill → PASS；B14 上下文压缩后恢复重调并补记 → PASS；B13 无法取证 → FAIL。
- `state-log` / 会话轮换：B14 压缩 → B15 新开会话（R-SES-04）已记录（state-log:136/142）；state-lint 校验通过。

## 2. state-lint（PASS）

- `STATE-LINT PASS — 0 fail, 0 warn`（`converge-evidence/state-lint-raw.txt`）。
- 核对项：state-log 只追加/行数、skill-runs 容量、current.json updated_at/baseline/重复键（R2 观察项已由 lead 修复，当前 keys 唯一）、文档“待批”残留——全部通过。

## 3. doc-lint（FAIL 3 / WARN 1）

- 摘要：`3 个已交付特性 / 23 FR / 15 SC / 15 NFR`；001/002 全部 PASS；003：FR 1（未交付 1，本地占用 2）｜SC 1（未交付 1）｜NFR 4（进行中 1）。
- FAIL/WARN 明细与**lead 门③回写动作**（auditor 不改事实源）：
  1. `[FAIL] feature.statusFR.003`: FR-014 仍为「进行中/003」→ 回写 `.sdd/requirements.md` 为**已交付**（FR-014/015/017）。
  2. `[FAIL] feature.localFR.003`: doc-lint 报「003 定义了全局 FR 但未列入事实源引用：FR-015、FR-017」→ 复核 `.sdd/requirements.md` 来源列与 spec 引用的匹配（FR-014/015/017 均来源=003；spec 事实源引用行已列 FR-014/015/017，疑为工具口径/格式问题，需 lead 与 doc-lint 对齐或修正 spec 标注）。
  3. `[FAIL] feature.statusSC.003`: SC-007 仍为「规划/003」→ 回写**已交付**。
  4. `[WARN] sc.consistency.SC-007`: SC-007 状态=规划但来源=003 → 随 #3 修复。
- 处置：属门③状态回写步骤（宪法 II/治理），由 lead 执行后复跑 doc-lint；不是 003 功能缺陷。

## 4. R1–R3 观察项处置核对

| 观察项 | 处置 | 结论 |
|---|---|---|
| quickstart `npm run probe` 不存在 | lead 修正为 `npm run build -w @riccon/desktop && npx electron-builder --dir`（f00ff70；quickstart:23 已确认） | PASS |
| current.json 重复顶层键 | lead 修复（state-lint PASS；keys 唯一，f00ff70） | PASS |
| performance 两次测量差异 | 本轮全套 E2E 复测：667/578/26ms（performance.json；l5-final-raw） | PASS |
| disabled provider 取证 | `disabled_providers` 下引擎将 provider 移除（converge-probe.json 状态无 disabled）；四态 disabled 由 provider-row/models-gateway 单测覆盖 | 已记录（限制） |
| PII 历史处置 | 用户批准“合并时 squash”（3017b9a）；最新树截图/报告 PII grep 0（二进制+文本；报告中的真实邮箱已脱敏更正） | PASS（历史待 squash 执行） |
| 设置页过时提示文案 | 判定 LOW backlog（不在本轮 tasks；lead 简报授权观察） | 已登记 |
| B13 冷隔离 us4 波动 | B14 seed 加固；本轮独立全套 30/30 无波动（2.9m） | PASS |
| builder 会话轮换 | B14 压缩 → B15 新会话 2181c4d0（R-SES-04，state-log:136/142） | PASS |

## 5. 证据完整性

- 验收矩阵：`acceptance/acceptance-matrix.md`（FR 3/3、SC 1/1，37 行 PASS/0 FAIL/0 BLOCKED；39 张截图 ≈3.0MB）
- UX 评审：`acceptance/ux-review.md`（0 CRITICAL / 0 HIGH / 2 MEDIUM / 5 LOW）
- 终局：`l3-evidence.md`（L3 672 passed +1 skipped；L4 build/启动探针 805ms/pack smoke/产物探针 7840ms；L5 30/30，2.9m；性能 667/578/26ms）
- 过程原始输出：`converge-evidence/{skill-audit,state-lint,doc-lint,l3-final,l4-build-probe,l4-pack-smoke,l5-final,acceptance}-raw.txt`

## 6. 签署

- **process-audit：FAIL**（skill-audit FAIL 6 + doc-lint FAIL 3）→ 阻断门③。
- 放行前置：① lead 对 skill-runs 6 行更正/事故记录或用户书面豁免（auditor R2/R3 流程偏差 + B13 builder 行）；② lead 回写 FR-014/015/017、SC-007 状态并复跑 doc-lint 至 PASS；③ squash 裁决执行（合并时）。
- 功能/验收侧：Converged（R4）、矩阵 37/0/0、L3/L4/L5 全绿、UX 0C/0H——技术证据不因上述过程项改变。

---

# 处置后复核与最终签署（2026-12-02 17:42，HEAD 217cacb）

> 本节为门③前 lead 处置后的复核记录；上方 §1–§6 的 FAIL 为处置前历史结论，保留不改写。

## A. 处置核验（实读）

| 项 | 证据 | 结论 |
|---|---|---|
| skill-runs 6 行更正 | R2/R2b/R3/R3b/B13 行 `skill_invoked=no`、通道「未调用（R-SKL-01 偏差）」；R4 行 yes + 注记 17:35 R4-retro；「Lead 更正」段（17:45） | 已如实更正 |
| B13 报告更正注记 | B13 报告头部注记 + §skill 执行证据改为「否/未调用」（17:48） | 已更正 |
| incident 与轮换 | `.sdd/state/state-log.md:47` incident（R-SKL-01 偏差；真实调用 R1/R4-retro；builder B1–B12/B14/B15 有匹配）；归档摘要 `state-log.md:3`（旧段入 `state-log-archive.md`，当前 51 行） | 已记录 |
| FR/SC 回写 | `.sdd/requirements.md:61-64` FR-014/015/017 = 已交付（003）；`:143` SC-007 = 已交付（003）；变更记录门③行 `:176` | 已回写 |
| spec 事实源引用 | `specs/003-model-and-usage/spec.md:11` 展开为 FR-014、FR-015、FR-017、SC-007、NFR-003/007/008/011 | 已修复 localFR |

## B. 独立重跑三机检（auditor 亲自执行，非引用 lead 结果）

- `skill-audit.mjs --root . --feature 003-model-and-usage` → **PASS（FAIL 0 / WARN 0 / PASS 42 / UNVERIFIED 0）**（`converge-evidence/skill-audit-verify.txt`；与 lead `skill-audit-final.txt` 计数一致）
- `state-lint.mjs --root .` → **PASS（0 fail / 0 warn）**（`state-lint-verify.txt`；与 lead final 归一化一致）
- `doc-lint.mjs --root .` → **PASS（3 特性 / 25 FR / 15 SC / 15 NFR；0 fail / 0 warn）**；003：FR 3（未交付 0）、SC 1（未交付 0）、NFR 4（规划 0，进行中 1）（`doc-lint-verify.txt`；与 lead final 归一化一致）

## C. 最终签署

- **process-audit：PASS（含 incident 披露）** —— 处置前三机检 FAIL 的历史记录已保留（§1–§6）；处置后三机检均 PASS，且更正/回写均由 lead 落盘、auditor 独立复核一致。
- **建议门③由用户书面确认豁免该 6 行历史偏差**（auditor R2/R2b/R3/R3b/R4 主执行未重调 Skill；builder B13 无法取证）；技术结论独立性：R2–R4 的复核/验收证据（定向测试、验收脚本 5/5、E2E 原始输出、截图、db mtime 对照）均可独立复现，不因流程偏差失效。
- 残余风险（不阻断）：PII 历史待合并 squash；UX 2 MEDIUM/5 LOW backlog；disabled provider 真实引擎不可得（L1 覆盖）；002 acceptance 截图 E2E 副作用未提交。
