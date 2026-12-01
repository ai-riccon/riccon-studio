# Specification Analysis Report — 002 工作空间与会话聊天核心

**Date**: 2026-12-02 | **HEAD**: `ddbaefb`（tasks 提交后本地修正未提交） | **Scope**: spec.md / plan.md / tasks.md / data-model.md / contracts/ / research.md / quickstart.md / 三份 checklist / constitution

## Findings

| ID | Category | Severity | Location(s) | Summary | Recommendation | Status |
|---|---|---|---|---|---|---|
| H1 | Consistency / Ordering | HIGH | tasks.md T002/T042；US2–US5 E2E | mock provider 基座原计划在 Polish（T042）才完成，但 US2/US4/US5 的 E2E 更早依赖它 | T002 改为完整基座（text/tool_calls/usage/permissions+预热）；T042 仅做失败/中断/长文本场景扩展 | ✅ 已回源修正 |
| H2 | Coverage / Field citations | HIGH | tasks.md T007/T009/T011/T020/T021/T029/T030/T038 | 部分约束字段缺少精确 `data-model.md §Entity.field` 引用（SessionView.retry/projectID/createdAt、MessageView.id/createdAt、PermissionRequestView.createdAt/source、SavedPermissionView.id/action/createdAt/updatedAt、MAX/EVENT_BATCH/PAGE 常量） | 逐字段补精确引用；覆盖表同步 | ✅ 已回源修正 |
| M1 | Test tier / Consistency | MEDIUM | tasks.md T001；testing-standards §2 | 新增依赖命中 L4 横切清单，但 B1 未显式执行构建探针 | T001 验证加入 `npm run build -w @riccon/desktop`（B1 收口）；T045 保留 Polish 全量收口 | ✅ 已回源修正 |
| M2 | Dependency clarity | MEDIUM | tasks.md T001；plan.md Technical Context | `@ant-design/icons` 原为 antd 传递依赖，直接使用不应依赖传递路径 | 在 `apps/desktop/package.json` 显式声明 `@ant-design/icons@5.6.1` | ✅ 已回源修正 |
| L1 | Assumption / Risk | LOW | research.md R10；tasks.md T043 | 1000 条消息种子优先 `experimental.session.import`，其消息 JSON 形状尚未在 2.4.3 实跑验证 | T043 明确回退 synthetic 批量追加；B10 首批 spike 验证并记录；不影响当前 0C/0H | ⏳ 已在任务中登记 |
| L2 | Measurability / UX | LOW | spec.md SC-017；checklists/ux.md | “Qoder 参照视觉”主观性由 UX checklist 阈值（0C/0H，MEDIUM≤5）与三档截图约束 | 终局由 auditor 按 ux-checklist-template 评审；不接受无截图结论 | ✅ 已约束 |

**无 CRITICAL 发现。**

## Coverage Summary

| Requirement | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-005 工作空间 | ✅ | T009/T016/T017/T018 | 打开/最近/移除/切换/持久化 |
| FR-006 会话列表 | ✅ | T016/T017 | directory 过滤/搜索/排序 |
| FR-007 会话生命周期 | ✅ | T016/T018 | 新建/重命名/归档/删除/选中回退 |
| FR-008 消息历史 | ✅ | T020/T021/T022 | 多部分/角色/时间 |
| FR-009 流式渲染 | ✅ | T005/T011/T014/T023 | execution.* 终态 + 快照收敛 |
| FR-010 工具卡片 | ✅ | T022/T023 | 折叠/状态/错误摘要 |
| FR-011 中断 | ✅ | T020/T023 | interrupt + 收敛 |
| FR-012 Composer | ✅ | T025/T027 | 文本/附件/queue·steer/默认 queue |
| FR-013 权限 | ✅ | T029/T030/T031 | 三决策/规则撤销/跨空间角标 |
| FR-018 连接韧性 | ✅ | T011/T033/T034 | 状态机/重连/快照刷新 |
| FR-030 长会话 | ✅ | T021/T043 | cursor 分页 + 虚拟滚动 + 1000 条 E2E |
| FR-031 附件校验 | ✅ | T010/T026 | 数量/大小/工作空间边界 |
| FR-032 事件容错 | ✅ | T005/T011 | 未知/非法载荷静默 + 诊断日志 |
| FR-033 视觉基线 | ✅ | T013/T036/T037/T040 | 暖纸 tokens/统一组件/品牌边界 |
| FR-034 三栏工作台 | ✅ | T015/T038/T039 | 右栏 002 上下文 + 折叠 |
| FR-035 交互与可访问性 | ✅ | T039/T041 | 键盘/焦点/AA/reduced-motion |
| SC-004 | ✅ | T019 | US1 E2E |
| SC-005 | ✅ | T024 | US2 E2E |
| SC-009 | ✅ | T035 | US5 E2E |
| SC-013 | ✅ | T043 | 1000 条性能 E2E |
| SC-014 | ✅ | T032 | 权限时延/决策 E2E |
| SC-015 | ✅ | T028 | 附件成功/拦截 E2E |
| SC-016 | ✅ | T005/T011 | 单测+集成（注入未知事件） |
| SC-017 | ✅ | T041 | 三档截图 + UX checklist |
| SC-018 | ✅ | T041 | 键盘/焦点/对比度 |

**Coverage: 25/25 = 100%**

## Constrained-Field Coverage

