// 积力底盘 - 渲染进程主逻辑
document.addEventListener('DOMContentLoaded', () => { initApp() })

function initApp() {
const jili = window.jili

// 标签页管理
let tabs = []
let activeTabId = null
let tabCounter = 0

// DOM引用
const tabBar = document.getElementById('tabBar')
const btnAddTab = document.getElementById('btnAddTab')
const webviewArea = document.getElementById('webviewArea')
const webviewPlaceholder = document.getElementById('webviewPlaceholder')
const statusText = document.getElementById('statusText')
const statusDot = document.querySelector('.status-dot')
const commandHint = document.getElementById('commandHint')
const commandPalette = document.getElementById('commandPalette')
const commandInput = document.getElementById('commandInput')
const commandResults = document.getElementById('commandResults')

const pageTemplates = {
  connectors: `<div class="page-section"><h2>🔌 连接器</h2><p class="subtitle">管理已安装的平台连接器</p><div class="connector-list" id="connectorList"><div class="empty-hint">加载中...</div></div></div>`,
  skills: `<div class="page-section"><h2>🧩 积木仓库</h2><p class="subtitle">所有已下载积木都集中收纳在这里。点击“加入使用区”即可把积木放到左侧独立的「积木使用区」栏目。仓库只负责管理，不会直接挤占工作界面。</p><div class="skill-column-head"><div><div class="skill-column-eyebrow">Block Library</div><div class="skill-column-title">仓库列表</div></div><div class="skill-column-meta" id="skillLibraryCount">0 个积木</div></div><div class="skill-library-list skill-list" id="skillLibraryList"><div class="empty-hint">加载中...</div></div></div>`,
  'skill-usage': `<div class="page-section"><h2>🧰 积木使用区</h2><p class="subtitle">这里只有你真正要用的积木。点击“插入”后绿灯亮起，说明这个积木开始运行；再点击“显示界面”才会打开它的操作界面。</p><div class="skill-column-head"><div><div class="skill-column-eyebrow">Usage Shelf</div><div class="skill-column-title">当前使用的积木</div></div><div class="skill-column-meta">已加入使用区</div></div><div class="skill-canvas-dropzone" id="skillCanvasDropzone"><div class="skill-canvas-list skill-list" id="skillCanvasList"><div class="empty-hint">先去积木仓库点击“加入使用区”，再回来插入和显示界面。</div></div></div></div><div class="page-section skill-workspace-section" id="skillWorkspaceSection"><div class="skill-workspace-header"><div><h2>🛠 积木工作区</h2><p class="subtitle" id="skillWorkspaceSubtitle">这里会显示当前被你“显示界面”的积木 GUI。知识库是门店与客户信息的共享知识底座，后续所有技能积木都可以调用它。</p></div></div><div class="skill-workspace-body" id="skillWorkspaceBody"><div class="empty-hint" id="skillWorkspaceEmpty">先把积木加入使用区，再点击“插入”，最后点击“显示界面”。</div></div></div>`,
  logs: `<div class="page-section"><h2>📋 系统日志</h2><p class="subtitle">底盘运行日志</p><div class="log-area" id="logArea">等待日志...</div></div>`,
  settings: `<div class="page-section"><h2>⚙️ 系统设置</h2><p class="subtitle">底盘配置</p><div class="setting-item"><span>版本</span><span id="settingVersion">-</span></div></div><div class="page-section"><h2>🤖 AI 配置</h2><p class="subtitle">配置 AI 接口（兼容 OpenAI 格式，支持任意代理/模型）</p><div id="aiConfigList"><div class="empty-hint">加载中...</div></div><button class="btn-primary" id="btnAddAiConfig" style="margin-top:12px">+ 新增配置</button></div><div class="page-section" id="aiConfigFormWrap" style="display:none"><h3 id="aiFormTitle">新增 AI 配置</h3><div class="setting-item"><span>配置名称</span><input id="aiName" placeholder="如：默认、GPT-4o、客户专用" style="width:200px;padding:4px 8px"></div><div class="setting-item"><span>API 地址</span><input id="aiBaseUrl" placeholder="https://api.openai.com/v1" style="width:280px;padding:4px 8px"></div><div class="setting-item"><span>API Key</span><input id="aiApiKey" type="password" placeholder="sk-xxxxxxxx" style="width:280px;padding:4px 8px"></div><div class="setting-item"><span>默认模型</span><input id="aiModel" placeholder="gpt-4o-mini" style="width:200px;padding:4px 8px"></div><div style="margin-top:12px;display:flex;gap:8px"><button class="btn-primary" id="btnSaveAiConfig">保存</button><button class="btn-secondary" id="btnCancelAiConfig">取消</button><button class="btn-secondary" id="btnTestAiConfig">测试连接</button><span id="aiTestResult" style="margin-left:8px;color:#666"></span></div></div>`,


}

let currentPage = 'dashboard'
let activeSkillPanelId = null
let skillCanvasIds = []
let cachedSkillPlugins = []
const collapsedSkillCategories = {
  library: new Set(),
  usage: new Set(),
}
const contentArea = document.getElementById('contentArea')

function getSimpleStepsMarkup(steps = []) {
  return `<div class="simple-steps">${steps.map((step, index) => `
    <div class="simple-step">
      <div class="simple-step-index">${index + 1}</div>
      <div class="simple-step-title">${escapeHtml(step.title || '')}</div>
      <div class="simple-step-desc">${escapeHtml(step.desc || '')}</div>
    </div>
  `).join('')}</div>`
}

function getAdvancedSectionMarkup(title, body, open = false) {
  return `<details class="simple-advanced"${open ? ' open' : ''}>
    <summary>${escapeHtml(title)}</summary>
    <div class="simple-advanced-body">${body}</div>
  </details>`
}

window.navigateTo = function(nav) { switchPage(nav) }

function loadSkillPlugins() {
  return jili.plugin.list().then(plugins => {
    const list = plugins.filter(p => p.type !== 'connector')
    cachedSkillPlugins = list
    normalizeSkillCanvas(list)
    return list
  })
}

function refreshSkillLibraryPage(list = cachedSkillPlugins) {
  const libraryList = document.getElementById('skillLibraryList')
  const libraryCount = document.getElementById('skillLibraryCount')
  if (!libraryList) return
  if (libraryCount) libraryCount.textContent = `${list.length} 个积木`
  libraryList.innerHTML = renderPluginGroupsWithScope(
    groupPluginsByCategory(list),
    libraryPluginCard,
    '暂无技能块插件',
    'library'
  )
  bindPluginActions()

  if (document.getElementById('skillCanvasList')) renderSkillBoard(list)
  if (document.getElementById('skillWorkspaceBody')) renderSkillWorkspace(list)
}

function refreshSkillUsagePage(list = cachedSkillPlugins) {
  renderSkillBoard(list)
  renderSkillWorkspace(list)
}

function switchPage(nav) {
  currentPage = nav
  // 清除非dashboard内容
  contentArea.querySelectorAll('.page-section').forEach(el => el.remove())
  
  if (nav === 'dashboard') {
    document.getElementById('dashboardPage').style.display = ''
  } else {
    document.getElementById('dashboardPage').style.display = 'none'
    const div = document.createElement('div')
    div.innerHTML = pageTemplates[nav] || `<div class="page-section"><h2>${nav}</h2></div>`
    while (div.firstElementChild) {
      contentArea.appendChild(div.firstElementChild)
    }
    if (nav === 'settings') {
      const sv = document.getElementById('settingVersion')
      if (sv) jili.getStatus().then(s => sv.textContent = `Electron ${s.version}`)
      initAiConfigPage()
    }
    if (nav === 'connectors') {
      jili.connector.list().then(connectors => {
        const el = document.getElementById('connectorList')
        if (!el) return
        el.innerHTML = connectors.length === 0
          ? '<div class="empty-hint">暂无连接器</div>'
          : connectors.map(c => connectorCard(c)).join('')
        bindConnectorActions()
      })
    }
    if (nav === 'skills') {
      loadSkillPlugins().then(list => {
        refreshSkillLibraryPage(list)
      })
    }
    if (nav === 'skill-usage') {
      loadSkillPlugins().then(list => {
        refreshSkillUsagePage(list)
      })
    }
    if (nav === 'logs') {
      // 加载历史事件
      jili.bus.getHistory(50).then(history => {
        const logArea = document.getElementById('logArea')
        if (!logArea) return
        logArea.innerHTML = ''
        if (history.length === 0) {
          logArea.textContent = '暂无事件记录'
          return
        }
        history.forEach(entry => appendBusLog(entry))
      })
    }
  }
}

// 导航
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
    item.classList.add('active')
    switchPage(item.dataset.nav)
  })
})

// 自定义弹窗
const urlModal = document.getElementById('urlModal')
const urlInput = document.getElementById('urlInput')
const urlConfirm = document.getElementById('urlConfirm')
const urlCancel = document.getElementById('urlCancel')

function showUrlModal() {
  urlInput.value = 'https://'
  urlModal.style.display = 'flex'
  setTimeout(() => urlInput.focus(), 50)
}
function hideUrlModal() {
  urlModal.style.display = 'none'
  urlInput.value = ''
}
urlConfirm.addEventListener('click', () => {
  const url = urlInput.value.trim()
  if (url && url.startsWith('http')) { hideUrlModal(); createTab(url) }
})
urlCancel.addEventListener('click', hideUrlModal)
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') urlConfirm.click()
  if (e.key === 'Escape') hideUrlModal()
})
urlModal.addEventListener('click', (e) => { if (e.target === urlModal) hideUrlModal() })

// 新建标签页
btnAddTab.addEventListener('click', () => { showUrlModal() })

function createTab(url, title) {
  tabCounter++
  const tabId = `tab_${tabCounter}`
  let tabTitle = title
  if (!tabTitle) {
    try { tabTitle = new URL(url).hostname } catch(e) { tabTitle = url.slice(0, 20) }
  }

  // 创建标签DOM
  const tabEl = document.createElement('div')
  tabEl.className = 'tab'
  tabEl.dataset.tabId = tabId
  tabEl.innerHTML = `<span class="tab-title">${tabTitle}</span><span class="tab-close" data-tab-id="${tabId}">✕</span>`
  tabEl.addEventListener('click', (e) => {
    if (!e.target.classList.contains('tab-close')) switchTab(tabId)
  })
  tabEl.querySelector('.tab-close').addEventListener('click', (e) => {
    e.stopPropagation()
    closeTab(tabId)
  })
  tabBar.appendChild(tabEl)

  // 创建webview
  const wv = document.createElement('webview')
  wv.id = `wv_${tabId}`
  wv.src = url
  wv.partition = `persist:${tabId}`
  wv.style.cssText = 'flex:1;width:100%;min-height:0;display:none;'
  wv.addEventListener('did-start-loading', () => {
    setStatus('加载中...', '#ffb300')
    updateProgress(20)
  })
  wv.addEventListener('load-commit', () => {
    updateProgress(60)
  })
  wv.addEventListener('did-stop-loading', () => {
    setStatus('就绪', '#4caf50')
    updateProgress(100)
    setTimeout(() => updateProgress(0), 600)
  })
  wv.addEventListener('dom-ready', () => { updateToolbar(wv) })
  wv.addEventListener('did-fail-load', (e) => {
    if (e.errorCode !== -3) setStatus('加载失败', '#e94560')
    updateProgress(0)
  })
  wv.addEventListener('did-navigate', (e) => { updateUrlBar(e.url); updateToolbar(wv) })
  wv.addEventListener('did-navigate-in-page', (e) => { updateUrlBar(e.url) })
  wv.addEventListener('page-title-updated', (e) => {
    tabEl.querySelector('.tab-title').textContent = e.title.slice(0, 16)
  })
  // 右键菜单
  wv.addEventListener('context-menu', (e) => {
    e.preventDefault()
    jili.showContextMenu({
      url: e.linkURL || '',
      pageURL: wv.getURL(),
      hasSelection: !!e.selectionText,
      selectionText: e.selectionText || ''
    })
  })
  webviewArea.appendChild(wv)

  tabs.push({ tabId, url, tabEl, wv })
  switchTab(tabId)
}

function createConnectorTab(payload) {
  const existing = tabs.find(t => t.connectorId === payload.connectorId)
  if (existing) {
    switchTab(existing.tabId)
    return
  }

  createTab(payload.url, payload.title)
  const active = getActiveTab()
  if (active) active.connectorId = payload.connectorId
}

// 工具栏引用
const wvToolbar = document.getElementById('wvToolbar')
const wvBack = document.getElementById('wvBack')
const wvForward = document.getElementById('wvForward')
const wvRefresh = document.getElementById('wvRefresh')
const wvUrlText = document.getElementById('wvUrlText')
const wvProgress = document.getElementById('wvProgress')

wvBack.addEventListener('click', () => { const t = getActiveTab(); if (t) t.wv.goBack() })
wvForward.addEventListener('click', () => { const t = getActiveTab(); if (t) t.wv.goForward() })
wvRefresh.addEventListener('click', () => { const t = getActiveTab(); if (t) t.wv.reload() })

function getActiveTab() { return tabs.find(t => t.tabId === activeTabId) }

function updateUrlBar(url) {
  if (wvUrlText) wvUrlText.textContent = url || 'about:blank'
}

function updateProgress(pct) {
  if (wvProgress) wvProgress.style.width = pct + '%'
}

function updateToolbar(wv) {
  if (!wv) return
  try {
    wvBack.disabled = !wv.canGoBack()
    wvForward.disabled = !wv.canGoForward()
    updateUrlBar(wv.getURL())
  } catch(e) { /* dom not ready yet */ }
}

function switchTab(tabId) {
  tabs.forEach(t => {
    t.wv.style.display = 'none'
    t.tabEl.classList.remove('active')
  })
  webviewPlaceholder.style.display = 'none'
  wvToolbar.style.display = 'none'

  const tab = tabs.find(t => t.tabId === tabId)
  if (tab) {
    tab.wv.style.display = 'flex'
    tab.tabEl.classList.add('active')
    activeTabId = tabId
    wvToolbar.style.display = 'flex'
    updateToolbar(tab.wv)
  }
}

function closeTab(tabId) {
  const idx = tabs.findIndex(t => t.tabId === tabId)
  if (idx === -1) return
  const tab = tabs[idx]
  tab.tabEl.remove()
  try { tab.wv.stop() } catch(e) {}
  tab.wv.remove()
  tabs.splice(idx, 1)

  if (activeTabId === tabId) {
    if (tabs.length > 0) switchTab(tabs[Math.max(0, idx - 1)].tabId)
    else { webviewPlaceholder.style.display = 'flex'; wvToolbar.style.display = 'none'; activeTabId = null }
  }
}

function setStatus(text, color) {
  statusText.textContent = text
  statusDot.style.background = color
}

function showToast(message) {
  const existing = document.getElementById('jiliToast')
  if (existing) existing.remove()
  const toast = document.createElement('div')
  toast.id = 'jiliToast'
  toast.className = 'jili-toast'
  toast.textContent = message
  document.body.appendChild(toast)
  requestAnimationFrame(() => {
    toast.dataset.visible = 'true'
  })
  setTimeout(() => {
    toast.dataset.visible = 'false'
    setTimeout(() => toast.remove(), 240)
  }, 2200)
}

// ===== 连接器辅助函数 =====
function connectorCard(c) {
  const statusMap = {
    idle: { color: '#888', label: '未连接' },
    connecting: { color: '#ffb300', label: '连接中...' },
    connected: { color: '#4caf50', label: '已连接' },
    error: { color: '#e94560', label: '错误' },
    disconnected: { color: '#888', label: '已断开' },
  }
  const s = statusMap[c.status] || { color: '#888', label: c.status }
  const canConnect = c.status === 'idle' || c.status === 'disconnected' || c.status === 'error'
  const canDisconnect = c.status === 'connected'
  return `<div class="connector-card" data-id="${c.id}">
    <div class="plugin-card-header">
      <span class="plugin-name">${c.manifest?.icon || '🔌'} ${c.name}</span>
      <span class="plugin-version">v${c.manifest?.version || '?'}</span>
      <span class="connector-status" data-id="${c.id}" style="color:${s.color}">${s.label}</span>
    </div>
    <div class="plugin-desc">${c.manifest?.description || ''}</div>
    ${c.error ? `<div class="connector-error">⚠️ ${c.error}</div>` : ''}
    <div class="plugin-actions">
      ${canConnect ? `<button class="plugin-btn connect-btn" data-id="${c.id}">连接</button>` : ''}
      ${canDisconnect ? `<button class="plugin-btn disconnect-btn" data-id="${c.id}">断开</button>` : ''}
    </div>
  </div>`
}

function bindConnectorActions(container) {
  const root = container || document
  root.querySelectorAll('.connect-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id
      btn.disabled = true
      btn.textContent = '连接中...'
      const res = await jili.connector.connect(id)
      const card = btn.closest('.connector-card')
      if (card) {
        const newCard = document.createElement('div')
        newCard.innerHTML = connectorCard(res)
        card.replaceWith(newCard.firstElementChild)
        bindConnectorActions(newCard.firstElementChild)
      }
      JiliBus.publish('connector:connected', { id, status: res.status })
      refreshDashboardCounts()
    })
  })
  root.querySelectorAll('.disconnect-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id
      const res = await jili.connector.disconnect(id)
      const card = btn.closest('.connector-card')
      if (card) {
        const newCard = document.createElement('div')
        newCard.innerHTML = connectorCard(res)
        card.replaceWith(newCard.firstElementChild)
        bindConnectorActions(newCard.firstElementChild)
      }
      refreshDashboardCounts()
    })
  })
}

// 监听连接器请求打开 tab
JiliBus.on('connector:open-tab', (payload) => {
  if (payload && payload.url) createConnectorTab(payload)
})

JiliBus.on('connector:close-tab', (payload) => {
  if (!payload || !payload.connectorId) return
  const tab = tabs.find(t => t.connectorId === payload.connectorId)
  if (tab) closeTab(tab.tabId)
})

// ===== 插件系统辅助函数 =====
function pluginCard(p) {
  const statusColor = p.status === 'active' ? '#4caf50' : '#888'
  const statusLabel = p.status === 'active' ? '已插入底盘' : '已从底盘拔出'
  const selectedClass = activeSkillPanelId === p.id ? ' selected' : ''
  const icon = p.id === 'knowledge-base' ? '📚' : '🧩'
  const helperText = p.id === 'knowledge-base'
    ? '门店与客户信息的共享知识底座'
    : (p.description || '业务能力积木')
  return `<div class="plugin-card${selectedClass}" data-id="${p.id}">
    <div class="plugin-card-header">
      <span class="plugin-icon">${icon}</span>
      <span class="plugin-version">v${p.version}</span>
    </div>
    <div class="plugin-name">${p.name}</div>
    <div class="plugin-status" style="color:${statusColor}">${statusLabel}</div>
    <div class="plugin-desc">${helperText}</div>
    <div class="plugin-actions">
      ${p.status === 'active'
        ? `<button class="plugin-btn unload-btn" data-id="${p.id}">拔出</button>`
        : `<button class="plugin-btn load-btn" data-id="${p.id}">插入</button>`}
    </div>
  </div>`
}

