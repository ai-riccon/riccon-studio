# UX 评审：003-model-and-usage（HEAD 805396b，逐张截图评审）

- 评审范围：`acceptance/screenshots/` 28 张检查点 + 1 张历史探针；`acceptance/suite-output/` 10 张 L5a 原始（models/state/chat 三档）；对照 002 暖纸视觉基线（tokens/三栏/组件规范）
- 评审方法：逐张 Read 截图（含 1280/1024/960 三档与 loading/empty/error/disabled/success 状态），按 `.sdd/templates/ux-checklist-template.md` 六维评审；结论仅基于截图实际所见
- 评审人：spec-auditor（sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a）

## 问题清单

| # | severity | 维度 | 问题 | 证据截图 | 建议 |
|---|---|---|---|---|---|
| 1 | MEDIUM | A 布局 | 1024/960 档会话头部面包屑与模型/Agent 徽标重叠（长模型名时更明显：工作区名与「模型：…Agent：…」互相压字） | suite-output/chat-1024.png、chat-960.png；screenshots/FR-017-3.png | 头部三段 flex 收缩策略：crumbs `min-width:0`/标题可让位；徽标容器 `flex-wrap` 或窄窗隐藏工作区名；1280 不受影响 |
| 2 | MEDIUM | B 一致性 | 切换系统提示未实现设计要求的「细线居中」：当前为左对齐纯文本（无分隔线/居中） | screenshots/FR-015-7.png、FR-015-8.png；suite-output/chat-1024.png | 为 `.ric-switch-notice` 补样式：flex 居中 + 两侧细线（1px `--ric-divider`），文案小号次要色 |
| 3 | LOW | A 布局 | 头部两个徽标无间距/分隔符，呈「模型：EchoAgent：默认」 | screenshots/FR-015-7.png、FR-017-6.png 等 | 徽标容器 `gap:6px` 或中间加「·」分隔 |
| 4 | LOW | C 状态 | 重启后模型目录加载完成前，头部显示 id（echo）、Composer 显示原始值 `riccon-mock::echo`；随后恢复显示名（Echo） | screenshots/FR-017-5.png（瞬时）vs FR-017-6.png（完成） | 目录加载中显示占位/骨架或仅显示名称回退（不显示 `providerID::id`） |
| 5 | LOW | D 文案 | 模型页签说明「模型列表与默认模型在后续提供」已过时（同页签已提供，与下方列表矛盾） | screenshots/FR-014-1.png；suite-output/models-1280.png | 改为「管理 Provider 凭证、模型列表与默认模型」（lead 已判定 backlog，不阻断） |
| 6 | LOW | B 一致性 | 冷启动后切换提示回退显示 id（`已切换模型至 echo-b / 已切换 Agent 至 plan`），与常规展示名不一致（设计允许回退） | screenshots/FR-015-13.png | 目录加载完成后重算提示文本，或从会话快照缓存展示名 |
| 7 | LOW | B 一致性 | 连续新增两条凭证时两个相同「凭证已保存并激活」toast 叠加 | screenshots/FR-014-7.png | 相同文案 toast 去重（AntD message key）或合并提示 |

## 维度结论

- **A 视觉层级与布局**：设置抽屉（1280/1024/960）内容完整、无横向滚动（T050 修复生效）；模型列表长名省略+title 生效；问题 #1 头部重叠为唯一布局缺陷（MEDIUM）。
- **B 组件与交互一致性**：Provider 四态徽标（图标+文案）、凭证激活/删除、确认弹窗、toast 反馈完整；危险删除为红色按钮；问题 #2/#3/#6/#7。
- **C 状态覆盖**：loading（suite-output/state-loading-1280）、empty（FR-017-1、state-empty-1280）、error（state-error-1280 表单校验错误）、disabled（state-disabled-1280 模型置灰+原因；provider 禁用为 L1 证据）、success（FR-014-6 已连接/凭证激活、FR-015-4 回退提示）均有可见表达；问题 #4 为加载瞬时态。
- **D 文案**：中文文案可读、错误面向用户；问题 #5 过时提示。
- **E 可访问性基础**：输入控件有标签（API Key/凭证名称/授权码/消息输入），按钮有 aria-label；状态不只靠颜色（图标+文案）；焦点环可见（Modal/输入框高亮）；无新增对比度问题（沿用 002 AA 基线）。
- **F 性能感知**：模型页签 667ms、切换 578ms、usage→右栏 26ms，均无迟滞观感（SC-007 阈值内）。

## 汇总

- **CRITICAL 0 / HIGH 0 / MEDIUM 2 / LOW 5**
- 阻断判定：**无 CRITICAL/HIGH → 不阻断门③**；MEDIUM/LOW 登记 backlog（建议在后续打磨批次处理，不进入本轮 tasks）
- 说明：disabled provider 真实引擎不可得（`disabled_providers` 会将 provider 移除），provider-row/models-gateway 单测覆盖 disabled 分支；OAuth 真实第三方与 external 真实引擎按批准口径不进 E2E。
