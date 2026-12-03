# Quickstart — 005-neutral-minimal-ui

> 验证指南（非实现代码）。前置：仓库根 `D:\Development\riccon-studio`，Node 24，已安装依赖与引擎二进制（`npm run fetch:engine`）。所有命令在仓库根执行。

## 1. 静态检查与单测

```bash
npm run typecheck
npm run lint
npm run test:unit
```

预期：L0 0 error；L1 全绿（分母以批次报告为准）。

## 2. 本地运行

```bash
npm run dev -w @riccon/desktop
```

- 首次启动（清空 userData/XDG 或新用户目录）→ 主页显示问候 + 4 建议卡 + Composer。
- 无工作空间时发送消息 → 侧栏「最近」出现自动命名会话；切换器出现临时空间（显示标题）。

## 3. 手动验证清单

### A. 主页与 scratch（FR-039/040）

1. 启动 → 主页；上次会话未被自动打开。
2. 点击「解释这个代码库」→ 输入框填入标题并聚焦。
3. 发送 → 自动创建临时空间+会话；侧栏「最近」可见；切换器显示会话标题。
4. 重启 → 仍回主页；会话仍可打开。
5. 打开真实目录 → 侧栏仅显示该目录会话；切换回临时空间 → 仅显示临时会话。

### B. 四栏与断点（FR-037）

1. 打开工作空间并点击文件；调整窗口到 1920×1080 → 侧栏/会话/预览/文件树四栏同时可见，会话可输入。
2. 1280×800 → 文件树收起；点击顶栏面板开关 → 320 覆盖树出现，不遮会话；Esc 关闭。
3. 依次 1560/1464/1248 检查会话宽度与侧栏模式（见 contracts/ui-contract.md §2）。
4. 960×640 打开文件 → 预览被拒绝并提示；打开预览后缩到 <1000 → 预览自动关闭并提示。

### C. 设置模态（FR-038）

1. 侧栏底部齿轮 → 居中模态；应用菜单「设置」→ 同一模态。
2. 六项导航依次切换；模型页 Provider 认证方式仅出现一次；添加/删除凭证可用。
3. 1024×768 与 960×640 下模态内部滚动、无横向溢出；Esc 关闭。

### D. 视觉与可访问性（FR-036/041、NFR-013）

1. 对照 `.sdd` 方案 A 截图检查 tokens/圆角/阴影/状态胶囊。
2. 对比度探针：正文/次要文本 ≥4.5:1；状态不只靠颜色。
3. `prefers-reduced-motion` 下动效关闭；无外部字体/Qoder 素材。

## 4. E2E（终局/审计）

```bash
npm run test:e2e -w @riccon/desktop
```

- 新增 `e2e/neutral-ui.spec.ts`：主页/scratch/四栏断点/设置/覆盖树/<1000 拦截 + 截图。
- 受影响既有 spec：`us1-workspace-sessions`（重启回主页）、`us7-ui-ux`（顶栏/侧栏/布局）、`file-panel`（预览列/覆盖树）、`us8-models-usage`（设置模态）。
- 全套仅 converge 终局一次；实现期按批次跑定向。

## 5. 验收证据

- 截图：`.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/`（尺寸见 contracts/ui-contract.md §5）。
- 矩阵：`.sdd/features/005-neutral-minimal-ui/acceptance/acceptance-matrix.md`（FR-036~041/SC-019~022 全覆盖）。
- 检查 PII：截图/文本不得含用户名、home 路径、真实邮箱。

## 6. 迭代验证（2026-12-03，UX backlog）

### A. 视觉保真（M1/L1/L2/L3/L5）

1. 主页 1280×800：建议卡为 icon 居左 + 标题/描述右列；点击仍填入并聚焦（M1）。
2. 主页/会话：顶栏状态胶囊紧跟面包屑，面板开关在右侧（L1）。
3. 主页：提示位于输入卡下方；模型 chip 显示「Riccon Agent · 默认」且只读；无模型时发送禁用并显示引导（L2）。
4. 设置 1280×800：六项导航含图标，底部显示 `Riccon Studio v<版本>`；模型页标题「模型」；无「查看模型」按钮（L3）。
5. 文件预览 1920 四栏与 1280 覆盖层：右栏标题均为「工作区文件」（L5）。

### B. 不修防回归（L4/L6）

1. 会话行不出现新增时间/状态文案（002 语义）。
2. 1024 非预览：聊天 440、文件面板 320，无叠压（T050 行为保持）。

### C. 定向 E2E（批次）

```bash
npx playwright test e2e/neutral-ui.spec.ts e2e/us7-ui-ux.spec.ts e2e/us8-models-usage.spec.ts e2e/file-panel.spec.ts e2e/us1-shell-engine.spec.ts e2e/us3-update-privacy.spec.ts e2e/us4-permissions.spec.ts
```

- 全套仅 converge 终局一次；一次性失败复跑 ≥2 判定 flake/缺陷。
