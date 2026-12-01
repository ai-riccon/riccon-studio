# Chat Core Requirements Checklist: 工作空间与会话聊天核心（002）

**Purpose**: 验证 002 需求/设计产物的完整性、清晰性、一致性与可验证性，重点覆盖事件归并、重连恢复、权限、性能、附件与 IPC 安全。
**Created**: 2026-12-02
**Feature**: [spec.md](../spec.md) · [plan.md](../plan.md) · [data-model.md](../data-model.md) · [contracts/ipc-contract.md](../contracts/ipc-contract.md)

**Note**: 本清单是 reviewer-owned 的需求质量评审产物；`[x]` 仅表示需求质量项已评审满足，不代表实现完成。
**Review Ownership**: reviewer 决定勾选；`/speckit-implement` 只读取状态、不修改标记。

## Requirement Completeness

- [x] CHK001 Are all event families that affect rendering (text/reasoning/tool/step/system/file/session/permission) enumerated with their display semantics? [Completeness, Spec §FR-008/009/010]
- [x] CHK002 Is the authoritative generation-terminal signal explicitly specified, including the 2.4.3 fact that `session.idle` does not fire? [Completeness, Spec §FR-009, Research R6]
- [x] CHK003 Are loading/empty/error states defined for every async surface (workspace list, session list, messages, permissions, connection)? [Coverage, Spec §US1/US2/US4/US5]
- [x] CHK004 Are all permission request fields (action/resources/message/source) and all three decisions specified with their resulting behavior? [Completeness, Spec §FR-013]
- [x] CHK005 Are saved "always" rules scoped, listed, and revocable with post-revoke re-ask behavior specified? [Completeness, Spec §FR-013, Data Model §SavedPermissionView]
- [x] CHK006 Are attachment limits (count, per-file size, workspace boundary) and their user-facing rejection behavior specified? [Completeness, Spec §FR-031, Clarifications Q5]
- [x] CHK007 Is the reconnect snapshot refresh scope fully enumerated (session list, current messages, pending permissions, running status)? [Completeness, Spec §FR-018, Clarifications Q2]
- [x] CHK008 Are session search, archived visibility, ordering, and archived/current selection transitions specified? [Completeness, Spec §FR-006/007, Clarifications Q3]
- [x] CHK009 Is restart restoration behavior specified for missing workspace and missing/archived selected session? [Completeness, Clarifications Q4]

## Requirement Clarity

- [x] CHK010 Are "first streaming increment", "interrupt convergence", and "generation end" quantified with defined observation points? [Clarity, Spec §SC-005]
- [x] CHK011 Is the streaming idempotency key (session/message/ordinal) and duplicate/out-of-order handling unambiguous? [Clarity, Data Model §MessageView]
- [x] CHK012 Is the tool card state machine (`streaming → running → completed|error`) and error-summary requirement unambiguous? [Clarity, Spec §FR-010]
- [x] CHK013 Is "long session" defined with message count, initial page size, load direction, and input non-blocking criteria? [Clarity, Spec §FR-030/SC-013]
- [x] CHK014 Is the queue/steer behavior during generation specified, including the default delivery mode? [Ambiguity, Spec §FR-012/US3]
- [x] CHK015 Is the connection status taxonomy and retry/backoff policy (attempts, user actions) specified? [Clarity, Spec §FR-018, Plan §main/chat, Data Model §ChatConnectionState]
- [x] CHK016 Is the event batching contract (window, max size, ordering, seq-gap handling) unambiguous? [Clarity, Contracts §chat:events]

## Requirement Consistency

- [x] CHK017 Do completion/refresh requirements align with the actual terminal events (`session.execution.succeeded/failed/interrupted`) rather than `session.idle`? [Consistency, Spec §FR-009, Research R6]
- [x] CHK018 Do permission requirements align with engine `permission.request.list` / `permission.saved.*` fields and project scoping? [Consistency, Spec §FR-013, Data Model]
- [x] CHK019 Do workspace/session filtering requirements align with engine directory-based session listing and archived filtering? [Consistency, Spec §FR-005/006, Plan]
- [x] CHK020 Are SC-005/SC-009/SC-013/SC-014/SC-015 each mapped to concrete FRs and observable outcomes? [Consistency, Spec §Success Criteria]
- [x] CHK021 Are local/global FR and SC IDs free of collisions after the G1 correction? [Consistency, Clarifications Q1]

## Acceptance Criteria Quality

