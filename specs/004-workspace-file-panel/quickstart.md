# Quickstart — 004-workspace-file-panel

> 验证目标：证明 SC-008（浏览/预览/搜索/截断）在真实 Electron + 真实引擎下成立。
> 详细契约见 [contracts/ipc-contract.md](./contracts/ipc-contract.md)，数据结构见 [data-model.md](./data-model.md)。

## 前置

- 已安装 Node 24 / npm；仓库依赖已安装（`npm install`）。
- 引擎二进制按 001 约定已就绪（或使用现有 E2E 隔离设施）。
- 测试使用仓库内 fixture 工作空间，不触碰真实用户目录。

## 构建与静态检查

```bash
npm run typecheck
npm run lint
npm run test:unit
```

预期：全部通过；`files:*` 契约常量与编译期断言无报错。

## 自动化验证（实现期/终局）

```bash
# L2：IPC 契约 + 文件服务集成（定向选择集）
npx vitest run --config vitest.integration.config.ts apps/desktop/src/main/ipc/__tests__/files.test.ts apps/desktop/src/main/files/__tests__

# L5（仅终局/被指派时）：真实 Electron + 真实引擎
npx playwright test apps/desktop/e2e/file-panel.spec.ts
```

预期：
- L2 覆盖路径越界、活动工作空间校验、本地/外部路由、截断、二进制、图片超限。
- L5 覆盖 SC-008 全部行为，并产出截图到 `.sdd/features/004-workspace-file-panel/acceptance/screenshots/`。

## 手工验收路径

1. 启动应用并打开 fixture 工作空间。
2. 使用菜单「打开工作区文件」或 `Ctrl+Shift+E` 打开右栏「工作区文件」视图；确认根目录第一层可见、目录优先排序、`.git`/`node_modules` 不显示。
3. 展开 `a/b/c` 深层目录；确认懒加载、折叠/展开状态保留。
4. 点击 ≤256KB 文本文件：中央画布显示面包屑 + 行号 + 内容；返回后对话与滚动位置恢复。
5. 点击 >256KB 文本：显示前 256KB 与「已截断」提示（本地含总大小）。
6. 点击 PNG：图片内嵌显示；点击二进制文件：显示类型/大小与说明，「用系统应用打开」可用（本地）。
7. 在「筛选文件…」输入唯一文件名样本：结果 ≤50、平铺相对路径；清空恢复树；构造 >50 匹配时显示「仅显示前 50 条」提示。
8. 右键文件：复制路径/复制相对路径可用；本地模式在资源管理器中显示/系统打开可用；确认无编辑/新建/删除/重命名入口。
9. 切换到另一工作空间：预览关闭、树重载、不残留上一空间内容。
10. 外部 server 模式（若环境可用）：浏览/预览/搜索可用；不显示大小/修改时间；引擎断开时显示错误 + 重试。

## 证据要求

- 截图 1280×800（文件面板 + 文本预览 + 图片预览 + 搜索）与 1024×768（折叠态）入库；
- UX checklist 0 CRITICAL/0 HIGH；
- 每项检查点标注命令/截图路径，供验收矩阵引用。
