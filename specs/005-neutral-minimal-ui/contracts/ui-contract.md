# UI Contract — 005-neutral-minimal-ui

> 供实现与 E2E 共用：断点数学、DOM 标记、状态与截图口径。视觉真源为 `.sdd/architecture.md` §UI/UX 设计基线（方案 A）。

## 1. 尺寸

| 元素 | 值 |
|---|---|
| 侧栏完整 / 窄轨 / 隐藏 | 264 / 48 / 0 |
| 顶栏 | 52 |
| 内容列 | max 720，居中 |
| 会话最小宽 | 640 |
| 预览 / 最小 / 文件树 | 560 / 360 / 320 |
| 上下文 / 收起轨 | 320 / 40 |
| 窗口最小 | 960×640 |
| 主页右栏默认 | 40 轨 |
| Composer 圆角 | 24 |
| 卡片圆角 | 14 |
| 模态 | 1024×640，max-width `calc(100vw-96px)`，max-height `calc(100vh-96px)` |

## 2. 断点（`computeWorkbenchLayout`）

| width | 预览态布局 | 断言 |
|---|---|---|
| `>=1784` | sidebar full + chat≥640 + preview 560 + tree column 320 | 四栏 DOM 同时可见 |
| `1560..1783` | sidebar full + chat≥736 + preview 560；tree hidden（可 overlay） | `data-file-tree-mode="hidden"` |
| `1464..1559` | sidebar full + chat 640–735 + preview 560 | chat 宽 ≥640 |
| `1248..1463` | sidebar rail 48 + chat≥640 + preview 560 | `data-layout-sidebar="rail"` |
| `1000..1247` | sidebar hidden + preview=`clamp(360,width-640,560)` + chat≥640 | `data-layout-sidebar="hidden"` |
| `<1000` | 禁止打开预览；已打开则关闭 | `data-preview-open="false"` |

- 非预览态：`>=1280` context 320；`1024..1279` context 40 轨；`<1024` sidebar hidden + context 40 轨。
- 主页：所有宽度 context 默认 40 轨，可展开。
- 边界值属于右侧区间（`>=`）；E2E 在 1784/1560/1464/1248/1000 各测一次。

## 3. DOM 标记（data-testid / data-*）

| 标记 | 位置 | 语义 |
|---|---|---|
| `data-testid="app-shell"` + `data-layout-sidebar` | AppShell root | `full/rail/hidden` |
| `data-preview-open` / `data-preview-width` | AppShell workarea | 预览开合与像素宽 |
| `data-file-tree-mode` | AppShell workarea | `column/overlay/hidden` |
| `data-testid="workbench-topbar"` | 顶栏 | 面包屑 + pill（左侧，紧跟面包屑）+ 面板开关（右侧） |
| `data-testid="session-status-pill"` | 顶栏 | 圆点 + 文案 + 计时 |
| `data-testid="home"` / `data-testid="suggestion-card"` | 主页 | 四卡；`data-suggestion-id` |
| `data-testid="home-composer"` | 主页 | Composer |
| `data-testid="settings-modal"` | 设置 | `role="dialog"` + `aria-label="设置"` |
| `data-testid="settings-nav"` | 设置 | 六项按钮 |
| `data-testid="file-tree-overlay"` | 覆盖树 | `role="dialog"` + aria-label |
| `data-testid="preview-statusbar"` | 预览 | 语言/编码/换行/只读 |
| `data-testid="scratch-workspace-item"` | 切换器 | 显示会话标题 |
| `data-testid="composer-stop"` / `composer-send` | Composer | busy 时仅 stop 可见 |
| `data-testid="chat-column"` | 会话列 | 宽度测量与可见性 |

- 既有测试 id（`workspace-item`/`session-item`/`permission-card`/`file-*`）保持不变；新增 id 用于本特性。
- 顶栏移除品牌/设置按钮：`ric-brand` 移入侧栏头部；旧选择器测试需更新（声明非削弱）。

## 4. 交互契约

- 建议卡点击：填入标题 + focus，不发送。
- 主页发送：无会话 → 建会话 → 发送；失败保留草稿。
- 流式态：圆形区仅 stop；Enter 按 queue/steer；排队/插话按钮保留。
- 覆盖树：面板开关打开；Esc/外点关闭；选中文件后关闭并刷新；焦点返回触发按钮。
- <1000 打开预览：拒绝 + toast；已打开缩窗：自动关闭 + toast。
- 设置：Esc/关闭释放焦点；左导航六项；Provider 认证方式仅一次。
- 状态胶囊：圆点 + 文案；不只靠颜色。

## 5. 截图契约

| 场景 | 尺寸 | 路径 |
|---|---|---|
| 主页 | 1280×800 | `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/home-1280.png` |
| 会话（含权限/工具/流式态） | 1280×800 | `chat-1280.png` |
| 设置模态 | 1280×800 | `settings-1280.png` |
| 文件四栏 | 1920×1080 | `files-1920.png` |
| 预览降级（1280，文件树收起） | 1280×800 | `files-1280.png` |
| 覆盖树 / <1000 拦截 | 1280×800 / 960×640 | `files-overlay-1280.png` / `preview-blocked-960.png` |

- Playwright `screenshot({ scale: 'css' })`；落盘后校验 PNG 宽高与 PII 关键词（用户名/home/邮箱）。
- 所有验收图入库；总预算 ≤100 张、≤20MB。

## 6. 迭代契约（2026-12-03，UX backlog）

- **顶栏顺序**: `ric-topbar__left` = [展开侧栏] + 面包屑 + 状态胶囊；`ric-topbar__actions` = 面板开关。DOM 顺序即视觉顺序。
- **主页建议卡**: 4 卡保持 button/`data-testid="suggestion-card"`；布局为 icon（30×30）居左 + 文本列（title/description）；padding 14×15、gap 11；计算样式误差 ≤1px（LOCAL-UI-001）。
- **Composer**: 提示文案位于输入卡下方、`composer-wrap` 内并居中；主页模型 chip `data-testid="home-model-chip"` 只读、文案固定「Riccon Agent · 默认」，无可用模型时不改文案（LOCAL-UI-003）。
- **设置**: `settings-nav` 六项含线性装饰图标（`aria-hidden`；映射见 plan 迭代段），按钮文本为可访问名；nav 底部 `Riccon Studio v<appVersion>`（失败隐藏）；模型页标题「模型」，模型列表标题「可用模型」；不新增「查看模型」入口（LOCAL-UI-004）。
- **文件面板标题**: 覆盖层 header 与常驻列 title/aria-label 为「工作区文件」；顶栏开关动作 aria-label 保持「切换文件树」；`FileTree` 内部 aria-label「工作区文件树」不变（LOCAL-UI-005）。
- **不修**: 会话行不新增时间/状态文案；1024 非预览聊天 440 维持（LOCAL-UI-006）。
- **截图**: 迭代证据落 `.sdd/features/005-neutral-minimal-ui/acceptance/iteration/`；1920 四栏沿用 `current.json.evidence.screenshot_width_exceptions`。
