# Specification Analysis Report — 004-workspace-file-panel

- 日期：2026-12-02；执行：spec-lead（`/speckit-analyze`，只读分析）
- 输入：`specs/004-workspace-file-panel/{spec,plan,research,data-model,tasks}.md` + `contracts/ipc-contract.md` + `quickstart.md` + `.sdd` 事实源/宪法/testing-standards v1.5.0
- 结论：**0 CRITICAL / 0 HIGH**；可进入实现。

## G3 前置自检与修复（分析前完成）

| ID | 类别 | 严重度 | 位置 | 摘要 | 处置 |
|---|---|---|---|---|---|
| F1 | Constrained-field citation | HIGH | tasks.md T013/T019 | `FilePanelState.query/.searchResults/.searchTruncated/.selectedPath` 未在实现任务中显式引用 | 已补入 T013/T019（修复后复检通过） |
| F2 | Inconsistency | MEDIUM | data-model §2、contracts、tasks T002/T007 | `FILE_TOO_LARGE` 错误码与 `kind='too-large'` 成功载荷语义冲突 | 已移除错误码（超限为成功载荷），契约/任务同步 |
| F3 | Inconsistency | MEDIUM | architecture 数据模型表 vs data-model | `FilePanelView.viewMode/previewTarget` 与 `FilePanelState.mode`/`FilePreviewState.target` 术语漂移 | architecture 已对齐 |
| F4 | Underspecification | MEDIUM | plan.md 源码树 | 缺少 `FileContextMenu.tsx`/`format.ts`（tasks 已引用） | plan 源码树已补 |
| F5 | Underspecification | MEDIUM | tasks T005/T006 | 未显式写过滤 `.git`/`node_modules`、limit 50、truncated、目录读取错误 | 已补入任务描述 |
| F6 | Clarity | LOW | tasks T002/T007 | 错误码仅写 `FILE_*`，未列精确集合 | 已列 5 个精确错误码 |
| F7 | Coverage | LOW | tasks T025 | 外部模式成功路径仅由后端单测覆盖 | T025 增补 fake engine backend 的成功路径与无元数据断言 |
| F8 | Clarity | LOW | tasks T015 | 未显式引用 `FilePreviewView.path/.name/.size/.modifiedAt` | 已补入 |

> 以上修复均落盘于对应产物；本报告为修复后的最终分析结果。

## 分析结果（最终）

未发现未解决的需求重复、歧义、矛盾、覆盖缺口或宪法违规。

## Coverage Summary Table

| Requirement Key | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-016(a) 入口与容器 | 是 | T002, T008, T009, T013 | 菜单/快捷键/右栏视图切换/预览视图 |
| FR-016(b) 文件树 | 是 | T005, T006, T011, T012 | 懒加载/排序/隐藏/虚拟滚动/展开记忆 |
| FR-016(c) 预览容器 | 是 | T009, T015, T017 | 面包屑/中央画布/返回恢复 |
| FR-016(d) 文本预览 | 是 | T003, T005, T006, T015 | UTF-8/二进制/256KB 截断/行号 |
| FR-016(e) 图片预览 | 是 | T003, T005, T006, T015 | png/jpeg/gif/webp/10MB/SVG 文本 |
| FR-016(f) 文件名搜索 | 是 | T005, T006, T019, T020 | file.find/≤50/防抖/超限提示 |
| FR-016(g) 操作辅助 | 是 | T010, T022, T023 | 复制路径/相对路径/资源管理器/系统打开 |
| FR-016(h) 只读与安全 | 是 | T003, T007, T023, T025 | 路径守卫/活动工作空间/无写 |
| FR-016(i) 刷新与状态 | 是 | T012, T016, T017, T025 | 手动刷新/空态/错误态/工作空间切换 |
| FR-016(j) 外部 server 模式 | 是 | T006, T023, T025 | 无元数据/读后截断/本地动作隐藏 |
| FR-016(k) 可访问性 | 是 | T011, T026 | 键盘/Esc/焦点/对比度 |
| FR-016(l) 视觉基线 | 是 | T026 | tokens/宽度/截图/UX checklist |
| SC-008（细化） | 是 | T014, T018, T021, T024, T025, T026, T027 | 浏览/预览/搜索/安全/外部/UX/性能 |
| NFR-003/008/011/012 | 是 | T010, T026, T027, T028 | 安全/中文文案/视觉/可访问性 |

## Constrained-Field Coverage