function libraryPluginCard(p) {
  const icon = p.id === 'knowledge-base' ? '📚' : '🧩'
  const helperText = p.id === 'knowledge-base'
    ? '门店与客户信息的共享知识底座'
    : (p.description || '业务能力积木')
  const inCanvas = skillCanvasIds.includes(p.id)
  const category = getPluginCategoryLabel(p)
  return `<div class="skill-list-item skill-list-library${inCanvas ? ' in-canvas' : ''}" data-id="${p.id}">
    <div class="skill-list-main">
      <span class="plugin-icon">${icon}</span>
      <div class="skill-list-copy">
        <div class="skill-list-title-row"><span class="plugin-name">${p.name}</span><span class="plugin-version">v${p.version}</span><span class="skill-category-tag">${category}</span></div>
        <div class="plugin-desc">${helperText}</div>
      </div>
    </div>
    <div class="skill-list-actions">
      <span class="drag-badge">${inCanvas ? '已在使用区' : '待加入'}</span>
      <button class="plugin-btn add-to-canvas-btn" data-id="${p.id}">${inCanvas ? '已加入' : '加入使用区'}</button>
    </div>
  </div>`
}

function canvasPluginCard(p) {
  const selectedClass = activeSkillPanelId === p.id ? ' selected' : ''
  const icon = p.id === 'knowledge-base' ? '📚' : '🧩'
  const helperText = p.id === 'knowledge-base'
    ? '共享门店知识底座'
    : (p.description || '业务能力积木')
  const isVisible = activeSkillPanelId === p.id
  const isInserted = p.status === 'active'
  const category = getPluginCategoryLabel(p)
  return `<div class="skill-list-item skill-list-canvas${selectedClass}" data-id="${p.id}">
    <div class="skill-list-main">
      <span class="plugin-icon">${icon}</span>
      <div class="skill-list-copy">
        <div class="skill-list-title-row">
          <span class="plugin-name">${p.name}</span>
          <span class="skill-category-tag">${category}</span>
          <span class="skill-light ${isInserted ? 'on' : 'off'}"></span>
          <span class="plugin-status">${isInserted ? '已插入' : '未插入'}</span>
        </div>
        <div class="plugin-desc">${helperText}</div>
      </div>
    </div>
    <div class="skill-list-actions">
      ${isInserted
        ? `<button class="plugin-btn unload-btn" data-id="${p.id}">拔出</button>`
        : `<button class="plugin-btn load-btn" data-id="${p.id}">插入</button>`}
      <button class="plugin-btn toggle-panel-btn" data-id="${p.id}" ${isInserted ? '' : 'disabled'}>${isVisible ? '隐藏界面' : '显示界面'}</button>
      <button class="plugin-btn remove-from-canvas-btn" data-id="${p.id}">移出列表</button>
    </div>
  </div>`
}

function normalizeSkillCanvas(plugins) {
  const list = plugins || []
  skillCanvasIds = skillCanvasIds.filter(id => list.some(p => p.id === id))
  if (activeSkillPanelId && !skillCanvasIds.includes(activeSkillPanelId)) activeSkillPanelId = null
}

function getPluginCategoryLabel(plugin) {
  const text = `${plugin.id || ''} ${plugin.name || ''} ${plugin.description || ''}`.toLowerCase()
  if (text.includes('douyin') || text.includes('抖音')) return '抖音板块'
  if (text.includes('xiaohongshu') || text.includes('小红书') || text.includes('xhs')) return '小红书板块'
  if (text.includes('meituan') || text.includes('美团')) return '美团板块'
  if (text.includes('ebooking') || text.includes('携程') || text.includes('trip')) return '酒旅板块'
  return '通用底盘'
}

function groupPluginsByCategory(plugins) {
  const order = ['抖音板块', '小红书板块', '美团板块', '酒旅板块', '通用底盘']
  const grouped = new Map()
  plugins.forEach(plugin => {
    const category = getPluginCategoryLabel(plugin)
    if (!grouped.has(category)) grouped.set(category, [])
    grouped.get(category).push(plugin)
  })
  return Array.from(grouped.entries())
    .sort((a, b) => {
      const ai = order.indexOf(a[0])
      const bi = order.indexOf(b[0])
      const av = ai === -1 ? Number.MAX_SAFE_INTEGER : ai
      const bv = bi === -1 ? Number.MAX_SAFE_INTEGER : bi
      return av - bv || a[0].localeCompare(b[0], 'zh-CN')
    })
}

function renderPluginGroups(groups, cardRenderer, emptyText) {
  return renderPluginGroupsWithScope(groups, cardRenderer, emptyText, 'library')
}

function renderPluginGroupsWithScope(groups, cardRenderer, emptyText, scope) {
  if (!groups.length) return `<div class="empty-hint">${emptyText}</div>`
  return groups.map(([category, items]) => `
    <div class="skill-category-block${collapsedSkillCategories[scope]?.has(category) ? ' collapsed' : ''}" data-category="${escapeHtml(category)}" data-scope="${scope}">
      <div class="skill-category-header">
        <button class="skill-category-toggle" type="button" data-category="${escapeHtml(category)}" data-scope="${scope}">
          <span class="skill-category-caret">${collapsedSkillCategories[scope]?.has(category) ? '▸' : '▾'}</span>
          <span class="skill-category-title">${escapeHtml(category)}</span>
        </button>
        <div class="skill-category-meta">${items.length} 个积木</div>
      </div>
      <div class="skill-category-list skill-list">
        ${items.map(cardRenderer).join('')}
      </div>
    </div>
  `).join('')
}

function renderSkillBoard(plugins) {
  const canvasList = document.getElementById('skillCanvasList')
  if (!canvasList) return

  const list = plugins || []

  const canvasPlugins = skillCanvasIds
    .map(id => list.find(p => p.id === id))
    .filter(Boolean)

  canvasList.innerHTML = renderPluginGroupsWithScope(
    groupPluginsByCategory(canvasPlugins),
    canvasPluginCard,
    '先在仓库里点“加入使用区”，需要时再插入并显示界面。',
    'usage'
  )

  bindPluginActions()
}

function bindPluginActions() {
  document.querySelectorAll('.skill-category-toggle:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', () => {
      const scope = btn.dataset.scope || 'library'
      const category = btn.dataset.category || ''
      const bucket = collapsedSkillCategories[scope] || (collapsedSkillCategories[scope] = new Set())
      if (bucket.has(category)) bucket.delete(category)
      else bucket.add(category)
      if (scope === 'library') refreshSkillLibraryPage()
      if (scope === 'usage') refreshSkillUsagePage()
    })
  })

  document.querySelectorAll('.add-to-canvas-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', () => {
      const id = btn.dataset.id
      if (!skillCanvasIds.includes(id)) skillCanvasIds.push(id)
      if (currentPage === 'skills') refreshSkillLibraryPage()
      if (currentPage === 'skill-usage') refreshSkillUsagePage()
    })
  })

  document.querySelectorAll('.toggle-panel-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', () => {
      const id = btn.dataset.id
      activeSkillPanelId = activeSkillPanelId === id ? null : id
      if (currentPage === 'skill-usage') refreshSkillUsagePage()
    })
  })

  document.querySelectorAll('.remove-from-canvas-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id
      const plugin = await jili.plugin.get(id).catch(() => null)
      if (plugin?.status === 'active') {
        const res = await jili.plugin.unload(id)
        if (!res?.success) return
      }
      if (activeSkillPanelId === id) activeSkillPanelId = null
      skillCanvasIds = skillCanvasIds.filter(item => item !== id)
      if (currentPage === 'skills') refreshSkillLibraryPage()
      if (currentPage === 'skill-usage') refreshSkillUsagePage()
    })
  })

  document.querySelectorAll('.unload-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id
      const res = await jili.plugin.unload(id)
      if (res.success) {
        if (activeSkillPanelId === id) activeSkillPanelId = null
        JiliBus.publish('plugin:unloaded', { id })
        refreshDashboardCounts()
        if (currentPage === 'skills') refreshSkillLibraryPage()
        if (currentPage === 'skill-usage') refreshSkillUsagePage()
      }
    })
  })

  document.querySelectorAll('.load-btn:not([data-bound])').forEach(btn => {
    btn.dataset.bound = '1'
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id
      const res = await jili.plugin.load(id)
      if (res.success) {
        JiliBus.publish('plugin:loaded', { id })
        refreshDashboardCounts()
        if (currentPage === 'skills') refreshSkillLibraryPage()
        if (currentPage === 'skill-usage') refreshSkillUsagePage()
      }
    })
  })
}

// ===== 私信自动回复 UI =====
function getAutoReplyPrivateMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">智能客服</div>
        <h3>💬 私信自动回复</h3>
        <p class="subtitle">监控抖音/美团私信，关键词规则优先，AI兜底回复，支持人工接管。</p>
      </div>
      <div class="skill-panel-badge">Auto Reply</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先注入脚本', desc: '先把平台消息接进来。' }, { title: '刷新消息', desc: '左边会出现待处理私信。' }, { title: '生成并发送', desc: '选一条消息，点生成回复即可。' }])}
    <div class="kb-toolbar" style="margin-bottom:16px">
      <button class="btn-primary" id="btnPmInject">🚀 注入监控脚本</button>
      <button class="btn-secondary" id="btnPmRefresh">🔄 刷新消息</button>
      <select id="pmPlatformFilter" style="padding:6px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:8px;color:var(--text);font-size:13px">
        <option value="">全部平台</option>
        <option value="douyin">抖音</option>
        <option value="meituan">美团</option>
      </select>
      <select id="pmStatusFilter" style="padding:6px 12px;background:var(--surface2);border:1px solid var(--border);border-radius:8px;color:var(--text);font-size:13px">
        <option value="">全部状态</option>
        <option value="pending">待回复</option>
        <option value="ai_replied">已回复</option>
        <option value="sent">已发送</option>
      </select>
    </div>
    <div id="pmStats" style="display:flex;gap:16px;margin-bottom:16px;flex-wrap:wrap"></div>
    <div style="display:flex;gap:16px;flex-wrap:wrap">
      <div style="flex:1;min-width:300px">
        <div style="font-size:13px;font-weight:600;margin-bottom:8px;color:var(--text2)">消息列表</div>
        <div id="pmMsgList" style="max-height:400px;overflow-y:auto"><div class="empty-hint">加载中...</div></div>
      </div>
      <div style="flex:1;min-width:300px">
        <div style="font-size:13px;font-weight:600;margin-bottom:8px;color:var(--text2)">回复预览</div>
        <div id="pmReplyPreview" style="background:var(--surface2);border-radius:10px;padding:16px;min-height:120px;font-size:13px;line-height:1.7;color:var(--text2)">点击消息查看AI回复</div>
        <div style="margin-top:8px;display:flex;gap:8px">
          <button class="btn-primary btn-sm" id="btnPmGenerate" style="display:none">🤖 生成回复</button>
          <button class="btn-secondary btn-sm" id="btnPmSend" style="display:none">✅ 标记已发送</button>
        </div>
      </div>
    </div>
    ${getAdvancedSectionMarkup('配置 / 关键词规则（不懂可以先不改）', `<div id="pmConfigPanel"></div>`)}
  </div>`
}

function initAutoReplyPrivatePage() {
  let activeMsgId = null
  let pmConfigLoaded = false

  // 注入脚本
  document.getElementById('btnPmInject').onclick = async () => {
    try {
      const r = await jili.autoReplyPrivate.injectScript()
      if (r?.ok) {
        const wv = document.querySelector('webview')
        if (wv) { wv.executeJavaScript(r.script); showToast('✅ 监控脚本已注入') }
        else showToast('⚠️ 请先在连接器中打开平台页面')
      } else showToast('❌ ' + (r?.error || '注入失败'))
    } catch(e) { showToast('❌ ' + e.message) }
  }

  // 统计
  async function loadStats() {
    try {
      const r = await jili.autoReplyPrivate.getStats({})
      if (!r?.ok) return
      document.getElementById('pmStats').innerHTML = [
        ['总消息', r.total], ['今日', r.today], ['待回复', r.pending], ['已回复', r.replied]
      ].map(([l,v]) => `<div style="background:var(--surface2);border-radius:8px;padding:10px 18px;text-align:center">
        <div style="font-size:20px;font-weight:700">${v}</div>
        <div style="font-size:12px;color:var(--text2)">${l}</div>
      </div>`).join('')
    } catch(e) {}
  }

  // 消息列表
  async function loadMessages() {
    const platform = document.getElementById('pmPlatformFilter').value
    const status = document.getElementById('pmStatusFilter').value
    try {
      const r = await jili.autoReplyPrivate.listMessages({ platform: platform||undefined, status: status||undefined, limit: 50 })
      const el = document.getElementById('pmMsgList')
      if (!r?.ok || !r.messages.length) { el.innerHTML = '<div class="empty-hint">暂无消息</div>'; return }
      el.innerHTML = r.messages.map(m => {
        const statusIcon = m.status==='pending'?'⏳':m.status==='sent'?'✅':'🤖'
        const platIcon = m.platform==='douyin'?'🎵':'🍊'
        return `<div class="kb-item" style="cursor:pointer;${activeMsgId===m.id?'border-color:var(--accent)':''}" data-id="${m.id}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span>${platIcon} ${escapeHtml(m.content.slice(0,40))}${m.content.length>40?'...':''}</span>
            <span style="font-size:11px">${statusIcon}</span>
          </div>
          ${m.ai_reply?`<div style="font-size:11px;color:var(--text2);margin-top:4px">💬 ${escapeHtml(m.ai_reply.slice(0,50))}...</div>`:''}
        </div>`
      }).join('')
      el.querySelectorAll('[data-id]').forEach(el2 => {
        el2.onclick = () => selectMessage(parseInt(el2.dataset.id), r.messages)
      })
    } catch(e) { document.getElementById('pmMsgList').innerHTML = '<div class="empty-hint">加载失败</div>' }
  }

  function selectMessage(id, messages) {
    activeMsgId = id
    const msg = messages.find(m => m.id === id)
    if (!msg) return
    const preview = document.getElementById('pmReplyPreview')
    const btnGen = document.getElementById('btnPmGenerate')
    const btnSend = document.getElementById('btnPmSend')
    preview.style.color = 'var(--text)'
    preview.textContent = msg.ai_reply || '（尚未生成回复）'
    btnGen.style.display = ''
    btnGen.dataset.id = id
    btnSend.style.display = msg.ai_reply ? '' : 'none'
    btnSend.dataset.id = id
  }

  document.getElementById('btnPmGenerate').onclick = async () => {
    const id = parseInt(document.getElementById('btnPmGenerate').dataset.id)
    document.getElementById('pmReplyPreview').textContent = '⏳ 生成中...'
    try {
      const r = await jili.autoReplyPrivate.generateReply({ msgId: id })
      if (r?.ok) {
        document.getElementById('pmReplyPreview').textContent = r.reply
        document.getElementById('btnPmSend').style.display = ''
        loadMessages()
      } else {
        document.getElementById('pmReplyPreview').textContent = '❌ ' + (r?.error || '生成失败')
      }
    } catch(e) { document.getElementById('pmReplyPreview').textContent = '❌ ' + e.message }
  }

  document.getElementById('btnPmSend').onclick = async () => {
    const id = parseInt(document.getElementById('btnPmSend').dataset.id)
    await jili.autoReplyPrivate.sendReply({ msgId: id })
    showToast('✅ 已标记为已发送')
    loadMessages(); loadStats()
  }

  document.getElementById('btnPmRefresh').onclick = () => { loadMessages(); loadStats() }
  document.getElementById('pmPlatformFilter').onchange = loadMessages
  document.getElementById('pmStatusFilter').onchange = loadMessages

  async function loadPmConfigPanel() {
    if (pmConfigLoaded) return
    const panel = document.getElementById('pmConfigPanel')
    const r = await jili.autoReplyPrivate.getConfig()
    const cfg = r?.config || {}
    const rules = r?.rules || []
    panel.innerHTML = `
      <div class="card" style="background:var(--surface2);border-radius:10px;padding:16px;margin-bottom:12px">
        <div class="field"><label style="font-size:12px;color:var(--text2)">店铺名称</label>
          <input id="pmCfgStore" value="${escapeHtml(cfg.store_name||'')}" style="width:100%;padding:6px 10px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px"></div>
        <div class="field"><label style="font-size:12px;color:var(--text2)">自定义提示词</label>
          <textarea id="pmCfgPrompt" style="width:100%;min-height:96px;padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:8px;color:var(--text);font-size:13px;line-height:1.6">${escapeHtml(cfg.custom_prompt||'')}</textarea></div>
        <div style="font-size:12px;color:var(--text2);margin-top:8px">此积木不单独接模型，回复统一调用底盘「设置」中的激活 AI。</div>
        <button class="btn-primary btn-sm" id="btnPmSaveCfg" style="margin-top:8px">保存配置</button>
      </div>
      <div style="font-size:13px;font-weight:600;margin-bottom:8px;color:var(--text2)">关键词规则（优先于AI）</div>
      <div id="pmRuleList">${rules.map((r,i)=>`
        <div style="display:flex;gap:8px;margin-bottom:6px">
          <input class="pm-rule-kw" value="${escapeHtml(r.keyword)}" placeholder="关键词，逗号分隔" style="flex:1;padding:5px 8px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">
          <input class="pm-rule-reply" value="${escapeHtml(r.reply)}" placeholder="回复内容" style="flex:2;padding:5px 8px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px">
          <button onclick="this.closest('div').remove()" style="background:var(--red);border:none;color:#fff;border-radius:6px;padding:0 10px;cursor:pointer">×</button>
        </div>`).join('')}</div>
      <button class="btn-secondary btn-sm" id="btnPmAddRule" style="margin-top:4px">+ 添加规则</button>
      <button class="btn-primary btn-sm" id="btnPmSaveRules" style="margin-top:4px;margin-left:8px">保存规则</button>
    `
    document.getElementById('btnPmSaveCfg').onclick = async () => {
      await jili.autoReplyPrivate.setConfig({ config: {
        store_name: document.getElementById('pmCfgStore').value,
        custom_prompt: document.getElementById('pmCfgPrompt').value,
      }})
      showToast('✅ 配置已保存')
    }
    document.getElementById('btnPmAddRule').onclick = () => {
      const div = document.createElement('div')
      div.style.cssText = 'display:flex;gap:8px;margin-bottom:6px'
      div.innerHTML = `<input class="pm-rule-kw" placeholder="关键词，逗号分隔" style="flex:1;padding:5px 8px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px"><input class="pm-rule-reply" placeholder="回复内容" style="flex:2;padding:5px 8px;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12px"><button onclick="this.closest('div').remove()" style="background:var(--red);border:none;color:#fff;border-radius:6px;padding:0 10px;cursor:pointer">×</button>`
      document.getElementById('pmRuleList').appendChild(div)
    }
    document.getElementById('btnPmSaveRules').onclick = async () => {
      const kws = [...document.querySelectorAll('.pm-rule-kw')].map(i=>i.value.trim())
      const replies = [...document.querySelectorAll('.pm-rule-reply')].map(i=>i.value.trim())
      const rules = kws.map((k,i)=>({keyword:k,reply:replies[i],enabled:true})).filter(r=>r.keyword&&r.reply)
      await jili.autoReplyPrivate.setConfig({ rules })
      showToast('✅ 规则已保存')
    }
    pmConfigLoaded = true
  }

  const pmAdvanced = document.querySelector('.simple-advanced')
  if (pmAdvanced) {
    pmAdvanced.addEventListener('toggle', () => {
      if (pmAdvanced.open) loadPmConfigPanel().catch(err => showToast('❌ ' + err.message))
    })
  }

  loadStats()
  loadMessages()

  // 自动化：监听到回复推送时自动填入webview
  JiliBus.on('auto-reply-private:send-to-webview', async (payload) => {
    if (!payload.reply) return
    const wv = document.querySelector('webview')
    if (!wv) return
    
    // 检查是否开启了自动发送配置
    const cfg = await jili.autoReplyPrivate.getConfig()
    if (cfg?.config?.auto_send !== '1') {
      jili.log('info', 'auto-reply-private', '收到回复推送，但未开启自动发送')
      return
    }

    jili.log('info', 'auto-reply-private', `正在将回复填入 webview: ${payload.reply.slice(0, 20)}...`)
    wv.executeJavaScript(`window.__jili_pm_send_reply(${JSON.stringify(payload.reply)}, ${JSON.stringify(payload.userId)})`)
      .then(res => {
        if (res && res.ok) {
          jili.autoReplyPrivate.sendReply({ msgId: payload.msgId })
          loadMessages(); loadStats()
        }
      })
  })
}

// ===== 美团数据复盘 UI =====
function getMeituanReportMarkup() {
  return `<div class="skill-panel skill-panel-mt-report">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">数据复盘</div>
        <h3>🍊 美团数据复盘</h3>
        <p class="subtitle">巡航采集美团商家后台经营数据（交易/流量/评价），AI生成全量复盘报告。</p>
      </div>
      <div class="skill-panel-badge">Meituan Analytics</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先打开后台', desc: '先在右侧连接器打开美团后台。' }, { title: '再注入采集', desc: '点击注入后，再去后台开始巡航。' }, { title: '最后生成报告', desc: '采集完成后回到底盘生成复盘。' }])}
    <div style="display:flex;gap:12px;margin-bottom:20px;flex-wrap:wrap">
      <button class="btn-primary" id="btnMtInject">🚀 注入采集脚本</button>
      <button class="btn-secondary" id="btnMtCruise">🛰 全自动巡航</button>
      <button class="btn-secondary" id="btnMtGenerate">📊 生成复盘报告</button>
      <button class="btn-secondary" id="btnMtRefresh">🔄 刷新报告列表</button>
    </div>
    <div class="mt-report-hint" id="mtReportHint" style="color:#8b90a7;font-size:13px;margin-bottom:16px">点击「注入采集脚本」后，在美团商家后台点击「一键巡航采集」按钮开始采集数据。</div>
    <div id="mtReportList" style="margin-bottom:20px"></div>
    <div id="mtReportContent" style="background:#1a1d26;border-radius:12px;padding:20px;font-size:13px;line-height:1.8;white-space:pre-wrap;display:none"></div>
  </div>`
}

function initMeituanReportPage() {
  const hint = document.getElementById('mtReportHint')
  const reportList = document.getElementById('mtReportList')
  const reportContent = document.getElementById('mtReportContent')

  // 注入采集脚本
  document.getElementById('btnMtInject').onclick = async () => {
    try {
      const result = await jili.meituanReport.injectScript()
      if (result && result.ok) {
        // 找到美团webview注入
        const wv = document.querySelector('webview')
        if (wv) {
          wv.executeJavaScript(result.script)
          hint.textContent = '✅ 脚本已注入！请在美团商家后台点击右下角「一键巡航采集」按钮。'
          hint.style.color = '#4ade80'
        } else {
          hint.textContent = '⚠️ 请先在连接器中打开美团商家后台，再注入脚本。'
          hint.style.color = '#fb923c'
        }
      } else {
        hint.textContent = '❌ 注入失败: ' + (result?.error || '未知错误')
        hint.style.color = '#f87171'
      }
    } catch(e) {
      hint.textContent = '❌ ' + e.message
      hint.style.color = '#f87171'
    }
  }

  document.getElementById('btnMtCruise').onclick = async () => {
    hint.textContent = '⏳ 正在执行全自动巡航...'
    hint.style.color = '#60a5fa'
    try {
      const result = await jili.meituanReport.runCruise({})
      if (result && result.ok) {
        hint.textContent = '✅ 全自动巡航完成，可以继续生成复盘报告。'
        hint.style.color = '#4ade80'
      } else {
        hint.textContent = '❌ ' + (result?.error || '巡航失败')
        hint.style.color = '#f87171'
      }
    } catch(e) {
      hint.textContent = '❌ ' + e.message
      hint.style.color = '#f87171'
    }
  }

  // 生成报告
  document.getElementById('btnMtGenerate').onclick = async () => {
    hint.textContent = '⏳ 正在生成报告...'
    hint.style.color = '#60a5fa'
    try {
      const result = await jili.meituanReport.generate({})
      if (result && result.ok) {
        hint.textContent = '✅ 报告生成成功！'
        hint.style.color = '#4ade80'
        reportContent.textContent = result.report_md
        reportContent.style.display = 'block'
        loadMtReportList()
      } else {
        hint.textContent = '❌ ' + (result?.error || '生成失败')
        hint.style.color = '#f87171'
      }
    } catch(e) {
      hint.textContent = '❌ ' + e.message
      hint.style.color = '#f87171'
    }
  }

  // 刷新列表
  document.getElementById('btnMtRefresh').onclick = () => loadMtReportList()

  async function loadMtReportList() {
    try {
      const result = await jili.meituanReport.list({})
      if (!result || !result.ok || !result.reports.length) {
        reportList.innerHTML = '<div class="empty-hint">暂无报告，请先采集数据并生成报告。</div>'
        return
      }
      reportList.innerHTML = result.reports.map(r => {
        const date = new Date(r.created_at * 1000).toLocaleString('zh-CN')
        return `<div class="kb-item" style="cursor:pointer" data-sid="${r.session_id}">
          <div style="font-weight:600">📊 复盘报告 #${r.id}</div>
          <div style="font-size:12px;color:#8b90a7">${date} · session: ${r.session_id}</div>
        </div>`
      }).join('')
      reportList.querySelectorAll('[data-sid]').forEach(el => {
        el.onclick = async () => {
          const r = await jili.meituanReport.get({ sessionId: el.dataset.sid })
          if (r && r.ok) {
            reportContent.textContent = r.report_md
            reportContent.style.display = 'block'
          }
        }
      })
    } catch(e) {
      reportList.innerHTML = '<div class="empty-hint">加载失败: ' + e.message + '</div>'
    }
  }

  loadMtReportList()
}

function getKnowledgeBaseWorkspaceMarkup() {
  return `<div class="skill-panel skill-panel-kb"><div class="skill-panel-hero"><div><div class="skill-panel-eyebrow">共享知识底座</div><h3>知识库</h3><p class="subtitle">这里维护的是门店与客户相关的通用信息，不属于单一 AI 回复积木。后续任何技能积木，只要需要门店资料、服务政策、业务规范、客户上下文，都可以调用这里的内容。</p></div><div class="skill-panel-badge">Shared Context</div></div>${getSimpleStepsMarkup([{ title: '先选客户', desc: '先确认当前租户，再新增或搜索知识。' }, { title: '填一条信息', desc: '只填分类、标题、内容三项就能保存。' }, { title: '其他积木复用', desc: '保存后，回复、发布、复盘都能直接调用。' }])}<div class="kb-toolbar"><input class="kb-input" id="kbTenantId" placeholder="租户ID，如 tenant_demo" value="tenant_demo" /><input class="kb-input" id="kbSearch" placeholder="搜索分类、标题、内容" /><button class="btn-secondary" id="kbReloadBtn">刷新</button></div><div class="kb-form"><input class="kb-input" id="kbCategory" placeholder="分类，如 门店基础信息 / 售后规则 / 服务承诺" /><input class="kb-input" id="kbTitle" placeholder="标题，如 营业时间" /><textarea class="kb-textarea" id="kbContent" placeholder="输入门店、服务、客户沟通相关知识内容"></textarea><div class="kb-actions"><button class="btn-primary" id="kbSaveBtn">新增条目</button><button class="btn-secondary" id="kbCancelEditBtn" style="display:none">取消编辑</button><button class="btn-secondary" id="kbTextBtn">生成 AI 文本预览</button></div></div><div class="kb-preview" id="kbPreview" style="display:none"></div><div class="kb-list" id="kbList"><div class="empty-hint">加载中...</div></div></div>`
}

function getAiReplyMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">AI 回复引擎</div>
        <h3>🤖 AI 客服回复</h3>
        <p class="subtitle">这里只维护门店语境和回复 Prompt。真正的大模型配置统一在底盘「设置」里管理，所有积木都直接复用底盘 AI。</p>
      </div>
      <div class="skill-panel-badge">Reply Engine</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '填门店名', desc: '告诉系统你是哪家店。' }, { title: '写回复风格', desc: '一句话说清想要的回复口气。' }, { title: '点测试看看', desc: '先看效果，再交给其他积木复用。' }])}
    <div class="skill-card-soft">
      <div class="field-label">门店名称</div>
      <input class="kb-input" id="aiReplyStoreName" placeholder="如：示例门店">
      <div class="field-label">回复风格</div>
      <textarea class="kb-textarea" id="aiReplyPrompt" placeholder="例如：热情一点、简短一点、像真人客服，不要太官方"></textarea>
      <div class="skill-inline-actions">
        <button class="btn-primary" id="btnAiReplySaveConfig">保存</button>
        <button class="btn-secondary" id="btnAiReplySavePrompt">保存风格</button>
        <button class="btn-secondary" id="btnAiReplyTest">试一下效果</button>
      </div>
      <div class="skill-result-note" id="aiReplyConfigHint">底盘 AI 会自动用于这里的测试与生成。</div>
    </div>
    ${getAdvancedSectionMarkup('查看测试结果', `<div class="field-label">测试结果</div><div class="skill-preview-box skill-preview-large" id="aiReplyTestResult">点击“测试回复”后，这里会显示候选回复。</div>`)}
  </div>`
}

