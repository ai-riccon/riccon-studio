# UX 评审：001-desktop-shell（HEAD c14720f，截图 40 张）

> 方法：逐张读取 `screenshots/` 全部唯一界面状态（原生菜单不在 renderer 截图中，已用菜单结构 JSON + 关于页动作结果补证）。判定基于截图实际所见。

## 评审记录

| # | severity | 维度 | 问题 | 证据截图 | 建议 |
|---|---|---|---|---|---|
| 1 | MEDIUM | B/C | 设置抽屉内「测试连接/保存并切换」的异步反馈 Alert 渲染在表单下方；按钮位于可视区底部时，成功/错误提示需滚动才完整可见（首轮截图仅露出提示条边缘，滚动后完整）。用户可能误以为点击无响应 | FR-004-1-external-form.png（按钮贴近底部）、FR-004-2-connection-success.png、FR-004-5-identity-error.png（滚动后可见） | 反馈改为 toast/message 或点击后自动滚动到 Alert；错误也可在按钮旁内联展示 |
| 2 | LOW | C/D | 引擎更新完成后，提示条仍显示「已开始下载安装，进度见下方」，与「更新进度：完成」及新版本徽标不一致 | FR-003-3-update-installed.png | done 后提示改为「安装完成，引擎已重启至 v2.4.8」 |
| 3 | LOW | D | 哈希校验失败时主界面展示完整 64 位 SHA256（期望/实际），长文本换行、可读性差且带技术细节 | FR-003-6-hash-mismatch.png | 界面仅展示「完整性校验失败」+ 前 8 位摘要；完整值写日志/诊断详情 |
| 4 | LOW | D | external 模式下「已安装版本：内置（随客户端）」仍展示，易被误解为当前运行的引擎版本 | FR-004-4-update-disabled.png | 标注「内置版本（未使用）」或隐藏该行 |
| 5 | LOW | C | 更新通道选择「已禁用」时，「启动时静默检查更新」开关仍可操作，状态语义冲突 | FR-019-2-update-disabled.png | 通道禁用时置灰开关并说明 |
| 6 | LOW | D | dev 环境检查更新的同一句提示同时出现在结果说明与 Alert 中，信息重复 | FR-019-3-app-check-dev.png | 保留一处提示 |
| 7 | LOW | E | 辅助说明文字颜色偏浅（隐私页默认说明、关于页许可说明），低亮度显示器下对比度一般 | FR-020-1-privacy-defaults.png、FR-001-4-about-tab.png | 核对 WCAG AA 对比度（≥4.5:1） |
| 8 | LOW | A | 原生菜单栏不随 renderer 截图呈现（证据限制，非产品缺陷）；菜单结构经 JSON + 关于动作结果验证 | FR-001-2-menu-about.png | 门③人工演示可补充系统级截图 |

## 正向观察

- 状态覆盖齐全：引擎 starting（E2E 日志）/ready/failed、更新 downloading（42%）/done/failed、external disabled + 原因、空态引导，均有明确视觉表达。
- 错误文案用户可读且可行动（重试/切回内置/检查配置），未见原始堆栈。
- 危险操作（回滚）使用 danger 样式；外部模式更新入口灰置且原因置于按钮下方，符合预期。
- 组件与版式一致（AntD 5 + zh_CN），标签/输入有 aria-label，焦点环可见（SC-002-1 设置按钮）。
- 性能感知：首启 781ms 进入可交互；设置抽屉与更新检查无迟滞感。

## 汇总

CRITICAL 0 / HIGH 0 / MEDIUM 1 / LOW 7

阻断判定：**不存在 CRITICAL/HIGH → 不阻断门③**。MEDIUM/LOW 记入 backlog（建议后续 polish 批次处理）。
