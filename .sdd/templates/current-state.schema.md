# 状态双文件与轮换规范（current-state.schema v1.6 / 规则 v2.1.13）

> 用途：项目编排状态的双文件规范。**当前态唯一、日志只追加、视图按特性轮换**；续跑只读 current.json。
> 维护人：spec-lead（R-STA-04），不得委派。
> 机检：`~/.qoder-cn/sdd-rules/rules/tools/state-lint.mjs`（每次派发前/门③前运行）；`skill-audit.mjs`（门③通道抽检）；`repo-audit.mjs`（门③仓库/PII/门禁时间，v2.1.9）；`doc-lint.mjs`（FR/SC/NFR 回写）。

## 文件布局

```
.sdd/state/
├── current.json               # 唯一当前态（spec-lead 维护）
├── state-log.md               # 只追加事件归档（>150 行滚动归档）
├── state-log-archive.md       # 归档层（每季度合并为摘要，原文件另存不删）
├── skill-runs/
│   ├── <feature>.md           # 该特性的 skill 执行台账（活动文件 ≤120 行）
│   └── <feature>-archive<n>.md# 特性内超限时最旧半段归档（顶部留指针）
├── batches/
│   └── <feature>/             # 每特性独立；门③后整体移入 archive/
├── waivers/
│   └── <feature>.json         # v2.1.10：结构化用户豁免（skill_audit 条目）
└── archive/
    └── <feature>/             # 门③通过后的批次报告归档（git 保留）
```

## current.json 结构（示例）

```json
{
  "schema": 1,
  "updated_at": "2026-12-01T10:00:00+08:00",
  "active": {
    "kind": "feature",
    "id": "007-github-delivery-v2",
    "feature_dir": "specs/007-github-delivery-v2",
    "branch": "007-github-delivery-v2",
    "phase": "implement",
    "gate": "门②已通过",
    "next": "派发 builder 批次 B2（任务 T012–T018）"
  },
  "head": "abc1234",
  "speckit_version": "1.4.7",
  "baseline": { "tier": "L1+L2", "passed": 434, "total": 434, "at": "2026-12-01T09:00:00+08:00", "head": "abc0001" },
  "gate3": { "approved_at": "2026-12-01T15:00:00+08:00", "approved_by": "user" },
  "delivery": { "merged_at": "2026-12-01T15:02:00+08:00", "merge_commit": "abc1234" },
  "remote": { "name": "origin", "url": "https://github.com/<org>/<repo>.git", "visibility": "private", "pushed_at": "2026-12-01T15:05:00+08:00", "push_authorized_by": "user" },
  "evidence": { "screenshot_width_exceptions": [
    { "feature": "NNN-...", "max_width": 1920, "reason": "SC-xxx 四栏证据", "approved_by": "user", "approved_at": "2026-12-01T15:00:00+08:00" }
  ] },
  "sessions": [
    { "role": "builder", "sessionId": "sess-xxx", "ref": null, "feature": "007-...", "phase": "implement", "batches": 1, "status": "idle", "last_batch": "B1" },
    { "role": "auditor", "sessionId": null, "ref": null, "feature": null, "phase": null, "batches": 0, "status": "none", "last_batch": null }
  ],
  "decisions": [
    { "date": "2026-12-01", "gate": "门②", "type": "waiver|routing|tradeoff|standing|machine|user", "text": "checklist CX-003 豁免：原因…" }
  ],
  "risk_watch": [ "converge 必查：本特性含 Flyway V9 迁移" ]
}
```

字段说明：

| 字段 | 含义 | 更新时机 |
|---|---|---|
| active | 当前特性/bug、阶段、门状态、下一步（**`next` 必须是可执行动作：角色+动作+依据**） | 每步完成、门通过、派发/核验/审计回收后立即更新 |
| head | 最近核验/最后**非 state** HEAD；其后仅 `.sdd/`（及 `.codegraph/` 工具忽略文件）提交时可保留，v2.1.13 state-lint 放行；L3/L5 执行 HEAD 放 `baseline.head` | 核验后、非 state 收尾后 |
| speckit_version | 当前 spec-kit 版本（`.specify/integration.json`）；官方升级后更新 | 开工/官方升级后 |
| baseline | 最近基线档位与分子/分母 | 首批前、全量后 |
| gate3 | `approved_at`（用户门③批准 ISO 时间）、`approved_by` | 门③批准时 |
| delivery | `merged_at`、`merge_commit` | 合并后 |
| remote | `name`、`url`、`visibility`（private/public/unknown）、`pushed_at`、`push_authorized_by` | push/可见性变更时 |
| evidence | `screenshot_width_exceptions[]`（feature/max_width/reason/approved_by/approved_at）；1920 四栏等超 1280 例外 | 验收/门③ |
| sessions | 会话台账（R-SES-01） | 派发/核验/终止时 |
| decisions | 用户裁决与豁免；**只保留当前特性裁决与常设指令（type=standing）** | 裁决产生时；门③后清理旧条目入 state-log |
| risk_watch | converge 必查项（横切命中、建议加查）与残余风险 | 批次核验后 |