- [x] CHK022 Can "first increment ≤1s" and "event→UI ≤500ms" be measured with defined start/end points and environment? [Measurability, Spec §SC-005/NFR-001]
- [x] CHK023 Can permission card latency and 100% decision delivery be objectively measured? [Measurability, Spec §SC-014]
- [x] CHK024 Can "1000 messages open within 2s and input not blocked" be measured with a defined seed and environment? [Measurability, Spec §SC-013, Research R10]
- [x] CHK025 Can "disconnect visible ≤1s / snapshot complete ≤10s" be induced and measured deterministically? [Measurability, Spec §SC-009]
- [x] CHK026 Can attachment success and boundary rejection be verified for every stated limit? [Measurability, Spec §SC-015/FR-031]

## Scenario & Edge Case Coverage

- [x] CHK027 Are concurrent scenarios covered: permission while generating, switching sessions while streaming, archiving the selected session? [Coverage, Spec §Edge Cases]
- [x] CHK028 Is cross-workspace pending-permission visibility explicitly specified or explicitly excluded? [Gap, Spec §FR-013/Edge Cases]
- [x] CHK029 Are unknown/new event types and malformed payloads covered with safe-ignore and diagnostic requirements? [Coverage, Spec §FR-032]
- [x] CHK030 Are engine restart and SSE disconnect distinguished in recovery expectations? [Coverage, Spec §FR-018, Research R6]
- [x] CHK031 Are concurrent deletion/permission-already-handled races covered with refresh-and-notify behavior? [Coverage, Spec §Edge Cases]

## Non-Functional & Security

- [x] CHK032 Are secret isolation and IPC whitelist requirements explicit (no engine URL/password/secret in renderer payloads or logs)? [Security, NFR-002/003, Contracts]
- [x] CHK033 Is the attachment path boundary requirement explicit (workspace-scoped, regular file, no arbitrary filesystem access)? [Security, Spec §FR-031, Research R7]
- [x] CHK034 Are diagnostic logging requirements for unknown events (content, location, rate/retention) specified? [NFR, Spec §FR-032, Plan]
- [x] CHK035 Are performance assumptions (Windows x64, local engine, no network model) documented as validation preconditions? [Assumption, Spec §NFR-001, Quickstart]

## Dependencies & Assumptions

- [x] CHK036 Are new UI dependencies justified with version/React 19 compatibility and raw-HTML prohibition? [Dependency, Research R4/R5]
- [x] CHK037 Is the E2E strategy explicit that the real engine is tested and only the model upstream is mocked, including provider warm-up? [Dependency, Research R6, Testing Standards]
- [x] CHK038 Is the 1000-message seed strategy validated or given a documented fallback? [Assumption, Research R10]
- [x] CHK039 Is the attachment limit consistent with the engine's 20MiB per-item limit and documented type behavior? [Consistency, Spec §FR-031, Research R7]
- [x] CHK040 Is the session model/agent display/switch explicitly out of scope for 002? [Boundary, Spec §Assumptions]

## Review Disposition（2026-12-02，lead 核验）

- 40/40 项已逐项对照 spec/plan/data-model/contracts/research 核实并勾选；无用户豁免项。
- 回源修复：
  - CHK014：FR-012/US3 明确「生成中默认 queue，可切换 steer」。
  - CHK028：FR-013/Edge Cases 明确跨工作空间待处理权限角标；data-model/contracts 增加 `directory` 事件字段与按空间查询策略；`.sdd/requirements.md` 同步（FR-013）。
  - CHK029：FR-032 扩展为「未知类型或非法载荷」；映射函数防御性校验，不中断订阅。
  - CHK040：spec Assumptions/Key Entities 明确模型/Agent 字段保留但 002 不展示/不切换。
  - CHK022：plan 明确 SC-005/NFR-001 测量点；CHK034：诊断日志限频与滚动上限；CHK039：20MB 十进制 < 引擎 20MiB/项。
- 证据：spec Clarifications/FR-030~032、`.sdd/requirements.md` 变更记录（G2 行）、plan §性能/架构、data-model §附件/事件/连接。

## Notes

- 仅在需求质量评审确认后勾选 `[x]`；未解决项保持 `[ ]` 并在门②前处置（修正 spec/plan 或记录用户豁免）。
- 本清单与 `checklists/requirements.md`（spec 质量内置清单）生命周期独立。
- 关联证据：`research.md` R4/R5/R6、`contracts/ipc-contract.md`、`.sdd/testing-standards.md` v1.1.0。
