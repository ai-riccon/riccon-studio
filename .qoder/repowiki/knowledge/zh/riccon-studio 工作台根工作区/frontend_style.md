## 概述

桌面端渲染进程 (`apps/desktop/src/renderer`) 采用「CSS 自定义属性设计令牌」+ **Ant Design v5** 组件主题的双源方案，实现布局与组件层的视觉一致性。

## 采用的系统与工具

- **React 19 + Vite** 构建，Electron 宿主（`electron-vite`）
- **Ant Design 5.29** 作为 UI 组件库，通过 `ConfigProvider` 注入 Theme
- **纯 CSS**（无 Sass/Less/Tailwind），所有自定义样式位于单文件 `styles.css`
- 设计令牌通过 `:root` CSS 变量集中声明

## 关键文件

| 路径 | 角色 |
|---|---|
| `apps/desktop/src/renderer/theme/tokens.css` | 唯一的设计令牌真源：色彩、字号、间距、圆角、动效、布局尺寸，全部以 `--ric-*` 前缀 |
| `apps/desktop/src/renderer/theme/theme.ts` | AntD Token 映射器，把 `RICCON_TOKENS` 常量转为 `antd` `ThemeConfig` |
| `apps/desktop/src/renderer/styles.css` | 业务组件 / 布局样式（BEM 风格），引用 `--ric-*` 变量 |
| `apps/desktop/src/renderer/main.tsx` | 应用根节点，通过 `<ConfigProvider locale={zhCN} theme={createRicconTheme()}>` 激活主题 |

## 架构约定

### 双层 tokens

1. **CSS 层**（`tokens.css`，注释指明是 layout 与 `.sdd/architecture.md §UI/UX 设计基线` 的唯一来源）：`--ric-canvas`、`--ric-accent`、`--ric-space-*`、`--ric-font-size-*`、`--ric-motion`、`--ric-topbar-height`、`--ric-sidebar-width`、`--ric-context-width` 等。
2. **AntD 层**（`theme.ts`）：导出常量 `RICCON_TOKENS` 与工厂函数 `createRicconTheme()`，将同一组色值映射到 AntD `colorPrimary` / `colorBgLayout` / `colorBorder` / `fontFamily` / `borderRadius` 等 token。

两者保持一对一同步——`theme.ts` 的注释写明了「CSS 变量 ↔ AntD token 的唯一映射」，且测试文件同时覆盖两套映射。

### 命名规范

- CSS 变量统一 `--ric-` 前缀；类名使用带 `ric-` 前缀的 BEM（如 `.ric-app`、`.ric-topbar`、`.ric-sidebar__title`、`.ric-status--ready`）。
- AntD 自定义组件在 `components` 配置中只覆盖必要字段（`Button.borderRadius`、`Drawer.colorBgElevated`、`Tabs.itemSelectedColor/inkBarColor`）。全局字体通过 `fontFamily` 设定。颜色仅由 `token.*` 字段驱动，不使用 CSS 类选择组件状态。

### 响应式策略

- 无媒体查询断点；`styles.css` 顶部注释定义了三栏工作台规则：顶栏 40px + 侧栏 288px / 对话 flex / 上下文 340px；1024–1279 折叠右栏、<1024 折叠侧栏。
- 实际断点在布局代码（如 `AppShell` 的状态逻辑）控制，`--ric-topbar-height`、`--ric-sidebar-rail-width` 等变量在 `tokens.css` 声明，配合 `prefers-reduced-motion: reduce` 将动效应为 `0ms`。

### 动效与无障碍

- 动效时间固定 `160ms ease-out`，默认通过 `--ric-motion` 提供，被媒体查询覆盖时归零。
- 全局 `*:focus-visible { outline: 2px solid var(--ric-accent); }` 确保键盘可达性。

### 设计基线约束

- 浅色暖纸基色（`#fbfaf5`）；明确声明「深色 tokens 预留（002 不实现）」。
- 仅使用系统字体栈（`-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif`），禁止引入外部字体。
- 不使用 Qoder 素材/logo/icon。

## 约束与检查

- `theme.test.ts` / `tokens.test.ts` 用 Vitest 断言 `createRicconTheme()` 返回的每个 `token` 字段都等于 `RICCON_TOKENS` 对应字段，并在 `tokens.test.ts` 中以字符串数组方式穷举校验 CSS 变量名集与 JS 常量集保持一致（`CSS_VAR_BY_TOKEN` 反向映射 + `toMatchObject` closeout check）——这保证了 TypeScript 编译期之后，运行时两套定义不会脱节。
- 主题切换不在当前版本实现（注释「深色 tokens 预留」）；`locale` 固定 `zhCN`。

## 依赖

`@ant-design/icons`、`@ant-design/v5-patch-for-react-19`、`antd` 在 `devDependencies` 中引入，渲染层通过 AntD `ConfigProvider` 消费主题。