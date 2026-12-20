const { contextBridge, ipcRenderer } = require('electron')

// 安全暴露给渲染进程的API
contextBridge.exposeInMainWorld('jili', {
  // 日志
  log: (level, tag, message) => {
    ipcRenderer.send('log', { level, tag, message })
  },

  // 心跳
  ping: () => ipcRenderer.invoke('ping'),

  // 系统状态
  getStatus: () => ipcRenderer.invoke('system:status'),

  // Webview操作
  openWebview: (tabId, url, partition) =>
    ipcRenderer.invoke('webview:open', { tabId, url, partition }),

  // Webview右键菜单
  showContextMenu: (params) =>
    ipcRenderer.invoke('webview:context-menu', params),

  // 监听主进程发来的webview指令
  onWebviewCmd: (callback) =>
    ipcRenderer.on('webview:cmd', (event, data) => callback(data)),

  // 连接器管理
  connector: {
    list:        ()     => ipcRenderer.invoke('connector:list'),
    status:      (id)   => ipcRenderer.invoke('connector:status', { id }),
    connect:     (id)   => ipcRenderer.invoke('connector:connect', { id }),
    disconnect:  (id)   => ipcRenderer.invoke('connector:disconnect', { id }),
    healthCheck: (id)   => ipcRenderer.invoke('connector:health-check', { id }),
  },

  // 数据存储
  storage: {
    kv: {
      get:  (key) => ipcRenderer.invoke('storage:kv:get', { key }),
      set:  (key, value) => ipcRenderer.invoke('storage:kv:set', { key, value }),
      del:  (key) => ipcRenderer.invoke('storage:kv:del', { key }),
      all:  () => ipcRenderer.invoke('storage:kv:all'),
      keys: () => ipcRenderer.invoke('storage:kv:keys'),
    },
    setting: {
      get: (key, defaultValue) => ipcRenderer.invoke('storage:setting:get', { key, defaultValue }),
      set: (key, value) => ipcRenderer.invoke('storage:setting:set', { key, value }),
      all: () => ipcRenderer.invoke('storage:setting:all'),
    },
  },

  // 插件管理
  plugin: {
    list: () => ipcRenderer.invoke('plugin:list'),
    get: (id) => ipcRenderer.invoke('plugin:get', { id }),
    load: (id) => ipcRenderer.invoke('plugin:load', { id }),
    unload: (id) => ipcRenderer.invoke('plugin:unload', { id }),
  },

  // 事件总线
  bus: {
    // 渲染进程→主进程发布
    publish: (name, payload) => ipcRenderer.send('bus:publish', { name, payload }),
    // 获取历史
    getHistory: (limit) => ipcRenderer.invoke('bus:history', { limit }),
    // 主进程发布（调试用）
    publishFromMain: (name, payload) => ipcRenderer.invoke('bus:publish-main', { name, payload }),
    // 监听主进程广播的事件
    onEvent: (callback) => ipcRenderer.on('bus:event', (event, entry) => callback(entry)),
  },

  // 知识库
  kb: {
    list:   (tenantId)         => ipcRenderer.invoke('kb:list',   { tenantId }),
    add:    (tenantId, item)   => ipcRenderer.invoke('kb:add',    { tenantId, item }),
    update: (tenantId, id, fields) => ipcRenderer.invoke('kb:update', { tenantId, id, fields }),
    delete: (tenantId, id)    => ipcRenderer.invoke('kb:delete', { tenantId, id }),
    text:   (tenantId)         => ipcRenderer.invoke('kb:text',   { tenantId }),
  },

  // 私信自动回复
  autoReplyPrivate: {
    injectScript:   ()     => ipcRenderer.invoke('auto-reply-private:inject-script', {}),
    saveMessage:    (opts) => ipcRenderer.invoke('auto-reply-private:save-message', opts),
    listMessages:   (opts) => ipcRenderer.invoke('auto-reply-private:list-messages', opts),
    generateReply:  (opts) => ipcRenderer.invoke('auto-reply-private:generate-reply', opts),
    sendReply:      (opts) => ipcRenderer.invoke('auto-reply-private:send-reply', opts),
    getConfig:      ()     => ipcRenderer.invoke('auto-reply-private:get-config'),
    setConfig:      (opts) => ipcRenderer.invoke('auto-reply-private:set-config', opts),
    getStats:       (opts) => ipcRenderer.invoke('auto-reply-private:get-stats', opts),
  },

  // 美团数据复盘
  meituanReport: {
    injectScript: ()     => ipcRenderer.invoke('meituan-report:inject-script', {}),
    saveSection:  (opts) => ipcRenderer.invoke('meituan-report:save-section', opts),
    generate:     (opts) => ipcRenderer.invoke('meituan-report:generate', opts),
    list:         (opts) => ipcRenderer.invoke('meituan-report:list', opts),
    get:          (opts) => ipcRenderer.invoke('meituan-report:get', opts),
    runCruise:    (opts) => ipcRenderer.invoke('meituan-report:run-cruise', opts),
  },

  // 抖音数据复盘
  reportDouyin: {
    injectScript: ()     => ipcRenderer.invoke('report-douyin:inject-script', {}),
    saveSection:  (opts) => ipcRenderer.invoke('report-douyin:save-section', opts),
    generate:     (opts) => ipcRenderer.invoke('report-douyin:generate', opts),
    list:         (opts) => ipcRenderer.invoke('report-douyin:list', opts),
    get:          (opts) => ipcRenderer.invoke('report-douyin:get', opts),
  },

  // 评价管理
  review: {
    fetch:        (opts) => ipcRenderer.invoke('review:fetch', opts),
    list:         (opts) => ipcRenderer.invoke('review:list', opts),
    reply:        (opts) => ipcRenderer.invoke('review:reply', opts),
    batchReply:   (opts) => ipcRenderer.invoke('review:batch-reply', opts),
    markReplied:  (opts) => ipcRenderer.invoke('review:mark-replied', opts),
    delete:       (opts) => ipcRenderer.invoke('review:delete', opts),
    stats:        (opts) => ipcRenderer.invoke('review:stats', opts),
    injectScript: (platform) => ipcRenderer.invoke('review:inject-script', { platform }),
    // AI回复（原ai-reply积木，已合并）
    aiReply:      (opts) => ipcRenderer.invoke('review:ai-reply', opts),
    aiReplyBatch: (opts) => ipcRenderer.invoke('review:ai-reply-batch', opts),
    buildPrompt:  (opts) => ipcRenderer.invoke('review:build-prompt', opts),
  },

  // 定时任务
  scheduler: {
    list:    ()     => ipcRenderer.invoke('scheduler:list', {}),
    add:     (opts) => ipcRenderer.invoke('scheduler:add', opts),
    remove:  (id)   => ipcRenderer.invoke('scheduler:remove', { id }),
    enable:  (id)   => ipcRenderer.invoke('scheduler:enable', { id }),
    disable: (id)   => ipcRenderer.invoke('scheduler:disable', { id }),
    runNow:  (id)   => ipcRenderer.invoke('scheduler:run-now', { id }),
    logs:    (id, limit) => ipcRenderer.invoke('scheduler:logs', { id, limit }),
  },

  // AI 客服回复
  aiReply: {
    generate:  (opts) => ipcRenderer.invoke('ai-reply:generate', opts),
    getConfig: ()     => ipcRenderer.invoke('ai-reply:get-config', {}),
    setConfig: (opts) => ipcRenderer.invoke('ai-reply:set-config', opts),
    getPrompt: ()     => ipcRenderer.invoke('ai-reply:get-prompt', {}),
    setPrompt: (opts) => ipcRenderer.invoke('ai-reply:set-prompt', opts),
    test:      ()     => ipcRenderer.invoke('ai-reply:test', {}),
  },

  // 抖音商品 SEO
  douyinSeo: {
    getConfig:    ()     => ipcRenderer.invoke('douyin-seo:get-config', {}),
    setConfig:    (opts) => ipcRenderer.invoke('douyin-seo:set-config', opts),
    analyzeTitle: (title) => ipcRenderer.invoke('douyin-seo:analyze-title', { title }),
    suggestTitle: (opts) => ipcRenderer.invoke('douyin-seo:suggest-title', opts),
    checkHealth:  (opts) => ipcRenderer.invoke('douyin-seo:check-health', opts),
    getReport:    ()     => ipcRenderer.invoke('douyin-seo:get-report', {}),
    applyTitle:   (opts) => ipcRenderer.invoke('douyin-seo:apply-title', opts),
    dailyScan:    ()     => ipcRenderer.invoke('douyin-seo:daily-scan', {}),
    updateCache:  (opts) => ipcRenderer.invoke('douyin-seo:update-cache', opts),
  },

  // 小红书内容监控
  xhsMonitor: {
    listKeywords: (tenantId) => ipcRenderer.invoke('xhs-monitor:list-keywords', { tenantId }),
    addKeyword:   (tenantId, item) => ipcRenderer.invoke('xhs-monitor:add-keyword', { tenantId, item }),
    deleteKeyword:(tenantId, id) => ipcRenderer.invoke('xhs-monitor:delete-keyword', { tenantId, id }),
    listNotes:    (opts) => ipcRenderer.invoke('xhs-monitor:list-notes', opts),
    addNote:      (tenantId, note) => ipcRenderer.invoke('xhs-monitor:add-note', { tenantId, note }),
    bulkImport:   (tenantId, keyword, rawText) => ipcRenderer.invoke('xhs-monitor:bulk-import', { tenantId, keyword, rawText }),
    deleteNote:   (tenantId, id) => ipcRenderer.invoke('xhs-monitor:delete-note', { tenantId, id }),
    summarizeNote:(tenantId, id) => ipcRenderer.invoke('xhs-monitor:summarize-note', { tenantId, id }),
    buildBrief:   (opts) => ipcRenderer.invoke('xhs-monitor:build-brief', opts),
    saveBriefToKb:(opts) => ipcRenderer.invoke('xhs-monitor:save-brief-to-kb', opts),
    createBriefTask:(opts) => ipcRenderer.invoke('xhs-monitor:create-brief-task', opts),
    getStats:     (tenantId) => ipcRenderer.invoke('xhs-monitor:get-stats', { tenantId }),
    seedSample:   (tenantId) => ipcRenderer.invoke('xhs-monitor:seed-sample', { tenantId }),
  },

  // 小红书发布
  xhsPublisher: {
    listDrafts:   (opts) => ipcRenderer.invoke('xhs-publisher:list-drafts', opts),
    addDraft:     (tenantId, draft) => ipcRenderer.invoke('xhs-publisher:add-draft', { tenantId, draft }),
    updateDraft:  (tenantId, id, fields) => ipcRenderer.invoke('xhs-publisher:update-draft', { tenantId, id, fields }),
    deleteDraft:  (tenantId, id) => ipcRenderer.invoke('xhs-publisher:delete-draft', { tenantId, id }),
    generateDraft:(opts) => ipcRenderer.invoke('xhs-publisher:generate-draft', opts),
    importFromMonitor:(tenantId, noteId) => ipcRenderer.invoke('xhs-publisher:import-from-monitor', { tenantId, noteId }),
    createScheduleTask:(opts) => ipcRenderer.invoke('xhs-publisher:create-schedule-task', opts),
    getStats:     (tenantId) => ipcRenderer.invoke('xhs-publisher:get-stats', { tenantId }),
    listOrders:   (opts) => ipcRenderer.invoke('xhs-publisher:list-orders', opts),
    createOrder:  (tenantId, draftId, order) => ipcRenderer.invoke('xhs-publisher:create-order', { tenantId, draftId, order }),
    updateOrder:  (tenantId, id, fields) => ipcRenderer.invoke('xhs-publisher:update-order', { tenantId, id, fields }),
    deleteOrder:  (tenantId, id) => ipcRenderer.invoke('xhs-publisher:delete-order', { tenantId, id }),
  },

  // 抖音本地生活直播控场
  douyinLive: {
    injectScript: (opts) => ipcRenderer.invoke('douyin-live:inject-script', opts || {}),
    listSessions: (tenantId) => ipcRenderer.invoke('douyin-live:list-sessions', { tenantId }),
    saveSession:  (tenantId, id, session) => ipcRenderer.invoke('douyin-live:save-session', { tenantId, id, session }),
    listQuestions:(opts) => ipcRenderer.invoke('douyin-live:list-questions', opts),
    addQuestion:  (tenantId, question) => ipcRenderer.invoke('douyin-live:add-question', { tenantId, question }),
    bulkImportQuestions:(tenantId, sessionId, rawText) => ipcRenderer.invoke('douyin-live:bulk-import-questions', { tenantId, sessionId, rawText }),
    updateQuestion:(tenantId, id, fields) => ipcRenderer.invoke('douyin-live:update-question', { tenantId, id, fields }),
    deleteQuestion:(tenantId, id) => ipcRenderer.invoke('douyin-live:delete-question', { tenantId, id }),
    suggestAnswer:(opts) => ipcRenderer.invoke('douyin-live:suggest-answer', opts),
    listScripts:  (opts) => ipcRenderer.invoke('douyin-live:list-scripts', opts),
    generateScript:(opts) => ipcRenderer.invoke('douyin-live:generate-script', opts),
    generateProductPitch:(opts) => ipcRenderer.invoke('douyin-live:generate-product-pitch', opts),
    saveScript:   (tenantId, sessionId, scene, content) => ipcRenderer.invoke('douyin-live:save-script', { tenantId, sessionId, scene, content }),
    listReminders:(opts) => ipcRenderer.invoke('douyin-live:list-reminders', opts),
    generateReminders:(opts) => ipcRenderer.invoke('douyin-live:generate-reminders', opts),
    updateReminder:(tenantId, id, fields) => ipcRenderer.invoke('douyin-live:update-reminder', { tenantId, id, fields }),
    getStats:     (opts) => ipcRenderer.invoke('douyin-live:get-stats', opts),
    seedSample:   (tenantId) => ipcRenderer.invoke('douyin-live:seed-sample', { tenantId }),
  },

  // 版本信息
  versions: {
    electron: process.versions.electron,
    node: process.versions.node
  },

  // AI 接口
  ai: {
    listConfigs:   ()       => ipcRenderer.invoke('ai:configs:list'),
    saveConfig:    (config) => ipcRenderer.invoke('ai:configs:save', config),
    deleteConfig:  (id)     => ipcRenderer.invoke('ai:configs:delete', { configId: id }),
    setActive:     (id)     => ipcRenderer.invoke('ai:configs:setActive', { configId: id }),
    getActive:     ()       => ipcRenderer.invoke('ai:configs:getActive'),
    ping:          (id)     => ipcRenderer.invoke('ai:ping', { configId: id }),
    chat:          (opts)   => ipcRenderer.invoke('ai:chat', opts),
  }
})