## 轮换与回收规则（R-STA-05）

1. **skill-runs**：特性启动（首个 skill 调用前）由 spec-lead 建 `skill-runs/<feature>.md`；执行角色追加行。活动文件 >120 行 → 最旧半段移入 `<feature>-archive<n>.md`，活动文件顶部记一行指针（归档顺序 n 递增）。无记录 = 未执行（R-SKL-01）。
2. **batches**：builder 写 `batches/<feature>/`；门③通过后由 spec-lead 整体移入 `archive/<feature>/`（git 保留，供审计追溯）。
3. **decisions**：特性门③后，非 standing 条目移入 state-log 一行摘要（`decision-archive: <特性> <n> 条，见 state-log <日期> 段`），current.json 只留当前特性与常设指令。
4. **state-log**：>150 行滚动；`state-log-archive.md` 每季度合并为摘要（保留事件计数与关键裁决），原文件另存不删。
5. 轮换由 spec-lead 执行；执行角色只追加自己的台账，不移动历史文件。

## state-log.md 格式（只追加）

```
## <YYYY-MM-DD HH:MM> <event> — <一句话>
- 证据：<路径/命令/计数>
- 下一步：<动作>
```

事件类型：gate-pass、batch-dispatch、batch-verify、converge-round、decision、incident、mcp-degraded、rule-change、rotation。

## skill-runs/<feature>.md 格式（追加，一行一次）

v2.1.4 起推荐 8 列：

```
| <ts> | <role> | <skill> | <dispatch_path> | <skill_invoked> | <args 摘要> | <结果/通道> | <产物路径> |
```

- `dispatch_path`：`MCP`｜`AgentSubagent`（由 lead 按派发路径给定，执行者照抄）。
- `skill_invoked`：`yes`｜`no`（只填真实结果；每批必须重新调用 Skill 工具，不得以“已加载”替代）。
- 通道只允许：`Skill工具`｜`degraded(<原因简述>)`｜`Powershell脚本`；**MCP+no 不得记通道，按违规上报**；`degraded` 必须附宿主故障原文。
- 无记录 = 未执行（R-SKL-01）；**虚报 `Skill工具` = 证据造假，skill-audit 会 FAIL**。
- 每行最多 200 字符（超出以产物路径指向详情）。旧 6 列行仍可解析：从“结果”列读取通道。
- **v2.1.9 行时间非降序**；追加时不插入历史段；乱序由 state-lint 对活动未交付特性 WARN。
- **v2.1.10 表格格式**：args/结果内的 `|` 写成 `\|` 或改用 `/`；数据行必须 6/8 列；>8 列会被 state-lint WARN（未转义管道）。

## state-lint 机检（R-STA-01/05）

运行：`node ~/.qoder-cn/sdd-rules/rules/tools/state-lint.mjs [--root <project>]`。检查：