| Field (`Entity.field`) | Canonical Location | Implementing Task IDs | Notes |
|---|---|---|---|
| WorkspaceRef.path/name/lastOpenedAt | data-model.md §WorkspaceRef | T009、T016、T018 | 校验/持久化/恢复 |
| UIState.activeWorkspacePath/activeSessionByWorkspace | data-model.md §UIState | T009、T016、T018 | 原子写 + 恢复回退 |
| SessionView.id/projectID/directory/createdAt/updatedAt/archived/retry/title/status | data-model.md §SessionView | T007、T016、T017、T018 | 引擎映射与列表状态 |
| MessageView.id/createdAt/role/parts/outcome/pending | data-model.md §MessageView | T007、T020、T021、T022、T027 | 历史与流式归并 |
| SessionMessagesWindow.items/oldestCursor/hasMore/lastStreamOrdinal | data-model.md §SessionMessagesWindow | T014、T020、T021、T023、T043 | 分页/幂等/长会话 |
| PermissionRequestView.id/sessionID/action/resources/message/source/createdAt | data-model.md §PermissionRequestView | T029、T030、T031、T038 | 卡片/角标/右栏 |
| SavedPermissionView.id/projectID/action/resource/createdAt/updatedAt | data-model.md §SavedPermissionView | T007、T029、T030 | 作用域/撤销 |
| AttachmentRef.path/name/size | data-model.md §AttachmentRef | T010、T025、T026、T038 | 校验/URI/展示 |
| ChatConnectionState.status/attempt/reconnected/error | data-model.md §ChatConnectionState | T008、T011、T033、T034 | 状态机/退避/恢复 |
| ChatEvent（全部变体） | data-model.md §ChatEvent | T005、T011、T014、T023、T031、T034 | 映射/批处理/消费 |
| 常量 MAX_* / PAGE_SIZE / EVENT_BATCH_* | data-model.md §常量 | T003、T009、T010、T011、T020、T026 | 单点定义、引用 |

## Constitution Alignment

- **II 单一事实源**：spec/plan/tasks 均引用 `.sdd/requirements.md`/`architecture.md`；无本地编号冲突（FR-030~035/SC-013~018 已回写）。PASS。
- **IX 上游绑定与薄业务层**：所有会话/消息/权限能力经 `@opencode/client`；无 fork/自研替代。PASS。
- **IV 分层测试与闭包**：B1 显式 L4；批次 L1+L2 闭包；终局 L3+L5 由 auditor。PASS。
- **V 真实环境验收**：E2E 真实 Electron + 真实 2.4.3 引擎；仅 mock 模型上游（research R6）。PASS。
- **VIII 简单性/边界诚实**：右栏仅 002 数据；排除 Quest/子智能体/知识库/Repo Wiki/站点/自动化与模型切换/自动审批。PASS。
- **VII UX 基线**：SC-017/018 + UX checklist + 三档截图。PASS。

## Unmapped Tasks

无。T045–T047 为 Polish/文档/验证，映射到测试标准与 quickstart；其余任务均映射到 FR/SC。

## Metrics

- Total requirements: 25（16 FR + 9 SC）
- Total tasks: 47
- Coverage: 100%
- Ambiguity count: 0 open（H1/H2/M1/M2 已回源修正）
- Duplication count: 0
- Critical issues: 0
- High issues: 0 open
- Medium issues: 0 open
- Low/open risks: 1（T043 导入种子形状，已设 fallback）

## Next Actions

**结论：0 CRITICAL / 0 HIGH，可进入实现。**

1. 建立实现基线（当前 HEAD 上运行 L0/L1/L2 并记录 `current.json.baseline`）。
2. 派发 B1（T001–T005）；批次收口含 L4 构建探针（依赖变更）。
3. B10 的 T043 先做 `experimental.session.import` spike；不可用即按任务回退 synthetic 并记录。
4. 不需再次运行 `/speckit-analyze`；后续 converge 追加任务后按需重跑。

---

## Round 2（2026-12-02 01:59，B1 核验后）

**输入**：spec/plan/tasks（T001–T005 [X]）/research/data-model/contracts/quickstart + checklists + constitution；B1 代码提交 `f240275`，核验 HEAD `512d4e6`，修正提交 `efbbe27`。

| ID | Category | Severity | Location(s) | Summary | Recommendation | Status |
|---|---|---|---|---|---|---|
| R2-1 | Consistency | LOW | data-model.md §ChatEvent.tool vs packages/shared/src/chat.ts | B1 实现 `ToolEvent.name: string`（允许空串），data-model 原写 `name?:string` | data-model 统一为 `name:string（允许空串，UI 占位）` | ✅ 已修正 |
| R2-2 | Coverage / planned | MEDIUM | tasks.md T007；contracts §错误契约 | `RErrorCode` 扩展未在 B1 范围，当前 `ChatConnectionState.error.code` 暂为 string | T007 写入边界已加入 `packages/shared/src/engine.ts` RErrorCode + 测试；B2 完成前不视为交付完成 | ✅ 已登记到 B2 |
| R2-3 | Risk | LOW | B1 报告；plan §L4 | L4 仅 build，未做 Electron 启动探针/打包 smoke | converge 必查打包 smoke；已入 `current.json.risk_watch` | ⏳ converge 必查 |

**Round 2 结论**：无 CRITICAL / HIGH；B1 落地与契约/数据模型一致（除已修正的 `ToolEvent.name` 表述）。B2 可继续接续实现（T006–T010）。

---

## Addendum（2026-12-02 04:05，B9 视觉审阅后）

- 新增 T048（B9 截图审阅 UX 修复：右栏折叠展开入口/长 system 文本折叠/连接横幅文案/滚动条细化），任务总数 47 → 48；B10 = T042–T044 + T048，B11 = T045–T047。
- 覆盖关系不变（T048 映射 FR-034/035/SC-017）；无 CRITICAL/HIGH 未决，仍可继续实现。
