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

const logger = new Logger('test-stage6')
const results = []

function pass(msg) { results.push('✅ ' + msg); logger.info('PASS: ' + msg) }
function fail(msg) { results.push('❌ ' + msg); logger.error('FAIL: ' + msg) }

app.whenReady().then(async () => {
  // 临时DB
  const Database = require('better-sqlite3')
  const testDbPath = path.join(os.tmpdir(), 'jili-stage6-test.db')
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

  // ===== 阶段6: 连接器基类 =====
  logger.info('--- 阶段6: 连接器 ---')

  // 直接测试主进程连接器管理器
  try {
    const list = connectorManager.list()
    Array.isArray(list) && list.length > 0
      ? pass('阶段6: connectorManager.list: ' + list.map(c=>c.id).join(', '))
      : fail('阶段6: connectorManager.list 空')
  } catch(e) { fail('阶段6: connectorManager.list: ' + e.message) }

  try {
    const s = connectorManager.getStatus('ebooking')
    s && s.id === 'ebooking' && s.status === 'idle'
      ? pass('阶段6: ebooking初始状态=idle')
      : fail('阶段6: ebooking状态异常: ' + JSON.stringify(s))
  } catch(e) { fail('阶段6: getStatus: ' + e.message) }

  // 测试 connect
  try {
    let openTabReceived = false
    bus.once('connector:open-tab', () => { openTabReceived = true })
    const s = await connectorManager.connect('ebooking')
    s.status === 'connected'
      ? pass('阶段6: ebooking connect→connected')
      : fail('阶段6: connect状态: ' + s.status)
    openTabReceived
      ? pass('阶段6: connector:open-tab 事件已发布')
      : fail('阶段6: connector:open-tab 事件未收到')
  } catch(e) { fail('阶段6: connect: ' + e.message) }

  // 测试 healthCheck
  try {
    const r = await connectorManager.healthCheck('ebooking')
    r.healthy === true
      ? pass('阶段6: healthCheck: healthy=true')
      : fail('阶段6: healthCheck: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: healthCheck: ' + e.message) }

  // 测试 disconnect
  try {
    const s = await connectorManager.disconnect('ebooking')
    s.status === 'disconnected'
      ? pass('阶段6: ebooking disconnect→disconnected')
      : fail('阶段6: disconnect状态: ' + s.status)
  } catch(e) { fail('阶段6: disconnect: ' + e.message) }

  // 测试配置持久化
  try {
    const c = connectorManager._get('ebooking')
    await c.saveConfig('testKey', 'testVal')
    const v = await c.getConfig('testKey')
    v === 'testVal'
      ? pass('阶段6: 连接器配置持久化')
      : fail('阶段6: 配置持久化失败: ' + v)
  } catch(e) { fail('阶段6: 配置持久化: ' + e.message) }

  // IPC 路径测试
  try {
    const r = await wc.executeJavaScript('window.jili.connector.list()')
    Array.isArray(r) && r.length > 0
      ? pass('阶段6: connector.list via IPC: ' + r.map(c=>c.id).join(', '))
      : fail('阶段6: connector.list IPC空')
  } catch(e) { fail('阶段6: connector.list IPC: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.connect("ebooking")')
    r && r.status === 'connected'
      ? pass('阶段6: connector.connect via IPC')
      : fail('阶段6: IPC connect: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: IPC connect: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.healthCheck("ebooking")')
    r && r.healthy === true
      ? pass('阶段6: connector.healthCheck via IPC')
      : fail('阶段6: IPC healthCheck: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: IPC healthCheck: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.disconnect("ebooking")')
    r && r.status === 'disconnected'
      ? pass('阶段6: connector.disconnect via IPC')
      : fail('阶段6: IPC disconnect: ' + JSON.stringify(r))
  } catch(e) { fail('阶段6: IPC disconnect: ' + e.message) }

  // ===== 报告 =====
  const passed = results.filter(r=>r.startsWith('✅')).length
  const failed = results.filter(r=>r.startsWith('❌')).length
  const sep = '='.repeat(48)
  const report = [`\n${sep}`, '积力底盘 阶段6 连接器体检报告', sep, ...results, `\n总计: ${passed} 通过 / ${failed} 失败`, sep].join('\n')
  fs.writeFileSync('/tmp/jili-stage6-result.txt', report)
  logger.info(`测试完成: ${passed}通过 / ${failed}失败`)
  setTimeout(() => app.quit(), 300)
})

app.on('window-all-closed', () => app.quit())
