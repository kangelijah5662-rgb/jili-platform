const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')
const { WindowManager } = require('./src/main/window-manager')
const { IpcHandler } = require('./src/main/ipc-handler')
const { Logger } = require('./src/main/logger')
const { pluginManager } = require('./src/main/plugin-manager')
const { storage } = require('./src/main/storage')

const logger = new Logger('test-stage5')
const results = []

function pass(msg) { results.push('✅ ' + msg); logger.info('PASS: ' + msg) }
function fail(msg) { results.push('❌ ' + msg); logger.error('FAIL: ' + msg) }

app.whenReady().then(async () => {
  // 测试用临时DB路径，避免占用生产DB
  const os = require('os')
  const origInit = storage.init.bind(storage)
  storage.init = function() {
    const Database = require('better-sqlite3')
    const testDbPath = require('path').join(os.tmpdir(), 'jili-stage5-test.db')
    this._db = new Database(testDbPath)
    this._db.pragma('journal_mode = WAL')
    this._db.exec(`CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))); CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')))`)
    this._stmts = {
      kvGet:  this._db.prepare('SELECT value FROM kv WHERE key = ?'),
      kvSet:  this._db.prepare("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, strftime('%s','now'))"),
      kvDel:  this._db.prepare('DELETE FROM kv WHERE key = ?'),
      kvAll:  this._db.prepare('SELECT key, value FROM kv'),
      kvKeys: this._db.prepare('SELECT key FROM kv'),
      setGet: this._db.prepare('SELECT value FROM settings WHERE key = ?'),
      setSet: this._db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%s','now'))"),
      setAll: this._db.prepare('SELECT key, value FROM settings'),
    }
    this._ready = true
    logger.info('测试DB初始化: ' + testDbPath)
  }
  storage.init()
  const windowManager = new WindowManager()
  windowManager.createMainWindow()
  const ipcHandler = new IpcHandler(windowManager)
  ipcHandler.register()
  pluginManager.loadAll()

  const win = windowManager.getMainWindow()
  await new Promise(r => win.once('ready-to-show', r))
  await new Promise(r => setTimeout(r, 1500))
  const wc = win.webContents

  // KV via IPC
  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.set("ipc_test", { x: 99 })')
    r ? pass('storage.kv.set via IPC') : fail('storage.kv.set: ' + r)
  } catch(e) { fail('storage.kv.set: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.get("ipc_test")')
    r && r.x === 99 ? pass('storage.kv.get via IPC: ' + JSON.stringify(r)) : fail('storage.kv.get: ' + JSON.stringify(r))
  } catch(e) { fail('storage.kv.get: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.keys()')
    Array.isArray(r) && r.includes('ipc_test') ? pass('storage.kv.keys via IPC') : fail('storage.kv.keys: ' + JSON.stringify(r))
  } catch(e) { fail('storage.kv.keys: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.del("ipc_test")')
    r ? pass('storage.kv.del via IPC') : fail('storage.kv.del: ' + r)
  } catch(e) { fail('storage.kv.del: ' + e.message) }

  // Settings via IPC
  try {
    await wc.executeJavaScript('window.jili.storage.setting.set("theme", "dark")')
    const r = await wc.executeJavaScript('window.jili.storage.setting.get("theme")')
    r === 'dark' ? pass('storage.setting.set/get via IPC') : fail('storage.setting.get: ' + r)
  } catch(e) { fail('storage.setting: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.setting.get("missing", "fallback")')
    r === 'fallback' ? pass('storage.setting.get defaultValue via IPC') : fail('setting default: ' + r)
  } catch(e) { fail('storage.setting default: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.setting.all()')
    r && r.theme === 'dark' ? pass('storage.setting.all via IPC') : fail('setting all: ' + JSON.stringify(r))
  } catch(e) { fail('storage.setting.all: ' + e.message) }

  const passed = results.filter(r => r.startsWith('✅')).length
  const failed = results.filter(r => r.startsWith('❌')).length
  const report = ['\n========== 阶段5 IPC数据存储体检报告 ==========', ...results, `\n总计: ${passed} 通过 / ${failed} 失败`, '=========================================='].join('\n')
  fs.writeFileSync('/tmp/jili-stage5-result.txt', report)
  logger.info('测试完成')
  setTimeout(() => app.quit(), 300)
})

app.on('window-all-closed', () => app.quit())
