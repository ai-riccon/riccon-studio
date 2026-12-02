import type { ProviderAuthStatus } from '@riccon/shared'

/**
 * 003 模型与用量文案（zh-CN）——集中管理。
 * 字符串值与既有内联文案保持一致（外显行为不变）；动态文案以函数表达。
 */
export const zhCN = {
  common: {
    cancel: '取消',
    save: '保存',
    retry: '重试',
    close: '关闭'
  },
  provider: {
    status: {
      'no-auth': '免认证',
      connected: '已连接',
      'needs-auth': '需认证',
      disabled: '已禁用'
    } satisfies Record<ProviderAuthStatus, string>,
    disabledHint: '已禁用（只读）',
    authMethods: '认证方式：',
    connectionMethod: '连接方式',
    credentialsLabel: '凭证',
    oauthLogin: 'OAuth 授权',
    noMethods: '无（免认证）',
    noCredentials: '暂无凭证',
    active: '已激活',
    activate: '激活',
    remove: '删除',
    addKey: '添加 Key',
    addExternal: '添加外部凭证',
    noAuthHint: '无需认证，可直接使用其模型',
    loading: '正在加载 Provider…',
    loadError: '加载 Provider 失败',
    loadErrorHint: '请检查引擎连接后重试',
    empty: '暂无 Provider',
    emptyHint: '配置模型认证后，Provider 将显示在此处',
    staleRefresh: '目录刷新失败，显示上次结果',
    itemAria: (name: string, status: string): string => `${name}（${status}）`,
    activateAria: (label: string): string => `激活凭证 ${label}`,
    deleteAria: (label: string): string => `删除凭证 ${label}`,
    addKeyAria: (name: string): string => `为 ${name} 添加 Key`,
    addExternalAria: (name: string): string => `为 ${name} 添加外部凭证`,
    oauthAria: (name: string, label: string): string => `为 ${name} 进行 ${label}`
  },
  credentials: {
    keyTitle: '添加 Key 凭证',
    externalTitle: '添加外部凭证',
    keyIntro: (name: string): string =>
      `为 ${name} 配置 API Key。密钥仅用于本机引擎凭证存储，不进入日志与界面回显。`,
    externalIntro: (name: string): string => `为 ${name} 登记外部凭证引用（不复制密钥）。`,
    apiKey: 'API Key',
    credentialName: '凭证名称（可选）',
    credentialNameAria: '凭证名称',
    credentialNamePlaceholder: '如：工作账号',
    externalMethod: '外部认证方式',
    externalMethodPlaceholder: '选择认证方式',
    saveKey: '保存 Key 凭证',
    saveExternal: '保存外部凭证',
    required: (label: string): string => `${label} 为必填项`,
    keyMin: 'Key 长度至少 8 个字符',
    keyMax: 'Key 长度不能超过 4096 个字符',
    labelMax: '凭证名称长度不能超过 64 字符',
    selectExternal: '请选择外部认证方式',
    savedKey: '凭证已保存并激活',
    savedExternal: '外部凭证已登记'
  },
  credentialTypes: {
    key: '密钥',
    oauth: 'OAuth 授权',
    external: '外部凭证'
  } as Record<string, string>,
  oauth: {
    title: 'OAuth 授权',
    successTitle: '授权完成',
    modeLabel: '方式',
    codeAria: '授权码',
    phase: {
      idle: '未开始',
      connecting: '正在发起授权…',
      pending: '等待浏览器授权',
      complete: '授权完成',
      failed: '授权失败',
      expired: '授权已过期',
      cancelled: '已取消'
    },
    preparing: '正在准备授权信息…',
    authUrl: '授权页地址',
    modeAuto: '自动回调',
    modeCode: '粘贴授权码',
    successHint: '凭证已创建并激活，可关闭本向导。',
    codePlaceholder: '粘贴浏览器返回的授权码',
    submit: '提交',
    submitAria: '提交授权码',
    openBrowser: '打开浏览器',
    openBrowserAria: '打开浏览器授权',
    autoComplete: '我已完成授权',
    autoCompleteAria: '我已完成授权',
    retry: '重试',
    retryAria: '重试授权',
    cancelAria: '取消授权',
    expiredHint: '授权已过期，请重试',
    failedHint: '授权失败，请重试'
  },
  models: {
    listTitle: '模型',
    priceHint: '价格为 USD / 1M tokens（引擎原值）',
    defaultTag: '默认',
    setDefault: '设为默认',
    status: {
      active: '可用',
      alpha: 'Alpha',
      beta: 'Beta',
      deprecated: '已弃用'
    },
    disabledReason: '所在 Provider 未认证或已禁用，暂不可选',
    tools: '工具',
    context: '上下文',
    priceMissing: '价格未提供',
    loading: '正在加载模型列表…',
    loadError: '加载模型列表失败',
    empty: '暂无模型',
    emptyHint: '在 Provider 配置凭证后，可用模型将显示在此处',
    setDefaultAria: (name: string): string => `将 ${name} 设为默认模型`,
    alreadyDefaultAria: (name: string): string => `${name} 已是默认模型`,
    sectionTitle: 'Provider 与凭证',
    refreshAria: '刷新',
    sectionHint:
      '管理模型 Provider 的认证方式与凭证（脱敏展示，密钥不进入界面与日志）。模型列表与默认模型在后续提供。',
    setDefaultSuccess: (name: string): string => `已设为默认模型：${name}`,
    modality: {
      text: '文本',
      image: '图像',
      audio: '音频',
      video: '视频',
      pdf: '文档',
      file: '文件'
    } as Record<string, string>,
    modalitiesInput: '输入',
    modalitiesOutput: '输出',
    defaultUnavailableTitle: '默认模型不可用',
    defaultUnavailableDeleted: '默认模型不可用（已从列表删除），请重新设置',
    defaultUnavailableDisabled: '默认模型不可用（未认证或已禁用），请重新设置',
    guidance: '没有可用模型，请先在「设置 → 模型」中配置 Provider 凭证与默认模型',
    defaultFallbackHint: '默认模型不可用，已使用引擎默认模型'
  },
  usage: {
    title: '用量',
    cost: '成本',
    empty: '暂无用量',
    input: '输入',
    output: '输出',
    reasoning: '推理',
    cacheRead: '缓存读',
    cacheWrite: '缓存写'
  },
  switchNotice: {
    modelPrefix: '已切换模型至',
    agentPrefix: '已切换 Agent 至'
  },
  sessionControls: {
    modelLabel: '模型',
    agentLabel: 'Agent',
    modelSelectAria: '切换模型',
    agentSelectAria: '切换 Agent',
    busyHint: '生成中，暂不可切换',
    busyModelTitle: '生成中不可切换模型',
    busyAgentTitle: '生成中不可切换 Agent',
    headerModel: '模型：',
    headerAgent: 'Agent：',
    defaultAgent: '默认',
    temporaryModel: '模型（仅本次新建）',
    followDefault: '跟随默认模型',
    temporaryHint: '临时选择仅用于本次新建，不写回默认设置。',
    temporaryAria: '本次新建模型'
  },
  /** 004：工作区文件面板与预览文案（architecture §UI/UX「工作区文件面板」）。 */
  files: {
    panelTitle: '工作区文件',
    filterPlaceholder: '筛选文件…',
    refresh: '刷新',
    loading: '正在加载文件…',
    empty: '暂无文件',
    emptyHint: '工作空间为空或尚未加载',
    noWorkspace: '尚未打开工作空间',
    loadError: '加载文件失败',
    retry: '重试',
    searchTruncated: '仅显示前 50 条',
    searchTruncatedHint: '仅显示前 50 条，请细化关键词',
    searching: '正在搜索…',
    searchEmpty: '无匹配文件',
    searchEmptyHint: '尝试其他关键词，或清空筛选恢复文件树',
    searchError: '搜索文件失败',
    searchResultsAria: '搜索结果',
    truncated: '已截断',
    truncatedWithSize: (size: string): string => `已截断：仅显示前 256KB / 共 ${size}`,
    truncatedOnly: '已截断：仅显示前 256KB',
    binary: '二进制文件',
    binaryHint: '二进制文件，暂不支持预览',
    tooLarge: '图片超过 10MB',
    copyPath: '复制路径',
    copyRelativePath: '复制相对路径',
    reveal: '在文件资源管理器中显示',
    openWithSystem: '用系统应用打开',
    backToChat: '返回对话',
    closePreview: '关闭预览',
    previewTitle: '文件预览',
    previewLoading: '正在加载预览…',
    previewError: '预览失败',
    previewSelectHint: '选择文件以查看预览',
    previewWorkspaceRoot: '工作空间',
    previewBreadcrumbAria: '文件路径',
    previewMetaAria: '文件信息',
    previewContent: '文件内容',
    utf8: 'UTF-8',
    modifiedAt: (value: string): string => `修改于 ${value}`,
    copied: '已复制',
    copyFailed: '复制失败'
  },
  /** 005：主页（FR-039；ChatGPT 式问候 + 四建议卡 + 居中 Composer）。 */
  home: {
    greeting: '今天想让 Agent 做什么？',
    subtitle:
      '描述任务或直接提问，Riccon 会在工作区中读取文件、调用工具并执行。',
    composerPlaceholder: '给 Agent 发消息，描述你想完成的任务…',
    suggestionHint: '点击建议卡填入标题，不会自动发送',
    engineNotReady: '引擎尚未就绪，请稍候…',
    attachmentsAfterFirst: '发送第一条消息后可用附件',
    modelDefaultFallback: '引擎默认模型',
    noModel: '无可用模型',
    openModelSettings: '打开设置 → 模型',
    suggestions: {
      'explain-code': {
        title: '解释这个代码库',
        description: '梳理 src/ 的模块与调用关系'
      },
      'fix-build': {
        title: '修复失败的构建',
        description: '定位失败用例并给出补丁'
      },
      'release-notes': {
        title: '生成发布说明',
        description: '按提交记录起草 changelog'
      },
      'meeting-notes': {
        title: '整理会议纪要',
        description: '把讨论提炼成行动项'
      }
    }
  },
  /** 005：统一设置模态（FR-038；左侧六项导航）。 */
  settings: {
    title: '设置',
    navAria: '设置导航',
    tabs: {
      engine: '引擎',
      update: '更新',
      models: '模型',
      privacy: '隐私',
      permissions: '权限规则',
      about: '关于'
    }
  },
  /** 005：默认临时工作空间（FR-040；展示名一律用会话标题，不显示绝对路径）。 */
  scratch: {
    label: '临时工作空间',
    fallbackTitle: (stamp: string): string => `临时工作空间 · ${stamp}`,
    createFailed: '无法创建临时空间，请重试',
    emptyHint: '发送第一条消息后会自动创建临时空间',
    unavailableCount: (count: number): string => `${count} 个临时空间暂不可用，已跳过`,
    selectFailed: '无法打开临时空间，请重试'
  },
  /** 005：四栏布局与预览守门（FR-037）。 */
  layout: {
    fileTree: '文件树',
    fileTreeOverlayAria: '文件树（覆盖层）',
    toggleFileTree: '切换文件树',
    toggleContext: '切换上下文面板',
    previewBlocked: '窗口过窄，请扩大窗口后再打开预览',
    previewClosed: '窗口过窄，预览已关闭'
  },
  /** 005：文件预览状态栏（FR-037(e)）。 */
  preview: {
    statusBar: {
      language: '语言',
      encoding: '编码',
      eol: '换行',
      readOnly: '只读',
      utf8: 'UTF-8',
      lf: 'LF',
      crlf: 'CRLF'
    }
  }
} as const
