# 004-workspace-file-panel — SDK/引擎文件 API 事实（门①材料）

- 日期：2026-12-02；SDK：`@opencode/client@2.4.3`（与内置引擎同协议）
- 方法：类型定义/协议路由/参考 demo/现有代码核查（非真实引擎运行）；标注「待复核」项在 plan 阶段用隔离真实引擎验证

## 1. 客户端文件 API（`client.file.*`）

证据：`node_modules/@opencode/client/dist/promise/generated/client.d.ts` L420-431

| 方法 | 输入 | 输出 |
|---|---|---|
| `file.list` | `{location?: {directory?: string}, path?: string}` | `{location: {directory}, data: FileSystemEntry[]}` |
| `file.find` | `{location?, query: string, type?: 'file'\|'directory', limit?: number}` | 同上（`FileSystemEntry[]`） |
| `file.read` | `{location?, path: string}` | `Uint8Array`（原始字节，无截断元数据） |

`FileSystemEntry = {path: RelativePath, type: 'file' | 'directory'}`，**无 size/mtime 字段**（`types.d.ts` L743-746）。

- `path` 为相对路径（RelativePath）；`location.directory` 为绝对路径（AbsolutePath 品牌类型）。
- `file.write/watch/unwatch` 属 experimental 且已标记 deprecated（client.d.ts L426-430），004 不使用。

## 2. HTTP 协议路由

证据：`node_modules/@opencode/protocol/dist/groups/fs.d.ts` / `fs.js` L29-59

- `GET /api/fs/list`（`path` 可选）
- `GET /api/fs/find`（`query`/`type`/`limit`）
- `GET /api/fs/read/*`（路径通配）
- `POST/DELETE /api/experimental/fs/watch|unwatch`、`POST /api/experimental/fs/write`（实验性，004 不用）
- 服务端可能返回 `ServiceUnavailableError` / `FileNotFoundError`（契约错误类型）。

## 3. 读取行为与截断

- `file.read` 返回**全量字节**，接口无 size 预检、无 Range、无截断标记。
- 参考 demo `D:\Development\opencode-demo\server\src\index.ts` L126-160：先 `file.read` 全量，再 `TextDecoder` 解码并 `slice(0, 200_000)`，自行标记 `truncated` → 产品层必须自建截断与提示。
- 结论：本地工作空间用 Node fs（stat + 有上限读取）避免大文件全量入内存；外部 server 模式只能全量读取后截断（限制需在 plan/UI 披露）。

## 4. 外部 server 模式含义

- 外部 server（FR-004）下文件位于服务端主机；本地 fs 不可用。
- 客户端只能经引擎 `file.list/read/find` 访问，`location.directory` 由 main 固定为活动工作空间路径。
- 该模式无 size/mtime 元数据（`FileSystemEntry` 无此字段）。

## 5. 文件变化事件

- `filesystem.changed` 事件存在，但 `apps/desktop/src/main/chat/event-bridge.ts` L114-151 将其列入 `KNOWN_IGNORED_EVENT_TYPES`。
- 004 不订阅该事件（决策 18）；后续若做实时刷新需同步 shared 事件映射与测试。

## 6. 现有架构约束

- `renderer/files`：文件面板（浏览/预览/搜索），**只读，不提供编辑**（`.sdd/architecture.md` L53）。
- renderer 不直连引擎，所有能力经 main IPC（002 模式）；preload 白名单暴露。
- 右栏 340px（L139）；组件/视觉沿用暖纸 tokens（L143-188）。
- 002 spec 明确「文件浏览与终端分别留 004/M2」（`specs/002-workspace-chat-core/spec.md` L202/205）。

## 7. plan 阶段待真实引擎复核（R 项）

| # | 待复核 | 方法 |
|---|---|---|
| R1 | `file.list` 单层/排序/ignore 规则 | 隔离 XDG + 临时工作空间探针 |
| R2 | `file.find` 匹配语义、limit 默认、大小写 | 探针（构造文件名样本） |
| R3 | `file.read` 目录/不存在/超大文件错误形态与响应上限 | 探针（含 >10MB 文件） |
| R4 | 外部 server 模式 `location.directory` 解析 | 外部 server 探针（可用本机不同端口模拟） |
| R5 | 只读访问是否触发 permission | 探针（观察 permission 事件） |
| R6 | 读取期间文件被修改/删除的行为 | 探针（并发写） |