1. `state-log.md` ≤150 行；超限即轮换到 `state-log-archive.md`。
2. state-log 标题时间非降序、无历史段插入（只追加）。
3. `skill-runs/*.md` 活动文件 ≤120 行。
4. `current.json.updated_at` 与最后提交时间差 ≤15 分钟（超过 24h 判 FAIL）；`baseline` 在 gate3/delivered 阶段必须含 L3/L4/L5。
5. 门③/delivered 阶段：`.specify/memory/constitution.md`、`.sdd/testing-standards.md`、`.sdd/requirements.md` 不得残留“待批/待批准”。
6. 最近批次报告“上下文状态=是”时，`current.json.sessions` 必须有对应新开会话记录（R-SES-04）。
7. **v2.1.9 门禁时间**：`gate3.approved_at ≤ delivery.merged_at ≤ remote.pushed_at`；`delivery.merged_at` 与 merge commit 时间差 ≤5 分钟（>5m WARN）；远端存在但缺 `visibility` → WARN。
8. **v2.1.9 交付证据集**：`active.phase=delivered` 时 `.sdd/features/<active.id>/` 必须含 converge-report/l3-evidence/process-audit/acceptance 矩阵与 UX。
9. **v2.1.9 skill-runs 顺序**：当前活动且未交付特性的 skill-runs 行时间非降序；历史交付件不回溯告警。
10. **v2.1.10 skill-runs 列数**：当前活动且未交付特性的数据行必须 6/8 列；>8 列通常是 args/结果内未转义 `|` → WARN。
11. **v2.1.10 delivered 收敛**：risk_watch ≤20（>40 FAIL）；非 standing decisions=0（否则 WARN）；`head` 必须等于当前 HEAD（落后 WARN，非祖先 FAIL）；`remote.pushed_at` 不应早于 HEAD 提交 >5 分钟。
12. **v2.1.11 最终状态**：merge→push→最终状态提交后，`gate`/`remote.pushed_at` 同步；最终 state-lint 必须 0 WARN。
13. **v2.1.13 state-only**：`head` 可保留最后非 state 提交；`head..HEAD` 仅 `.sdd/`/`.codegraph/` 变更时 state-lint 不告警；`remote.pushed_at` 对齐 upstream 提交，而非本地 HEAD；`.sdd` 收尾提交后无需递归更新 head。最终四机检输出用 `final-state-*.txt`（或备注 HEAD/阶段）。

FAIL 阻断派发/门③；输出随门③材料入库。

## waivers/<feature>.json（v2.1.10）

```json
{
  "skill_audit": [
    {
      "id": "B4",
      "batch": "<feature>-builder-B4.md",
      "skill_run_ts": "YYYY-MM-DD HH:MM",
      "reason": "用户书面豁免的具体事实与约束（不等于认可违规）",
      "approved_by": "user",
      "approved_at": "YYYY-MM-DDTHH:MM:SS+08:00",
      "evidence": ".sdd/features/<feature>/process-audit-addendum.md"
    }
  ]
}
```

- `skill-audit` 自动读取；命中的 FAIL/WARN 转 `WAIVED`，不计入 FAIL；撤回豁免 = 删除/修改该文件。
- 只允许用户明确书面批准；不得由 agent 自行写入“豁免”。

## PII 与计数（v2.1.11）

- 报告/证据引用 home 模式时用 `<home>`/转义写法，不写原始 `C:\Users\` 前缀；`repo-audit` 只把真实 `C:\Users\<name>\` 路径算 PII，模式字面量不算。
- `process-audit`/`converge-report` 的 FAIL/WARN/PASS/WAIVED 计数必须标注阶段/HEAD；converge 快照不得充当最终门禁结论，最终以最终 HEAD 的 raw 为准。

## repo-audit（v2.1.9，门③仓库审计）

运行：`node ~/.qoder-cn/sdd-rules/rules/tools/repo-audit.mjs --root <project>`（可选 `--strict`）。检查：`git fsck --full`、远端 visibility/push 授权/upstream、提交 author email、受跟踪文本的 home/用户名 PII、门禁时间、delivered 证据集。**公开仓库 + PII/真实邮箱 = FAIL；私有/未知仓库 + PII = WARN（公开前必须脱敏/改写）；fsck/门禁顺序/证据缺失 = FAIL。** 输出随门③材料入库；agent 默认不 push，用户明确要求时记录 `remote.push_authorized_by` 与 `pushed_at`。

## 维护规则（R-STA-01..05）

1. current.json 是唯一当前态；过期信息必须删除而非保留（旧内容进 state-log）。
2. 续跑只读 current.json + 磁盘产物；与磁盘矛盾以磁盘为准并立即纠正。
3. 每步三件事：核验产物落盘 → 从磁盘推导下一步 → 复述并写回。
4. skill-runs/batches 由执行角色写、lead 核验；current.json/state-log/轮换由 lead 执行。
5. **容量与顺序自检**：每次派发前查 skill-runs 行数、state-log 行数、批次文件数；触线即执行轮换（R-STA-05），不等事后。**v2.1.4 起用 state-lint 机检替代人工目测。**
6. **批准状态回写**：门通过时同步更新 constitution 批准日期、testing-standards/requirements 变更记录的“待批→通过（日期）”；门③材料不得残留“待批”。
7. **终局回写**：L3/L4/L5 完成后把 `baseline` 更新为终局档位与数字、`updated_at` 更新、`head` 指向最后核验 HEAD。