| Field (`Entity.field`) | Canonical Location | Implementing Task IDs | Coverage / Consistency Notes |
|---|---|---|---|
| `FileEntryView.path` / `.name` / `.type` | data-model §1 | T001, T005, T006, T011 | 一致；相对路径/展示名/file\|directory |
| `FileListResult.directory` / `.entries` | data-model §1 | T001, T005, T006, T007 | 根路径 `''`、已排序/过滤 |
| `FileFindResult.query` / `.entries` / `.truncated` | data-model §1 | T001, T005, T006, T019 | ≤50、超限标记 |
| `FilePreviewView.path` / `.name` / `.kind` / `.size` / `.modifiedAt` | data-model §1 | T001, T005, T006, T015 | 外部 size/modifiedAt=null |
| `FilePreviewView.text` / `.truncated` / `.encoding` | data-model §1 | T001, T005, T006, T015 | UTF-8、≤256KB |
| `FilePreviewView.mime` / `.bytes` | data-model §1 | T001, T005, T006, T015 | png/jpeg/gif/webp、≤10MB |
| `FilePreviewView.reason` / `.mimeHint` | data-model §1 | T001, T015 | 二进制/超限说明 |
| `FileTarget.directory` / `.path` | data-model §1 | T001, T007, T023 | 活动工作空间+相对路径 |
| `FileActionInput.action` | data-model §1 | T001, T022 | reveal\|open；仅本地 |
| `FilePanelState.mode` / `.expandedPaths` / `.childrenByPath` / `.loadingPaths` / `.query` / `.searchResults` / `.searchTruncated` / `.selectedPath` / `.error` | data-model §3 | T012, T013, T019 | 会话内内存；工作空间切换重置 |
| `FilePreviewState.status` / `.target` / `.preview` / `.error` / `.requestSeq` | data-model §3 | T016 | 生命周期/过期丢弃/Blob 回收 |
| 错误码 `FILE_INVALID_INPUT` / `FILE_PATH_DENIED` / `FILE_NOT_FOUND` / `FILE_UNSUPPORTED` / `FILE_ENGINE_UNAVAILABLE` | data-model §2 | T002, T007 | 契约测试覆盖；无 `FILE_TOO_LARGE` |

## Constitution Alignment Issues

无。Constitution Check 10/10 PASS（plan §Constitution Check；设计后复评同）。

## Unmapped Tasks

无。全部 28 个任务映射到 FR-016/SC-008 或宪法要求的验证/证据活动。

## Metrics

- Total Requirements: 6（FR-016、SC-008、NFR-003/008/011/012）
- Total Tasks: 28
- Coverage: 100%（6/6）
- Ambiguity Count: 0（G1 已收敛）
- Duplication Count: 0
- Critical Issues: 0
- High Issues: 0（前置自检的 1 项 HIGH 已修复并复检）
- Medium/Low: 7 项前置自检问题已全部处置（F2–F8）

## Next Actions

- 无 CRITICAL/HIGH 遗留，**可进入 `/speckit-implement`**。
- 实现期按 tasks.md 的 B1–B7 批次执行；B1 包含真实引擎探针 P1–P5（file.list/find/read 语义与错误形态），结果写入批次报告。
- 若探针推翻假设（如 file.list 非单层），按 tasks/plan 回源调整并重新核验，不在实现中静默偏离。

## Addendum（2026-12-02 20:10，B1 核验后）

- B1 观察闭环：`research.md` R9 已移除 `FILE_TOO_LARGE`（超限预览为成功载荷 `kind='too-large'`）；F2 修复覆盖 research。
- 计数更正：`checklists/requirements.md` 实际 16 项（16/16 全勾选）；此前记录 17/17 为笔误，不影响 G2/G3 结论。
- B1 独立核验：L1 683/683（desktop 599 + shared 84）、L2 6/6，与批次报告一致；范围/勾选/证据通过。
- B3 独立核验：L1 753/753、renderer 闭包 46/46、E2E US1 3/3；截图 3 张入库。
- B4 新增批准：D7 `FilePreviewState.imageUrl`（派生 Blob URL，data-model §3/task 覆盖表已回写）；D8 AppShell 预览头部责任迁移（集成测试保留返回断言，非削弱）；D9 E2E 截图失焦辅助。B4 独立核验：L1 779/779、renderer 闭包 72/72、E2E US2 2/2。
- B5 新增批准：D10 `FilePanelState.searching`（派生进行中状态，data-model §3/task 覆盖表已回写）；D11 替换 B3 过渡测试为 8 个更严格搜索用例（预期随任务推进，非削弱）。B5 独立核验：L1 792/792、renderer 闭包 85/85、E2E US3 3/3。
- B5 观察（converge 必查）：外部引擎 `file.find` 可能返回目录条目（本地仅文件），结果点击目录不打开预览；需裁决是否在搜索请求/结果中限定 `type='file'`。已记 risk_watch。
- B6 新增批准：最小接线（FileTree/FilePanel/App）、T023 源码零改动（D3 已实现，仅补测试）、既有测试扩展（不删除/弱化）、`.tsx` SSR 用例以 createElement 编写、开发期修复 2 处真实交互缺陷、E2E 关闭过渡同步点。B6 独立核验：L1 803/803、闭包 102/102、L2 7/7、E2E US4 1/1。
- B6 观察（converge 必查）：`files:open` 对目录未在 IPC 层拦截（UI 已隐藏；外壳动作仅本地）——B7 T025 或 converge 评估补 guard。已记 risk_watch。
- B7 新增批准：D13 `files:open` 目录 guard（`statPath` 注入；目录 `FILE_UNSUPPORTED`）、FileTree 文件打开由 onClick→onSelect（鼠标/键盘同一路径）、Esc 接线移至 App 容器（判定纯函数 `a11y.ts`）、容器查询 ≤560px 隐藏次级 meta、既有测试注入 `statPath`（签名适配，非削弱）、E2E 截图按 HEAD 恢复仅新增 us5。B7 独立核验：L1 827/827、闭包 176/176、L2 7/7、本特性 E2E 11/11、L4 build/启动探针 PASS、performance.json pass=true。
- B7 观察（converge 必查）：外部 server 模式仅 fake engine 单测（无真实外部 E2E）；`--ric-text-tertiary` 元信息对比度未纳入 AA 断言；1024 隐藏次级 meta 为响应式取舍。
