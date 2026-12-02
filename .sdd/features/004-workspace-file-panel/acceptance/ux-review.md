# UX 评审：004-workspace-file-panel（HEAD 088d3ff，逐张截图评审）

- 评审范围：`acceptance/screenshots/` 19 张 FR/SC 检查点 + `acceptance/suite-output/` 14 张 L5a 原始（合计 33 张，宽度全部 ≤1280px）；对照 002 暖纸视觉基线（tokens/三栏/组件规范）与 Qoder 实窗参照（仅布局/信息密度）
- 评审方法：逐张 Read 截图（1280×800 / 1024×768；含 no-workspace/empty/error/search/预览/右键菜单/外部模式），按 `.sdd/templates/ux-checklist-template.md` 六维评审；结论仅基于截图实际所见
- 评审人：spec-auditor（sessionId `2181efe2-3abc-5eeb-acf8-605177545b6e`）
- 截图治理披露：首轮 `FR-016-a-2` 含用户临时目录路径（PII），已改用 `D:\riccon-acceptance-tmp` 工作空间重拍；首轮 `FR-016-k-1` 焦点环为 160ms 过渡瞬时黑色，已等待终值 accent 绿后重拍（均仅审计证据修正，未改产品/测试代码）

## 问题清单

| # | severity | 维度 | 问题 | 证据截图 | 建议 |
|---|---|---|---|---|---|
| 1 | MEDIUM | B 组件与交互一致性 | 预览头部「复制路径」「复制相对路径」两个按钮使用**完全相同的图标**，仅靠 tooltip 区分；复制成功的 toast 统一为「已复制」，未说明复制的是绝对路径还是相对路径，易误触/无法确认结果 | screenshots/FR-016-c-1.png、FR-016-g-1.png；suite-output/us4-context-menu-directory-1280.png | 为两者使用可区分图标（如相对路径加 `~`/路径前缀），或点击后 toast 区分「已复制路径」/「已复制相对路径」；菜单项文案已区分，可复用其 label |
| 2 | LOW | A 布局/响应式 | 1024×768 展开文件面板时，容器查询隐藏了预览头部的 size/修改时间/编码 meta（面包屑保留），信息不可见 | screenshots/FR-016-l-1.png | 属既定响应式取舍（T026）；可考虑窄档用 `title` tooltip 或单行紧凑 meta 提供信息 |
| 3 | LOW | A 布局 | 二进制/超限预览的 meta 中长 MIME 被省略为 `applicatio…`（`max-width:40%`）；完整类型在正文 details 可见，信息未丢失但头部观感欠佳 | screenshots/FR-016-e-2.png；suite-output/us2-binary-preview-1280.png | 给 meta 增加 `title` 或允许两行省略；或只显示短类型（`application/octet-stream` → `二进制`） |
| 4 | LOW | C 状态/证据 | 验收 fixture 的 `image.png` 为 1×1 透明 PNG，图片预览截图视觉近似空白（功能断言 naturalWidth>0 已通过） | screenshots/FR-016-e-1.png；suite-output/us2-image-preview-1280.png | 后续 E2E fixture 换为可辨识的小图（如 32×32 彩色 PNG），提升证据可读性（测试 fixture 调整，非产品缺陷） |
| 5 | LOW | D 文案/证据 | 套件截图 `us3-search-truncated/us3-search-empty/us4-context-menu-directory` 顶部 tooltip「切换到上下文面板」入镜（鼠标/焦点时序产物） | suite-output/us3-search-truncated-1280.png 等 | 证据洁净建议：截图前点击空白处并等待 tooltip 消失（本轮 FR 命名截图已按此执行） |

## 维度结论

- **A 视觉层级与布局**：三栏骨架与暖纸 tokens 一致；文件面板 360–400px、行高 28px、目录优先树、空/错态居中布局稳定；1280 与 1024 无横向溢出/重叠。问题 #2/#3。
- **B 组件与交互一致性**：AntD Tree/Input/Button/Dropdown/Alert 一致；右键菜单分组（复制组/本地动作组）清晰；返回图标、刷新/复制动作位置稳定；危险操作不存在（只读）。问题 #1 为唯一 MEDIUM。
- **C 状态覆盖**：empty（无工作空间 `suite-output/us1-no-workspace-1280.png`、空目录 `us1-empty-workspace-1280.png`、无匹配 `us3-search-empty-1280.png`）、error（预览失败+重试 `FR-016-i-1/i-2`）、success（文本/图片/搜索/复制 toast）、disabled（无工作空间时筛选/刷新禁用）、loading（细 spinner/加载态由组件与状态机测试覆盖，稳定截图未捕获——瞬态）。问题 #4。
- **D 文案与可理解性**：中文文案面向用户（「预览失败/文件或目录不存在/重试」「仅显示前 50 条，请细化关键词」「尝试其他关键词，或清空筛选恢复文件树」）；MIME 等技术信息仅在 details 展示。问题 #5。
- **E 可访问性基础**：键盘路径（筛选→请求→树→方向键→Enter）可完成；焦点环 2px accent（`FR-016-k-1.png`）；Esc 关闭预览（L5 US5）；对比度 7 个文本元素实测 5.36/4.94/5.61/5.17:1；状态不只靠颜色（图标+文案）；表单控件有 aria-label。装饰性 `__crumb-sep`（aria-hidden，2.54:1）与不可达 placeholder（≈4.45:1）经判定不违反 WCAG 1.4.3（纯装饰豁免/非常态可见），见 converge-report R2 观察项。
- **F 性能感知**：打开面板 137ms、展开 78–89ms、文本 78–161ms、图片 73–110ms、搜索 327–331ms（`performance.json` pass=true）；未见明显迟滞/闪烁。

## 汇总

- **CRITICAL 0 / HIGH 0 / MEDIUM 1 / LOW 4**
- 阻断判定：**无 CRITICAL/HIGH → 不阻断门③**；MEDIUM/LOW 登记 backlog（不进入本轮 tasks）
- 说明：loading 为瞬态无稳定截图（组件/状态机证据）；外部引擎断开错误分支为集成/组件证据（真实外部 server 正常路径已实测）。
