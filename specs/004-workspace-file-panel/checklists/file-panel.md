# File Panel Checklist: 工作区文件面板（门②核对）

**Purpose**: 校验 FR-016/SC-008 的需求质量（完整性/清晰性/一致性/可测性/覆盖/边界），作为门②核对清单
**Created**: 2026-12-02
**Feature**: [spec.md](../spec.md) ｜ [plan.md](../plan.md) ｜ [contracts/ipc-contract.md](../contracts/ipc-contract.md)

**Note**: 本清单由 `/speckit-checklist` 生成，评审者（spec-lead + 用户复核）负责逐项判定与勾选。
**Review Ownership**: `[x]` 表示评审者确认该需求质量条目已满足；不代表实现完成。
**Marker Semantics**: `[x]` = 需求质量已满足；未勾选项须在门②前修正或书面豁免。

## Requirement Completeness

- [x] CHK001 入口与容器（右栏「工作区文件」视图、中央画布预览、菜单/快捷键、返回恢复）是否完整定义？[Completeness, Spec §FR-016(a)(c)]
- [x] CHK002 目录树加载/排序/隐藏/虚拟滚动/展开记忆是否定义？[Completeness, Spec §FR-016(b)]
- [x] CHK003 文本预览的编码、二进制判定、截断阈值与提示、行号是否定义？[Completeness, Spec §FR-016(d)]
- [x] CHK004 图片格式、大小上限、SVG 处理与超限状态是否定义？[Completeness, Spec §FR-016(e)]
- [x] CHK005 搜索范围、匹配语义、防抖、最小字符、结果上限、超限提示与清空恢复是否定义？[Completeness, Spec §FR-016(f)]
- [x] CHK006 右键菜单动作与「仅本地可用」动作的可见性是否定义？[Completeness, Spec §FR-016(g)]
- [x] CHK007 只读边界与禁止操作（编辑/新建/删除/重命名/写盘）是否明确？[Completeness, Spec §FR-016(g)/Out of Scope]
- [x] CHK008 刷新时机与工作空间切换的清空行为是否定义？[Completeness, Spec §FR-016(i)]
- [x] CHK009 外部 server 模式的能力范围与元数据限制是否定义？[Completeness, Spec §FR-016(j)]
- [x] CHK010 可访问性要求（键盘/Esc/焦点/对比度）是否覆盖文件面板与预览？[Completeness, Spec §FR-016(k)]

## Requirement Clarity

- [x] CHK011 256KB/10MB/50 条等阈值是否明确且单位一致？[Clarity, Spec §FR-016(d)(e)(f)]
- [x] CHK012 「已截断」提示的文案口径与本地/外部差异是否明确？[Clarity, Spec §FR-016(d)]
- [x] CHK013 树行是否展示大小/修改时间是否有明确结论？[Clarity, Clarifications]
- [x] CHK014 语法高亮与 Markdown 渲染是否明确结论？[Clarity, Clarifications]
- [x] CHK015 文件面板宽度与响应式断点是否明确？[Clarity, Spec §UI/UX Baseline]
- [x] CHK016 外部模式「无大小/修改时间」的界面表现是否明确？[Clarity, Spec §FR-016(j)]
- [x] CHK017 「复制路径」与「复制相对路径」的语义是否明确（绝对/相对口径）？[Clarity, Spec §FR-016(g)]

## Requirement Consistency

- [x] CHK018 spec 与 plan/contracts 的通道、类型与错误码是否一致？[Consistency, plan §架构设计/contracts]
- [x] CHK019 spec 与 architecture 的模块划分与只读边界是否一致？[Consistency, architecture]
- [x] CHK020 spec 与 testing-standards 的档位与闭包映射是否一致？[Consistency, testing-standards v1.5.0]
- [x] CHK021 截断/超限在本地与外部模式的行为差异是否一致且有说明？[Consistency, Spec §FR-016(j)]
- [x] CHK022 只读边界在 spec/plan/contracts 是否一致（无写通道）？[Consistency, contracts §安全边界]

## Acceptance Criteria Quality

