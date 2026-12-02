# Model & Usage Checklist: 模型配置与用量（003）

**Purpose**: 验证 003 需求与设计的质量（凭证安全/事件映射/OAuth 状态机/默认模型回退/切换竞态/用量收敛/E2E 口径）
**Created**: 2026-12-02
**Feature**: [spec.md](../spec.md)

**Note**: 本清单为需求质量评审工件，由 `/speckit-checklist` 生成；`[x]` 表示评审者确认该需求质量项满足，不代表实现完成。
**Review Ownership**: reviewer-owned；勾选权属 spec-lead/用户，builder 不得修改。

## Requirement Completeness

- [x] CHK001 四态（免认证/已连接/需认证/已禁用）是否覆盖全部 provider×integration 组合并定义优先规则？[Completeness, Spec §FR-014 / Clarifications 1]
- [x] CHK002 引擎支持的认证方式全集（key/oauth/external/command/env）是否都规定了本特性的处理方式（哪些可新增、哪些只读）？[Completeness, Gap]
- [x] CHK003 模型条目展示字段（能力/上下文窗口/价格档/状态）是否完整定义？[Completeness, Spec §FR-014]
- [x] CHK004 可选 Agent 的过滤规则（排除 subagent/hidden）是否明确？[Completeness, Gap, Spec §FR-015]
- [x] CHK005 OAuth 向导的全部状态（connect/pending/complete/failed/expired/cancel/重启放弃）是否覆盖？[Completeness, Clarifications 2]
- [x] CHK006 默认模型失效的回退路径与一次性提示是否定义？[Completeness, Spec §FR-015 / Clarifications 3]
- [x] CHK007 用量字段（cost、input/output/reasoning/cache 读写）与会话/消息两级是否完整？[Completeness, Spec §FR-017]
- [x] CHK008 同 provider 多凭证的激活语义是否定义？[Completeness, Spec US1]
- [x] CHK009 模型/Agent 切换的系统提示展示语义与名称来源是否定义？[Completeness, Spec §FR-015 / Plan R4]
- [x] CHK010 引擎不可用/目录拉取失败时设置页签与选择器的错误态是否定义？[Completeness, Spec Edge Cases]

## Requirement Clarity

- [x] CHK011 provider 四态推导规则是否可客观执行（输入→输出无歧义），且「已连接/免认证」文案区分明确？[Clarity, Clarifications 1]
- [x] CHK012 金额币种与显示精度是否量化？[Clarity, Clarifications 5]
- [x] CHK013 OAuth 轮询间隔/超时的量化口径是否在设计产物中可查？[Clarity, data-model §常量]
- [x] CHK014 「仅影响后续消息」是否明确排除历史回溯与用量重算？[Clarity, Spec §FR-015]
- [x] CHK015 「模型可选」判定条件（enabled×认证×启用）是否单一无歧义？[Clarity, data-model §状态机]
- [x] CHK016 切换失败的回滚与「不写本地状态」是否明确？[Clarity, Clarifications 4]
- [x] CHK017 默认模型「不可用」判定与「保留原选择并标记」语义是否明确？[Clarity, Clarifications 3]
- [x] CHK018 「无会话临时选择」不写回默认设置的语义是否明确？[Clarity, Spec US2-4]

## Requirement Consistency

- [x] CHK019 spec 的 FR-014/015/017 是否与 .sdd 全局语义一致且未占用其他编号？[Consistency, R-GAT-08]
- [x] CHK020 事件映射扩展与 002 既有 ChatEvent 契约是否兼容（kind 扩展/可选字段，不破坏既有消费方）？[Consistency, Plan/Contracts]
- [x] CHK021 settings.defaultModel 扩展与既有 schema 迁移规则是否一致（不 bump schemaVersion）？[Consistency, Plan R3]
- [x] CHK022 四态、模型可选性与置灰规则是否跨 US1/US2 一致？[Consistency, Spec §FR-014/015]
- [x] CHK023 用量「事件覆盖+快照校正+无本地回退」与 002 快照体系是否一致？[Consistency, Clarifications 5]
- [x] CHK024 默认模型与临时选择在两个场景（有/无默认）中的优先级是否一致？[Consistency, Spec US2]
- [x] CHK025 OAuth 完成后的凭证创建/激活语义对 renderer 是否单一（不因引擎行为分叉）？[Consistency, Plan R2]