function initAiReplyPage() {
  const hint = document.getElementById('aiReplyConfigHint')
  const result = document.getElementById('aiReplyTestResult')
  const storeNameEl = document.getElementById('aiReplyStoreName')
  const promptEl = document.getElementById('aiReplyPrompt')

  async function loadConfig() {
    const cfgRes = await jili.aiReply.getConfig()
    const promptRes = await jili.aiReply.getPrompt()
    const cfg = cfgRes?.config || {}
    if (storeNameEl) storeNameEl.value = cfg.storeName || ''
    promptEl.value = promptRes?.prompt || ''
    hint.textContent = '已载入门店语境配置，模型来自底盘设置'
  }

  document.getElementById('btnAiReplySaveConfig').onclick = async () => {
    const res = await jili.aiReply.setConfig({ storeName: storeNameEl.value.trim() })
    hint.textContent = res?.ok ? '✅ 配置已保存' : `❌ ${res?.error || '保存失败'}`
  }

  document.getElementById('btnAiReplySavePrompt').onclick = async () => {
    const res = await jili.aiReply.setPrompt({ prompt: promptEl.value.trim() })
    hint.textContent = res?.ok ? '✅ Prompt 已保存' : `❌ ${res?.error || '保存失败'}`
  }

  document.getElementById('btnAiReplyTest').onclick = async () => {
    result.textContent = '⏳ 正在生成测试回复...'
    const res = await jili.aiReply.test()
    if (!res?.ok) {
      result.textContent = `❌ ${res?.error || '测试失败'}`
      return
    }
    result.textContent = (res.candidates || []).map((item, idx) => `${idx + 1}. ${item}`).join('\n\n') || res.auto_reply || '未返回候选回复'
  }

  loadConfig().catch(err => {
    hint.textContent = `❌ ${err.message}`
  })
}

function getReviewManagerMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">评价运营</div>
        <h3>⭐ 评价管理</h3>
        <p class="subtitle">采集平台评价，批量生成回复，并维护门店口碑处理状态。</p>
      </div>
      <div class="skill-panel-badge">Review Ops</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先拉取评价', desc: '先把平台评价取进来。' }, { title: '点一条看看', desc: '左边选中后，右边就会出现回复。' }, { title: '满意就完成', desc: '满意就标记已回复，不满意再重生成。' }])}
    <div class="skill-grid-2">
      <div class="skill-card-soft">
        ${getAdvancedSectionMarkup('筛选设置（不懂可以先不改）', `<div class="skill-inline-form">
          <input class="kb-input" id="reviewTenantId" placeholder="租户ID" value="tenant_demo">
          <select class="kb-input" id="reviewPlatform">
            <option value="douyin">抖音</option>
            <option value="meituan">美团</option>
          </select>
          <select class="kb-input" id="reviewStatus">
            <option value="">全部状态</option>
            <option value="pending">待回复</option>
            <option value="replied">已回复</option>
          </select>
        </div>`)}
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnReviewFetch">先导入几条评价</button>
          <button class="btn-secondary" id="btnReviewRefresh">重新看看</button>
          <button class="btn-secondary" id="btnReviewBatchReply">一键生成回复</button>
        </div>
        <div class="skill-stats-grid" id="reviewStats"></div>
        <div class="skill-list-panel" id="reviewList"><div class="empty-hint">加载中...</div></div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">当前评价</div>
        <div class="skill-preview-box skill-preview-tall" id="reviewCurrentText">点击左侧评价后，这里会显示评价内容。</div>
        <div class="field-label">AI 回复建议</div>
        <div class="skill-preview-box skill-preview-tall" id="reviewReplyPreview">生成回复后会显示在这里。</div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnReviewGenerate" style="display:none">重新生成</button>
          <button class="btn-secondary" id="btnReviewMark" style="display:none">确认已回复</button>
          <button class="btn-secondary" id="btnReviewDelete" style="display:none">删掉这条</button>
        </div>
      </div>
    </div>
  </div>`
}

function initReviewManagerPage() {
  let selectedReview = null
  const tenantInput = document.getElementById('reviewTenantId')
  const platformSelect = document.getElementById('reviewPlatform')
  const statusSelect = document.getElementById('reviewStatus')
  const listEl = document.getElementById('reviewList')
  const statsEl = document.getElementById('reviewStats')
  const currentTextEl = document.getElementById('reviewCurrentText')
  const previewEl = document.getElementById('reviewReplyPreview')
  const btnGenerate = document.getElementById('btnReviewGenerate')
  const btnMark = document.getElementById('btnReviewMark')
  const btnDelete = document.getElementById('btnReviewDelete')
  const repliedMap = { pending: false, replied: true }

  async function loadStats() {
    const res = await jili.review.stats({ tenantId: tenantInput.value.trim() || 'tenant_demo' })
    const stats = res?.stats || {}
    const rows = Object.entries(stats)
    statsEl.innerHTML = rows.length
      ? rows.map(([platform, row]) => `<div class="skill-stat-card"><div class="skill-stat-title">${platform === 'douyin' ? '抖音' : '美团'}</div><div class="skill-stat-values">总数 ${row.total} · 待回复 ${row.pending} · 已回复 ${row.replied}</div></div>`).join('')
      : '<div class="empty-hint">当前还没有评价数据</div>'
  }

  async function loadReviews() {
    const res = await jili.review.list({
      tenantId: tenantInput.value.trim() || 'tenant_demo',
      platform: platformSelect.value || undefined,
      replied: statusSelect.value ? repliedMap[statusSelect.value] : undefined,
      limit: 50,
    })
    const reviews = res?.reviews || []
    if (!reviews.length) {
      listEl.innerHTML = '<div class="empty-hint">暂无评价，先点击“采集示例评价”导入一批样例。</div>'
      return
    }
    listEl.innerHTML = reviews.map(item => `<button class="skill-list-row${selectedReview?.id === item.id ? ' selected' : ''}" data-id="${item.id}" type="button"><div><div class="skill-row-title">${escapeHtml(item.reviewer || '匿名用户')} · ${'★'.repeat(Math.max(1, item.rating || 0))}</div><div class="skill-row-subtitle">${item.platform} · ${escapeHtml((item.content || '').slice(0, 60))}</div></div><span class="drag-badge">${item.replied ? '已回复' : '待处理'}</span></button>`).join('')
    listEl.querySelectorAll('[data-id]').forEach(btn => {
      btn.onclick = () => {
        selectedReview = reviews.find(item => item.id === btn.dataset.id)
        currentTextEl.textContent = selectedReview?.content || ''
        previewEl.textContent = selectedReview?.reply_text || '点击“生成回复”后，这里会显示建议。'
        btnGenerate.style.display = ''
        btnMark.style.display = ''
        btnDelete.style.display = ''
        loadReviews()
      }
    })
  }

  document.getElementById('btnReviewFetch').onclick = async () => {
    const res = await jili.review.fetch({ tenantId: tenantInput.value.trim() || 'tenant_demo', platform: platformSelect.value || 'douyin' })
    showToast(res?.ok ? `✅ 已采集 ${res.count} 条评价` : `❌ ${res?.error || '采集失败'}`)
    await loadStats()
    await loadReviews()
  }

  document.getElementById('btnReviewRefresh').onclick = async () => {
    await loadStats()
    await loadReviews()
  }

  document.getElementById('btnReviewBatchReply').onclick = async () => {
    previewEl.textContent = '⏳ 正在批量生成回复...'
    const res = await jili.review.batchReply({ tenantId: tenantInput.value.trim() || 'tenant_demo', platform: platformSelect.value || 'douyin', limit: 20 })
    previewEl.textContent = res?.ok
      ? ((res.results || []).map((item, idx) => `${idx + 1}. ${item.reply || item.error || ''}`).join('\n\n') || '没有待处理评价')
      : `❌ ${res?.error || '批量生成失败'}`
    await loadReviews()
  }

  btnGenerate.onclick = async () => {
    if (!selectedReview) return
    previewEl.textContent = '⏳ 正在生成回复...'
    const res = await jili.review.reply({ tenantId: tenantInput.value.trim() || 'tenant_demo', reviewId: selectedReview.id })
    previewEl.textContent = res?.ok ? (res.reply || '已生成') : `❌ ${res?.error || '生成失败'}`
  }

  btnMark.onclick = async () => {
    if (!selectedReview) return
    const res = await jili.review.markReplied({
      tenantId: tenantInput.value.trim() || 'tenant_demo',
      id: selectedReview.id,
      replyText: previewEl.textContent.trim()
    })
    showToast(res?.ok ? '✅ 已标记为已回复' : '❌ 标记失败')
    await loadStats()
    await loadReviews()
  }

  btnDelete.onclick = async () => {
    if (!selectedReview) return
    const res = await jili.review.delete({ tenantId: tenantInput.value.trim() || 'tenant_demo', id: selectedReview.id })
    if (res?.ok) {
      selectedReview = null
      currentTextEl.textContent = '点击左侧评价后，这里会显示评价内容。'
      previewEl.textContent = '生成回复后会显示在这里。'
      btnGenerate.style.display = 'none'
      btnMark.style.display = 'none'
      btnDelete.style.display = 'none'
      showToast('✅ 已删除评价')
      await loadStats()
      await loadReviews()
    }
  }

  platformSelect.onchange = loadReviews
  statusSelect.onchange = loadReviews
  tenantInput.onchange = async () => {
    selectedReview = null
    await loadStats()
    await loadReviews()
  }

  loadStats().catch(() => {})
  loadReviews().catch(() => {})
}

function getDouyinReportMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">经营复盘</div>
        <h3>📊 抖音数据复盘</h3>
        <p class="subtitle">注入采集脚本，抓取抖音来客经营数据，并生成可回看的复盘报告。</p>
      </div>
      <div class="skill-panel-badge">Douyin Report</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先打开抖音后台', desc: '右侧先有平台页面。' }, { title: '点注入', desc: '把采集脚本注进去。' }, { title: '生成复盘', desc: '采集后回来看报告。' }])}
    <div class="skill-inline-actions">
      <button class="btn-primary" id="btnDyInject">第一步：接入后台</button>
      <button class="btn-secondary" id="btnDyGenerate">第二步：生成报告</button>
      <button class="btn-secondary" id="btnDyRefresh">查看历史报告</button>
    </div>
    <div class="skill-result-note" id="dyReportHint">请先在连接器中打开抖音来客后台，再注入脚本。</div>
    <div class="skill-grid-2">
      <div class="skill-card-soft">
        <div class="field-label">历史报告</div>
        <div class="skill-list-panel" id="dyReportList"><div class="empty-hint">加载中...</div></div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">报告内容</div>
        <div class="skill-preview-box skill-preview-large" id="dyReportContent">生成或选择左侧报告后，这里会展示完整复盘结果。</div>
      </div>
    </div>
  </div>`
}

