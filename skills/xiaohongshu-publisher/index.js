'use strict'

const manifest = require('./manifest.json')
const { getScheduler } = require('../scheduler')

function register(ctx) {
  const { storage, ipc, logger, ai } = ctx

  function ensureColumn(tableName, columnName, definition) {
    const columns = storage.query(`PRAGMA table_info(${tableName})`)
    const exists = columns.some(column => column.name === columnName)
    if (!exists) {
      storage.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`)
    }
  }

  storage.run(`
    CREATE TABLE IF NOT EXISTS xhs_publish_drafts (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      source_note_id INTEGER DEFAULT NULL,
      topic         TEXT NOT NULL DEFAULT '',
      angle         TEXT DEFAULT '',
      title         TEXT NOT NULL DEFAULT '',
      content       TEXT NOT NULL DEFAULT '',
      tags          TEXT DEFAULT '[]',
      publish_time  TEXT DEFAULT '',
      status        TEXT NOT NULL DEFAULT 'draft',
      created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  storage.run(`
    CREATE TABLE IF NOT EXISTS xhs_publish_orders (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id       TEXT NOT NULL DEFAULT 'default',
      draft_id        INTEGER NOT NULL,
      order_name      TEXT NOT NULL DEFAULT '',
      publish_time    TEXT DEFAULT '',
      owner           TEXT DEFAULT '',
      cover_assets    TEXT DEFAULT '[]',
      material_list   TEXT DEFAULT '[]',
      checklist       TEXT DEFAULT '[]',
      approval_status TEXT NOT NULL DEFAULT 'pending_review',
      approval_note   TEXT DEFAULT '',
      notes           TEXT DEFAULT '',
      status          TEXT NOT NULL DEFAULT 'pending',
      created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at      INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  ensureColumn('xhs_publish_orders', 'owner', "TEXT DEFAULT ''")
  ensureColumn('xhs_publish_orders', 'cover_assets', "TEXT DEFAULT '[]'")
  ensureColumn('xhs_publish_orders', 'approval_status', "TEXT NOT NULL DEFAULT 'pending_review'")
  ensureColumn('xhs_publish_orders', 'approval_note', "TEXT DEFAULT ''")

  function listDrafts({ tenantId = 'default', status = '', limit = 50 } = {}) {
    let sql = `SELECT * FROM xhs_publish_drafts WHERE tenant_id = ?`
    const params = [tenantId]
    if (status) {
      sql += ` AND status = ?`
      params.push(status)
    }
    sql += ` ORDER BY updated_at DESC, id DESC LIMIT ?`
    params.push(limit)
    return storage.query(sql, ...params).map(row => ({
      ...row,
      tags: safeParse(row.tags, [])
    }))
  }

  function listOrders({ tenantId = 'default', status = '', limit = 50 } = {}) {
    let sql = `
      SELECT o.*, d.title AS draft_title, d.topic AS draft_topic
      FROM xhs_publish_orders o
      LEFT JOIN xhs_publish_drafts d ON d.id = o.draft_id
      WHERE o.tenant_id = ?
    `
    const params = [tenantId]
    if (status) {
      sql += ` AND o.status = ?`
      params.push(status)
    }
    sql += ` ORDER BY o.updated_at DESC, o.id DESC LIMIT ?`
    params.push(limit)
    return storage.query(sql, ...params).map(row => ({
      ...row,
      cover_assets: safeParse(row.cover_assets, []),
      material_list: safeParse(row.material_list, []),
      checklist: safeParse(row.checklist, [])
    }))
  }

  function buildDraftPrompt({ topic, angle, sourceText, kbText }) {
    return [
      '你是小红书内容策划助手，请生成一篇适合门店/本地生活场景的小红书草稿。',
      '',
      '输出要求：',
      '1. 第一行输出标题',
      '2. 第二段开始输出正文',
      '3. 标题要有点击欲望，但不要夸张违规',
      '4. 正文要像真实分享，不要像广告',
      '5. 正文包含场景、体验点、亮点卖点和轻度行动引导',
      '6. 总字数控制在 180-350 字',
      topic ? `主题：${topic}` : '',
      angle ? `内容角度：${angle}` : '',
      sourceText ? `参考素材：\n${sourceText}` : '',
      kbText ? `门店知识库参考：\n${kbText}` : ''
    ].filter(Boolean).join('\n')
  }

  function splitDraft(text) {
    const lines = String(text || '').split('\n').map(line => line.trim()).filter(Boolean)
    const title = lines[0] || '未命名草稿'
    const content = lines.slice(1).join('\n') || title
    return { title, content }
  }

  ipc.handle('xhs-publisher:list-drafts', (_, opts = {}) => {
    return { ok: true, drafts: listDrafts(opts) }
  })

  ipc.handle('xhs-publisher:add-draft', (_, { tenantId = 'default', draft = {} } = {}) => {
    const topic = String(draft.topic || '').trim()
    const title = String(draft.title || '').trim()
    const content = String(draft.content || '').trim()
    if (!topic && !title) return { ok: false, error: 'topic 或 title 至少填写一个' }
    storage.run(
      `INSERT INTO xhs_publish_drafts (tenant_id, source_note_id, topic, angle, title, content, tags, publish_time, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))`,
      tenantId,
      draft.source_note_id || null,
      topic,
      String(draft.angle || '').trim(),
      title,
      content,
      JSON.stringify(Array.isArray(draft.tags) ? draft.tags : splitTags(draft.tags)),
      String(draft.publish_time || '').trim(),
      String(draft.status || 'draft').trim()
    )
    return { ok: true }
  })

  ipc.handle('xhs-publisher:update-draft', (_, { tenantId = 'default', id, fields = {} } = {}) => {
    const current = storage.query(`SELECT * FROM xhs_publish_drafts WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, id)[0]
    if (!current) return { ok: false, error: '草稿不存在' }
    const next = {
      topic: fields.topic !== undefined ? String(fields.topic).trim() : current.topic,
      angle: fields.angle !== undefined ? String(fields.angle).trim() : current.angle,
      title: fields.title !== undefined ? String(fields.title).trim() : current.title,
      content: fields.content !== undefined ? String(fields.content).trim() : current.content,
      tags: fields.tags !== undefined ? JSON.stringify(Array.isArray(fields.tags) ? fields.tags : splitTags(fields.tags)) : current.tags,
      publish_time: fields.publish_time !== undefined ? String(fields.publish_time).trim() : current.publish_time,
      status: fields.status !== undefined ? String(fields.status).trim() : current.status
    }
    storage.run(
      `UPDATE xhs_publish_drafts
       SET topic = ?, angle = ?, title = ?, content = ?, tags = ?, publish_time = ?, status = ?, updated_at = strftime('%s','now')
       WHERE tenant_id = ? AND id = ?`,
      next.topic,
      next.angle,
      next.title,
      next.content,
      next.tags,
      next.publish_time,
      next.status,
      tenantId,
      id
    )
    return { ok: true }
  })

  ipc.handle('xhs-publisher:delete-draft', (_, { tenantId = 'default', id } = {}) => {
    const info = storage.run(`DELETE FROM xhs_publish_drafts WHERE tenant_id = ? AND id = ?`, tenantId, id)
    return { ok: info.changes > 0 }
  })

  ipc.handle('xhs-publisher:import-from-monitor', (_, { tenantId = 'default', noteId } = {}) => {
    const note = storage.query(`SELECT * FROM xhs_monitor_notes WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, noteId)[0]
    if (!note) return { ok: false, error: '监控内容不存在' }
    storage.run(
      `INSERT INTO xhs_publish_drafts (tenant_id, source_note_id, topic, angle, title, content, tags, publish_time, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '', 'draft', strftime('%s','now'))`,
      tenantId,
      noteId,
      note.keyword || note.title,
      '由监控内容导入',
      note.title,
      note.ai_summary || note.content,
      note.tags || '[]'
    )
    return { ok: true }
  })

  ipc.handle('xhs-publisher:generate-draft', async (_, { tenantId = 'default', topic = '', angle = '', sourceText = '', sourceNoteId = null } = {}) => {
    let resolvedSource = sourceText
    if (!resolvedSource && sourceNoteId) {
      const note = storage.query(`SELECT * FROM xhs_monitor_notes WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, sourceNoteId)[0]
      if (note) {
        resolvedSource = `${note.title}\n${note.ai_summary || note.content}`
      }
    }

    let kbText = ''
    try {
      const rows = storage.query(
        `SELECT title, content FROM knowledge_base WHERE tenant_id = ? ORDER BY sort_order ASC, id DESC LIMIT 20`,
        tenantId
      )
      kbText = rows.map(row => `${row.title}：${row.content}`).join('\n')
    } catch (_) {}

    const result = await ai.chat({
      messages: [{ role: 'user', content: buildDraftPrompt({ topic, angle, sourceText: resolvedSource, kbText }) }],
      maxTokens: 700,
      temperature: 0.8
    })
    const text = String(result?.content || '').trim()
    if (!text) return { ok: false, error: '底盘 AI 未返回草稿' }

    const parsed = splitDraft(text)
    return { ok: true, draft: { topic, angle, title: parsed.title, content: parsed.content, tags: [] } }
  })

  ipc.handle('xhs-publisher:create-schedule-task', (_, { tenantId = 'default', draftId, interval = '1d' } = {}) => {
    const scheduler = getScheduler()
    if (!scheduler) return { ok: false, error: '定时任务积木未启用' }
    const draft = storage.query(`SELECT * FROM xhs_publish_drafts WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, draftId)[0]
    if (!draft) return { ok: false, error: '草稿不存在' }
    const id = `xhs-publish-${draftId}`
    scheduler.addTask({
      id,
      name: `小红书草稿复查 - ${draft.title || draft.topic || draftId}`,
      taskType: 'xhs-publisher:refresh-draft',
      interval,
      payload: { tenantId, draftId }
    })
    return { ok: true, id }
  })

  ipc.handle('xhs-publisher:get-stats', (_, { tenantId = 'default' } = {}) => {
    const draftCount = storage.query(`SELECT COUNT(*) AS n FROM xhs_publish_drafts WHERE tenant_id = ?`, tenantId)[0]?.n || 0
    const scheduledCount = storage.query(`SELECT COUNT(*) AS n FROM xhs_publish_drafts WHERE tenant_id = ? AND publish_time != ''`, tenantId)[0]?.n || 0
    const readyCount = storage.query(`SELECT COUNT(*) AS n FROM xhs_publish_drafts WHERE tenant_id = ? AND status = 'ready'`, tenantId)[0]?.n || 0
    const orderCount = storage.query(`SELECT COUNT(*) AS n FROM xhs_publish_orders WHERE tenant_id = ?`, tenantId)[0]?.n || 0
    return { ok: true, stats: { draftCount, scheduledCount, readyCount, orderCount } }
  })

  ipc.handle('xhs-publisher:list-orders', (_, opts = {}) => {
    return { ok: true, orders: listOrders(opts) }
  })

  ipc.handle('xhs-publisher:create-order', (_, { tenantId = 'default', draftId, order = {} } = {}) => {
    const draft = storage.query(`SELECT * FROM xhs_publish_drafts WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, draftId)[0]
    if (!draft) return { ok: false, error: '草稿不存在' }
    const checklist = Array.isArray(order.checklist) && order.checklist.length
      ? order.checklist
      : [
          { label: '标题已确认', done: false },
          { label: '正文已确认', done: false },
          { label: '封面/素材已齐', done: false },
          { label: '发布时间已确认', done: false }
        ]
    storage.run(
      `INSERT INTO xhs_publish_orders (tenant_id, draft_id, order_name, publish_time, owner, cover_assets, material_list, checklist, approval_status, approval_note, notes, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))`,
      tenantId,
      draftId,
      String(order.order_name || draft.title || draft.topic || `发布单-${draftId}`).trim(),
      String(order.publish_time || draft.publish_time || '').trim(),
      String(order.owner || '').trim(),
      JSON.stringify(Array.isArray(order.cover_assets) ? order.cover_assets : splitTags(order.cover_assets)),
      JSON.stringify(Array.isArray(order.material_list) ? order.material_list : splitTags(order.material_list)),
      JSON.stringify(checklist),
      String(order.approval_status || 'pending_review').trim(),
      String(order.approval_note || '').trim(),
      String(order.notes || '').trim(),
      String(order.status || 'pending').trim()
    )
    return { ok: true }
  })

  ipc.handle('xhs-publisher:update-order', (_, { tenantId = 'default', id, fields = {} } = {}) => {
    const current = storage.query(`SELECT * FROM xhs_publish_orders WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, id)[0]
    if (!current) return { ok: false, error: '发布单不存在' }
    const next = {
      order_name: fields.order_name !== undefined ? String(fields.order_name).trim() : current.order_name,
      publish_time: fields.publish_time !== undefined ? String(fields.publish_time).trim() : current.publish_time,
      owner: fields.owner !== undefined ? String(fields.owner).trim() : current.owner,
      cover_assets: fields.cover_assets !== undefined
        ? JSON.stringify(Array.isArray(fields.cover_assets) ? fields.cover_assets : splitTags(fields.cover_assets))
        : current.cover_assets,
      material_list: fields.material_list !== undefined
        ? JSON.stringify(Array.isArray(fields.material_list) ? fields.material_list : splitTags(fields.material_list))
        : current.material_list,
      checklist: fields.checklist !== undefined ? JSON.stringify(fields.checklist) : current.checklist,
      approval_status: fields.approval_status !== undefined ? String(fields.approval_status).trim() : current.approval_status,
      approval_note: fields.approval_note !== undefined ? String(fields.approval_note).trim() : current.approval_note,
      notes: fields.notes !== undefined ? String(fields.notes).trim() : current.notes,
      status: fields.status !== undefined ? String(fields.status).trim() : current.status
    }
    storage.run(
      `UPDATE xhs_publish_orders
       SET order_name = ?, publish_time = ?, owner = ?, cover_assets = ?, material_list = ?, checklist = ?, approval_status = ?, approval_note = ?, notes = ?, status = ?, updated_at = strftime('%s','now')
       WHERE tenant_id = ? AND id = ?`,
      next.order_name,
      next.publish_time,
      next.owner,
      next.cover_assets,
      next.material_list,
      next.checklist,
      next.approval_status,
      next.approval_note,
      next.notes,
      next.status,
      tenantId,
      id
    )
    return { ok: true }
  })

  ipc.handle('xhs-publisher:delete-order', (_, { tenantId = 'default', id } = {}) => {
    const info = storage.run(`DELETE FROM xhs_publish_orders WHERE tenant_id = ? AND id = ?`, tenantId, id)
    return { ok: info.changes > 0 }
  })

  const scheduler = getScheduler()
  if (scheduler) {
    scheduler.registerHandler('xhs-publisher:refresh-draft', async ({ tenantId = 'default', draftId } = {}) => {
      const draft = storage.query(`SELECT * FROM xhs_publish_drafts WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, draftId)[0]
      if (!draft) throw new Error('草稿不存在')
      storage.run(
        `UPDATE xhs_publish_drafts SET status = 'ready', updated_at = strftime('%s','now') WHERE tenant_id = ? AND id = ?`,
        tenantId,
        draftId
      )
    })
  }

  logger.info('[xhs-publisher] 积木注册完成')
}

function safeParse(value, fallback) {
  try { return JSON.parse(value) } catch (_) { return fallback }
}

function splitTags(value) {
  return String(value || '')
    .split(/[,，\s]+/)
    .map(item => item.trim())
    .filter(Boolean)
}

module.exports = { manifest, register }
