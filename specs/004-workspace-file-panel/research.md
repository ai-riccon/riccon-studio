# Research — 004-workspace-file-panel

> 输入：`sdk-facts.md`、`design-decisions.md`、`.sdd/architecture.md`、002/003 实现与测试基线。
> 结论均给出 Decision / Rationale / Alternatives；标注「实现期复核」的项在 B1 探针中验证，不阻塞门②。

## R1 · 文件树数据来源与懒加载

**Decision**: 目录条目统一经 `files:list` 获取；本地模式 Node `readdir(withFileTypes)`，外部模式 `client.file.list({location:{directory},path})`。每层独立加载、客户端缓存已加载层；目录优先 + 名称不区分大小写排序；隐藏 `.git`/`node_modules`。

**Rationale**: `file.list` 返回单层 `{path,type}`（sdk-facts §1）；懒加载避免全量遍历；客户端缓存满足展开/折叠不重拉。

**Alternatives**: 一次性递归构建完整树（大仓库不可接受）；仅本地 fs（外部模式失效）。

**实现期复核**: `file.list` 是否单层、是否自带 ignore 规则、排序（R1 探针）。

## R2 · 文件名搜索

**Decision**: 「筛选文件…」走 `files:find`：本地模式用 Node 递归文件名匹配（不读内容），外部模式 `client.file.find({location,query,limit:50})`；结果上限 50；命中 `.git`/`node_modules` 的路径客户端过滤；300ms 防抖、≥1 字符；客户端不二次改写匹配语义。

**Rationale**: FR-016 仅要求文件名搜索；`file.find` 无内容检索（memory 参考）；统一上限 50 保证结果可控与 SC-008 可验证。

**Alternatives**: 内容全文检索（引擎无能力，且安全/性能成本高）；仅客户端树内过滤（无法覆盖未展开目录）。

**实现期复核**: `file.find` 匹配语义/大小写/limit 默认（R2 探针）；E2E 使用唯一文件名样本，不依赖模糊规则。

## R3 · 文本读取、截断与二进制判定

**Decision**: 文本上限 256KB；本地模式 `stat` 预检后读取至多 256KB（`open/read` 或 `readFile` + slice）；外部模式 `file.read` 全量字节后截断。UTF-8 解码；首 8KB 含 NUL 或解码异常判二进制；预览带行号、不折行；不渲染 Markdown、不做语法高亮。

**Rationale**: `file.read` 返回全量字节、无 truncation 元数据（sdk-facts §3）；本地预检避免大文件内存峰值；256KB 与参考 demo 200k 字符同量级，覆盖常规源码。

**Alternatives**: 纯前端截断（大文件已全量入内存）；分页读取（引擎无 Range/offset API）。

**实现期复核**: `file.read` 对目录/不存在/超大文件的错误形态与响应上限（R3 探针）。

## R4 · 图片预览与 MIME

**Decision**: 按 magic bytes 识别 png/jpeg/gif/webp；上限 10MB；本地 stat 预检，外部读取后判定；超限/不支持显示类型/大小（本地）与说明；SVG 按文本处理，不渲染为图片；图片以 bytes 经 IPC 传递，renderer 生成 Blob URL 并在关闭时回收。

**Rationale**: 不信任扩展名；不渲染 SVG 避免脚本执行面；Blob URL 避免落盘。

**Alternatives**: 使用 `<img src=file://>`（Electron 安全/CSP 与外部模式不可行）；引入图片处理库（无必要，增加依赖）。

## R5 · 路径安全与工作空间边界

**Decision**: `files:*` 请求携带 `directory`（活动工作空间）与相对 `path`；main 校验 `directory` 等于当前活动工作空间 canonical path；路径守卫拒绝绝对路径/盘符/UNC/`..`；`resolve(root, rel)` 必须位于 root 内；本地后端 `realpath` 复核（符号链接逃逸拒绝）；外部后端固定 `location.directory`=root。

**Rationale**: 宪法安全条款 + NFR-003；002 附件已有 realpath 边界先例；外部模式路径由服务端解析，客户端仍保证相对路径。

**Alternatives**: 允许任意绝对路径（越权读文件）；只做字符串前缀校验（`..`/符号链接可绕过）。

## R6 · 本地 fs 与引擎 API 的路由

**Decision**: `main/files/service.ts` 注入 `getBackend()`：bundled 模式 → local backend（root=活动工作空间）；external 模式 → engine backend（`getConnection` + `@opencode/client`）。IPC 层不感知模式；错误统一 `FILE_*` RError。

