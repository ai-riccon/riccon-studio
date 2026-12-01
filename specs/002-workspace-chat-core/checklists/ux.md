# UX Requirements Checklist: Qoder 参照视觉与交互（002）

**Purpose**: 验证 002 的视觉基线、三栏布局、组件规范、响应式与可访问性需求是否完整、清晰、可验收。
**Created**: 2026-12-02
**Feature**: [spec.md](../spec.md) · [plan.md](../plan.md) · [.sdd/architecture.md §UI/UX 设计基线](../../../.sdd/architecture.md)

**Note**: 本清单是 reviewer-owned 的需求质量评审产物；`[x]` 仅表示需求质量项已评审满足，不代表实现完成。
**Review Ownership**: reviewer 决定勾选；`/speckit-implement` 只读取状态、不修改标记。

## Requirement Completeness

- [x] CHK001 Are the three columns and the content of each column explicitly specified? [Completeness, Spec §FR-034/US6]
- [x] CHK002 Are design tokens (canvas/topbar/sidebar/surface/bubble/text/border/accent/action) specified with values and usage? [Completeness, Architecture §UI/UX]
- [x] CHK003 Are component specs defined for sidebar, chat header, messages, tool cards, composer, context panel, permission card, and settings? [Completeness, Architecture §UI/UX]
- [x] CHK004 Are loading/empty/error/disabled/running states defined for every primary surface? [Completeness, Spec §FR-035/US6]
- [x] CHK005 Is the right-panel section mapping (overview/permissions/tool activity/attachments/source) explicit? [Completeness, Spec §FR-034]
- [x] CHK006 Are sidebar bottom utilities and excluded Qoder-only areas (Quest/subagents/knowledge/Repo Wiki/sites/automation) explicitly stated? [Completeness, Spec §Assumptions]
- [x] CHK007 Are composer controls (attachment, queue/steer, send/stop, keyboard) and exclusions (model selector/approval mode) specified? [Completeness, Spec §FR-012/035/Assumptions]
- [x] CHK008 Are responsive breakpoints and collapse defaults specified for 1280/1024/960? [Completeness, Spec §FR-034, Architecture §UI/UX]
- [x] CHK009 Are typography, spacing, radius, shadow, and motion tokens specified? [Completeness, Architecture §UI/UX]
- [x] CHK010 Is the brand boundary explicit (riccon branding/accent; no Qoder logo or assets)? [Completeness, Spec §FR-033/Assumptions]

## Requirement Clarity

- [x] CHK011 Is "Qoder reference" quantified by concrete tokens/layout rather than an adjective? [Clarity, Architecture §UI/UX]
- [x] CHK012 Are flat assistant messages and right-aligned user bubbles measurable (max width, radius, colors)? [Clarity, Architecture §UI/UX]
- [x] CHK013 Are "visible focus" and "WCAG AA contrast" measurable/verifiable? [Clarity, Spec §FR-035]
- [x] CHK014 Are motion duration (≤200ms) and reduced-motion behavior specified? [Clarity, Spec §FR-035, Architecture §UI/UX]
- [x] CHK015 Is the light-theme-only scope explicit, with dark tokens reserved but not implemented? [Clarity, Spec §Assumptions]
- [x] CHK016 Is the scope of layout collapse memory (session-only, not persisted) explicit? [Clarity, Architecture §UI/UX]

## Requirement Consistency

- [x] CHK017 Do spec, plan, and architecture agree on column dimensions and breakpoints? [Consistency, Spec §FR-034, Plan §UI/UX, Architecture §UI/UX]
- [x] CHK018 Do spec, plan, and architecture agree on right-panel sections and excluded features? [Consistency]
- [x] CHK019 Are token names/values referenced consistently without conflicting copies? [Consistency, Architecture §UI/UX, Plan §UI/UX]
- [x] CHK020 Does the Qoder reference conflict with constitution VIII boundary honesty (no unimplemented entries)? [Consistency, Spec §Assumptions]

## Acceptance Criteria Quality

- [x] CHK021 Can SC-017 be objectively evaluated via UX checklist thresholds and three window sizes? [Measurability, Spec §SC-017]
- [x] CHK022 Can SC-018 be objectively evaluated for keyboard main flow, focus, and contrast? [Measurability, Spec §SC-018]
- [x] CHK023 Is the visual evidence set defined (1280/1024/960 screenshots + key states)? [Measurability, Plan §测试与证据]
- [x] CHK024 Is visual regression against the reference captured without committing Qoder assets? [Measurability/Brand, Spec §FR-033]

## Scenario & Edge Case Coverage

- [x] CHK025 Are long titles, high-DPI scaling, reduced-motion, and narrow-window cases covered? [Edge Case, Spec §Edge Cases]
- [x] CHK026 Are focus trap, Escape-close, and Tab-order requirements covered for overlays/panels? [Coverage, Spec §FR-035]
- [x] CHK027 Are color-only status and disabled-state requirements covered (icon + text, not color alone)? [Coverage, Spec §FR-035]
- [x] CHK028 Are settings/empty/error surfaces required to use the same tokens and components? [Coverage, Architecture §UI/UX]

## Dependencies & Assumptions

- [x] CHK029 Are icon/font dependencies documented (AntD icons/system fonts, no external brand assets)? [Dependency, Plan §Technical Context]
- [x] CHK030 Is the Qoder reference source documented (official docs + local screenshot not committed)? [Assumption, Architecture §UI/UX]

## Review Disposition（2026-12-02，lead 核验）

- 30/30 项已逐项对照 spec US6/FR-033~035/SC-017~018、plan §UI/UX、architecture §UI/UX 核实并勾选；无用户豁免项。
- 回源补强：
  - CHK006/CHK020：明确侧栏底部仅设置/帮助/关于/用户信息；Quest/子智能体/知识库/Repo Wiki/站点/自动化等不在 002 范围，避免暗示未实现能力。
  - CHK007：Composer 不提供模型切换/自动审批模式（003/后续），只保留附件/queue·steer/发送/停止。
  - CHK016：折叠状态仅当前会话记忆，不跨重启持久化。
  - CHK023：L5 证据集补充关键状态截图（empty/loading/error/permission/tool running）。
  - CHK029：图标显式声明 `@ant-design/icons@5.6.1`，字体使用系统栈，无外部品牌素材。
- 证据：spec US6/FR-033~035、`.sdd/architecture.md §UI/UX 设计基线`、plan §UI/UX 视觉系统、Qoder 实窗截图（本地参考不入库）+ 官方文档。

## Notes

- 仅在需求质量评审确认后勾选 `[x]`；未解决项保持 `[ ]` 并在门②前处置。
- 关联：`checklists/chat-core.md`（功能/可靠性 40 项）、`.sdd/templates/ux-checklist-template.md`（审计验收用）。
- 视觉参照：Qoder Desktop 实窗（本地截图不入库）+ 官方文档；不使用其 logo/素材。
