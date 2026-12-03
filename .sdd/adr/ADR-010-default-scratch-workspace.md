# ADR-010 · 默认临时工作空间：按会话目录 + 独立索引 + 最近会话聚合

- **状态**：接受（门①通过 2026-12-02）
- **日期**：2026-12-02
- **决策者**：用户（005 grilling Q1/Q9/Q10/Q11/Q12）

## 背景

方案 A 主页为 ChatGPT 式：用户未选择工作目录时也应能直接开始对话，并在侧栏「最近会话」看到历史。现有 `main/workspace` 只接受已存在目录（`resolveWorkspaceDirectory` 校验存在/可读/目录），无默认空间概念；`MAX_WORKSPACES=10` 用于真实最近工作空间。若把临时空间混入同一配额，会挤掉用户真实目录；若跨空间列出会话，又不能破坏「已选目录按目录聚合」的既有语义。

## 决策

1. **按会话的临时空间**：未选真实目录时，每个新会话创建 `<userData>/scratch/<YYYY-MM-DD>/<scratchId>`（scratchId 为 main 生成 UUID）。因引擎在目录关联后生成 sessionId，目录名使用 scratchId，并由 `activeSessionByWorkspace`/索引建立 scratchId→sessionId 映射；UI 展示会话标题。
2. **独立索引与配额**：scratch 条目存 `userData/scratch-workspaces.json`（`{path, scratchId, createdAt, lastOpenedAt}`），独立上限，不计入 `MAX_WORKSPACES`；移除复用 `workspaces:remove` 的语义（仅移除索引，不删除目录内容）。
3. **IPC 增补**：新增 `workspaces:createScratch`（创建目录 + 注册索引 + 设为活动）；`workspaces:getState` 返回 scratch 列表；现有 `workspaces:*` 其余契约不变。renderer 不直接触达 fs。
4. **Sidebar 聚合语义**：未选真实目录（含正在查看 scratch 会话）时，侧栏「最近」聚合所有 scratch 会话（按各目录引擎会话查询，展示标题）；已选真实目录时沿用 002 按活动目录过滤/分组。临时空间出现在工作空间切换器，显示会话标题、可移除、可重建。
5. **启动行为**：启动恢复活动工作空间与侧栏列表，但不自动打开上次会话（005 Q11-B）；主页为默认视图。
6. **PII**：scratch 绝对路径（userData 含本机用户名）不得在侧栏/切换器/上下文「来源」展示；显示标题/「临时工作空间」。验收使用非用户目录工作空间。

## 后果

- 新增本地面持久化与一个 IPC 通道，命中横切清单（IPC 契约/共享类型），L2 闭包加宽并在 converge 必查。
- `us1-workspace-sessions` 的「重启恢复选中会话」断言需改为「重启回主页、列表仍在、可手动打开」，须声明非削弱理由。
- 跨空间 scratch 聚合是新增读取路径，需覆盖：无 scratch、1 个、多日期、移除中、目录缺失/引擎不可用降级。
- 目录不随索引移除而删除；后续如需清理策略另行立项（YAGNI）。
