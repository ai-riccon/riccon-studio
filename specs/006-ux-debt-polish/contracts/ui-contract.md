# UI Contract — 006-ux-debt-polish

> 仅 UI 行为契约；无 IPC/preload/shared 变更。契约以用户可观察行为 + 可断言信号表达。

## C1 · 切换提示（LOCAL-DEBT-001）

- 模型/Agent 切换系统消息渲染为居中行：`display:flex`；两侧各一条 1px 细线（`--ric-divider`）；文本 `--ric-text-secondary`、`--ric-font-size-meta`、不换行。
- 文本对比度 ≥4.5:1（对齐 005 NFR-013 AA 基线）。
- 1280/1024 视口下 0 溢出/重叠；不影响既有消息间距与其它消息类型。

**可断言信号**：DOM 保留 `data-testid="switch-notice"` 与 `__line`/`__text` 类；E2E 读取 computed style（flex/height/background）与对比度扫描。

## C2 · 模型选择器回退（LOCAL-DEBT-002）

- `value` 协议不变（`providerID::id`）；当目录未含当前引用时，可见文本 MUST 为 `id`（不含 `::` 与 provider 前缀）。
- 目录加载完成后显示展示名；busy/switching 禁用语义不变。

**可断言信号**：L1 渲染断言（空目录/已加载）；E2E 在目录未返回瞬间读取选择器文本（测试注入延迟或冷启动窗口）。

## C3 · 设置-模型页说明（LOCAL-DEBT-003）

- 说明 MUST 准确描述当前能力（Provider 凭证 + 模型列表 + 默认模型均在此页管理），不得出现「后续提供」式过时表述。

**可断言信号**：L1/设置组件文本断言不含过时句；E2E 设置页截图。

## C4 · 凭证提示合并（LOCAL-DEBT-004）

- 同文案提示 MUST 合并（固定 key `ric-credentials-saved`）；不同文案提示 MUST 独立显示，不互相吞没。

**可断言信号**：L1 断言 `message.success` 调用参数含 key；E2E 连续保存两次断言同文案提示节点 = 1。

## C5 · 预览头原生提示（LOCAL-DEBT-005）

- header `title` MUST 为 `体积 · 修改时间`（meta 为空则无 title）；>560px meta 照常显示；≤560px（含恰 560px）隐藏策略不变（005 基线）。

**可断言信号**：L1 `title` 属性断言；E2E 1024 展开文件面板读取 header title。

## C6 · 图片 fixture（LOCAL-DEBT-006）

- fixture MUST 为 32×32 不透明确定性 PNG；`naturalWidth>0` 既有断言保留；图片预览截图可辨识。

**可断言信号**：file-panel E2E 通过 + 本轮验收截图。
