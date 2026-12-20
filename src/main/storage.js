const path = require('path')
const { app } = require('electron')
const Database = require('better-sqlite3')
const { Logger } = require('./logger')

const logger = new Logger('storage')

class Storage {
  constructor() {
    this._db = null
    this._ready = false
  }

  // 初始化数据库（在 app.whenReady 后调用）
  init() {
    const dbPath = path.join(app.getPath('userData'), 'jili.db')
    logger.info('数据库路径: ' + dbPath)

    this._db = new Database(dbPath)
    this._db.pragma('journal_mode = WAL')  // 提升并发性能
    this._db.pragma('synchronous = NORMAL')

    // 创建 KV 表
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      );

      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      );
    `)

    // 预编译常用语句
    this._stmts = {
      kvGet:    this._db.prepare('SELECT value FROM kv WHERE key = ?'),
      kvSet:    this._db.prepare('INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, strftime(\'%s\',\'now\'))'),
      kvDel:    this._db.prepare('DELETE FROM kv WHERE key = ?'),
      kvAll:    this._db.prepare('SELECT key, value FROM kv'),
      kvKeys:   this._db.prepare('SELECT key FROM kv'),
      setGet:   this._db.prepare('SELECT value FROM settings WHERE key = ?'),
      setSet:   this._db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, strftime(\'%s\',\'now\'))'),
      setAll:   this._db.prepare('SELECT key, value FROM settings'),
    }

    this._ready = true
    logger.info('数据库初始化完成')
  }

  _check() {
    if (!this._ready) throw new Error('Storage 未初始化，请先调用 init()')
  }

  // ===== KV API =====
  kvGet(key) {
    this._check()
    const row = this._stmts.kvGet.get(key)
    if (!row) return null
    try { return JSON.parse(row.value) } catch { return row.value }
  }

  kvSet(key, value) {
    this._check()
    this._stmts.kvSet.run(key, JSON.stringify(value))
    return true
  }

  kvDel(key) {
    this._check()
    const info = this._stmts.kvDel.run(key)
    return info.changes > 0
  }

  kvAll() {
    this._check()
    const rows = this._stmts.kvAll.all()
    const result = {}
    rows.forEach(r => {
      try { result[r.key] = JSON.parse(r.value) } catch { result[r.key] = r.value }
    })
    return result
  }

  kvKeys() {
    this._check()
    return this._stmts.kvKeys.all().map(r => r.key)
  }

  // ===== Settings API =====
  settingGet(key, defaultValue = null) {
    this._check()
    const row = this._stmts.setGet.get(key)
    if (!row) return defaultValue
    try { return JSON.parse(row.value) } catch { return row.value }
  }

  settingSet(key, value) {
    this._check()
    this._stmts.setSet.run(key, JSON.stringify(value))
    return true
  }

  settingGetAll() {
    this._check()
    const rows = this._stmts.setAll.all()
    const result = {}
    rows.forEach(r => {
      try { result[r.key] = JSON.parse(r.value) } catch { result[r.key] = r.value }
    })
    return result
  }

  // ===== 原始 SQL（供高级用法）=====
  run(sql, ...params) {
    this._check()
    return this._db.prepare(sql).run(...params)
  }

  query(sql, ...params) {
    this._check()
    return this._db.prepare(sql).all(...params)
  }

  close() {
    if (this._db) {
      this._db.close()
      this._ready = false
      logger.info('数据库已关闭')
    }
  }
}

const storage = new Storage()
module.exports = { storage }