- [x] CHK023 SC-008 是否为浏览/预览/搜索/安全/外部/UX 分别提供可测指标？[Measurability, Spec §SC-008]
- [x] CHK024 性能阈值是否说明测量环境与口径（本地引擎基线/外部模式差异）？[Measurability, Spec §SC-008/Assumptions]
- [x] CHK025 安全拒绝与零写操作是否可客观测量？[Measurability, Spec §SC-008]
- [x] CHK026 截图档位与 UX 阈值（0 CRITICAL/0 HIGH）是否明确？[Measurability, Spec §SC-008]

## Scenario Coverage

- [x] CHK027 主流程（浏览/预览/搜索/操作）是否覆盖？[Coverage, Spec §US1–US4]
- [x] CHK028 异常流（引擎不可用/文件消失/搜索失败/路径拒绝）是否覆盖？[Coverage, Spec §Edge Cases]
- [x] CHK029 空态与加载态是否覆盖？[Coverage, Spec §FR-016(i)/Edge Cases]
- [x] CHK030 并发/竞态（快速点击、过期响应、工作空间切换）是否覆盖？[Coverage, Spec §Edge Cases]

## Edge Case Coverage

- [x] CHK031 大目录、深层目录与大量搜索结果是否覆盖？[Edge Case, Spec §Edge Cases]
- [x] CHK032 非 UTF-8/二进制/SVG/超大图片是否覆盖？[Edge Case, Spec §FR-016(d)(e)]
- [x] CHK033 符号链接/绝对路径/`..`/盘符/UNC 是否覆盖？[Edge Case, Spec §FR-016(h)]
- [x] CHK034 文件在列表与读取之间被删除/修改是否覆盖？[Edge Case, Spec §Edge Cases]
- [x] CHK035 外部模式无元数据与大文件读取后判定是否覆盖？[Edge Case, Spec §FR-016(j)]

## Non-Functional Requirements

- [x] CHK036 安全/隐私（不落盘、不入日志/遥测、内容不外泄）是否明确？[NFR, Spec §FR-016(h)]
- [x] CHK037 目录/预览/搜索性能目标是否量化？[NFR, Spec §SC-008]
- [x] CHK038 可访问性与响应式是否明确并覆盖文件面板/预览？[NFR, Spec §FR-016(k)/UI Baseline]
- [x] CHK039 无新增依赖与无写操作是否符合 YAGNI/安全边界？[NFR, plan/Constitution Check]

## Dependencies & Assumptions

- [x] CHK040 外部模式依赖引擎文件 API 的限制是否记录并安排实现期探针？[Dependency, sdk-facts/research]
- [x] CHK041 E2E fixture 不触碰真实用户目录是否明确？[Assumption, Spec §Assumptions]
- [x] CHK042 引擎 `file.list/find/read` 待复核项是否在 plan 登记？[Dependency, research R1–R11/B1]
- [x] CHK043 活动工作空间来源与目录校验口径是否明确？[Dependency, plan §main/workspace]

## Ambiguities & Conflicts

- [x] CHK044 是否不存在未决 `[NEEDS CLARIFICATION]`？[Ambiguity]
- [x] CHK045 Qoder 截图参照的边界（仅布局/密度、不使用素材、不入库）是否明确？[Ambiguity, Spec §UI/UX Baseline]
- [x] CHK046 「目录树/列表」二选一是否已明确为目录树？[Ambiguity, Spec §FR-016(b)]
- [x] CHK047 「工作区文件」与既有上下文面板的切换关系是否明确？[Ambiguity, Spec §FR-016(a)]

## Notes

- 评审（2026-12-02，spec-lead）：47/47 通过（0 未勾选/0 豁免）。发现并回源修正 2 项：CHK017 复制路径语义（spec §FR-016(g) + data-model §1）；CHK030 会话切换与工作空间级面板一致性（spec Edge Cases）。
- 评审记录：见 `.sdd/features/004-workspace-file-panel/analyze-report.md`（G3）与门②材料；未勾选项须在门②前处置。
- 本清单只校验需求质量，不替代实现测试与验收。
