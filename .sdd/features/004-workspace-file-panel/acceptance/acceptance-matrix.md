# 验收矩阵：004-workspace-file-panel（converge R2 终局）

- 执行 HEAD：`088d3ffb7b21860fe55849a3d381cbf9fede0a3a`（产品/测试代码 `ea92565`；审计期间 lead 零提交）
- 环境：Windows 10.0.26200 x64 ｜ Electron 45.5.0 ｜ 真实 opencode 引擎 v2.4.3 ｜ Node v24.22.1
- 隔离：E2E fixture 全 XDG 隔离（STATE/DATA/CACHE/CONFIG）+ models.dev seed + 随机端口 + 临时工作空间；审计验收工作空间位于 `D:\riccon-acceptance-tmp`（无用户目录/用户名路径，无 PII）
- 日期：2026-12-02 ｜ 执行人：spec-auditor（sessionId `2181efe2-3abc-5eeb-acf8-605177545b6e`）
- 证据根：`acceptance/screenshots/`（FR/SC 命名审计检查点 19 张，`scale:'css'`，1280×800 / 1024×768）、`acceptance/suite-output/`（L5a 套件原始截图 14 张，规范化 ≤1280px）、`acceptance/performance.json`；命令原始输出：`../converge-evidence/{l5-final-raw.txt,l3-final-raw.txt,acceptance-raw.txt,security-grep.txt}`、`../l3-evidence.md`
- 汇总：**FR 12/12 子项 + SC-008 7/7 指标组；PASS 19 / FAIL 0 / BLOCKED 0；截图 33 张 / 1.94MB（≤100 张、≤20MB）**

## 覆盖矩阵

