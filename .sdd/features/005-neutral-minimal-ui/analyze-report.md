# Specification Analysis Report — 005-neutral-minimal-ui

> G3 `/speckit-analyze` 结果（2026-12-02）。输入：spec（含 Clarifications）、plan、research、data-model、contracts、quickstart、tasks；事实源 `.sdd/requirements.md`（FR-036~041/SC-019~022/NFR-013/014）、architecture、ADR-010、testing-standards v1.6.0、constitution v1.0.0。
> 前置自检（R-GAT-04）：已完成 data-model/contracts 引用与 FR/SC 编号语义校验；发现的 6 项任务问题已在 G3 前回源修正（见 §Pre-check），以下为最终状态。

## Findings（最终）

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|---|---|---|---|---|---|
| — | — | — | — | 无 CRITICAL / HIGH / MEDIUM 未决项 | — |

### Pre-check corrections（G3 前已修正，非未决）

| # | 问题 | 修正 |
|---|---|---|
| F1 | tasks 缺少 `HomeSuggestion`/`SettingsModalState`/`PreviewStatusMeta` 的 `data-model.md §4.2/§4.3/§4.4` 字段引用（约束字段引用覆盖） | T005/T031/T021 增补显式引用与字段名 |
| F2 | `CreateScratchWorkspaceResult` 缺少 `data-model.md §3.1` 引用 | T001 增补 §1/§3.1 |
| F3 | T020 在设置模态实现前更新 settings 视觉测试（任务顺序冲突） | 移除 T020 的 settings-visual；保留 T035 |
| F4 | T030 与 T006 测试范围重复 | T030 改为 IPC/兼容边界（legacy 回退/错误映射/不删目录） |
| F5 | T039 让 builder 写 acceptance-matrix（auditor 职责） | 改为截图清单 manifest；矩阵由 auditor 终审 |
| F6 | 缺少 ChatHeader 移除/模型徽标移除、图片状态栏、深色预留、长文本省略、无 Qoder 素材的明确任务 | T008/T021/T003/T037/T036 增补 |

## Coverage Summary

| Requirement | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-036 | ✅ | T003/T008/T015/T016/T017/T018/T019/T020/T036 | 中性 tokens/壳层/状态/组件/可访问性 |
| FR-037 | ✅ | T004/T021/T022/T023/T024/T025/T037 | 四栏/断点/覆盖树/<1000/状态栏 |
| FR-038 | ✅ | T031/T032/T033/T034/T035 | 设置模态/Provider/入口/小窗 |
| FR-039 | ✅ | T009/T011/T012/T013/T014/T018 | 主页/启动/发送/Composer |
| FR-040 | ✅ | T006/T007/T010/T026/T027/T028/T029/T030 | scratch 服务/聚合/切换器/边界 |
| FR-041 | ✅ | T015/T016/T017/T018/T019/T020/T021/T023/T031/T032/T036 | 组件重样式与状态保持 |
| SC-019 | ✅ | T020/T024/T036/T039 | 视觉/截图/对比度 |
| SC-020 | ✅ | T022/T024/T037 | 断点/预览/降级 |
| SC-021 | ✅ | T031/T032/T033/T034/T035 | 设置 |
| SC-022 | ✅ | T011/T012/T013/T014/T026/T027/T028/T029/T038 | 主页/scratch/性能 |
| NFR-013 | ✅ | T003/T036 | WCAG/reduced-motion/字体 |
| NFR-014 | ✅ | T004/T022/T024/T037 | 布局底线/无破版 |

## Constrained-Field Coverage

| Field (`Entity.field`) | Canonical Location | Implementing Task IDs | Coverage / Consistency Notes |
|---|---|---|---|
| `ScratchWorkspaceRef.path/.scratchId/.createdAt/.lastOpenedAt` | data-model §2.1 | T001/T006 | 引用一致；T001 §1/§2.1，T006 §2.1 |
| `WorkspaceStateView.scratchWorkspaces` | data-model §2.3 | T001/T007 | 共享类型/IPC/preload 一致 |
| `CreateScratchWorkspaceResult.state/.workspace` | data-model §3.1 | T001/T007 | 响应契约一致 |
| `WorkbenchLayout.sidebarMode/contextOpen/previewWidth/fileTreeMode/canPreview` | data-model §4.1 | T004/T008/T022 | 纯函数与 data-* 一致 |
| `HomeSuggestion.id/title/description/icon` | data-model §4.2 | T005/T011 | 引用一致 |
| `SettingsModalState.open/activeTab` | data-model §4.3 | T031 | 引用一致 |
| `PreviewStatusMeta.language/encoding/eol/readOnly` | data-model §4.4 | T021 | 引用一致 |

