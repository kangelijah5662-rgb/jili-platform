'use strict'

const fs = require('fs')
const path = require('path')
const manifest = require('./manifest.json')
const { buildSystemPrompt, buildKeywordReply } = require('./lib/replyBuilder')

function register(ctx) {
  const { storage, ipc, bus, logger, ai } = ctx

  function normalizeKbText(result) {
    if (!result) return ''
    if (typeof result === 'string') return result
    if (typeof result.text === 'string') return result.text
    return ''
  }

  // 初始化表结构
  storage.run(`CREATE TABLE IF NOT EXISTS pm_messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id   TEXT NOT NULL DEFAULT 'default',
    platform    TEXT NOT NULL,
    user_id     TEXT DEFAULT '',
    content     TEXT NOT NULL,
    ai_reply    TEXT DEFAULT '',
    status      TEXT DEFAULT 'pending',
    captured_at TEXT NOT NULL,
    replied_at  TEXT DEFAULT NULL,
    created_at  INTEGER DEFAULT (strftime('%s','now'))
  )`)

  storage.run(`CREATE TABLE IF NOT EXISTS pm_config (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`)

  storage.run(`CREATE TABLE IF NOT EXISTS pm_keyword_rules (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword  TEXT NOT NULL,
    reply    TEXT NOT NULL,
    enabled  INTEGER DEFAULT 1,
    hit_count INTEGER DEFAULT 0
  )`)

  // 默认配置
  function getCfg(key, fallback) {
    const row = storage.query('SELECT value FROM pm_config WHERE key=?', key)[0]
    return row ? row.value : fallback
  }
  function setCfg(key, value) {
    storage.run('INSERT OR REPLACE INTO pm_config (key,value) VALUES (?,?)', key, String(value))
  }
  if (!getCfg('enabled', null)) setCfg('enabled', '0')
  if (!getCfg('auto_send', null)) setCfg('auto_send', '0')
  if (!getCfg('store_name', null)) setCfg('store_name', '')

  // 注入脚本
  ipc.handle('auto-reply-private:inject-script', () => {
    try {
      const bridge = `
        window.__jili_pm_save = function(msg) {
          return window.jili
            ? Promise.resolve(window.jili.autoReplyPrivate.saveMessage(msg))
            : Promise.reject(new Error('底盘未就绪'));
        };
      `
      const script = fs.readFileSync(path.join(__dirname, 'inject-scrape.js'), 'utf8')
      return { ok: true, script: bridge + '\n' + script }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 保存私信消息
  ipc.handle('auto-reply-private:save-message', async (_, msg) => {
    try {
      const { platform, user_id = '', content, capturedAt, tenantId = 'default' } = msg || {}
      if (!content || !platform) return { ok: false, error: 'content/platform 不能为空' }

      // 去重：同平台同用户同内容5分钟内不重复
      const recent = storage.query(
        `SELECT id FROM pm_messages WHERE tenant_id=? AND platform=? AND user_id=? AND content=?
         AND created_at > (strftime('%s','now') - 300) LIMIT 1`,
        tenantId, platform, user_id, content
      )
      if (recent.length) return { ok: true, duplicate: true }

      storage.run(
        `INSERT INTO pm_messages (tenant_id,platform,user_id,content,captured_at) VALUES (?,?,?,?,?)`,
        tenantId, platform, user_id, content, capturedAt || new Date().toISOString()
      )

      logger.info(`[auto-reply-private] 新私信 platform:${platform} content:${content.slice(0,30)}`)

      // 如果开启自动回复，触发生成+发送
      if (getCfg('enabled', '0') === '1') {
        const lastRow = storage.query(
          `SELECT id FROM pm_messages WHERE tenant_id=? AND platform=? AND user_id=? AND content=? ORDER BY id DESC LIMIT 1`,
          tenantId, platform, user_id, content
        )[0]
        if (lastRow) {
          setImmediate(() => autoReply(lastRow.id, tenantId))
        }
      }

      bus.publish('auto-reply-private:new-message', { platform, preview: content.slice(0, 30) })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 自动回复流程
  async function autoReply(msgId, tenantId = 'default') {
    try {
      const row = storage.query('SELECT * FROM pm_messages WHERE id=?', msgId)[0]
      if (!row) return

      // 1. 先检查关键词规则
      const rules = storage.query('SELECT * FROM pm_keyword_rules WHERE enabled=1')
      const kwReply = buildKeywordReply(row.content, rules)
      if (kwReply) {
        storage.run(
          `UPDATE pm_messages SET ai_reply=?,status='ai_replied',replied_at=datetime('now') WHERE id=?`,
          kwReply, msgId
        )
        if (rules.find(r => r.reply === kwReply)) {
          const rule = rules.find(r => r.reply === kwReply)
          storage.run('UPDATE pm_keyword_rules SET hit_count=hit_count+1 WHERE id=?', rule.id)
        }
        logger.info(`[auto-reply-private] 关键词命中 msgId:${msgId}`)
        bus.publish('auto-reply-private:replied', { msgId, type: 'keyword' })
        bus.publish('auto-reply-private:send-to-webview', { msgId, reply: kwReply, userId: row.user_id })
        return
      }

      // 2. AI回复
      const storeName = getCfg('store_name', '')

      // 尝试获取知识库
      let kbText = ''
      try {
        const kbResult = await ipc.invoke('kb:text', { tenantId })
        kbText = normalizeKbText(kbResult)
      } catch (e) { /* knowledge-base未加载，跳过 */ }

      const systemPrompt = buildSystemPrompt(storeName, kbText, getCfg('custom_prompt', ''))
      const aiResult = await ai.chat({
        systemPrompt,
        messages: [{ role: 'user', content: row.content }],
        maxTokens: 200,
        temperature: 0.7
      })

      const reply = aiResult?.content || ''
      if (!reply) throw new Error('AI返回空内容')

      storage.run(
        `UPDATE pm_messages SET ai_reply=?,status='ai_replied',replied_at=datetime('now') WHERE id=?`,
        reply, msgId
      )
      logger.info(`[auto-reply-private] AI回复生成 msgId:${msgId}`)
      bus.publish('auto-reply-private:replied', { msgId, type: 'ai' })
      bus.publish('auto-reply-private:send-to-webview', { msgId, reply, userId: row.user_id })
    } catch (e) {
      storage.run(`UPDATE pm_messages SET status='error' WHERE id=?`, msgId)
      logger.error(`[auto-reply-private] 自动回复失败 msgId:${msgId}`, e.message)
    }
  }

  // 消息列表
  ipc.handle('auto-reply-private:list-messages', (_, { tenantId = 'default', status, limit = 50, platform } = {}) => {
    try {
      let sql = `SELECT * FROM pm_messages WHERE tenant_id=?`
      const params = [tenantId]
      if (status) { sql += ' AND status=?'; params.push(status) }
      if (platform) { sql += ' AND platform=?'; params.push(platform) }
      sql += ' ORDER BY id DESC LIMIT ?'
      params.push(limit)
      const rows = storage.query(sql, ...params)
      return { ok: true, messages: rows }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 手动触发AI回复生成
  ipc.handle('auto-reply-private:generate-reply', async (_, { msgId, tenantId = 'default' } = {}) => {
    try {
      const row = storage.query('SELECT * FROM pm_messages WHERE id=?', msgId)[0]
      if (!row) return { ok: false, error: '消息不存在' }

      const rules = storage.query('SELECT * FROM pm_keyword_rules WHERE enabled=1')
      const kwReply = buildKeywordReply(row.content, rules)
      if (kwReply) return { ok: true, reply: kwReply, type: 'keyword' }

      const storeName = getCfg('store_name', '')
      let kbText = ''
      try { kbText = normalizeKbText(await ipc.invoke('kb:text', { tenantId })) } catch (e) {}

      const systemPrompt = buildSystemPrompt(storeName, kbText, getCfg('custom_prompt', ''))
      const aiResult = await ai.chat({
        systemPrompt,
        messages: [{ role: 'user', content: row.content }],
        maxTokens: 200,
        temperature: 0.7
      })
      const reply = aiResult?.content || ''
      if (!reply) return { ok: false, error: 'AI返回空内容' }
      storage.run(`UPDATE pm_messages SET ai_reply=?,status='ai_replied' WHERE id=?`, reply, msgId)
      return { ok: true, reply, type: 'ai' }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 标记已发送
  ipc.handle('auto-reply-private:send-reply', (_, { msgId } = {}) => {
    try {
      storage.run(`UPDATE pm_messages SET status='sent',replied_at=datetime('now') WHERE id=?`, msgId)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 配置读写
  ipc.handle('auto-reply-private:get-config', () => {
    try {
      const keys = ['enabled','auto_send','store_name','custom_prompt']
      const cfg = {}
      keys.forEach(k => { cfg[k] = getCfg(k, '') })
      const rules = storage.query('SELECT * FROM pm_keyword_rules ORDER BY id')
      return { ok: true, config: cfg, rules }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  ipc.handle('auto-reply-private:set-config', (_, { config, rules } = {}) => {
    try {
      if (config) Object.entries(config).forEach(([k, v]) => setCfg(k, v))
      if (rules) {
        storage.run('DELETE FROM pm_keyword_rules')
        rules.forEach(r => {
          if (r.keyword && r.reply) {
            storage.run('INSERT INTO pm_keyword_rules (keyword,reply,enabled) VALUES (?,?,?)',
              r.keyword, r.reply, r.enabled !== false ? 1 : 0)
          }
        })
      }
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 统计
  ipc.handle('auto-reply-private:get-stats', (_, { tenantId = 'default' } = {}) => {
    try {
      const total = storage.query('SELECT COUNT(*) as n FROM pm_messages WHERE tenant_id=?', tenantId)[0]?.n || 0
      const pending = storage.query(`SELECT COUNT(*) as n FROM pm_messages WHERE tenant_id=? AND status='pending'`, tenantId)[0]?.n || 0
      const replied = storage.query(`SELECT COUNT(*) as n FROM pm_messages WHERE tenant_id=? AND status IN ('ai_replied','sent')`, tenantId)[0]?.n || 0
      const today = storage.query(
        `SELECT COUNT(*) as n FROM pm_messages WHERE tenant_id=? AND date(captured_at)=date('now')`, tenantId
      )[0]?.n || 0
      return { ok: true, total, pending, replied, today }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  logger.info('[auto-reply-private] 积木块已注册')
}

module.exports = { manifest, register }