## Acceptance Criteria Quality

- [x] CHK026 SC-007 是否覆盖 FR-014/015/017 的全部可观察行为？[Acceptance Criteria, Spec §SC-007]
- [x] CHK027 脱敏要求是否可被客观验证（IPC 序列化断言）？[Measurability, Spec §FR-014 / Contracts]
- [x] CHK028 生成中禁用切换是否可客观验证（disabled+提示且不产生切换事件）？[Measurability, Spec §FR-015]
- [x] CHK029 用量实时性与快照一致性是否有可测口径？[Measurability, Spec §FR-017 / SC-007]
- [x] CHK030 性能目标是否量化且可测量（页签首载/切换往返/用量呈现）？[Measurability, Gap]

## Scenario Coverage

- [x] CHK031 主旅程（配置→默认→新建→切换→用量）是否逐步覆盖？[Coverage, Spec US1–US4]
- [x] CHK032 凭证删除/失效后进行中会话的使用场景是否定义？[Coverage, Spec Edge Cases]
- [x] CHK033 跨工作空间场景（全局配置生效、会话隔离）是否定义？[Coverage, Gap]
- [x] CHK034 引擎重启后的凭证/默认模型/切换状态保持是否覆盖？[Coverage, Spec Edge Cases]
- [x] CHK035 全部 provider 未认证/无可用模型的引导是否覆盖？[Coverage, Spec Edge Cases]

## Edge Case Coverage

- [x] CHK036 OAuth 并发（已有进行中 attempt）行为是否定义？[Edge Case, Clarifications 2]
- [x] CHK037 模型 deprecated/disabled 的展示与可选性是否定义？[Edge Case, Spec Edge Cases]
- [x] CHK038 切换请求瞬间目标失效（列表过期）的处理是否定义？[Edge Case, data-model §校验]
- [x] CHK039 用量事件丢失/断线的收敛是否定义？[Edge Case, Clarifications 5]
- [x] CHK040 极长名称/价格文本的截断是否定义？[Edge Case, Spec Edge Cases]

## Non-Functional Requirements

- [x] CHK041 凭证不泄露边界（IPC/日志/事件/界面）是否完整且可验证？[Security, Spec §FR-014 / NFR-003]
- [x] CHK042 可访问性与状态覆盖（键盘/焦点/不只依赖颜色）是否继承 002 基线？[NFR, Spec UI/UX Baseline]
- [x] CHK043 简体中文文案集中管理是否声明？[NFR, Spec Assumptions]

## Dependencies & Assumptions

- [x] CHK044 引擎托管凭证/连接状态的依赖是否声明？[Dependency, Spec Assumptions]
- [x] CHK045 OAuth 真实第三方不可 E2E 的替代验证策略是否声明？[Dependency, Spec Assumptions]
- [x] CHK046 credential E2E 的降级口径是否声明？[Assumption, Spec Assumptions / Q9]
- [x] CHK047 「不新增运行时依赖」是否声明？[Assumption, Plan Technical Context]

## Notes

- 生成态：全部未勾选（本清单由 /speckit-checklist 生成）。
- 复核记录见文件末尾（复核完成后追加）。

## 复核记录

- 2026-12-02 lead 复核：**47/47 通过，0 未勾选，0 豁免**。
- 发现并修正的缺口（均回源 spec，修正后勾选）：
  - CHK002：command/env 认证方式处理未规定 → FR-014 补充「仅展示状态与方式，不提供新增操作」。
  - CHK004：Agent 过滤规则未在 spec 明示 → FR-015 补充「排除 subagent 与 hidden」。
  - CHK033：跨工作空间场景未定义 → Edge Cases 补充「配置应用级跨空间生效；会话模型/Agent 会话级隔离」。
  - CHK030：性能目标未量化 → SC-007 补充「页签首载 ≤2s / 切换往返 ≤1s / 用量呈现 ≤500ms（本地引擎基线）」。
- 其余项依据 spec Clarifications（5 条）、plan R1–R7、data-model（状态机/校验）、contracts（脱敏断言）、.sdd testing-standards v1.3.0 确认满足。
- builder 不得修改本清单勾选状态（R-GAT-03）。