**Rationale**: 外部模式文件在服务端，本地 fs 不可达；本地模式需要 size/mtime 与部分读取；统一服务接口降低 renderer 复杂度。

**Alternatives**: renderer 按模式分支（泄露实现细节、IPC 契约翻倍）；仅引擎 API（见 Complexity Tracking）。

## R7 · 预览视图与右栏交互

**Decision**: AppShell 右栏视图 `'context' | 'files'`；点击文件在中央画布打开预览视图（面包屑 + 行号），返回恢复对话与滚动位置；文件树保持可见；右栏宽度 360–400px；面板/预览状态仅会话内；`CmdOrCtrl+Shift+E` 与菜单「打开工作区文件」切换视图；Esc 返回/关闭。

**Rationale**: Qoder 实窗截图（用户 2026-12-02）与门① R3 修订；AppShell 已有右栏折叠与断点逻辑，增量扩展风险最小；不改三栏骨架。

**Alternatives**: 右栏内嵌预览（340px 不可读）；独立抽屉（与截图不一致，门①已改）。

## R8 · 刷新与并发

**Decision**: 手动刷新（打开面板/刷新按钮/切换工作空间）；工作空间切换清空树缓存与预览；请求携带序号，过期响应丢弃；快速连续点击仅展示最后一次；不订阅 `filesystem.changed`。

**Rationale**: SC-008 未要求实时；`filesystem.changed` 当前 KNOWN_IGNORED（sdk-facts §5）；序号防竞态保证 UX 一致。

**Alternatives**: 订阅事件自动刷新（扩事件映射与测试面，YAGNI）；轮询（资源浪费）。

## R9 · IPC 契约与错误码

**Decision**: 新增 5 个 invoke 通道：`files:list`、`files:read`、`files:find`、`files:reveal`、`files:open`；新增事件 `app:navigateFiles`；错误码：`FILE_INVALID_INPUT`、`FILE_PATH_DENIED`、`FILE_NOT_FOUND`、`FILE_UNSUPPORTED`、`FILE_ENGINE_UNAVAILABLE`（超限预览为成功载荷 `kind='too-large'`，不是错误）。`files:reveal/open` 仅本地模式可用，否则 `FILE_UNSUPPORTED`。

**Rationale**: 与 001/002/003 的 `IpcInvokeMap` 白名单模式一致；复制路径在 renderer 用 Clipboard API，无需 IPC；shell 动作必须经 main。

**Alternatives**: 单个 `files:request` 多态通道（类型弱化、白名单粒度粗）；renderer 直接调用 shell（禁止）。

## R10 · 测试与证据

**Decision**: L1 覆盖路径守卫/MIME/截断/local+engine backend（fake client）；L2 覆盖 IPC 契约与真实引擎冒烟；L5 使用仓库内 fixture（深层目录、>256KB 文本、PNG、二进制、搜索样本）覆盖 SC-008，并截图 1280×800 与 1024×768；测试档位更新到 `.sdd/testing-standards.md` v1.5.0。

**Rationale**: 宪法 IV/V；002/003 E2E 已有 fixture 工作空间模式可复用；真实引擎 file API 需冒烟验证（R1–R3）。

**Alternatives**: mock 引擎替代（违反真实环境验收）；真实用户目录（PII 风险，003 教训）。

## R11 · 只读与权限

**Decision**: 不使用 `experimental.fs.write/watch`；不触发 permission 审批；读取失败以错误态呈现；不将文件内容写入日志/遥测/剪贴板（除用户显式复制路径）。

**Rationale**: FR-016 只读；宪法安全条款；引擎 permission 面向 agent 工具，只读客户端读取不经过权限审批（实现期探针确认）。

**Alternatives**: 复用引擎 read tool（会触发权限/审计语义，不适合 UI 浏览）。

## 待实现期探针（B1）

| # | 探针 | 判定 |
|---|---|---|
| P1 | `file.list` 单层/排序/ignore | 与 R1 假设一致；否则调整客户端过滤/排序 |
| P2 | `file.find` 匹配/limit/大小写 | 结果满足 R2；否则调整查询与 E2E 样本 |
| P3 | `file.read` 错误形态/大文件 | 错误映射正确；大文件限制可接受 |
| P4 | 外部 server 模式 `location.directory` | 浏览/预览可用；无元数据符合预期 |
| P5 | 只读读取是否触发 permission | 不触发（预期） |