function initDouyinReportPage() {
  const hint = document.getElementById('dyReportHint')
  const listEl = document.getElementById('dyReportList')
  const contentEl = document.getElementById('dyReportContent')

  async function loadReports() {
    const res = await jili.reportDouyin.list({})
    const reports = res?.reports || []
    listEl.innerHTML = reports.length
      ? reports.map(item => `<button class="skill-list-row" type="button" data-id="${item.id}"><div><div class="skill-row-title">报告 #${item.id}</div><div class="skill-row-subtitle">session ${item.session_id}</div></div><span class="drag-badge">查看</span></button>`).join('')
      : '<div class="empty-hint">暂无抖音复盘报告</div>'
    listEl.querySelectorAll('[data-id]').forEach(btn => {
      btn.onclick = async () => {
        const detail = await jili.reportDouyin.get({ id: Number(btn.dataset.id) })
        contentEl.textContent = detail?.ok ? detail.report.report_md : `❌ ${detail?.error || '读取失败'}`
      }
    })
  }

  document.getElementById('btnDyInject').onclick = async () => {
    const res = await jili.reportDouyin.injectScript()
    if (!res?.ok) {
      hint.textContent = `❌ ${res?.error || '注入失败'}`
      return
    }
    const wv = document.querySelector('webview')
    if (!wv) {
      hint.textContent = '⚠️ 当前没有可注入的后台页面，请先打开抖音来客页面。'
      return
    }
    await wv.executeJavaScript(res.script)
    hint.textContent = '✅ 脚本已注入。请在抖音来客后台触发采集，再回来生成复盘报告。'
  }

  document.getElementById('btnDyGenerate').onclick = async () => {
    contentEl.textContent = '⏳ 正在生成抖音复盘报告...'
    const res = await jili.reportDouyin.generate({})
    contentEl.textContent = res?.ok ? res.report_md : `❌ ${res?.error || '生成失败'}`
    if (res?.ok) loadReports()
  }

  document.getElementById('btnDyRefresh').onclick = () => loadReports()
  loadReports().catch(err => {
    listEl.innerHTML = `<div class="empty-hint">加载失败：${escapeHtml(err.message)}</div>`
  })
}

function getDouyinSeoMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">流量优化</div>
        <h3>📈 抖音商品 SEO</h3>
        <p class="subtitle">管理抖音商品卡体检、标题分析与候选标题建议，为商品转化优化提供统一操作面板。</p>
      </div>
      <div class="skill-panel-badge">SEO Studio</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先输标题', desc: '先输入当前商品标题。' }, { title: '看看问题', desc: '先看标题哪里不够好。' }, { title: '拿建议去改', desc: '满意再拿去改商品卡。' }])}
    <div class="skill-card-soft">
      <div class="field-label">商品标题</div>
      <input class="kb-input" id="seoTitleInput" placeholder="把你现在的商品标题贴进来">
      <textarea class="kb-textarea" id="seoContextInput" placeholder="补充一点商品卖点、适用场景、规格，不填也可以"></textarea>
      <div class="skill-inline-actions">
        <button class="btn-primary" id="btnSeoAnalyze">看看哪里有问题</button>
        <button class="btn-secondary" id="btnSeoSuggest">给我几个更好的标题</button>
      </div>
      <div class="skill-preview-box skill-preview-large" id="seoAnalysisResult">分析结果会显示在这里。</div>
    </div>
    ${getAdvancedSectionMarkup('高级设置与体检概览（不懂可以先不碰）', `<div class="skill-grid-2" style="margin-top:16px">
      <div class="skill-card-soft">
        <div class="skill-inline-form">
          <input class="kb-input" id="seoGroupId" placeholder="商品分组ID">
          <input class="kb-input" id="seoFeishuChatId" placeholder="飞书 Chat ID">
          <label><input type="checkbox" id="seoNotifyFeishu">启用飞书通知</label>
        </div>
        <div class="skill-inline-form">
          <input class="kb-input" id="seoCtrThreshold" placeholder="CTR 阈值，如 3">
          <input class="kb-input" id="seoScoreThreshold" placeholder="分数阈值，如 75">
        </div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnSeoSaveConfig">保存配置</button>
          <button class="btn-secondary" id="btnSeoDailyScan">执行每日扫描</button>
          <button class="btn-secondary" id="btnSeoRefreshReport">刷新体检</button>
        </div>
        <div class="skill-result-note" id="seoHint">加载中...</div>
        <div class="field-label">SEO 体检概览</div>
        <div class="skill-preview-box skill-preview-large" id="seoReportBox">等待体检结果...</div>
      </div>
    </div>`)}
  </div>`
}

function initDouyinSeoPage() {
  const hint = document.getElementById('seoHint')
  const reportBox = document.getElementById('seoReportBox')
  const analysisBox = document.getElementById('seoAnalysisResult')

  async function loadConfig() {
    const res = await jili.douyinSeo.getConfig()
    const cfg = res?.config || {}
    document.getElementById('seoGroupId').value = cfg.groupid || ''
    document.getElementById('seoFeishuChatId').value = cfg.feishu_chat_id || ''
    document.getElementById('seoNotifyFeishu').checked = cfg.notify_feishu === true
    document.getElementById('seoCtrThreshold').value = cfg.ctr_threshold ?? ''
    document.getElementById('seoScoreThreshold').value = cfg.score_threshold ?? ''
    hint.textContent = '当前 SEO 配置已载入'
  }

  async function loadReport() {
    const res = await jili.douyinSeo.getReport()
    if (!res?.ok) {
      reportBox.textContent = `❌ ${res?.error || '读取失败'}`
      return
    }
    const optimizeList = (res.optimize_list || []).slice(0, 8)
    reportBox.textContent = [
      `最近扫描：${res.lastScan || '暂无'}`,
      `商品总数：${res.total_products || 0}`,
      `需优化商品：${res.need_optimize || 0}`,
      '',
      optimizeList.length ? '待优化商品：' : '当前暂无待优化商品',
      ...optimizeList.map((item, idx) => `${idx + 1}. ${item.name} ｜ ${item.score}分 ｜ ${item.issues.join('，')}`)
    ].join('\n')
  }

  document.getElementById('btnSeoSaveConfig').onclick = async () => {
    const res = await jili.douyinSeo.setConfig({
      groupid: document.getElementById('seoGroupId').value.trim(),
      feishu_chat_id: document.getElementById('seoFeishuChatId').value.trim(),
      notify_feishu: document.getElementById('seoNotifyFeishu').checked,
      ctr_threshold: document.getElementById('seoCtrThreshold').value.trim(),
      score_threshold: document.getElementById('seoScoreThreshold').value.trim(),
    })
    hint.textContent = res?.ok ? '✅ SEO 配置已保存' : `❌ ${res?.error || '保存失败'}`
  }

  document.getElementById('btnSeoDailyScan').onclick = async () => {
    hint.textContent = '⏳ 正在执行每日扫描...'
    const res = await jili.douyinSeo.dailyScan()
    hint.textContent = res?.ok ? `✅ 扫描完成，问题 ${res.issues ?? 0} 个，待优化 ${res.need_optimize ?? 0} 个` : `❌ ${res?.error || '扫描失败'}`
    loadReport()
  }

  document.getElementById('btnSeoRefreshReport').onclick = () => loadReport()

  document.getElementById('btnSeoAnalyze').onclick = async () => {
    const title = document.getElementById('seoTitleInput').value.trim()
    if (!title) {
      analysisBox.textContent = '请输入一个商品标题'
      return
    }
    const res = await jili.douyinSeo.analyzeTitle(title)
    analysisBox.textContent = res?.ok
      ? [`评分：${res.score}`, `问题：${(res.issues || []).join('；') || '无明显问题'}`, `建议：${(res.tips || []).join('；') || '暂无'}`].join('\n\n')
      : `❌ ${res?.error || '分析失败'}`
  }

  document.getElementById('btnSeoSuggest').onclick = async () => {
    const title = document.getElementById('seoTitleInput').value.trim()
    if (!title) {
      analysisBox.textContent = '请输入一个商品标题'
      return
    }
    analysisBox.textContent = '⏳ 正在生成候选标题...'
    const res = await jili.douyinSeo.suggestTitle({
      title,
      context: document.getElementById('seoContextInput').value.trim(),
    })
    analysisBox.textContent = res?.ok
      ? [`原标题：${res.original || title}`, `评分：${res.score}`, `问题：${(res.issues || []).join('；') || '无'}`, '', '候选标题：', ...(res.suggestions || []).map((item, idx) => `${idx + 1}. ${item}`)].join('\n')
      : `❌ ${res?.error || '生成失败'}`
  }

  loadConfig().catch(err => { hint.textContent = `❌ ${err.message}` })
  loadReport().catch(err => { reportBox.textContent = `❌ ${err.message}` })
}

function getSchedulerMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">调度中枢</div>
        <h3>⏰ 定时任务</h3>
        <p class="subtitle">统一管理积木的自动执行计划，适合给巡检、复盘、采集等积木加上固定周期。</p>
      </div>
      <div class="skill-panel-badge">Scheduler</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先起个名字', desc: '任务名写清楚一点，后面好认。' }, { title: '告诉系统多久做一次', desc: '填执行动作和执行间隔。' }, { title: '保存后看结果', desc: '右侧会记录执行日志。' }])}
    <div class="skill-grid-2">
      <div class="skill-card-soft">
        <div class="skill-inline-form">
          <input class="kb-input" id="schedulerTaskId" placeholder="任务编号，如 seo-daily">
          <input class="kb-input" id="schedulerTaskName" placeholder="任务名称，如 每天检查标题">
        </div>
        <div class="skill-inline-form">
          <input class="kb-input" id="schedulerTaskType" placeholder="要做什么，如 douyin-seo:daily-scan">
          <input class="kb-input" id="schedulerInterval" placeholder="多久一次，如 30m / 1h / 1d">
        </div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnSchedulerAdd">保存这个任务</button>
          <button class="btn-secondary" id="btnSchedulerRefresh">刷新列表</button>
        </div>
        <div class="skill-result-note" id="schedulerHint">支持简单间隔格式：30s / 5m / 1h / 1d</div>
        ${getAdvancedSectionMarkup('高级参数（懂 JSON 再填）', `<textarea class="kb-textarea" id="schedulerPayload" placeholder='任务 payload，JSON 格式，可留空，例如 {"tenantId":"tenant_demo"}'></textarea>`)}
        <div class="skill-list-panel" id="schedulerTaskList"><div class="empty-hint">加载中...</div></div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">任务日志</div>
        <div class="skill-preview-box skill-preview-large" id="schedulerLogBox">点击左侧任务后，这里会展示最近执行日志。</div>
      </div>
    </div>
  </div>`
}

function initSchedulerPage() {
  let selectedTaskId = null
  const hint = document.getElementById('schedulerHint')
  const listEl = document.getElementById('schedulerTaskList')
  const logBox = document.getElementById('schedulerLogBox')

  async function loadLogs(taskId) {
    if (!taskId) {
      logBox.textContent = '点击左侧任务后，这里会展示最近执行日志。'
      return
    }
    const logs = await jili.scheduler.logs(taskId, 20)
    logBox.textContent = logs?.length
      ? logs.map(item => `${new Date((item.started_at || 0) * 1000).toLocaleString('zh-CN')} ｜ ${item.ok ? '成功' : '失败'} ｜ ${item.duration_ms || 0}ms${item.error ? ` ｜ ${item.error}` : ''}`).join('\n')
      : '当前任务还没有执行日志。'
  }

  async function loadTasks() {
    const tasks = await jili.scheduler.list()
    if (!tasks?.length) {
      listEl.innerHTML = '<div class="empty-hint">当前没有定时任务，先在上方新增一个。</div>'
      loadLogs(null)
      return
    }
    listEl.innerHTML = tasks.map(task => `<div class="skill-list-row${selectedTaskId === task.id ? ' selected' : ''}" data-id="${task.id}"><div><div class="skill-row-title">${escapeHtml(task.name)}</div><div class="skill-row-subtitle">${escapeHtml(task.task_type)} · ${Math.round((task.interval_ms || 0) / 1000)} 秒间隔</div></div><div class="skill-inline-actions compact"><button class="btn-secondary scheduler-run-btn" data-id="${task.id}">立即执行</button><button class="btn-secondary scheduler-toggle-btn" data-id="${task.id}" data-enabled="${task.enabled}">${task.enabled ? '禁用' : '启用'}</button><button class="btn-secondary scheduler-remove-btn" data-id="${task.id}">删除</button></div></div>`).join('')

    listEl.querySelectorAll('.skill-list-row').forEach(row => {
      row.onclick = (event) => {
        if (event.target.closest('button')) return
        selectedTaskId = row.dataset.id
        loadTasks()
        loadLogs(selectedTaskId)
      }
    })

    listEl.querySelectorAll('.scheduler-run-btn').forEach(btn => {
      btn.onclick = async () => {
        const res = await jili.scheduler.runNow(btn.dataset.id)
        hint.textContent = res?.ok ? '✅ 任务执行成功' : `❌ ${res?.error || '执行失败'}`
        loadLogs(btn.dataset.id)
      }
    })

    listEl.querySelectorAll('.scheduler-toggle-btn').forEach(btn => {
      btn.onclick = async () => {
        if (btn.dataset.enabled === '1') await jili.scheduler.disable(btn.dataset.id)
        else await jili.scheduler.enable(btn.dataset.id)
        loadTasks()
      }
    })

    listEl.querySelectorAll('.scheduler-remove-btn').forEach(btn => {
      btn.onclick = async () => {
        await jili.scheduler.remove(btn.dataset.id)
        if (selectedTaskId === btn.dataset.id) selectedTaskId = null
        loadTasks()
      }
    })
  }

  document.getElementById('btnSchedulerAdd').onclick = async () => {
    try {
      const rawPayload = document.getElementById('schedulerPayload').value.trim()
      await jili.scheduler.add({
        id: document.getElementById('schedulerTaskId').value.trim(),
        name: document.getElementById('schedulerTaskName').value.trim(),
        taskType: document.getElementById('schedulerTaskType').value.trim(),
        interval: document.getElementById('schedulerInterval').value.trim(),
        payload: rawPayload ? JSON.parse(rawPayload) : {}
      })
      hint.textContent = '✅ 定时任务已创建'
      loadTasks()
    } catch (err) {
      hint.textContent = `❌ ${err.message}`
    }
  }

  document.getElementById('btnSchedulerRefresh').onclick = () => loadTasks()
  loadTasks().catch(err => { hint.textContent = `❌ ${err.message}` })
}

function getXhsMonitorMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">内容监控</div>
        <h3>📕 小红书内容监控</h3>
        <p class="subtitle">维护监控关键词、沉淀笔记内容池，并通过底盘 AI 生成摘要和监控简报。后面可以继续接发布积木、知识库、定时任务。</p>
      </div>
      <div class="skill-panel-badge">XHS Monitor</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先导入内容', desc: '可以先导入示例，马上看到效果。' }, { title: '让系统帮你总结', desc: '一键得到热点总结和建议。' }, { title: '有用就存起来', desc: '写入知识库或加入定时任务。' }])}
    <div class="skill-grid-2">
      <div class="skill-card-soft">
        ${getAdvancedSectionMarkup('筛选设置（不懂可以先不改）', `<div class="skill-inline-form">
          <input class="kb-input" id="xhsTenantId" placeholder="租户ID" value="tenant_demo">
          <input class="kb-input" id="xhsSearchInput" placeholder="搜索标题、作者、正文">
        </div>`)}
        <div class="skill-inline-actions">
          <button class="btn-secondary" id="btnXhsSeed">先放几条示例</button>
          <button class="btn-secondary" id="btnXhsRefresh">重新看看</button>
          <button class="btn-primary" id="btnXhsBuildBrief">帮我总结</button>
          <button class="btn-secondary" id="btnXhsSaveBriefToKb">存进知识库</button>
          <button class="btn-secondary" id="btnXhsCreateTask">每天自动做</button>
        </div>
        <div class="skill-stats-grid" id="xhsStats"></div>
        ${getAdvancedSectionMarkup('关键词管理（想长期监控时再用）', `<div class="field-label">监控关键词</div>
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsKeyword" placeholder="如：重庆探店">
          <input class="kb-input" id="xhsKeywordCategory" placeholder="分类，如 探店选题">
        </div>
        <textarea class="kb-textarea" id="xhsKeywordNote" placeholder="补充说明：你想盯什么、为什么要盯"></textarea>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnXhsAddKeyword">新增关键词</button>
        </div>
        <div class="skill-list-panel" id="xhsKeywordList"><div class="empty-hint">加载中...</div></div>`)}
      </div>
      <div class="skill-card-soft">
        <div class="field-label">手动加一条内容</div>
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsNoteKeyword" placeholder="关联关键词">
          <input class="kb-input" id="xhsNoteAuthor" placeholder="作者">
        </div>
        <input class="kb-input" id="xhsNoteTitle" placeholder="标题">
        <textarea class="kb-textarea" id="xhsNoteContent" placeholder="正文内容"></textarea>
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsNoteTags" placeholder="标签，用逗号分隔">
          <input class="kb-input" id="xhsNoteUrl" placeholder="原文链接，可选">
        </div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnXhsAddNote">保存这条内容</button>
        </div>
        <div class="field-label">监控简报 / AI 输出</div>
        <div class="skill-preview-box skill-preview-large" id="xhsBriefBox">点击“生成监控简报”后，这里会展示内容趋势、表达方式和可执行选题建议。</div>
      </div>
    </div>
    ${getAdvancedSectionMarkup('批量导入搜索结果', `<div class="skill-row-subtitle" style="margin-bottom:10px">如果你已经整理好一批内容，可以一次性贴进来。</div>
      <textarea class="kb-textarea skill-tall-textarea" id="xhsBulkRaw" placeholder="示例：&#10;重庆夜晚氛围感酒吧推荐&#10;作者：山城玩咖&#10;标签：重庆探店, 酒吧&#10;链接：https://...&#10;正文内容..."></textarea>
      <div class="skill-inline-actions">
        <button class="btn-primary" id="btnXhsBulkImport">一次性导入</button>
      </div>`)}
    <div class="skill-card-soft" style="margin-top:16px">
      <div class="field-label">内容池</div>
      <div class="skill-list-panel" id="xhsNoteList"><div class="empty-hint">加载中...</div></div>
    </div>
  </div>`
}

function initXhsMonitorPage() {
  let selectedKeyword = ''
  const tenantInput = document.getElementById('xhsTenantId')
  const searchInput = document.getElementById('xhsSearchInput')
  const keywordListEl = document.getElementById('xhsKeywordList')
  const noteListEl = document.getElementById('xhsNoteList')
  const statsEl = document.getElementById('xhsStats')
  const briefEl = document.getElementById('xhsBriefBox')

  const tenantId = () => tenantInput.value.trim() || 'tenant_demo'

  async function loadStats() {
    const res = await jili.xhsMonitor.getStats(tenantId())
    const stats = res?.stats || {}
    statsEl.innerHTML = [
      ['关键词', stats.keywordCount || 0],
      ['内容条目', stats.noteCount || 0],
      ['已摘要', stats.summarizedCount || 0],
    ].map(([label, value]) => `<div class="skill-stat-card"><div class="skill-stat-title">${label}</div><div class="skill-stat-values">${value}</div></div>`).join('')
  }

  async function loadKeywords() {
    const res = await jili.xhsMonitor.listKeywords(tenantId())
    const keywords = res?.keywords || []
    if (!keywords.length) {
      keywordListEl.innerHTML = '<div class="empty-hint">还没有监控关键词，先新增一个。</div>'
      return
    }
    keywordListEl.innerHTML = keywords.map(item => `
      <div class="skill-list-row${selectedKeyword === item.keyword ? ' selected' : ''}" data-id="${item.id}" data-keyword="${escapeHtml(item.keyword)}">
        <div>
          <div class="skill-row-title">${escapeHtml(item.keyword)}</div>
          <div class="skill-row-subtitle">${escapeHtml(item.category || '未分类')} · ${escapeHtml(item.note || '无补充说明')}</div>
        </div>
        <div class="skill-inline-actions compact">
          <button class="btn-secondary xhs-pick-keyword-btn" data-keyword="${escapeHtml(item.keyword)}">筛选内容</button>
          <button class="btn-secondary xhs-delete-keyword-btn" data-id="${item.id}">删除</button>
        </div>
      </div>
    `).join('')

    keywordListEl.querySelectorAll('.xhs-pick-keyword-btn').forEach(btn => {
      btn.onclick = () => {
        selectedKeyword = btn.dataset.keyword
        document.getElementById('xhsNoteKeyword').value = selectedKeyword
        loadKeywords()
        loadNotes()
      }
    })
    keywordListEl.querySelectorAll('.xhs-delete-keyword-btn').forEach(btn => {
      btn.onclick = async () => {
        await jili.xhsMonitor.deleteKeyword(tenantId(), Number(btn.dataset.id))
        if (selectedKeyword && ![...keywordListEl.querySelectorAll('[data-keyword]')].some(el => el.dataset.keyword === selectedKeyword)) {
          selectedKeyword = ''
        }
        loadKeywords()
        loadNotes()
        loadStats()
      }
    })
  }

  async function loadNotes() {
    const res = await jili.xhsMonitor.listNotes({
      tenantId: tenantId(),
      keyword: selectedKeyword,
      search: searchInput.value.trim(),
      limit: 50
    })
    const notes = res?.notes || []
    if (!notes.length) {
      noteListEl.innerHTML = '<div class="empty-hint">当前没有内容条目。你可以手动录入，或先导入示例数据。</div>'
      return
    }
    noteListEl.innerHTML = notes.map(item => `
      <div class="skill-list-row">
        <div style="flex:1;min-width:0">
          <div class="skill-row-title">${escapeHtml(item.title)}</div>
          <div class="skill-row-subtitle">${escapeHtml(item.author || '未知作者')} · ${escapeHtml(item.keyword || '未关联关键词')}</div>
          <div class="skill-row-subtitle">${escapeHtml((item.content || '').slice(0, 120))}${item.content.length > 120 ? '...' : ''}</div>
          ${item.ai_summary ? `<div class="skill-preview-box" style="margin-top:10px;min-height:auto">${escapeHtml(item.ai_summary)}</div>` : ''}
        </div>
        <div class="skill-inline-actions compact">
          <button class="btn-secondary xhs-summarize-btn" data-id="${item.id}">AI 摘要</button>
          <button class="btn-secondary xhs-delete-note-btn" data-id="${item.id}">删除</button>
        </div>
      </div>
    `).join('')

    noteListEl.querySelectorAll('.xhs-summarize-btn').forEach(btn => {
      btn.onclick = async () => {
        briefEl.textContent = '⏳ 正在生成单条笔记摘要...'
        const res = await jili.xhsMonitor.summarizeNote(tenantId(), Number(btn.dataset.id))
        briefEl.textContent = res?.ok ? res.summary : `❌ ${res?.error || '生成失败'}`
        loadNotes()
        loadStats()
      }
    })
    noteListEl.querySelectorAll('.xhs-delete-note-btn').forEach(btn => {
      btn.onclick = async () => {
        await jili.xhsMonitor.deleteNote(tenantId(), Number(btn.dataset.id))
        loadNotes()
        loadStats()
      }
    })
  }

  document.getElementById('btnXhsAddKeyword').onclick = async () => {
    const keyword = document.getElementById('xhsKeyword').value.trim()
    if (!keyword) {
      showToast('请先输入关键词')
      return
    }
    await jili.xhsMonitor.addKeyword(tenantId(), {
      keyword,
      category: document.getElementById('xhsKeywordCategory').value.trim(),
      note: document.getElementById('xhsKeywordNote').value.trim()
    })
    document.getElementById('xhsKeyword').value = ''
    document.getElementById('xhsKeywordCategory').value = ''
    document.getElementById('xhsKeywordNote').value = ''
    loadKeywords()
    loadStats()
  }

  document.getElementById('btnXhsAddNote').onclick = async () => {
    const title = document.getElementById('xhsNoteTitle').value.trim()
    const content = document.getElementById('xhsNoteContent').value.trim()
    if (!title || !content) {
      showToast('标题和正文不能为空')
      return
    }
    await jili.xhsMonitor.addNote(tenantId(), {
      keyword: document.getElementById('xhsNoteKeyword').value.trim(),
      author: document.getElementById('xhsNoteAuthor').value.trim(),
      title,
      content,
      tags: document.getElementById('xhsNoteTags').value.trim(),
      url: document.getElementById('xhsNoteUrl').value.trim(),
      source: 'manual'
    })
    document.getElementById('xhsNoteAuthor').value = ''
    document.getElementById('xhsNoteTitle').value = ''
    document.getElementById('xhsNoteContent').value = ''
    document.getElementById('xhsNoteTags').value = ''
    document.getElementById('xhsNoteUrl').value = ''
    loadNotes()
    loadStats()
  }

  document.getElementById('btnXhsBuildBrief').onclick = async () => {
    briefEl.textContent = '⏳ 正在生成监控简报...'
    const res = await jili.xhsMonitor.buildBrief({
      tenantId: tenantId(),
      keyword: selectedKeyword,
      limit: 8
    })
    briefEl.textContent = res?.ok ? res.brief : `❌ ${res?.error || '生成失败'}`
  }

  document.getElementById('btnXhsSaveBriefToKb').onclick = async () => {
    const brief = briefEl.textContent.trim()
    if (!brief || brief.startsWith('点击“生成监控简报”')) {
      showToast('请先生成监控简报')
      return
    }
    const res = await jili.xhsMonitor.saveBriefToKb({
      tenantId: tenantId(),
      keyword: selectedKeyword,
      brief
    })
    showToast(res?.ok ? `✅ 已写入知识库：${res.title}` : `❌ ${res?.error || '写入失败'}`)
  }

  document.getElementById('btnXhsCreateTask').onclick = async () => {
    const res = await jili.xhsMonitor.createBriefTask({
      tenantId: tenantId(),
      keyword: selectedKeyword,
      interval: '1d'
    })
    showToast(res?.ok ? `✅ 已创建任务：${res.id}` : `❌ ${res?.error || '创建失败'}`)
  }

  document.getElementById('btnXhsBulkImport').onclick = async () => {
    const rawText = document.getElementById('xhsBulkRaw').value.trim()
    if (!rawText) {
      showToast('请先粘贴搜索结果内容')
      return
    }
    const res = await jili.xhsMonitor.bulkImport(tenantId(), selectedKeyword || document.getElementById('xhsNoteKeyword').value.trim(), rawText)
    showToast(res?.ok ? `✅ 已导入 ${res.imported} 条内容` : `❌ ${res?.error || '导入失败'}`)
    if (res?.ok) document.getElementById('xhsBulkRaw').value = ''
    loadNotes()
    loadStats()
  }

  document.getElementById('btnXhsRefresh').onclick = async () => {
    await loadStats()
    await loadKeywords()
    await loadNotes()
  }

  document.getElementById('btnXhsSeed').onclick = async () => {
    const res = await jili.xhsMonitor.seedSample(tenantId())
    showToast(res?.ok ? `✅ 已导入 ${res.seeded} 条示例内容` : `❌ ${res?.error || '导入失败'}`)
    await loadStats()
    await loadKeywords()
    await loadNotes()
  }

  searchInput.oninput = () => loadNotes()
  tenantInput.onchange = async () => {
    selectedKeyword = ''
    briefEl.textContent = '点击“生成监控简报”后，这里会展示内容趋势、表达方式和可执行选题建议。'
    await loadStats()
    await loadKeywords()
    await loadNotes()
  }

  loadStats().catch(() => {})
  loadKeywords().catch(() => {})
  loadNotes().catch(() => {})
}

function getXhsPublisherMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">内容发布</div>
        <h3>📝 小红书发布</h3>
        <p class="subtitle">把监控积木沉淀下来的内容加工成发布草稿，支持 AI 生成标题/正文、草稿池管理和计划发布准备。</p>
      </div>
      <div class="skill-panel-badge">XHS Publisher</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先准备草稿', desc: '导入监控内容，或者让 AI 先起草。' }, { title: '确认发布时间', desc: '确认标题、正文、发布时间。' }, { title: '准备好就待发', desc: '高级发布单留给更复杂的场景。' }])}
    <div class="skill-grid-2">
      <div class="skill-card-soft">
        ${getAdvancedSectionMarkup('筛选设置（不懂可以先不改）', `<div class="skill-inline-form">
          <input class="kb-input" id="xhsPubTenantId" placeholder="租户ID" value="tenant_demo">
          <select class="kb-input" id="xhsPubDraftStatus">
            <option value="">全部状态</option>
            <option value="draft">草稿</option>
            <option value="ready">待发</option>
          </select>
        </div>`)}
        <div class="skill-inline-actions">
          <button class="btn-secondary" id="btnXhsPubRefresh">重新看看草稿</button>
        </div>
        <div class="skill-stats-grid" id="xhsPubStats"></div>
        <div class="field-label">从监控内容导入</div>
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsPubMonitorNoteId" placeholder="监控内容 ID">
          <button class="btn-secondary" id="btnXhsPubImportMonitor">放进草稿箱</button>
        </div>
        <div class="field-label">草稿池</div>
        <div class="skill-list-panel" id="xhsPubDraftList"><div class="empty-hint">加载中...</div></div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">AI 生成草稿</div>
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsPubTopic" placeholder="主题，如 重庆夜生活探店">
          <input class="kb-input" id="xhsPubAngle" placeholder="角度，如 约会氛围 / 朋友聚会">
        </div>
        <textarea class="kb-textarea" id="xhsPubSourceText" placeholder="参考素材，可粘贴监控摘要、门店亮点、活动信息"></textarea>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnXhsPubGenerate">帮我起草</button>
          <button class="btn-secondary" id="btnXhsPubSave">保存这篇草稿</button>
        </div>
        <div class="field-label">标题</div>
        <input class="kb-input" id="xhsPubTitle" placeholder="AI 生成或手动输入标题">
        <div class="field-label">正文</div>
        <textarea class="kb-textarea skill-tall-textarea" id="xhsPubContent" placeholder="AI 生成或手动编辑正文"></textarea>
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsPubTags" placeholder="标签，用逗号分隔">
          <input class="kb-input" id="xhsPubPublishTime" placeholder="计划发布时间，如 2026-04-03 20:00">
        </div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnXhsPubMarkReady">准备好了，待发</button>
          <button class="btn-secondary" id="btnXhsPubCreateTask">到时间自动提醒</button>
          <button class="btn-secondary" id="btnXhsPubCreateOrder">打开发布单</button>
        </div>
        <div class="skill-result-note" id="xhsPubHint">可以先从监控积木导入内容，也可以直接让 AI 生成小红书草稿。</div>
      </div>
    </div>
    ${getAdvancedSectionMarkup('发布单与执行细节（客户不懂可以先不碰）', `<div class="skill-grid-2" style="margin-top:16px">
      <div class="skill-card-soft">
        <div class="field-label">发布单列表</div>
        <div class="skill-list-panel" id="xhsPubOrderList"><div class="empty-hint">还没有发布单，先选择草稿后点击“生成发布单”。</div></div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">当前发布单</div>
        <input class="kb-input" id="xhsOrderName" placeholder="发布单名称">
        <div class="skill-inline-form">
          <input class="kb-input" id="xhsOrderPublishTime" placeholder="发布时间，如 2026-04-03 20:00">
          <input class="kb-input" id="xhsOrderOwner" placeholder="发布负责人，如 运营小王">
        </div>
        <div class="skill-inline-form">
          <select class="kb-input" id="xhsOrderStatus">
            <option value="pending">待准备</option>
            <option value="ready">待发布</option>
            <option value="published">已发布</option>
          </select>
          <select class="kb-input" id="xhsOrderApprovalStatus">
            <option value="pending_review">待审核</option>
            <option value="approved">审核通过</option>
            <option value="rework">需返工</option>
          </select>
        </div>
        <div class="field-label">封面素材位</div>
        <input class="kb-input" id="xhsOrderCoverAssets" placeholder="如：封面图A, 封面图B, 首图视频封面">
        <div class="field-label">素材清单</div>
        <input class="kb-input" id="xhsOrderMaterials" placeholder="如：封面图1, 封面图2, 门店视频素材">
        <div class="field-label">检查项</div>
        <textarea class="kb-textarea" id="xhsOrderChecklist" placeholder="每行一项，例如：&#10;标题已确认&#10;正文已确认&#10;封面素材已齐"></textarea>
        <div class="field-label">审核备注</div>
        <textarea class="kb-textarea" id="xhsOrderApprovalNote" placeholder="填写审核意见、修改建议、通过说明"></textarea>
        <div class="field-label">发布备注</div>
        <textarea class="kb-textarea" id="xhsOrderNotes" placeholder="填写发布前备注、执行说明、注意事项"></textarea>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnXhsOrderSave">保存发布单</button>
          <button class="btn-secondary" id="btnXhsOrderDelete">删除发布单</button>
        </div>
      </div>
    </div>`)}
  </div>`
}

function getDouyinLocalLiveMarkup() {
  return `<div class="skill-panel">
    <div class="skill-panel-hero">
      <div>
        <div class="skill-panel-eyebrow">直播控场</div>
        <h3>🎙️ 抖音本地生活直播控场</h3>
        <p class="subtitle">围绕本地生活直播场景，管理直播主题、高频问题、快捷答和口播话术，先把主播最常用的控场动作整合在一起。</p>
      </div>
      <div class="skill-panel-badge">Live Control</div>
    </div>
    ${getSimpleStepsMarkup([{ title: '先建一场直播', desc: '填直播标题、门店和主推套餐。' }, { title: '再收问题', desc: '把直播间高频问题记下来。' }, { title: '一键出话术', desc: '系统给你快捷答和口播建议。' }])}
    <div class="skill-grid-2">
      <div class="skill-card-soft">
        <div class="skill-inline-form">
          <input class="kb-input" id="dyLiveTenantId" placeholder="租户ID" value="tenant_demo">
          <button class="btn-secondary" id="btnDyLiveSeed">先放示例</button>
          <button class="btn-secondary" id="btnDyLiveRefresh">重新看看</button>
        </div>
        <div class="field-label">直播场次</div>
        <input class="kb-input" id="dyLiveTitle" placeholder="直播标题，如 周五夜生活团购专场">
        <div class="skill-inline-form">
          <input class="kb-input" id="dyLiveStoreName" placeholder="门店名称">
          <input class="kb-input" id="dyLiveOffer" placeholder="当前主推，如 双人微醺套餐">
        </div>
        <textarea class="kb-textarea" id="dyLiveTopic" placeholder="这一场主要讲什么，例如：适合约会、朋友聚会、停车方便、周末可用"></textarea>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnDyLiveSaveSession">保存这场直播</button>
        </div>
        <div class="skill-stats-grid" id="dyLiveStats"></div>
        <div class="field-label">直播列表</div>
        <div class="skill-list-panel" id="dyLiveSessionList"><div class="empty-hint">加载中...</div></div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">高频问题</div>
        <div class="skill-inline-actions">
          <button class="btn-secondary" id="btnDyLiveInject">接入直播页面</button>
          <button class="btn-secondary" id="btnDyLiveCaptureQuestions">从页面抓问题</button>
        </div>
        <input class="kb-input" id="dyLiveQuestionInput" placeholder="例如：这个套餐周末能不能用？">
        <div class="skill-inline-form">
          <select class="kb-input" id="dyLiveQuestionPriority">
            <option value="normal">普通</option>
            <option value="high">高频</option>
          </select>
          <button class="btn-primary" id="btnDyLiveAddQuestion">记下这个问题</button>
        </div>
        ${getAdvancedSectionMarkup('批量导入评论/提问', `<textarea class="kb-textarea" id="dyLiveBulkQuestions" placeholder="一行一个问题，例如：&#10;这个套餐周末能不能用？&#10;店在哪里，好不好停车？&#10;需要提前预约吗？"></textarea>
        <div class="skill-inline-actions">
          <button class="btn-secondary" id="btnDyLiveBulkImport">一次性导入问题</button>
        </div>`)}
        <div class="field-label">现在最该答的 3 个问题</div>
        <div class="skill-focus-board" id="dyLiveFocusList"><div class="empty-hint">先收集一些问题，这里会自动挑出最该优先处理的。</div></div>
        <div class="skill-list-panel" id="dyLiveQuestionList"><div class="empty-hint">先保存一场直播，再开始收问题。</div></div>
      </div>
    </div>
    <div class="skill-grid-2" style="margin-top:16px">
      <div class="skill-card-soft">
        <div class="field-label">快捷答建议</div>
        <div class="skill-preview-box skill-preview-large" id="dyLiveAnswerBox">选中一个问题后，点“生成快捷答”，这里会给主播一段能直接说的话。</div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnDyLiveSuggestAnswer">生成快捷答</button>
          <button class="btn-secondary" id="btnDyLiveToPitch">一键变讲解点</button>
          <button class="btn-secondary" id="btnDyLiveMarkDone">标记已处理</button>
        </div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">控场话术</div>
        <div class="skill-stage-switch" id="dyLiveSceneSwitch">
          <button class="btn-secondary dy-live-scene-btn active" data-scene="opening">开场欢迎</button>
          <button class="btn-secondary dy-live-scene-btn" data-scene="promo">主推讲解</button>
          <button class="btn-secondary dy-live-scene-btn" data-scene="interaction">互动提醒</button>
          <button class="btn-secondary dy-live-scene-btn" data-scene="closing">收尾催单</button>
        </div>
        <select class="kb-input" id="dyLiveScene" style="display:none">
          <option value="opening" selected>开场欢迎</option>
          <option value="promo">主推团购讲解</option>
          <option value="interaction">互动提醒</option>
          <option value="closing">收尾催单</option>
        </select>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnDyLiveGenerateScript">生成这段话术</button>
          <button class="btn-secondary" id="btnDyLiveSaveScript">保存这段话术</button>
        </div>
        <div class="skill-preview-box skill-preview-large" id="dyLiveScriptBox">这里会出现适合主播现场说的话。</div>
      </div>
    </div>
    <div class="skill-grid-2" style="margin-top:16px">
      <div class="skill-card-soft">
        <div class="field-label">直播节奏提醒</div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnDyLiveGenerateReminders">生成提醒清单</button>
        </div>
        <div class="skill-grid-2 skill-grid-tight">
          <div>
            <div class="skill-list-section-title">待执行提醒</div>
            <div class="skill-list-panel" id="dyLiveReminderList"><div class="empty-hint">点上方按钮后，这里会出现一份场控提醒清单。</div></div>
          </div>
          <div>
            <div class="skill-list-section-title">已执行历史</div>
            <div class="skill-list-panel" id="dyLiveReminderHistory"><div class="empty-hint">执行过的提醒会自动归档到这里。</div></div>
          </div>
        </div>
      </div>
      <div class="skill-card-soft">
        <div class="field-label">团购商品讲解词</div>
        <div class="skill-inline-actions">
          <button class="btn-primary" id="btnDyLiveGeneratePitch">生成讲解词</button>
        </div>
        <div class="skill-preview-box skill-preview-large" id="dyLivePitchBox">这里会生成适合主播口播的团购讲解词。</div>
      </div>
    </div>
  </div>`
}