| ID | 来源 | 类型 | 操作步骤（真实用户动作） | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| FR-016(a) | spec | UI | 头部「打开工作区文件」按钮进入文件视图；点击「切换到上下文面板」切回；应用菜单「打开工作区文件」切换（实测 menu id/label/accelerator=CmdOrCtrl+Shift+E） | 文件视图含标题/筛选/树；右栏两视图互切；菜单事件生效 | screenshots/FR-016-a-1.png、FR-016-a-2.png、FR-016-a-3.png；acceptance-raw（menu item JSON）；L5 file-panel US1 | PASS |
| FR-016(b) | spec | UI | 展开 `src → nested → deep`；核对根层排序/隐藏规则 | 懒加载逐层出现；目录优先/名称排序；`.git`/`node_modules` 隐藏；树行仅图标+名称 | screenshots/FR-016-b-1.png；suite-output/us1-browse-expanded-1280.png；L5 US1（排序/隐藏/懒加载断言） | PASS |
| FR-016(c) | spec | UI | 点击 README.md 打开中央预览；Esc 返回对话 | 面包屑「工作空间 › README.md」+ 行号；返回恢复对话且树展开状态保留 | screenshots/FR-016-c-1.png；L5 US2（Esc 返回 + 树状态断言） | PASS |
| FR-016(d) | spec | UI | 点击 README.md（60B）与 big.txt（300KB） | 文本 UTF-8/行号/等宽不折行；>256KB 显示「已截断：仅显示前 256KB / 共 300 KB」+ 横向滚动 | screenshots/FR-016-d-1.png、FR-016-c-1.png；L5 US2 截断断言 | PASS |
| FR-016(e) | spec | UI | 点击 image.png 与 tool.exe | PNG 内嵌显示（Blob URL）；二进制显示类型/大小/说明与本地系统打开入口；SVG 按文本（L1 mime 单测） | screenshots/FR-016-e-1.png、FR-016-e-2.png；L5 US2（naturalWidth>0/二进制说明）；mime/FilePreview 单测 | PASS（1×1 fixture 视觉样本偏小，见 UX LOW） |
| FR-016(f) | spec | UI | 「筛选文件…」输入 `unique-needle` 与 `match-file`（55 样本），清空恢复 | 唯一结果可打开；>50 显示「仅显示前 50 条，请细化关键词」；空结果提示；清空恢复树 | screenshots/FR-016-f-1.png、FR-016-f-2.png；suite-output/us3-search-empty-1280.png；L5 US3 3/3 | PASS |
| FR-016(g) | spec | UI | 右键 README.md | 菜单含复制路径/复制相对路径/在文件资源管理器中显示/用系统应用打开；外部模式隐藏本地动作（L1 纯函数） | screenshots/FR-016-g-1.png；L5 US4（复制内容断言）；file-context-menu 单测 | PASS |
| FR-016(h) | spec | 命令 | 路径守卫/IPC 白名单/零写/零日志核查 | 越界拒绝 100%；零写通道与零写调用；文件内容不进入日志/遥测；预览不落盘 | converge-evidence/security-grep.txt（零写/零 console；5 invoke+1 event 白名单）；path.test 14 例、read-only.test 2 例、ipc files 9 例、contract 16+7 例（L3 raw） | PASS |
| FR-016(i) | spec | UI | 无工作空间/空目录/文件消失/工作空间切换；加载态组件证据 | 空态引导；文件消失 → 「预览失败/文件或目录不存在/重试」+ 目录自动刷新移除条目；切换工作空间关闭预览并重载树；loading 为细 spinner（组件测试） | screenshots/FR-016-i-1.png、FR-016-i-2.png、FR-016-i-3.png；suite-output/us1-no-workspace-1280.png、us1-empty-workspace-1280.png；use-files 单测 3 例（自动刷新/无循环/竞态） | PASS（loading 为瞬态，未稳定截图；组件/状态机证据） |
| FR-016(j) | spec | UI/命令 | 设置→外部 server→测试连接→保存并切换；浏览/预览/搜索；核对无 size/修改时间 | 真实外部 server 下浏览/预览/搜索可用；meta 仅「UTF-8」（无大小/时间）；引擎不可用错误+重试（fake engine 集成） | screenshots/FR-016-j-1.png、FR-016-j-2.png、FR-016-j-3.png；acceptance-raw（真实外部 server 用例 4.9s）；engine-backend 单测 14 例；B8 真实引擎 `type:'file'` 探针 | PASS |
| FR-016(k) | spec | UI | 键盘：筛选框→Tab→Tab→方向键至 README；Esc；对比度探针 | 焦点可见 2px accent 环；Esc 关闭预览；7 个文本元素对比度 ≥4.5（5.36/4.94/5.61/5.17 实测）；状态不只靠颜色 | screenshots/FR-016-k-1.png（accent 绿焦点环）；suite-output/us5-keyboard-preview-1280.png；L5 US5 对比度断言；us7 键盘 Tab 序列 | PASS |
| FR-016(l) | spec | UI | 1280×800 与 1024×768 两档 | 暖纸 tokens/三栏骨架；文件面板 360–400px；1024 预览无横向溢出；<1024 沿折叠规则（002 基线） | screenshots/FR-016-a-1.png（1280）、FR-016-l-1.png（1024×768）；suite-output/us5-responsive-1024.png；layout 单测 | PASS |
| SC-008 浏览 | spec | UI/命令 | 打开面板→刷新→展开目录；条目抽样核对 | 打开 ≤1s（实测 **137ms**）；刷新 ≤1s（**92–101ms**）；展开 ≤500ms（**78–89ms**）；抽样条目与磁盘一致 100% | acceptance/performance.json（pass=true）；suite-output/us1-browse-expanded-1280.png；L5 US1 | PASS |
| SC-008 预览 | spec | UI/命令 | 文本/图片/截断/二进制逐项点击 | 文本 ≤1s（**78–161ms**）；图片 ≤1.5s（**73–110ms**）；截断提示与二进制说明 100% 可见 | acceptance/performance.json；screenshots/FR-016-c-1/d-1/e-1/e-2.png；L5 US2 | PASS |
| SC-008 搜索 | spec | UI/命令 | 输入唯一名/超限词/清空 | 搜索 ≤1s（**327–331ms**）；结果 ≤50；空结果/超限提示 100% 可见 | acceptance/performance.json；screenshots/FR-016-f-1/f-2.png；suite-output/us3-search-empty-1280.png | PASS |
| SC-008 安全 | spec | 命令 | 越界/绝对/盘符/UNC/`..`/符号链接逃逸；写与日志扫描 | 拒绝率 100%；写操作 0；内容入日志/遥测 0 | converge-evidence/security-grep.txt；path.test 14 例（含 realpath 逃逸）；read-only.test 2 例；L3 raw | PASS |
| SC-008 外部模式 | spec | UI/命令 | 真实外部 server 浏览/预览/搜索；fake engine 引擎不可用错误+重试 | 能力可用；不展示大小/修改时间；错误+重试可见 | screenshots/FR-016-j-1/j-2/j-3.png；acceptance-raw 6/6；engine-backend 单测；FilePanel 错误态单测 | PASS（引擎不可用分支为集成/组件证据，未在真实外部 server 断开时注入） |
| SC-008 可访问性/视觉 | spec | UI | 键盘主流程/焦点/Esc/对比度；1280/1024 截图；UX 评审 | 键盘可完成主流程、焦点可见、Esc 有效；0 CRITICAL/0 HIGH；1280/1024 无破版 | screenshots/FR-016-k-1.png、FR-016-l-1.png；suite-output/us5-keyboard-preview-1280.png；acceptance/ux-review.md | PASS |
| SC-008 测试档位 | spec | 命令 | 批次 L1+L2；终局 L3/L4/L5 各一次 | 档位符合 testing-standards v1.5.0；全套 E2E 仅终局一次 | l3-evidence.md（L3 852 passed；L4 PASS；L5 41 passed 3.6m）；L5 raw | PASS |

### NFR 引用补充（spec 事实源引用）

| ID | 来源 | 证据 | 判定 |
|---|---|---|---|
| NFR-003 安全（内容零日志/预览不落盘） | spec | security-grep.txt；FilePreview Blob URL + 回收（use-files 单测）；零 console/logger | PASS |
| NFR-008 国际化（简体中文集中管理） | spec | i18n/zh-CN.ts 文件面板文案；截图全中文 | PASS |
| NFR-011 视觉基线（暖纸 tokens/统一样式） | spec | 截图；tokens.css（T031 局部 token）；UX 评审 | PASS |
| NFR-012 可访问性/交互（键盘/焦点/对比度/动效 ≤200ms） | spec | FR-016(k) 证据；`--ric-motion:160ms`；L5 US5/us7 | PASS |

## 汇总

- **FR 覆盖：12/12（FR-016 子项 a–l；空行 0）｜SC 覆盖：7/7（SC-008 指标组；空行 0）**
- PASS / FAIL / BLOCKED：**23 / 0 / 0**（含 4 项 NFR 补充）
- 截图：**33 张**（screenshots 19 + suite-output 14），**1.94MB**，宽度全部 ≤1280px；无 PII（工作空间路径为 `D:\riccon-acceptance-tmp`，无用户名）
- 失败项：无；未追加任务
- 证据层级披露：外部模式真实 server 已实测（非 fake）；仅「外部引擎不可用错误+重试」为集成/组件证据（未注入真实外部断开）；loading 为瞬态组件证据。