## Constitution Alignment

- I 证据驱动：PASS（SC/截图/原始输出；批次报告）
- II 单一事实源：PASS（FR/SC 与 .sdd 一致；无 LOCAL-* 占用）
- III 评审门/独立审计：PASS（门①/②已通过；G1/G2/G3 留痕）
- IV 分层测试/闭包：PASS（testing-standards v1.6.0；E2E 全套仅终局）
- V 真实环境验收：PASS（真实 Electron/引擎；截图矩阵）
- VI 质量与反脆弱：PASS（测试修改声明非削弱；无固定数量断言）
- VII UX/性能：PASS（WCAG/断点/性能量化）
- VIII 简单性：PASS（无新依赖；scratch 索引最小实现）
- IX 上游绑定：PASS（会话由 opencode 管理；不改协议）
- 项目条款：PASS（PII/安全/单机边界）

**Constitution Issues**: 无。

## Unmapped Tasks

无（40 任务均映射至 FR/SC/NFR 或基础设施）。

## Metrics

- Total Requirements: 12（FR 6 / SC 4 / NFR 2）
- Total Tasks: 40（8 批 × 5）
- Coverage: 100%
- Ambiguity Count: 0
- Duplication Count: 0（F4 已消重）
- Critical Issues: 0
- High Issues: 0
- Medium Issues: 0

## Next Actions

- 0 CRITICAL / 0 HIGH → 可进入 `/speckit-implement`。
- 实现按 tasks.md Batch Plan B1–B8 派发；每批重新调用 Skill 工具，批次 L1+闭包 L2，E2E 仅定向；converge 终局全套一次。

---

## 迭代分析（2026-12-03，UX backlog T056–T064）

> 输入：迭代 spec（Story 6/LOCAL-UI-001..006/Clarifications 2026-12-03）、plan 迭代段、research R14、data-model §7、contracts/ui-contract §6、quickstart §6、tasks Phase 13；事实源 `.sdd` FR-036/037/038/039 修订、testing-standards v1.7.0、constitution v1.0.0。
> 前置自检（R-GAT-04）：data-model 无新增/修改字段（无字段引用义务）；LOCAL-UI-* 未占用全局 FR/SC 编号；契约/测试/文案术语已同步（工作区文件、Riccon Agent · 默认、模型/可用模型、版本失败隐藏）。

### Findings（迭代）

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|---|---|---|---|---|---|
| — | — | — | — | 无 CRITICAL / HIGH / MEDIUM 未决项 | — |

### Pre-check corrections（G3 前修正，非未决）

| # | 问题 | 修正 |
|---|---|---|
| F7 | T058 未说明 chip 固定文案后 `describeHomeModel` 的去留 | T058 增补「如不再使用则移除，避免死代码」 |
| F8 | L2 无默认模型态在 spec/Clarifications 已定，任务未显式引用 | T058 引 FR-039(e)(f)；T062 覆盖 chip 断言；无模型发送禁用沿用既有 E2E |

### Coverage Summary（迭代）

| Requirement | Has Task? | Task IDs |
|---|---|---|
| FR-036(c) | Yes | T057/T062 |
| FR-037(h) | Yes | T061/T062 |
| FR-038(b) | Yes | T059/T060/T062 |
| FR-039(a) | Yes | T056/T062 |
| FR-039(e)(f) | Yes | T058/T062 |
| LOCAL-UI-001 | Yes | T056/T062/T064 |
| LOCAL-UI-002 | Yes | T057/T062 |
| LOCAL-UI-003 | Yes | T058/T062 |
| LOCAL-UI-004 | Yes | T059/T060/T062 |
| LOCAL-UI-005 | Yes | T061/T062 |
| LOCAL-UI-006 | Yes | T063 |

### Constrained-Field Coverage

不适用：`data-model.md §7` 明确迭代无新增/修改字段；`HomeSuggestion`/`SettingsModalState`/`WorkbenchLayout` 结构不变。

### Constitution Alignment

10/10 PASS（plan 迭代复评）；无 CRITICAL 冲突。

### Unmapped Tasks

无。

### Metrics（迭代）

- Total Requirements: 11（FR 子项 5 + LOCAL 6）
- Total Tasks: 9（T056–T064）
- Coverage: 100%
- Ambiguity Count: 0
- Duplication Count: 0
- Critical Issues: 0
- High Issues: 0

### Next Actions（迭代）

- 0 CRITICAL / 0 HIGH → 可派发 B13（T056–T060），随后 B14（T061–T064）。
- 每批重新调用 Skill 工具；批次 L1 全量 + L2 定向 + E2E 定向；converge 全套一次。
