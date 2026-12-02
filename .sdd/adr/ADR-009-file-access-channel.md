# ADR-009 · 文件访问通道与安全边界：本地 fs + 引擎 fs API 混合、只读

- **状态**：接受
- **日期**：2026-12-02
- **决策者**：用户（门① design-decisions Q5 确认；sdk-facts 支撑）

## 背景

FR-016 需要浏览/预览/搜索工作空间文件。P1 同时存在两种运行形态：内置引擎（bundled）与外部 server（FR-004）。`@opencode/client@2.4.3` 的 `file.list/find/read` 可用，但 `file.read` 返回全量字节且无 size/mtime 元数据；本地 Node fs 可用 stat 预检并部分读取。需要同时满足性能、外部模式正确性与只读安全边界。

## 决策

1. **只读**：不提供写通道；不使用 `experimental.fs.write/watch`；不新建/删除/重命名。
2. **本地工作空间（bundled 模式）**：main 原生 fs——`readdir`/`stat`/有上限读取/`realpath` 复核；提供 size/mtime 并避免大文件全量入内存。
3. **外部 server 模式**：经引擎 `file.list/read/find`；`location.directory` 固定为活动工作空间；无 size/mtime，读取后截断。
4. **安全边界**：仅活动工作空间内相对路径；拒绝绝对路径/盘符/UNC/`..`/符号链接逃逸；文件内容不入日志/遥测；预览不落盘。
5. **统一契约**：renderer 只见 `files:*` IPC 与视图类型，不感知后端差异。

## 后果

- 双后端增加测试面：本地/引擎 fake 的 L1 + 路由 L2；在 plan/testing-standards 登记映射。
- 外部模式大文件存在内存/延迟风险，需在 UI 说明并在 plan 登记；后续云工作空间（P2）可复用引擎后端。
- 只读边界明确：编辑能力由 agent/系统编辑器承担（架构非目标 ⑤）。