function initDouyinLocalLivePage() {
  let activeSessionId = null
  let activeQuestionId = null
  let focusRotateTimer = null
  let focusRotateIndex = 0
  const tenantInput = document.getElementById('dyLiveTenantId')
  const sessionListEl = document.getElementById('dyLiveSessionList')
  const questionListEl = document.getElementById('dyLiveQuestionList')
  const focusListEl = document.getElementById('dyLiveFocusList')
  const statsEl = document.getElementById('dyLiveStats')
  const answerBox = document.getElementById('dyLiveAnswerBox')
  const scriptBox = document.getElementById('dyLiveScriptBox')
  const reminderListEl = document.getElementById('dyLiveReminderList')
  const reminderHistoryEl = document.getElementById('dyLiveReminderHistory')
  const pitchBox = document.getElementById('dyLivePitchBox')
  const sceneInput = document.getElementById('dyLiveScene')
  const sceneButtons = Array.from(document.querySelectorAll('.dy-live-scene-btn'))

  const tenantId = () => tenantInput.value.trim() || 'tenant_demo'
  const sceneLabelMap = {
    opening: '开场欢迎',
    promo: '主推讲解',
    interaction: '互动提醒',
    closing: '收尾催单'
  }

  function setScene(scene) {
    sceneInput.value = scene
    sceneButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.scene === scene)
    })
  }

  sceneButtons.forEach(btn => {
    btn.onclick = () => {
      setScene(btn.dataset.scene)
      scriptBox.textContent = `已切到「${sceneLabelMap[btn.dataset.scene] || btn.dataset.scene}」阶段，点“生成这段话术”即可。`
    }
  })

  function fillSession(session) {
    activeSessionId = session.id
    document.getElementById('dyLiveTitle').value = session.title || ''
    document.getElementById('dyLiveStoreName').value = session.store_name || ''
    document.getElementById('dyLiveOffer').value = session.current_offer || ''
    document.getElementById('dyLiveTopic').value = session.topic || ''
  }

  async function loadStats() {
    const res = await jili.douyinLive.getStats({ tenantId: tenantId(), sessionId: activeSessionId })
    const stats = res?.stats || {}
    statsEl.innerHTML = [
      ['直播场次', stats.sessionCount || 0],
      ['问题数', stats.questionCount || 0],
      ['已给建议', stats.answeredCount || 0],
      ['话术数', stats.scriptCount || 0],
      ['提醒数', stats.reminderCount || 0]
    ].map(([label, value]) => `<div class="skill-stat-card"><div class="skill-stat-title">${label}</div><div class="skill-stat-values">${value}</div></div>`).join('')
  }

  async function loadReminders() {
    if (!activeSessionId) {
      reminderListEl.innerHTML = '<div class="empty-hint">先保存一场直播，再生成提醒清单。</div>'
      reminderHistoryEl.innerHTML = '<div class="empty-hint">执行过的提醒会自动归档到这里。</div>'
      return
    }
    const res = await jili.douyinLive.listReminders({ tenantId: tenantId(), sessionId: activeSessionId })
    const reminders = res?.reminders || []
    if (!reminders.length) {
      reminderListEl.innerHTML = '<div class="empty-hint">点“生成提醒清单”后，这里会出现直播节奏提醒。</div>'
      reminderHistoryEl.innerHTML = '<div class="empty-hint">执行过的提醒会自动归档到这里。</div>'
      return
    }
    const stageLabelMap = {
      warmup: '预热',
      'pre-open': '开场前10分钟',
      promo: '主推讲解',
      closing: '收尾催单'
    }
    const pendingGrouped = reminders.filter(item => !item.done).reduce((acc, item) => {
      const key = item.stage || 'warmup'
      acc[key] = acc[key] || []
      acc[key].push(item)
      return acc
    }, {})
    const doneItems = reminders.filter(item => item.done)
    reminderListEl.innerHTML = Object.keys(pendingGrouped).length ? Object.entries(pendingGrouped).map(([stage, items]) => `
      <div class="skill-list-section-title">${escapeHtml(stageLabelMap[stage] || stage)}</div>
      ${items.map(item => `
        <div class="skill-list-row">
          <div>
            <div class="skill-row-subtitle">${escapeHtml(item.reminder)}</div>
          </div>
          <div class="skill-inline-actions compact">
            ${item.done ? '<span class="check-chip">已执行</span>' : `<button class="btn-secondary dy-live-reminder-done" data-id="${item.id}">标记完成</button>`}
          </div>
        </div>
      `).join('')}
    `).join('') : '<div class="empty-hint">当前待执行提醒都已处理完了。</div>'
    reminderHistoryEl.innerHTML = doneItems.length ? doneItems.map(item => `
      <div class="skill-list-row">
        <div>
          <div class="skill-row-title">${escapeHtml(stageLabelMap[item.stage] || item.stage || '直播提醒')}</div>
          <div class="skill-row-subtitle">${escapeHtml(item.reminder)}</div>
        </div>
        <div class="skill-inline-actions compact">
          <span class="check-chip">已执行</span>
        </div>
      </div>
    `).join('') : '<div class="empty-hint">还没有已执行提醒。</div>'
    reminderListEl.querySelectorAll('.dy-live-reminder-done').forEach(btn => {
      btn.onclick = async () => {
        const res = await jili.douyinLive.updateReminder(tenantId(), Number(btn.dataset.id), { done: true })
        showToast(res?.ok ? '✅ 已标记这个提醒' : `❌ ${res?.error || '处理失败'}`)
        loadReminders()
      }
    })
  }

  async function loadSessions() {
    const res = await jili.douyinLive.listSessions(tenantId())
    const sessions = res?.sessions || []
    if (!sessions.length) {
      sessionListEl.innerHTML = '<div class="empty-hint">还没有直播场次，先保存一场，或者先放示例。</div>'
      return
    }
    if (!activeSessionId) activeSessionId = sessions[0].id
    sessionListEl.innerHTML = sessions.map(item => `
      <div class="skill-list-row${activeSessionId === item.id ? ' selected' : ''}" data-id="${item.id}">
        <div>
          <div class="skill-row-title">${escapeHtml(item.title || '未命名直播')}</div>
          <div class="skill-row-subtitle">${escapeHtml(item.store_name || '未填门店')} · ${escapeHtml(item.current_offer || '未设主推')} · ${escapeHtml(item.status || 'draft')}</div>
        </div>
        <div class="skill-inline-actions compact">
          <button class="btn-secondary dy-live-pick-session" data-id="${item.id}">使用这场</button>
        </div>
      </div>
    `).join('')
    sessionListEl.querySelectorAll('.dy-live-pick-session').forEach(btn => {
      btn.onclick = () => {
        const session = sessions.find(item => item.id === Number(btn.dataset.id))
        if (session) {
          fillSession(session)
          answerBox.textContent = '选中一个问题后，点“生成快捷答”，这里会给主播一段能直接说的话。'
          scriptBox.textContent = '这里会出现适合主播现场说的话。'
          pitchBox.textContent = '这里会生成适合主播口播的团购讲解词。'
          loadSessions()
          loadQuestions()
          loadReminders()
          loadStats()
        }
      }
    })
  }

  async function loadQuestions() {
    if (focusRotateTimer) {
      clearInterval(focusRotateTimer)
      focusRotateTimer = null
    }
    if (!activeSessionId) {
      focusListEl.innerHTML = '<div class="empty-hint">先保存一场直播，再开始收问题。</div>'
      questionListEl.innerHTML = '<div class="empty-hint">先保存一场直播，再开始收问题。</div>'
      return
    }
    const res = await jili.douyinLive.listQuestions({ tenantId: tenantId(), sessionId: activeSessionId, limit: 50 })
    const questions = res?.questions || []
    if (!questions.length) {
      focusListEl.innerHTML = '<div class="empty-hint">当前还没有问题，先记下一条直播间高频问题。</div>'
      questionListEl.innerHTML = '<div class="empty-hint">当前还没有问题，先记下一条直播间高频问题。</div>'
      return
    }
    const focusQuestions = questions
      .filter(item => item.status !== 'done')
      .sort((a, b) => {
        const pa = a.priority === 'high' ? 0 : 1
        const pb = b.priority === 'high' ? 0 : 1
        return pa - pb || b.id - a.id
      })
      .slice(0, 3)

    if (focusQuestions.length) {
      focusRotateIndex = 0
      focusRotateTimer = setInterval(() => {
        focusRotateIndex = (focusRotateIndex + 1) % focusQuestions.length
        renderFocusBoard(focusQuestions)
      }, 2500)
    }

    function renderFocusBoard(items) {
      if (!items.length) {
        focusListEl.innerHTML = '<div class="empty-hint">当前没有待处理问题。</div>'
        return
      }
      const current = items[focusRotateIndex] || items[0]
      focusListEl.innerHTML = `
        <div class="skill-focus-item active">
          <div class="skill-focus-topline">
            <div class="skill-focus-rank">${focusRotateIndex + 1}</div>
            <div class="skill-focus-meta">${current.priority === 'high' ? '高频优先' : '普通问题'} · ${escapeHtml(current.status || 'pending')}</div>
          </div>
          <div class="skill-row-title">${escapeHtml(current.question)}</div>
          <div class="skill-row-subtitle">现在建议优先讲清这个点，处理完后会自动切到下一条。</div>
          <div class="skill-inline-actions" style="margin-top:10px">
            <button class="btn-secondary dy-live-focus-select" data-id="${current.id}">选中这条</button>
            <button class="btn-primary dy-live-focus-pitch" data-id="${current.id}">直接转讲解点</button>
          </div>
          <div class="skill-focus-dots">
            ${items.map((item, index) => `<button class="skill-focus-dot${index === focusRotateIndex ? ' active' : ''}" data-id="${item.id}" data-index="${index}" title="${escapeHtml(item.question.slice(0, 30))}"></button>`).join('')}
          </div>
        </div>
      `
      focusListEl.querySelector('.dy-live-focus-select')?.addEventListener('click', () => {
        activeQuestionId = current.id
        answerBox.textContent = current.answer_hint || '已选中这个问题，点“生成快捷答”即可。'
        loadQuestions()
      })
      focusListEl.querySelector('.dy-live-focus-pitch')?.addEventListener('click', async () => {
        activeQuestionId = current.id
        setScene('promo')
        pitchBox.textContent = '⏳ 正在把这个问题变成讲解点...'
        const pitchRes = await jili.douyinLive.generateProductPitch({
          tenantId: tenantId(),
          sessionId: activeSessionId,
          focusQuestion: current.question
        })
        pitchBox.textContent = pitchRes?.ok ? pitchRes.pitch : `❌ ${pitchRes?.error || '生成失败'}`
        loadQuestions()
      })
      focusListEl.querySelectorAll('.skill-focus-dot').forEach(btn => {
        btn.addEventListener('click', () => {
          focusRotateIndex = Number(btn.dataset.index) || 0
          renderFocusBoard(items)
        })
      })
    }

    renderFocusBoard(focusQuestions)

    const grouped = {
      high: questions.filter(item => item.priority === 'high' && item.status !== 'done'),
      normal: questions.filter(item => item.priority !== 'high' && item.status !== 'done'),
      done: questions.filter(item => item.status === 'done')
    }

    questionListEl.innerHTML = [
      ['高频问题', grouped.high],
      ['普通问题', grouped.normal],
      ['已处理', grouped.done]
    ].map(([title, items]) => {
      if (!items.length) return ''
      return `<div class="skill-list-section-title">${title}</div>${items.map(item => `
        <div class="skill-list-row${activeQuestionId === item.id ? ' selected' : ''}">
          <div>
            <div class="skill-row-title">${escapeHtml(item.question)}</div>
            <div class="skill-row-subtitle">${escapeHtml(item.priority || 'normal')} · ${escapeHtml(item.status || 'pending')}</div>
            ${item.answer_hint ? `<div class="skill-row-subtitle">${escapeHtml(item.answer_hint.slice(0, 60))}${item.answer_hint.length > 60 ? '...' : ''}</div>` : ''}
          </div>
          <div class="skill-inline-actions compact">
            <button class="btn-secondary dy-live-pick-question" data-id="${item.id}">选中</button>
            <button class="btn-secondary dy-live-delete-question" data-id="${item.id}">删除</button>
          </div>
        </div>
      `).join('')}`
    }).join('')
    questionListEl.querySelectorAll('.dy-live-pick-question').forEach(btn => {
      btn.onclick = () => {
        activeQuestionId = Number(btn.dataset.id)
        const question = questions.find(item => item.id === activeQuestionId)
        answerBox.textContent = question?.answer_hint || '已选中这个问题，点“生成快捷答”即可。'
        loadQuestions()
      }
    })
    questionListEl.querySelectorAll('.dy-live-delete-question').forEach(btn => {
      btn.onclick = async () => {
        await jili.douyinLive.deleteQuestion(tenantId(), Number(btn.dataset.id))
        if (activeQuestionId === Number(btn.dataset.id)) activeQuestionId = null
        loadQuestions()
        loadStats()
      }
    })
  }

  document.getElementById('btnDyLiveSaveSession').onclick = async () => {
    const res = await jili.douyinLive.saveSession(tenantId(), activeSessionId, {
      title: document.getElementById('dyLiveTitle').value.trim(),
      store_name: document.getElementById('dyLiveStoreName').value.trim(),
      topic: document.getElementById('dyLiveTopic').value.trim(),
      current_offer: document.getElementById('dyLiveOffer').value.trim(),
      status: 'ready'
    })
    showToast(res?.ok ? '✅ 这场直播已保存' : `❌ ${res?.error || '保存失败'}`)
    if (res?.ok) activeSessionId = Number(res.id)
    loadSessions()
    loadQuestions()
    loadReminders()
    loadStats()
  }

  document.getElementById('btnDyLiveAddQuestion').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    const question = document.getElementById('dyLiveQuestionInput').value.trim()
    if (!question) {
      showToast('请先输入问题')
      return
    }
    const res = await jili.douyinLive.addQuestion(tenantId(), {
      session_id: activeSessionId,
      question,
      priority: document.getElementById('dyLiveQuestionPriority').value
    })
    showToast(res?.ok ? '✅ 已记下这个问题' : `❌ ${res?.error || '保存失败'}`)
    if (res?.ok) document.getElementById('dyLiveQuestionInput').value = ''
    loadQuestions()
    loadStats()
  }

  document.getElementById('btnDyLiveInject').onclick = async () => {
    const res = await jili.douyinLive.injectScript()
    if (!res?.ok) {
      showToast(`❌ ${res?.error || '接入失败'}`)
      return
    }
    const wv = document.querySelector('webview')
    if (!wv) {
      showToast('⚠️ 请先在右侧打开抖音本地生活直播后台页面')
      return
    }
    await wv.executeJavaScript(res.script)
    showToast('✅ 已接入直播页面，现在可以从页面抓问题')
  }

  document.getElementById('btnDyLiveCaptureQuestions').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    const wv = document.querySelector('webview')
    if (!wv) {
      showToast('⚠️ 请先在右侧打开直播后台页面')
      return
    }
    let questions = []
    try {
      questions = await wv.executeJavaScript('window.__jili_collect_live_questions ? window.__jili_collect_live_questions() : []')
    } catch (err) {
      showToast(`❌ ${err.message}`)
      return
    }
    if (!questions || !questions.length) {
      showToast('⚠️ 当前页面没有抓到可用问题')
      return
    }
    const rawText = questions.join('\n')
    const res = await jili.douyinLive.bulkImportQuestions(tenantId(), activeSessionId, rawText)
    showToast(res?.ok ? `✅ 已从页面抓回 ${res.imported} 条问题` : `❌ ${res?.error || '导入失败'}`)
    loadQuestions()
    loadStats()
  }

  document.getElementById('btnDyLiveSuggestAnswer').onclick = async () => {
    if (!activeQuestionId) {
      showToast('请先选中一个问题')
      return
    }
    answerBox.textContent = '⏳ 正在生成快捷答...'
    const res = await jili.douyinLive.suggestAnswer({ tenantId: tenantId(), sessionId: activeSessionId, questionId: activeQuestionId })
    answerBox.textContent = res?.ok ? res.answer : `❌ ${res?.error || '生成失败'}`
    loadQuestions()
    loadStats()
  }

  document.getElementById('btnDyLiveToPitch').onclick = async () => {
    if (!activeQuestionId) {
      showToast('请先选中一个问题')
      return
    }
    const res = await jili.douyinLive.listQuestions({ tenantId: tenantId(), sessionId: activeSessionId, limit: 50 })
    const current = (res?.questions || []).find(item => item.id === activeQuestionId)
    if (!current) {
      showToast('当前问题不存在')
      return
    }
    setScene('promo')
    pitchBox.textContent = '⏳ 正在把这个问题变成讲解点...'
    const pitchRes = await jili.douyinLive.generateProductPitch({
      tenantId: tenantId(),
      sessionId: activeSessionId,
      focusQuestion: current.question
    })
    pitchBox.textContent = pitchRes?.ok ? pitchRes.pitch : `❌ ${pitchRes?.error || '生成失败'}`
  }

  document.getElementById('btnDyLiveBulkImport').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    const rawText = document.getElementById('dyLiveBulkQuestions').value.trim()
    if (!rawText) {
      showToast('请先粘贴问题内容')
      return
    }
    const res = await jili.douyinLive.bulkImportQuestions(tenantId(), activeSessionId, rawText)
    showToast(res?.ok ? `✅ 已导入 ${res.imported} 条问题` : `❌ ${res?.error || '导入失败'}`)
    if (res?.ok) document.getElementById('dyLiveBulkQuestions').value = ''
    loadQuestions()
    loadStats()
  }

  document.getElementById('btnDyLiveMarkDone').onclick = async () => {
    if (!activeQuestionId) {
      showToast('请先选中一个问题')
      return
    }
    const res = await jili.douyinLive.updateQuestion(tenantId(), activeQuestionId, {
      status: 'done',
      answer_hint: answerBox.textContent.trim()
    })
    showToast(res?.ok ? '✅ 已标记为已处理' : `❌ ${res?.error || '处理失败'}`)
    loadQuestions()
    loadStats()
  }

  document.getElementById('btnDyLiveGenerateScript').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    scriptBox.textContent = '⏳ 正在生成控场话术...'
    const res = await jili.douyinLive.generateScript({
      tenantId: tenantId(),
      sessionId: activeSessionId,
      scene: sceneInput.value
    })
    scriptBox.textContent = res?.ok ? res.script.content : `❌ ${res?.error || '生成失败'}`
  }

  document.getElementById('btnDyLiveSaveScript').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    const content = scriptBox.textContent.trim()
    if (!content || content.startsWith('这里会出现')) {
      showToast('请先生成一段话术')
      return
    }
    const res = await jili.douyinLive.saveScript(
      tenantId(),
      activeSessionId,
      sceneInput.value,
      content
    )
    showToast(res?.ok ? '✅ 话术已保存' : `❌ ${res?.error || '保存失败'}`)
    loadStats()
  }

  document.getElementById('btnDyLiveGenerateReminders').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    reminderListEl.innerHTML = '<div class="empty-hint">⏳ 正在生成提醒清单...</div>'
    const res = await jili.douyinLive.generateReminders({ tenantId: tenantId(), sessionId: activeSessionId })
    if (!res?.ok) {
      reminderListEl.innerHTML = `<div class="empty-hint">❌ ${escapeHtml(res?.error || '生成失败')}</div>`
      return
    }
    loadReminders()
    loadStats()
  }

  document.getElementById('btnDyLiveGeneratePitch').onclick = async () => {
    if (!activeSessionId) {
      showToast('请先保存一场直播')
      return
    }
    pitchBox.textContent = '⏳ 正在生成团购讲解词...'
    const res = await jili.douyinLive.generateProductPitch({ tenantId: tenantId(), sessionId: activeSessionId })
    pitchBox.textContent = res?.ok ? res.pitch : `❌ ${res?.error || '生成失败'}`
  }

  document.getElementById('btnDyLiveSeed').onclick = async () => {
    const res = await jili.douyinLive.seedSample(tenantId())
    showToast(res?.ok ? '✅ 已放入一组直播示例' : `❌ ${res?.error || '导入失败'}`)
    if (res?.ok) activeSessionId = Number(res.sessionId)
    loadSessions()
    loadQuestions()
    loadReminders()
    loadStats()
  }

  document.getElementById('btnDyLiveRefresh').onclick = async () => {
    await loadSessions()
    await loadQuestions()
    await loadStats()
  }

  tenantInput.onchange = async () => {
    if (focusRotateTimer) {
      clearInterval(focusRotateTimer)
      focusRotateTimer = null
    }
    activeSessionId = null
    activeQuestionId = null
    setScene('opening')
    answerBox.textContent = '选中一个问题后，点“生成快捷答”，这里会给主播一段能直接说的话。'
    scriptBox.textContent = '这里会出现适合主播现场说的话。'
    pitchBox.textContent = '这里会生成适合主播口播的团购讲解词。'
    await loadSessions()
    await loadQuestions()
    await loadReminders()
    await loadStats()
  }

  loadSessions().catch(() => {})
  loadQuestions().catch(() => {})
  loadReminders().catch(() => {})
  loadStats().catch(() => {})
}

