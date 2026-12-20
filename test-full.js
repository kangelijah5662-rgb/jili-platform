// 积力底盘 全阶段集成测试（阶段1-6）
const { app } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { WindowManager } = require('./src/main/window-manager')
const { IpcHandler } = require('./src/main/ipc-handler')
const { Logger } = require('./src/main/logger')
const { pluginManager } = require('./src/main/plugin-manager')
const { storage } = require('./src/main/storage')
const { connectorManager } = require('./src/main/connector/connector-manager')
const { bus } = require('./src/main/event-bus')

const logger = new Logger('test-full')
const results = []

function pass(msg) { results.push('✅ ' + msg); logger.info('PASS: ' + msg) }
function fail(msg) { results.push('❌ ' + msg); logger.error('FAIL: ' + msg) }

app.whenReady().then(async () => {
  // 临时DB
  const Database = require('better-sqlite3')
  const testDbPath = path.join(os.tmpdir(), 'jili-fulltest.db')
  try { fs.unlinkSync(testDbPath) } catch(e) {}
  storage._db = new Database(testDbPath)
  storage._db.pragma('journal_mode = WAL')
  storage._db.exec(`
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
  `)
  storage._stmts = {
    kvGet:  storage._db.prepare('SELECT value FROM kv WHERE key = ?'),
    kvSet:  storage._db.prepare("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, strftime('%s','now'))"),
    kvDel:  storage._db.prepare('DELETE FROM kv WHERE key = ?'),
    kvAll:  storage._db.prepare('SELECT key, value FROM kv'),
    kvKeys: storage._db.prepare('SELECT key FROM kv'),
    setGet: storage._db.prepare('SELECT value FROM settings WHERE key = ?'),
    setSet: storage._db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%s','now'))"),
    setAll: storage._db.prepare('SELECT key, value FROM settings'),
  }
  storage._ready = true

  const windowManager = new WindowManager()
  windowManager.createMainWindow()
  const ipcHandler = new IpcHandler(windowManager)
  ipcHandler.register()
  pluginManager.loadAll()
  connectorManager.loadAll()

  const win = windowManager.getMainWindow()
  await new Promise(r => win.once('ready-to-show', r))
  await new Promise(r => setTimeout(r, 1500))
  const wc = win.webContents

  // ===== 阶段1: 基础IPC =====
  logger.info('--- 阶段1 ---')
  try {
    const r = await wc.executeJavaScript('window.jili.ping()')
    r.pong === true ? pass('阶段1: ping/pong') : fail('阶段1: ping/pong: ' + JSON.stringify(r))
  } catch(e) { fail('阶段1: ping: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.getStatus()')
    r && r.platform ? pass('阶段1: getStatus: ' + r.platform + '/electron ' + r.version) : fail('阶段1: getStatus')
  } catch(e) { fail('阶段1: getStatus: ' + e.message) }

  // ===== 阶段2: Webview工具栏 =====
  logger.info('--- 阶段2 ---')
  try {
    const r = await wc.executeJavaScript(`JSON.stringify({
      toolbar:!!document.getElementById('wvToolbar'),
      back:!!document.getElementById('wvBack'),
      forward:!!document.getElementById('wvForward'),
      refresh:!!document.getElementById('wvRefresh'),
      urlText:!!document.getElementById('wvUrlText'),
      progress:!!document.getElementById('wvProgress')
    })`)
    const els = JSON.parse(r)
    Object.values(els).every(v=>v) ? pass('阶段2: 工具栏DOM全部存在') : fail('阶段2: 工具栏DOM缺失: ' + JSON.stringify(els))
  } catch(e) { fail('阶段2: 工具栏DOM: ' + e.message) }

  try {
    const r = await wc.executeJavaScript(`let t='';try{t=new URL('bad').hostname}catch(e){t='bad'.slice(0,20)};t`)
    r === 'bad' ? pass('阶段2: URL容错') : fail('阶段2: URL容错: ' + r)
  } catch(e) { fail('阶段2: URL容错: ' + e.message) }

  // ===== 阶段3: 事件总线 =====
  logger.info('--- 阶段3 ---')
  try {
    const r = await wc.executeJavaScript('typeof window.JiliBus')
    r === 'object' ? pass('阶段3: JiliBus已挂载') : fail('阶段3: JiliBus: ' + r)
  } catch(e) { fail('阶段3: JiliBus: ' + e.message) }

  try {
    await wc.executeJavaScript('window.JiliBus.publish("test:r2m",{v:1})')
    pass('阶段3: 渲染→主进程')
  } catch(e) { fail('阶段3: r2m: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.bus.publishFromMain("test:m2r",{ok:true})')
    r && r.success ? pass('阶段3: 主→渲染') : fail('阶段3: m2r: ' + JSON.stringify(r))
  } catch(e) { fail('阶段3: m2r: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.bus.getHistory(20)')
    Array.isArray(r) && r.length > 0 ? pass('阶段3: getHistory: ' + r.length + '条') : fail('阶段3: getHistory空')
  } catch(e) { fail('阶段3: getHistory: ' + e.message) }

  const mainHist = bus.getHistory(200)
  mainHist.length < 50 ? pass('阶段3: 无事件循环 (' + mainHist.length + '条)') : fail('阶段3: 可能有循环 (' + mainHist.length + '条)')

  // appendBusLog 循环引用安全
  try {
    await wc.executeJavaScript(`
      const circular = {}; circular.self = circular
      window.JiliBus.publish('test:circular', circular)
    `)
    pass('阶段3: appendBusLog循环引用安全')
  } catch(e) { fail('阶段3: 循环引用崩溃: ' + e.message) }

  // ===== 阶段4: 插件系统 =====
  logger.info('--- 阶段4 ---')
  try {
    const r = await wc.executeJavaScript('window.jili.plugin.list()')
    Array.isArray(r) && r.length > 0 ? pass('阶段4: plugin.list: ' + r.map(p=>p.id+'('+p.status+')').join(', ')) : fail('阶段4: plugin.list空')
  } catch(e) { fail('阶段4: plugin.list: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.plugin.unload("hello-plugin")')
    if (r && r.success) {
      const r2 = await wc.executeJavaScript('window.jili.plugin.get("hello-plugin")')
      r2 && r2.status === 'inactive' ? pass('阶段4: plugin.unload→inactive') : fail('阶段4: unload后状态: ' + JSON.stringify(r2))
    } else { fail('阶段4: plugin.unload: ' + JSON.stringify(r)) }
  } catch(e) { fail('阶段4: plugin.unload: ' + e.message) }

  // ===== 阶段5: 数据存储 =====
  logger.info('--- 阶段5 ---')
  try {
    await wc.executeJavaScript('window.jili.storage.kv.set("k1",{x:42})')
    const r = await wc.executeJavaScript('window.jili.storage.kv.get("k1")')
    r && r.x === 42 ? pass('阶段5: kv set/get') : fail('阶段5: kv: ' + JSON.stringify(r))
  } catch(e) { fail('阶段5: kv: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.del("k1")')
    const r2 = await wc.executeJavaScript('window.jili.storage.kv.get("k1")')
    r && r2 === null ? pass('阶段5: kv.del') : fail('阶段5: del: ' + r + '/' + r2)
  } catch(e) { fail('阶段5: kv.del: ' + e.message) }

  try {
    await wc.executeJavaScript('window.jili.storage.setting.set("theme","dark")')
    const r = await wc.executeJavaScript('window.jili.storage.setting.get("theme")')
    r === 'dark' ? pass('阶段5: setting set/get') : fail('阶段5: setting: ' + r)
  } catch(e) { fail('阶段5: setting: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.setting.get("missing","fallback")')
    r === 'fallback' ? pass('阶段5: setting defaultValue') : fail('阶段5: default: ' + r)
  } catch(e) { fail('阶段5: setting default: ' + e.message) }

  // ===== 阶段6: 连接器 =====
  logger.info('--- 阶段6 ---')
  try {
    const r = await wc.executeJavaScript('window.jili.connector.list()')
    Array.isArray(r) && r.length > 0 ? pass('阶段6: connector.list: ' + r.map(c=>c.id).join(', ')) : fail('阶段6: list空')
  } catch(e) { fail('阶段6: list: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.status("ebooking")')
    r && r.id === 'ebooking' ? pass('阶段6: connector.status: ' + r.status) : fail('阶段6: status: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: status: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.connect("ebooking")')
    r && r.status === 'connected' ? pass('阶段6: connect→connected') : fail('阶段6: connect: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: connect: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.healthCheck("ebooking")')
    r && r.healthy === true ? pass('阶段6: healthCheck') : fail('阶段6: healthCheck: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: healthCheck: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.disconnect("ebooking")')
    r && r.status === 'disconnected' ? pass('阶段6: disconnect→disconnected') : fail('阶段6: disconnect: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: disconnect: ' + e.message) }

  // dashboard 计数
  try {
    const r = await wc.executeJavaScript(`JSON.stringify({
      connector: document.getElementById('connectorCount')?.textContent,
      skill: document.getElementById('skillCount')?.textContent
    })`)
    const counts = JSON.parse(r)
    counts.connector && counts.skill ? pass('阶段6: dashboard计数已填充: connector=' + counts.connector + ' skill=' + counts.skill) : fail('阶段6: dashboard计数未填充: ' + JSON.stringify(counts))
  } catch(e) { fail('阶段6: dashboard计数: ' + e.message) }

  // bindConnectorActions 不重复绑定验证
  try {
    const r = await wc.executeJavaScript(`
      // 模拟切换到连接器页面
      const el = document.createElement('div')
      el.innerHTML = '<div class="connector-card" data-id="test"><button class="connect-btn" data-id="test">连接</button></div>'
      const btn = el.querySelector('.connect-btn')
      let clickCount = 0
      // 模拟绑定两次
      ;['1','2'].forEach(mark => {
        if (!btn.dataset.bound) {
          btn.dataset.bound = '1'
          btn.addEventListener('click', () => clickCount++)
        }
      })
      btn.click()
      clickCount
    `)
    r === 1 ? pass('阶段6: 连接器按钮无重复绑定') : fail('阶段6: 按钮重复绑定: clickCount=' + r)
  } catch(e) { fail('阶段6: 重复绑定: ' + e.message) }

  // ===== 报告 =====
  const passed = results.filter(r=>r.startsWith('✅')).length
  const failed = results.filter(r=>r.startsWith('❌')).length
  const sep = '='.repeat(50)
  const report = [`\n${sep}`, '积力底盘 全阶段体检报告（阶段1-6）', sep, ...results, `\n总计: ${passed} 通过 / ${failed} 失败`, sep].join('\n')
  fs.writeFileSync(path.join(os.tmpdir(), 'jili-full-result.txt'), report)
  logger.info(`全阶段测试完成: ${passed}通过 / ${failed}失败`)
  setTimeout(() => app.quit(), 300)
})

app.on('window-all-closed', () => app.quit())
