# 安全与可靠性 Checklist: 桌面应用壳与引擎管理

**Purpose**: 验证本特性需求在引擎生命周期、更新安全、IPC 契约、凭证隐私、E2E 可测性、上游绑定合规与平台许可等域的质量（完整性/清晰度/一致性/可测性）
**Created**: 2026-12-01
**Feature**: [spec.md](../spec.md)

**Note**: 本清单由 `/speckit-checklist` 基于特性上下文生成，聚焦需求质量而非实现验证。
**Review Ownership**: 评审者所有；仅当评审者确认需求质量达标才可标 `[x]`。
**Marker Semantics**: `[x]` 表示需求质量项已评审满足，不代表实现完成。

## 引擎生命周期与故障恢复

- [x] CHK001 - 引擎"就绪"的判据与超时是否量化（探活方式、超时阈值）？ [Clarity, Spec FR-002/SC-001]
- [x] CHK002 - 引擎启动失败的重试策略（次数/间隔/终止条件）是否明确？ [Gap, Spec Edge Cases]
- [x] CHK003 - 第二客户端实例使用同一引擎时的复用语义（共享 vs 各自）是否定义？ [Clarity, Spec US1]
- [x] CHK004 - 引擎状态机各状态与转换条件是否完整定义？ [Completeness, data-model EngineRuntimeState]
- [x] CHK005 - 引擎异常退出的自动重启与手动重启界线是否明确？ [Ambiguity, Spec FR-002]
- [x] CHK006 - 更新/回滚失败的触发条件与用户可见状态是否定义？ [Completeness, Spec FR-003]

## 更新通道安全

- [x] CHK007 - 更新清单与包的传输与完整性校验要求（HTTPS 强制、SHA256、失败处置）是否完整？ [Completeness, Clarifications Q1]
- [x] CHK008 - 版本兼容谓词与清单 compatMin/Max 冲突时的裁决规则是否定义？ [Consistency, research R6]
- [x] CHK009 - mirror 更新源的 URL 校验与降级要求是否覆盖？ [Clarity, data-model AppSettings]
- [x] CHK010 - 客户端更新（electron-updater 通道）与引擎更新清单的镜像复制要求是否文档化？ [Gap, research R4]
- [x] CHK011 - 更新进行中应用退出/崩溃后的原子性与清理语义是否定义？ [Gap, Edge Cases]

## IPC 契约

- [x] CHK012 - 全部 IPC 调用与事件通道的请求/响应/错误类型是否定义完整？ [Completeness, contracts/ipc-contract.md]
- [x] CHK013 - 未注册通道的拒绝行为是否规范？ [Completeness, contracts §约束]
- [x] CHK014 - 敏感凭证在 IPC 边界的可见性约束（仅 hasSecret）是否明确？ [Clarity, contracts]
- [x] CHK015 - 错误契约的 action 枚举是否覆盖 FR-021 的全部建议动作？ [Consistency, Spec FR-021]

## 凭证与隐私

- [x] CHK016 - safeStorage 不可用时的凭证处理失败模式是否定义（禁止降级明文）？ [Gap, NFR-003]
- [x] CHK017 - 隐私同意状态的默认值与持久化要求是否一致？ [Consistency, data-model]
- [x] CHK018 - 崩溃日志的本地留存位置/范围/清理策略是否定义？ [Gap, Spec FR-020]

## E2E 可测性与隔离

- [x] CHK019 - SC-001 的计时口径（起止点）是否可执行？ [Clarity, Spec SC-001]
- [x] CHK020 - 更新强制 HTTPS 与 E2E mock 源（localhost）冲突的例外是否定义？ [Conflict, Clarifications Q1]
- [x] CHK021 - E2E 隔离要求（userData/XDG/端口/残留清理）是否完整？ [Completeness, quickstart]
- [x] CHK022 - 引擎恢复场景的故障注入手段是否明确？ [Clarity, Spec SC-002]
- [x] CHK023 - SC-004（单实例 10/10）与 SC-005（隐私默认）的验证方式是否可执行？ [Measurability, Spec SC-004/SC-005]
- [x] CHK024 - "用户可理解的错误文案"是否有客观可验证的构成要求？ [Measurability, Spec FR-021]

## 宪法 IX 与上游绑定

- [x] CHK025 - 与 opencode 的全部交互是否限定 SDK/HTTP 薄封装（无 fork/魔改）？ [Consistency, ADR-003/宪法 IX]
- [x] CHK026 - 上游版本兼容窗口对用户的影响是否在需求中显式声明？ [Completeness, Spec FR-003]

## 平台矩阵与许可

- [x] CHK027 - P1 Windows 基线与三平台投产目标的表述是否一致？ [Consistency, NFR-006]
- [x] CHK028 - opencode MIT 许可的随包版权/许可声明要求是否入档？ [Gap, research R1]
- [x] CHK029 - macOS 签名/公证作为投产前置条件是否显式记录？ [Gap, research R4]
- [x] CHK030 - 引擎二进制平台变体（baseline/musl）的选择规则是否定义或声明延后？ [Clarity, research R1]

## 边界与一致性

- [x] CHK031 - 外部 server 模式下引擎更新/回滚等管理操作的可用性是否定义？ [Gap, Edge Cases]
- [x] CHK032 - 多用户/远程桌面场景的数据与日志隔离要求是否与单实例范围一致？ [Consistency, Clarifications Q4]
- [x] CHK033 - 本特性"不含会话能力"与 002 特性的边界是否在 spec 中显式声明？ [Consistency, Spec Assumptions]

## Notes

- 评审者确认后勾选；未勾选项须在门②前逐一处置（修订 spec/plan 或书面豁免）
- `/speckit-implement` 读取勾选状态作为门禁，不得修改标记
- `checklists/requirements.md` 由 `/speckit-specify`、`/speckit-clarify` 维护，与本清单独立