function initXhsPublisherPage() {
  let activeDraftId = null
  let activeOrderId = null
  const tenantInput = document.getElementById('xhsPubTenantId')
  const statusInput = document.getElementById('xhsPubDraftStatus')
  const listEl = document.getElementById('xhsPubDraftList')
  const statsEl = document.getElementById('xhsPubStats')
  const hintEl = document.getElementById('xhsPubHint')
  const orderListEl = document.getElementById('xhsPubOrderList')

  const tenantId = () => tenantInput.value.trim() || 'tenant_demo'

  function getDraftFields() {
    return {
      topic: document.getElementById('xhsPubTopic').value.trim(),
      angle: document.getElementById('xhsPubAngle').value.trim(),
      title: document.getElementById('xhsPubTitle').value.trim(),
      content: document.getElementById('xhsPubContent').value.trim(),
      tags: document.getElementById('xhsPubTags').value.trim(),
      publish_time: document.getElementById('xhsPubPublishTime').value.trim()
    }
  }

  function fillDraft(draft) {
    activeDraftId = draft.id
    document.getElementById('xhsPubTopic').value = draft.topic || ''
    document.getElementById('xhsPubAngle').value = draft.angle || ''
    document.getElementById('xhsPubTitle').value = draft.title || ''
    document.getElementById('xhsPubContent').value = draft.content || ''
    document.getElementById('xhsPubTags').value = Array.isArray(draft.tags) ? draft.tags.join(', ') : ''
    document.getElementById('xhsPubPublishTime').value = draft.publish_time || ''
    hintEl.textContent = `当前正在编辑草稿 #${draft.id}`
  }

  function fillOrder(order) {
    activeOrderId = order.id
    document.getElementById('xhsOrderName').value = order.order_name || ''
    document.getElementById('xhsOrderPublishTime').value = order.publish_time || ''
    document.getElementById('xhsOrderOwner').value = order.owner || ''
    document.getElementById('xhsOrderStatus').value = order.status || 'pending'
    document.getElementById('xhsOrderApprovalStatus').value = order.approval_status || 'pending_review'
    document.getElementById('xhsOrderCoverAssets').value = Array.isArray(order.cover_assets) ? order.cover_assets.join(', ') : ''
    document.getElementById('xhsOrderMaterials').value = Array.isArray(order.material_list) ? order.material_list.join(', ') : ''
    document.getElementById('xhsOrderChecklist').value = (order.checklist || []).map(item => typeof item === 'string' ? item : item.label).join('\n')
    document.getElementById('xhsOrderApprovalNote').value = order.approval_note || ''
    document.getElementById('xhsOrderNotes').value = order.notes || ''
  }

  async function loadStats() {
    const res = await jili.xhsPublisher.getStats(tenantId())
    const stats = res?.stats || {}
    statsEl.innerHTML = [
      ['草稿数', stats.draftCount || 0],
      ['已排期', stats.scheduledCount || 0],
      ['待发', stats.readyCount || 0],
      ['发布单', stats.orderCount || 0]
    ].map(([label, value]) => `<div class="skill-stat-card"><div class="skill-stat-title">${label}</div><div class="skill-stat-values">${value}</div></div>`).join('')
  }

  async function loadDrafts() {
    const res = await jili.xhsPublisher.listDrafts({
      tenantId: tenantId(),
      status: statusInput.value,
      limit: 50
    })
    const drafts = res?.drafts || []
    if (!drafts.length) {
      listEl.innerHTML = '<div class="empty-hint">当前还没有发布草稿。可以从监控积木导入，也可以直接 AI 生成。</div>'
      return
    }
    listEl.innerHTML = drafts.map(item => `
      <div class="skill-list-row${activeDraftId === item.id ? ' selected' : ''}" data-id="${item.id}">
        <div>
          <div class="skill-row-title">${escapeHtml(item.title || item.topic || '未命名草稿')}</div>
          <div class="skill-row-subtitle">${escapeHtml(item.topic || '未设主题')} · ${escapeHtml(item.status || 'draft')} · ${escapeHtml(item.publish_time || '未排期')}</div>
        </div>
        <div class="skill-inline-actions compact">
          <button class="btn-secondary xhs-pub-edit-btn" data-id="${item.id}">编辑</button>
          <button class="btn-secondary xhs-pub-delete-btn" data-id="${item.id}">删除</button>
        </div>
      </div>
    `).join('')
    listEl.querySelectorAll('.xhs-pub-edit-btn').forEach(btn => {
      btn.onclick = () => {
        const draft = drafts.find(item => item.id === Number(btn.dataset.id))
        if (draft) fillDraft(draft)
      }
    })
    listEl.querySelectorAll('.xhs-pub-delete-btn').forEach(btn => {
      btn.onclick = async () => {
        await jili.xhsPublisher.deleteDraft(tenantId(), Number(btn.dataset.id))
        if (activeDraftId === Number(btn.dataset.id)) activeDraftId = null
        loadDrafts()
        loadStats()
      }
    })
  }

  async function loadOrders() {
    const res = await jili.xhsPublisher.listOrders({
      tenantId: tenantId(),
      limit: 50
    })
    const orders = res?.orders || []
    if (!orders.length) {
      orderListEl.innerHTML = '<div class="empty-hint">还没有发布单，先选择草稿后点击“生成发布单”。</div>'
      return
    }
    orderListEl.innerHTML = orders.map(item => `
      <div class="skill-list-row${activeOrderId === item.id ? ' selected' : ''}">
        <div>
          <div class="skill-row-title">${escapeHtml(item.order_name || '未命名发布单')}</div>
          <div class="skill-row-subtitle">${escapeHtml(item.draft_title || item.draft_topic || '未关联草稿')} · ${escapeHtml(item.publish_time || '未排期')} · ${escapeHtml(item.status || 'pending')} · ${escapeHtml(item.approval_status || 'pending_review')} · ${escapeHtml(item.owner || '未分配负责人')}</div>
        </div>
        <div class="skill-inline-actions compact">
          <button class="btn-secondary xhs-order-edit-btn" data-id="${item.id}">编辑</button>
        </div>
      </div>
    `).join('')
    orderListEl.querySelectorAll('.xhs-order-edit-btn').forEach(btn => {
      btn.onclick = () => {
        const order = orders.find(item => item.id === Number(btn.dataset.id))
        if (order) fillOrder(order)
      }
    })
  }

  document.getElementById('btnXhsPubGenerate').onclick = async () => {
    hintEl.textContent = '⏳ 正在生成小红书草稿...'
    const res = await jili.xhsPublisher.generateDraft({
      tenantId: tenantId(),
      topic: document.getElementById('xhsPubTopic').value.trim(),
      angle: document.getElementById('xhsPubAngle').value.trim(),
      sourceText: document.getElementById('xhsPubSourceText').value.trim()
    })
    if (!res?.ok) {
      hintEl.textContent = `❌ ${res?.error || '生成失败'}`
      return
    }
    document.getElementById('xhsPubTitle').value = res.draft.title || ''
    document.getElementById('xhsPubContent').value = res.draft.content || ''
    hintEl.textContent = '✅ 草稿已生成，你可以再编辑后保存'
  }

  document.getElementById('btnXhsPubSave').onclick = async () => {
    const fields = getDraftFields()
    if (!fields.title && !fields.topic) {
      showToast('请先填写主题或标题')
      return
    }
    if (activeDraftId) {
      await jili.xhsPublisher.updateDraft(tenantId(), activeDraftId, fields)
      showToast('✅ 草稿已更新')
    } else {
      await jili.xhsPublisher.addDraft(tenantId(), fields)
      showToast('✅ 草稿已保存')
    }
    loadDrafts()
    loadStats()
  }

  document.getElementById('btnXhsPubImportMonitor').onclick = async () => {
    const noteId = Number(document.getElementById('xhsPubMonitorNoteId').value)
    if (!noteId) {
      showToast('请输入监控内容 ID')
      return
    }
    const res = await jili.xhsPublisher.importFromMonitor(tenantId(), noteId)
    showToast(res?.ok ? '✅ 已从监控积木导入草稿' : `❌ ${res?.error || '导入失败'}`)
    loadDrafts()
    loadStats()
  }

  document.getElementById('btnXhsPubMarkReady').onclick = async () => {
    if (!activeDraftId) {
      showToast('请先选择一个草稿')
      return
    }
    await jili.xhsPublisher.updateDraft(tenantId(), activeDraftId, {
      ...getDraftFields(),
      status: 'ready'
    })
    showToast('✅ 已标记为待发')
    loadDrafts()
    loadStats()
  }

  document.getElementById('btnXhsPubCreateTask').onclick = async () => {
    if (!activeDraftId) {
      showToast('请先选择一个草稿')
      return
    }
    const res = await jili.xhsPublisher.createScheduleTask({
      tenantId: tenantId(),
      draftId: activeDraftId,
      interval: '1d'
    })
    showToast(res?.ok ? `✅ 已创建任务：${res.id}` : `❌ ${res?.error || '创建失败'}`)
  }

  document.getElementById('btnXhsPubCreateOrder').onclick = async () => {
    if (!activeDraftId) {
      showToast('请先选择一个草稿')
      return
    }
    const res = await jili.xhsPublisher.createOrder(tenantId(), activeDraftId, {
      publish_time: document.getElementById('xhsPubPublishTime').value.trim()
    })
    showToast(res?.ok ? '✅ 已生成发布单' : `❌ ${res?.error || '创建失败'}`)
    loadOrders()
    loadStats()
  }

  document.getElementById('btnXhsOrderSave').onclick = async () => {
    if (!activeOrderId) {
      showToast('请先选择一个发布单')
      return
    }
    const checklist = document.getElementById('xhsOrderChecklist').value
      .split('\n')
      .map(item => item.trim())
      .filter(Boolean)
      .map(label => ({ label, done: false }))
    const res = await jili.xhsPublisher.updateOrder(tenantId(), activeOrderId, {
      order_name: document.getElementById('xhsOrderName').value.trim(),
      publish_time: document.getElementById('xhsOrderPublishTime').value.trim(),
      owner: document.getElementById('xhsOrderOwner').value.trim(),
      status: document.getElementById('xhsOrderStatus').value,
      approval_status: document.getElementById('xhsOrderApprovalStatus').value,
      cover_assets: document.getElementById('xhsOrderCoverAssets').value.trim(),
      material_list: document.getElementById('xhsOrderMaterials').value.trim(),
      checklist,
      approval_note: document.getElementById('xhsOrderApprovalNote').value.trim(),
      notes: document.getElementById('xhsOrderNotes').value.trim()
    })
    showToast(res?.ok ? '✅ 发布单已保存' : `❌ ${res?.error || '保存失败'}`)
    loadOrders()
    loadStats()
  }

  document.getElementById('btnXhsOrderDelete').onclick = async () => {
    if (!activeOrderId) {
      showToast('请先选择一个发布单')
      return
    }
    const res = await jili.xhsPublisher.deleteOrder(tenantId(), activeOrderId)
    if (res?.ok) {
      activeOrderId = null
      document.getElementById('xhsOrderName').value = ''
      document.getElementById('xhsOrderPublishTime').value = ''
      document.getElementById('xhsOrderOwner').value = ''
      document.getElementById('xhsOrderStatus').value = 'pending'
      document.getElementById('xhsOrderApprovalStatus').value = 'pending_review'
      document.getElementById('xhsOrderCoverAssets').value = ''
      document.getElementById('xhsOrderMaterials').value = ''
      document.getElementById('xhsOrderChecklist').value = ''
      document.getElementById('xhsOrderApprovalNote').value = ''
      document.getElementById('xhsOrderNotes').value = ''
      showToast('✅ 发布单已删除')
      loadOrders()
      loadStats()
    }
  }

  document.getElementById('btnXhsPubRefresh').onclick = async () => {
    await loadStats()
    await loadDrafts()
    await loadOrders()
  }

  tenantInput.onchange = async () => {
    activeDraftId = null
    activeOrderId = null
    await loadStats()
    await loadDrafts()
    await loadOrders()
  }
  statusInput.onchange = loadDrafts

  loadStats().catch(() => {})
  loadDrafts().catch(() => {})
  loadOrders().catch(() => {})
}

function renderSkillWorkspace(plugins) {
  const section = document.getElementById('skillWorkspaceSection')
  const body = document.getElementById('skillWorkspaceBody')
  const subtitle = document.getElementById('skillWorkspaceSubtitle')
  if (!section || !body || !subtitle) return

  const pluginList = plugins || []
  const activePlugin = pluginList.find(plugin => plugin.id === activeSkillPanelId && plugin.status === 'active' && skillCanvasIds.includes(plugin.id))

  if (!activePlugin) {
    section.dataset.visible = 'false'
    section.style.display = 'none'
    subtitle.textContent = '这里会显示当前已插入积木的 GUI。知识库是门店与客户信息的共享知识底座，后续所有技能积木都可以调用它。'
    body.innerHTML = '<div class="empty-hint" id="skillWorkspaceEmpty">先在上方插入一个积木，或点击已插入积木卡片打开它的工作界面。</div>'
    return
  }

  section.dataset.visible = 'true'
  section.style.display = ''

  if (activePlugin.id === 'auto-reply-private') {
    subtitle.textContent = '当前正在查看「私信自动回复」工作区。监控私信消息，关键词规则+AI智能回复，支持人工接管。'
    body.innerHTML = getAutoReplyPrivateMarkup()
    initAutoReplyPrivatePage()
    return
  }

  if (activePlugin.id === 'meituan-report') {
    subtitle.textContent = '当前正在查看「美团数据复盘」工作区。巡航采集美团商家经营数据，AI生成复盘报告。'
    body.innerHTML = getMeituanReportMarkup()
    initMeituanReportPage()
    return
  }

  if (activePlugin.id === 'knowledge-base') {
    subtitle.textContent = '当前正在查看「知识库」工作区。它是所有门店积木共享的基础知识层，不绑定某一个 AI 回复技能。'
    body.innerHTML = getKnowledgeBaseWorkspaceMarkup()
    initKnowledgeBasePage()
    return
  }

  if (activePlugin.id === 'ai-reply') {
    subtitle.textContent = '当前正在查看「AI 客服回复」工作区。这里管理统一的回复引擎配置，供其他积木复用。'
    body.innerHTML = getAiReplyMarkup()
    initAiReplyPage()
    return
  }

  if (activePlugin.id === 'review-manager') {
    subtitle.textContent = '当前正在查看「评价管理」工作区。这里可以采集评价、生成回复，并处理评价状态。'
    body.innerHTML = getReviewManagerMarkup()
    initReviewManagerPage()
    return
  }

  if (activePlugin.id === 'report-douyin') {
    subtitle.textContent = '当前正在查看「抖音数据复盘」工作区。这里可以注入采集脚本并生成经营复盘报告。'
    body.innerHTML = getDouyinReportMarkup()
    initDouyinReportPage()
    return
  }

  if (activePlugin.id === 'douyin-product-seo') {
    subtitle.textContent = '当前正在查看「抖音商品 SEO」工作区。这里可以做标题分析、体检刷新和候选标题生成。'
    body.innerHTML = getDouyinSeoMarkup()
    initDouyinSeoPage()
    return
  }

  if (activePlugin.id === 'scheduler') {
    subtitle.textContent = '当前正在查看「定时任务」工作区。这里负责管理底盘里所有需要自动执行的任务。'
    body.innerHTML = getSchedulerMarkup()
    initSchedulerPage()
    return
  }

  if (activePlugin.id === 'xiaohongshu-monitor') {
    subtitle.textContent = '当前正在查看「小红书内容监控」工作区。这里沉淀关键词、内容池和 AI 监控简报，为后续发布与知识库积木提供输入。'
    body.innerHTML = getXhsMonitorMarkup()
    initXhsMonitorPage()
    return
  }

  if (activePlugin.id === 'xiaohongshu-publisher') {
    subtitle.textContent = '当前正在查看「小红书发布」工作区。这里把监控积木沉淀的内容转成发布草稿，并支持计划发布准备。'
    body.innerHTML = getXhsPublisherMarkup()
    initXhsPublisherPage()
    return
  }

  if (activePlugin.id === 'douyin-local-live-control') {
    subtitle.textContent = '当前正在查看「抖音本地生活直播控场」工作区。这里负责管理直播主题、高频问题、快捷答和口播话术。'
    body.innerHTML = getDouyinLocalLiveMarkup()
    initDouyinLocalLivePage()
    return
  }

  subtitle.textContent = `当前正在查看「${activePlugin.name}」工作区。后续这个积木可以在这里挂载自己的独立 GUI。`
  body.innerHTML = `<div class="skill-panel"><div class="empty-hint">「${escapeHtml(activePlugin.name)}」已经插入到底盘，但它的专属 GUI 还没有接入。现在的结构已经准备好了，后续可以直接把它的独立面板挂在这里。</div></div>`
}

// ===== Dashboard 计数刷新 =====
function refreshDashboardCounts() {
  jili.connector.list().then(list => {
    const el = document.getElementById('connectorCount')
    if (el) el.textContent = list.length
  }).catch(() => {})
  jili.plugin.list().then(list => {
    const el = document.getElementById('skillCount')
    if (el) el.textContent = list.filter(p => p.status === 'active').length
  }).catch(() => {})
  // 顶部收益（演示数据，后续接真实数据）
  const topRev = document.getElementById('topRevenue')
  const dashRev = document.getElementById('dashRevenue')
  if (topRev) topRev.textContent = '¥0'
  if (dashRev) dashRev.textContent = '0'
}

