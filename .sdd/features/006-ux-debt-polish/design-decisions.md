# 006-ux-debt-polish — 设计决策（门①材料）

> 特性：UX 收债专项（003/004 残余 backlog）｜载体：新特性 `specs/006-ux-debt-polish`
> 日期：2026-12-03｜状态：**门①待批**
> 来源：`.sdd/features/003-model-and-usage/acceptance/ux-review.md`、`.sdd/features/004-workspace-file-panel/acceptance/ux-review.md`、`current.json.risk_watch`、HEAD 代码核实
> 裁决：grilling Q1–Q4 用户全部按推荐（2026-12-03）

## 一、背景与证据

- 003 验收 UX 评审 0C/0H/**2M/5L**；004 验收 UX 评审 0C/0H/**1M/4L**；均登记 backlog、未进入原 tasks（005 迭代 I7 明确不纳入）。
- HEAD 代码核实（2026-12-03）：
  - `SwitchNotice.tsx` 有两侧线 span，但全仓 CSS **零规则**（`git grep switch-notice -- *.css` 空）→ 003#2 未修复。
  - `ModelSelect.tsx` 以 `providerID::id` 作 Select value，目录未加载时显示原始值 → 003#4 仍存在。
  - `zh-CN.ts:130` 仍含「模型列表与默认模型在后续提供」→ 003#5 仍存在。
  - `ModelsSection.tsx:221` `message.success` 无 key → 003#7 仍存在。
  - `styles.css` `@container (max-width:560px)` 对 `.ric-file-preview__meta` `display:none` → 004#2 仍存在。
  - `e2e/fixtures/files.ts` `PNG_1X1_BYTES` → 004#4 仍存在。
  - 005 T008 已移除 ChatHeader（`ChatPane.tsx:32`）→ 003#1/#3 问题消失。
  - 005 Q6 已定预览头单复制路径（`FilePreview.tsx:21-24`）→ 004#1 已解决。
  - MIME 已移至正文 details 且 `word-break: break-all` → 004#3 已解决。

## 二、Q1 交付载体（用户按推荐）

**A. 新特性 `specs/006-ux-debt-polish`**：单一流水线（specify→clarify→plan→checklist→门②→tasks→analyze→implement→converge→门③一次）；验收用 `LOCAL-DEBT-*`；受影响全局 FR-014/015/016/017/037 **状态不变（已交付）**；不新增全局 FR/SC；requirements 变更记录登记本专项。

理由：跨两个已交付特性的质量收债、无新能力；避免两套门禁与两次终局全量（R-TST-01）；沿用 005 迭代 LOCAL-* 经验；满足「每会话一个活跃特性」。

## 三、Q2 范围映射（6 修 / 6 关）

| 源 | 编号 | 级别 | 结论 | 证据 / 落点 |
|---|---|---|---|---|
| 003 | #1 | MEDIUM | **关闭** | 005 T008 移除 ChatHeader，徽标不复存在（`ChatPane.tsx:32`） |
| 003 | #2 | MEDIUM | **修复** | 补 `.ric-switch-notice` CSS（flex 居中 + 1px `--ric-divider` 线 + 次要色小号）；E2E computed style + 截图 |
| 003 | #3 | LOW | **关闭** | 同 #1（徽标已移除） |
| 003 | #4 | LOW | **修复** | `ModelSelect` label 回退（加载期显示 id/占位，不显示 `providerID::id`）；L1 覆盖两态 |
| 003 | #5 | LOW | **修复** | `zh-CN.ts` 过时文案改为「管理 Provider 凭证、模型列表与默认模型」 |
| 003 | #6 | LOW | **关闭** | 设计允许 id 回退；`gateway.test.ts:934` 既有覆盖；跨层缓存收益低 |
| 003 | #7 | LOW | **修复** | `message.success` 固定 key（同文案合并） |
| 004 | #1 | MEDIUM | **关闭** | 005 Q6 单复制路径（`FilePreview.tsx:21-24`；相对路径仅右键菜单） |
| 004 | #2 | LOW | **修复** | preview header 增加 `title`（体积 · 修改时间），保留窄档隐藏策略（Q3-A） |
| 004 | #3 | LOW | **关闭** | MIME 移至正文 `.ric-file-preview__details`，`word-break: break-all` |
| 004 | #4 | LOW | **修复** | E2E fixture 1×1 PNG → 32×32 可辨识彩色 PNG（仅测试域） |
| 004 | #5 | LOW | **关闭** | 历史证据流程项；005 起截图已按「移开鼠标/等 tooltip 消失」执行 |

验收编号：`LOCAL-DEBT-001..006` 依次对应上表 6 个「修复」项；4 个「关闭」项以 Closed（无任务）记入 acceptance-matrix 并注理由。

## 四、Q3 004#2 窄档 meta（用户按推荐）

**A. 原生 title 提示**：保留 `@container (max-width:560px)` 隐藏策略，给 preview header 加 `title`（含体积/修改时间）；E2E 断言 1024 展开文件面板时 `title` 含完整信息。不改变 005 的响应式布局契约。

## 五、Q4 留痕（用户按推荐）

1. 本特性 acceptance-matrix 逐项记录「修复/关闭 + 证据」；
2. `.sdd/requirements.md` 变更记录新增一行（受影响 FR 状态不变）；
3. 交付时收敛 `current.json.risk_watch` 中 003/004 条目；
4. 003/004 的 `ux-review.md`/`converge-report.md` **保持原样**（审计产物 append-only，不回溯改写）。

## 六、验收与测试计划（草案，plan 阶段细化）

- **L1**：ModelSelect 加载/完成两态显示；ModelsSection toast key；i18n 文案（如相关）；fixture 变更不削弱既有断言。
- **E2E 定向**：`us8-models-usage`（模型切换提示/选择器）、`file-panel`（US2 图片预览 + 预览头 title）、`neutral-ui`（如需壳层视觉证据）；仅受影响用例，不跑全套。
- **Converge 终局**：L3 全量 + L4 + L5 全套 E2E 一次；E2E 截图入 `.sdd/features/006-ux-debt-polish/acceptance/`（预计 ≤1280，无需 1920 例外；预算 ≤100 张/≤20MB）。
- 历史 003/004 证据不重拍、不改写。

## 七、风险

- `styles.css` 补规则可能影响 005 消息流视觉 → 以 1280/1024 computed style 断言 + 截图控制。
- `labelRender` 改动影响会话内模型选择显示 → 两态单测覆盖。
- toast key 需命名空间化避免与其它 message 冲突。
- fixture 变更仅测试域，不影响产品。
- 不涉及 IPC/主进程/共享契约变更。
