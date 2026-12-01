# 状态双文件与轮换规范（current-state.schema v1.1 / 规则 v2.0.1）

> 用途：项目编排状态的双文件规范。**当前态唯一、日志只追加、视图按特性轮换**；续跑只读 current.json。
> 维护人：spec-lead（R-STA-04），不得委派。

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
  "baseline": { "tier": "L1+L2", "passed": 434, "total": 434, "at": "2026-12-01T09:00:00+08:00", "head": "abc0001" },
  "sessions": [
    { "role": "builder", "sessionId": "sess-xxx", "ref": null, "feature": "007-...", "phase": "implement", "batches": 1, "status": "idle", "last_batch": "B1" },
    { "role": "auditor", "sessionId": null, "ref": null, "feature": null, "phase": null, "batches": 0, "status": "none", "last_batch": null }
  ],
  "decisions": [
    { "date": "2026-12-01", "gate": "门②", "type": "waiver|routing|tradeoff|standing", "text": "checklist CX-003 豁免：原因…" }
  ],
  "risk_watch": [ "converge 必查：本特性含 Flyway V9 迁移" ]
}
```

字段说明：

| 字段 | 含义 | 更新时机 |
|---|---|---|
| active | 当前特性/bug、阶段、门状态、下一步（**`next` 必须是可执行动作：角色+动作+依据**） | 每步完成、门通过、派发/核验/审计回收后立即更新 |
| head | 最近核验的 HEAD | 核验后 |
| baseline | 最近基线档位与分子/分母 | 首批前、全量后 |
| sessions | 会话台账（R-SES-01） | 派发/核验/终止时 |
| decisions | 用户裁决与豁免；**只保留当前特性裁决与常设指令（type=standing）** | 裁决产生时；门③后清理旧条目入 state-log |
| risk_watch | converge 必查项（横切命中、建议加查） | 批次核验后 |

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

```
| <ts> | <role> | <skill> | <args 摘要> | <ok|fail|degraded> | <产物路径> |
```

规则：无记录 = 未执行（R-SKL-01）；降级必须在行内注明原因；每行最多 200 字符（超出以产物路径指向详情）。

## 维护规则（R-STA-01..05）

1. current.json 是唯一当前态；过期信息必须删除而非保留（旧内容进 state-log）。
2. 续跑只读 current.json + 磁盘产物；与磁盘矛盾以磁盘为准并立即纠正。
3. 每步三件事：核验产物落盘 → 从磁盘推导下一步 → 复述并写回。
4. skill-runs/batches 由执行角色写、lead 核验；current.json/state-log/轮换由 lead 执行。
5. **容量自检**：每次派发前查 skill-runs 行数、state-log 行数、batches 文件数；触线即执行轮换（R-STA-05），不等事后。