// ===== 事件总线初始化 =====
// 监听主进程广播的事件（不回传主进程，避免循环）
jili.bus.onEvent((entry) => {
  // 只在本地派发，不调用 JiliBus.publish（避免再次发到主进程）
  ;(JiliBus._listeners[entry.event] || []).forEach(fn => fn(entry.payload, entry))
  ;(JiliBus._listeners['*'] || []).forEach(fn => fn(entry.payload, entry))
  appendBusLog(entry)
})

// 渲染进程自身总线事件记录到日志（'*' 只在本地触发）
JiliBus.on('*', (payload, entry) => {
  // 只记录来自渲染进程的事件（主进程广播已在 onEvent 中记录）
  if (entry.from === 'renderer') appendBusLog(entry)
})

// 日志页追加事件条目
function appendBusLog(entry) {
  const logArea = document.getElementById('logArea')
  if (!logArea) return
  const time = new Date(entry.ts).toLocaleTimeString('zh-CN')
  const line = document.createElement('div')
  line.className = 'log-line'
  let payloadStr = ''
  try { payloadStr = JSON.stringify(entry.payload).slice(0, 80) } catch(e) { payloadStr = '[unserializable]' }
  line.innerHTML = `<span class="log-time">${time}</span> <span class="log-from">[${entry.from}]</span> <span class="log-event">${entry.event}</span> <span class="log-payload">${payloadStr}</span>`
  logArea.appendChild(line)
  logArea.scrollTop = logArea.scrollHeight
}

// 监听主进程webview指令
jili.onWebviewCmd((data) => {
  const tab = getActiveTab()
  if (!tab) return
  if (data.cmd === 'reload') {
    tab.wv.reload()
  } else if (data.cmd === 'screenshot') {
    tab.wv.capturePage().then(img => {
      const dataUrl = img.toDataURL()
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = `screenshot_${Date.now()}.png`
      a.click()
      jili.log('info', 'webview', '截图已保存')
    }).catch(err => {
      jili.log('error', 'webview', '截图失败: ' + err.message)
    })
  }
})

// 初始化
async function init() {
  const status = await jili.getStatus()
  document.getElementById('version').textContent = `Electron ${status.version}`
  setStatus('就绪', '#4caf50')
  jili.log('info', 'renderer', '渲染进程初始化完成')
  initCommandPalette()
  // 更新 dashboard 计数
  refreshDashboardCounts()
  // 发布启动事件到总线
  JiliBus.publish('app:ready', { version: status.version, ts: Date.now() })
}

function initCommandPalette() {
  if (!commandHint || !commandPalette || !commandInput || !commandResults) return

  let commands = []
  let filteredCommands = []
  let selectedIndex = 0

  const pageMap = {
    dashboard: '工作台',
    connectors: '连接器',
    skills: '积木仓库',
    'skill-usage': '积木使用区',
    logs: '数据中心',
    settings: '设置',
  }

  async function buildCommands() {
    const pluginList = await jili.plugin.list().catch(() => [])
    const connectorList = await jili.connector.list().catch(() => [])

    const pageCommands = Object.entries(pageMap).map(([id, title]) => ({
      key: `page:${id}`,
      title,
      subtitle: `打开${title}页面`,
      keywords: `${title} 页面 导航 ${id}`,
      action: async () => {
        const navItem = document.querySelector(`.nav-item[data-nav="${id}"]`)
        if (navItem) {
          document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
          navItem.classList.add('active')
        }
        switchPage(id)
      }
    }))

    const pluginCommands = pluginList
      .filter(plugin => plugin.type !== 'connector')
      .map(plugin => {
        const isActive = plugin.status === 'active'
        return {
          key: `plugin:${plugin.id}:${isActive ? 'unload' : 'load'}`,
          title: `${isActive ? '拔出' : '插入'}技能块 · ${plugin.name}`,
          subtitle: isActive ? '从底盘停用这个积木块' : '把这个积木块插入到底盘',
          keywords: `${plugin.name} 技能块 积木 ${isActive ? '拔出 停用 移除' : '插入 启用 加载'}`,
          action: async () => {
            if (isActive) await jili.plugin.unload(plugin.id)
            else await jili.plugin.load(plugin.id)
            if (currentPage === 'skills') switchPage('skills')
            refreshDashboardCounts()
          }
        }
      })

    const connectorCommands = connectorList.map(connector => {
      const canConnect = connector.status === 'idle' || connector.status === 'disconnected' || connector.status === 'error'
      const label = canConnect ? '连接' : '断开'
      return {
        key: `connector:${connector.id}:${label}`,
        title: `${label}连接器 · ${connector.name}`,
        subtitle: canConnect ? '接入该平台并打开工作标签' : '断开当前平台连接',
        keywords: `${connector.name} 连接器 平台 ${label} ${canConnect ? '打开 接入' : '关闭 退出'}`,
        action: async () => {
          if (canConnect) await jili.connector.connect(connector.id)
          else await jili.connector.disconnect(connector.id)
          if (currentPage === 'connectors') switchPage('connectors')
          refreshDashboardCounts()
        }
      }
    })

    commands = [...pageCommands, ...pluginCommands, ...connectorCommands]
    filteredCommands = commands
  }

  function renderCommands() {
    if (!filteredCommands.length) {
      commandResults.innerHTML = '<div class="command-empty">没有找到匹配项，试试输入“知识库”“设置”或“连接器”。</div>'
      return
    }

    commandResults.innerHTML = filteredCommands.map((item, index) => `
      <button class="command-item${index === selectedIndex ? ' active' : ''}" type="button" data-index="${index}">
        <span class="command-item-title">${escapeHtml(item.title)}</span>
        <span class="command-item-subtitle">${escapeHtml(item.subtitle)}</span>
      </button>
    `).join('')

    commandResults.querySelectorAll('.command-item').forEach(button => {
      button.onclick = async () => {
        selectedIndex = Number(button.dataset.index || 0)
        await runSelected()
      }
    })
  }

  function filterCommands() {
    const keyword = commandInput.value.trim().toLowerCase()
    filteredCommands = commands.filter(item => {
      if (!keyword) return true
      return `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase().includes(keyword)
    })
    selectedIndex = 0
    renderCommands()
  }

  async function runSelected() {
    const item = filteredCommands[selectedIndex]
    if (!item) return
    closePalette()
    await item.action()
  }

  function openPalette(prefill = '') {
    commandPalette.style.display = 'flex'
    commandInput.value = prefill
    commandInput.focus()
    commandInput.select()
    buildCommands().then(filterCommands)
  }

  function closePalette() {
    commandPalette.style.display = 'none'
    commandInput.value = ''
  }

  commandHint.addEventListener('click', () => openPalette())

  document.addEventListener('keydown', (event) => {
    const openShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'
    if (openShortcut) {
      event.preventDefault()
      if (commandPalette.style.display === 'flex') closePalette()
      else openPalette()
      return
    }

    if (commandPalette.style.display !== 'flex') return

    if (event.key === 'Escape') {
      event.preventDefault()
      closePalette()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!filteredCommands.length) return
      selectedIndex = (selectedIndex + 1) % filteredCommands.length
      renderCommands()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!filteredCommands.length) return
      selectedIndex = (selectedIndex - 1 + filteredCommands.length) % filteredCommands.length
      renderCommands()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      runSelected()
    }
  })

  commandInput.addEventListener('input', filterCommands)
  commandPalette.addEventListener('click', (event) => {
    if (event.target === commandPalette) closePalette()
  })
}

init().catch(console.error)

// ===== AI 配置页逻辑 =====
function initAiConfigPage() {
  let editingId = null

  function renderList() {
    jili.ai.listConfigs().then(async configs => {
      const activeId = await jili.ai.getActive()
      const el = document.getElementById('aiConfigList')
      if (!el) return
      if (!configs.length) {
        el.innerHTML = '<div class="empty-hint">暂无配置，点击下方「新增配置」</div>'
        return
      }
      el.innerHTML = configs.map(c => `
        <div class="connector-card" style="display:flex;align-items:center;justify-content:space-between;padding:12px">
          <div>
            <strong>${c.name || c.id}</strong>${c.id === activeId ? ' <span style="color:#4caf50">●&nbsp;激活</span>' : ''}<br>
            <small style="color:#888">${c.baseUrl} &nbsp;|&nbsp; ${c.model}</small>
          </div>
          <div style="display:flex;gap:6px">
            ${c.id !== activeId ? `<button class="btn-secondary" onclick="aiSetActive('${c.id}')">激活</button>` : ''}
            <button class="btn-secondary" onclick="aiEdit('${c.id}')">编辑</button>
            <button class="btn-secondary" onclick="aiDelete('${c.id}')">删除</button>
          </div>
        </div>`).join('')
    })
  }

  window.aiSetActive = (id) => {
    jili.ai.setActive(id).then(() => renderList())
  }
  window.aiDelete = (id) => {
    if (!confirm('确认删除此配置？')) return
    jili.ai.deleteConfig(id).then(() => renderList())
  }
  window.aiEdit = (id) => {
    jili.ai.listConfigs().then(configs => {
      const c = configs.find(x => x.id === id)
      if (!c) return
      editingId = id
      document.getElementById('aiFormTitle').textContent = '编辑 AI 配置'
      document.getElementById('aiName').value = c.name || ''
      document.getElementById('aiBaseUrl').value = c.baseUrl || ''
      document.getElementById('aiApiKey').value = ''
      document.getElementById('aiModel').value = c.model || ''
      document.getElementById('aiConfigFormWrap').style.display = 'block'
    })
  }

  const btnAdd = document.getElementById('btnAddAiConfig')
  if (btnAdd) btnAdd.onclick = () => {
    editingId = null
    document.getElementById('aiFormTitle').textContent = '新增 AI 配置'
    document.getElementById('aiName').value = ''
    document.getElementById('aiBaseUrl').value = 'https://api.openai.com/v1'
    document.getElementById('aiApiKey').value = ''
    document.getElementById('aiModel').value = 'gpt-4o-mini'
    document.getElementById('aiTestResult').textContent = ''
    document.getElementById('aiConfigFormWrap').style.display = 'block'
  }

  const btnCancel = document.getElementById('btnCancelAiConfig')
  if (btnCancel) btnCancel.onclick = () => {
    document.getElementById('aiConfigFormWrap').style.display = 'none'
  }

  const btnSave = document.getElementById('btnSaveAiConfig')
  if (btnSave) btnSave.onclick = () => {
    const name    = document.getElementById('aiName').value.trim()
    const baseUrl = document.getElementById('aiBaseUrl').value.trim()
    const apiKey  = document.getElementById('aiApiKey').value.trim()
    const model   = document.getElementById('aiModel').value.trim()
    if (!name || !baseUrl) { alert('名称和 API 地址必填'); return }
    const config = {
      id: editingId || ('ai_' + Date.now()),
      name, baseUrl, apiKey, model: model || 'gpt-4o-mini'
    }
    jili.ai.saveConfig(config).then(() => {
      document.getElementById('aiConfigFormWrap').style.display = 'none'
      renderList()
    })
  }

  const btnTest = document.getElementById('btnTestAiConfig')
  if (btnTest) btnTest.onclick = async () => {
    const name    = document.getElementById('aiName').value.trim()
    const baseUrl = document.getElementById('aiBaseUrl').value.trim()
    const apiKey  = document.getElementById('aiApiKey').value.trim()
    const model   = document.getElementById('aiModel').value.trim()
    if (!baseUrl || !apiKey) { alert('请先填写 API 地址和 Key'); return }
    const resultEl = document.getElementById('aiTestResult')
    resultEl.textContent = '测试中...'
    // 先临时保存，测试后如果取消可删除
    const tempId = editingId || ('ai_test_' + Date.now())
    await jili.ai.saveConfig({ id: tempId, name: name || '测试', baseUrl, apiKey, model: model || 'gpt-4o-mini' })
    const res = await jili.ai.ping(tempId)
    if (!editingId) await jili.ai.deleteConfig(tempId)
    resultEl.textContent = res.ok ? '✅ 连接成功' : `❌ ${res.error}`
    resultEl.style.color = res.ok ? '#4caf50' : '#f44336'
  }

  renderList()
}

function initCollapsibleSections() {
  document.querySelectorAll('.collapsible-section').forEach(section => {
    const toggle = section.querySelector('[data-role="section-toggle"]')
    const body = section.querySelector('.collapsible-body')
    if (!toggle || !body || toggle.dataset.bound === '1') return

    const applyState = (collapsed) => {
      section.dataset.collapsed = collapsed ? 'true' : 'false'
      body.style.display = collapsed ? 'none' : ''
      toggle.textContent = collapsed ? '展开' : '收起'
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true')
    }

    toggle.dataset.bound = '1'
    applyState(section.dataset.collapsed === 'true')
    toggle.addEventListener('click', () => {
      applyState(section.dataset.collapsed !== 'true')
    })
  })
}

// ===== 知识库页面逻辑 =====
function initKnowledgeBasePage() {
  const tenantInput = document.getElementById('kbTenantId')
  const searchInput = document.getElementById('kbSearch')
  const listEl = document.getElementById('kbList')
  const previewEl = document.getElementById('kbPreview')
  const categoryEl = document.getElementById('kbCategory')
  const titleEl = document.getElementById('kbTitle')
  const contentEl = document.getElementById('kbContent')
  const saveBtn = document.getElementById('kbSaveBtn')
  const cancelEditBtn = document.getElementById('kbCancelEditBtn')
  const reloadBtn = document.getElementById('kbReloadBtn')
  const textBtn = document.getElementById('kbTextBtn')

  if (!tenantInput || !listEl) return
  let editingId = null
  let allItems = []
  const collapsedCategories = new Set()

  const tenantId = () => tenantInput.value.trim() || 'tenant_demo'
  const searchTerm = () => (searchInput?.value.trim().toLowerCase() || '')

  function resetEditor() {
    editingId = null
    categoryEl.value = ''
    titleEl.value = ''
    contentEl.value = ''
    saveBtn.textContent = '新增条目'
    cancelEditBtn.style.display = 'none'
  }

  function setKbControlsEnabled(enabled) {
    ;[tenantInput, searchInput, categoryEl, titleEl, contentEl, saveBtn, cancelEditBtn, reloadBtn, textBtn]
      .filter(Boolean)
      .forEach(el => {
        el.disabled = !enabled
      })
  }

  async function isKnowledgeBaseActive() {
    try {
      const plugin = await jili.plugin.get('knowledge-base')
      return plugin && plugin.status === 'active'
    } catch (_) {
      return false
    }
  }

  function startEdit(item) {
    editingId = item.id
    categoryEl.value = item.category || ''
    titleEl.value = item.title || ''
    contentEl.value = item.content || ''
    saveBtn.textContent = '保存修改'
    cancelEditBtn.style.display = ''
    categoryEl.focus()
  }

  function renderKbItems(items) {
    const keyword = searchTerm()
    const filtered = items.filter(item => {
      if (!keyword) return true
      return [item.category, item.title, item.content]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(keyword))
    })

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-hint">${keyword ? '没有匹配的知识库内容' : '当前租户暂无知识库条目'}</div>`
      return
    }

    const groups = new Map()
    filtered.forEach(item => {
      const category = item.category || '通用'
      if (!groups.has(category)) groups.set(category, [])
      groups.get(category).push(item)
    })

    listEl.innerHTML = Array.from(groups.entries()).map(([category, groupItems]) => {
      const collapsed = collapsedCategories.has(category)
      return `
        <div class="kb-group">
          <button class="kb-group-toggle" data-category="${escapeHtml(category)}">
            <span>${collapsed ? '▸' : '▾'} ${escapeHtml(category)}</span>
            <span class="kb-group-count">${groupItems.length} 条</span>
          </button>
          <div class="kb-group-body" style="display:${collapsed ? 'none' : 'flex'}">
            ${groupItems.map(item => `
              <div class="kb-item" data-id="${item.id}">
                <div class="kb-item-head">
                  <div>
                    <div class="kb-item-title">${escapeHtml(item.title)}</div>
                    <div class="kb-item-meta">排序 ${item.sort_order ?? 0} · ID ${item.id}</div>
                  </div>
                  <div class="kb-inline-actions">
                    <button class="btn-secondary kb-edit-btn" data-id="${item.id}">编辑</button>
                    <button class="btn-secondary kb-delete-btn" data-id="${item.id}">删除</button>
                  </div>
                </div>
                <div class="kb-item-content">${escapeHtml(item.content)}</div>
              </div>`).join('')}
          </div>
        </div>`
    }).join('')

    listEl.querySelectorAll('.kb-group-toggle').forEach(btn => {
      btn.onclick = () => {
        const category = btn.dataset.category
        if (collapsedCategories.has(category)) collapsedCategories.delete(category)
        else collapsedCategories.add(category)
        renderKbItems(allItems)
      }
    })

    listEl.querySelectorAll('.kb-edit-btn').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.id)
        const item = allItems.find(entry => entry.id === id)
        if (item) startEdit(item)
      }
    })

    listEl.querySelectorAll('.kb-delete-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = Number(btn.dataset.id)
        if (!confirm('确认删除这条知识库内容？')) return
        try {
          await jili.kb.delete(tenantId(), id)
          if (editingId === id) resetEditor()
          await loadKb()
        } catch (err) {
          alert('删除失败：' + err.message)
        }
      }
    })
  }

  async function loadKb() {
    listEl.innerHTML = '<div class="empty-hint">加载中...</div>'
    const kbActive = await isKnowledgeBaseActive()
    if (!kbActive) {
      setKbControlsEnabled(false)
      previewEl.style.display = 'none'
      previewEl.textContent = ''
      listEl.innerHTML = '<div class="empty-hint">知识库积木当前已停用。启用后，这里会恢复客户知识管理能力。</div>'
      return
    }

    setKbControlsEnabled(true)
    try {
      allItems = await jili.kb.list(tenantId())
      renderKbItems(allItems)
    } catch (err) {
      listEl.innerHTML = `<div class="empty-hint">知识库暂不可用：${escapeHtml(err.message || String(err))}<br>请先确认「知识库管理」积木处于启用状态。</div>`
    }
  }

  saveBtn.onclick = async () => {
    const title = titleEl.value.trim()
    const content = contentEl.value.trim()
    const category = categoryEl.value.trim()
    if (!title || !content) {
      alert('标题和内容不能为空')
      return
    }
    try {
      if (editingId) {
        await jili.kb.update(tenantId(), editingId, { category, title, content })
      } else {
        await jili.kb.add(tenantId(), { category, title, content, sort_order: 0 })
      }
      resetEditor()
      previewEl.style.display = 'none'
      previewEl.textContent = ''
      await loadKb()
    } catch (err) {
      alert((editingId ? '保存失败：' : '新增失败：') + err.message)
    }
  }

  reloadBtn.onclick = () => loadKb()
  cancelEditBtn.onclick = () => resetEditor()

  if (searchInput) {
    searchInput.oninput = () => renderKbItems(allItems)
  }

  tenantInput.onchange = () => {
    resetEditor()
    previewEl.style.display = 'none'
    previewEl.textContent = ''
    loadKb()
  }

  textBtn.onclick = async () => {
    try {
      const text = await jili.kb.text(tenantId())
      previewEl.style.display = 'block'
      previewEl.textContent = text
    } catch (err) {
      alert('生成预览失败：' + err.message)
    }
  }

  resetEditor()
  loadKb()
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

} // end initApp
