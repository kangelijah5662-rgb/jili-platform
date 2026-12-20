'use strict'

const fs = require('fs')
const path = require('path')
const manifest = require('./manifest.json')

function register(ctx) {
  const { storage, ipc, logger, ai } = ctx

  function ensureColumn(tableName, columnName, definition) {
    const columns = storage.query(`PRAGMA table_info(${tableName})`)
    if (!columns.some(column => column.name === columnName)) {
      storage.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`)
    }
  }

  storage.run(`
    CREATE TABLE IF NOT EXISTS douyin_live_sessions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      title         TEXT NOT NULL DEFAULT '',
      store_name    TEXT DEFAULT '',
      live_type     TEXT NOT NULL DEFAULT 'local-life',
      topic         TEXT DEFAULT '',
      current_offer TEXT DEFAULT '',
      status        TEXT NOT NULL DEFAULT 'draft',
      created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  storage.run(`
    CREATE TABLE IF NOT EXISTS douyin_live_questions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      session_id    INTEGER DEFAULT NULL,
      question      TEXT NOT NULL,
      answer_hint   TEXT DEFAULT '',
      priority      TEXT NOT NULL DEFAULT 'normal',
      status        TEXT NOT NULL DEFAULT 'pending',
      source        TEXT DEFAULT 'manual',
      created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  storage.run(`
    CREATE TABLE IF NOT EXISTS douyin_live_scripts (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      session_id    INTEGER DEFAULT NULL,
      scene         TEXT NOT NULL DEFAULT 'opening',
      content       TEXT NOT NULL DEFAULT '',
      created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  storage.run(`
    CREATE TABLE IF NOT EXISTS douyin_live_reminders (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id     TEXT NOT NULL DEFAULT 'default',
      session_id    INTEGER DEFAULT NULL,
      stage         TEXT NOT NULL DEFAULT 'warmup',
      reminder      TEXT NOT NULL DEFAULT '',
      done          INTEGER NOT NULL DEFAULT 0,
      sort_order    INTEGER NOT NULL DEFAULT 0,
      created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  ensureColumn('douyin_live_reminders', 'done', 'INTEGER NOT NULL DEFAULT 0')

  function listSessions(tenantId = 'default') {
    return storage.query(
      `SELECT * FROM douyin_live_sessions WHERE tenant_id = ? ORDER BY updated_at DESC, id DESC`,
      tenantId
    )
  }

  function listQuestions({ tenantId = 'default', sessionId = null, status = '', limit = 50 } = {}) {
    let sql = `SELECT * FROM douyin_live_questions WHERE tenant_id = ?`
    const params = [tenantId]
    if (sessionId) {
      sql += ` AND session_id = ?`
      params.push(sessionId)
    }
    if (status) {
      sql += ` AND status = ?`
      params.push(status)
    }
    sql += ` ORDER BY CASE priority WHEN 'high' THEN 0 ELSE 1 END, updated_at DESC, id DESC LIMIT ?`
    params.push(limit)
    return storage.query(sql, ...params)
  }

  function listScripts({ tenantId = 'default', sessionId = null } = {}) {
    let sql = `SELECT * FROM douyin_live_scripts WHERE tenant_id = ?`
    const params = [tenantId]
    if (sessionId) {
      sql += ` AND session_id = ?`
      params.push(sessionId)
    }
    sql += ` ORDER BY updated_at DESC, id DESC`
    return storage.query(sql, ...params)
  }

  function listReminders({ tenantId = 'default', sessionId = null } = {}) {
    let sql = `SELECT * FROM douyin_live_reminders WHERE tenant_id = ?`
    const params = [tenantId]
    if (sessionId) {
      sql += ` AND session_id = ?`
      params.push(sessionId)
    }
    sql += ` ORDER BY sort_order ASC, id ASC`
    return storage.query(sql, ...params)
  }

  function getKnowledgeContext(tenantId) {
    try {
      const rows = storage.query(
        `SELECT category, title, content FROM knowledge_base WHERE tenant_id = ? ORDER BY sort_order ASC, id DESC LIMIT 20`,
        tenantId
      )
      return rows.map(row => `[${row.category || '未分类'}] ${row.title}：${row.content}`).join('\n')
    } catch (_) {
      return ''
    }
  }

  function buildAnswerPrompt({ session, question, kbText }) {
    return [
      '你是抖音本地生活直播控场助手，请给主播或场控一条可以直接口播的简短回答。',
      '要求：',
      '1. 口语化、自然、像真人直播间回答。',
      '2. 优先回答门店、团购、价格、营业时间、地址、预约、停车、使用规则。',
      '3. 如果信息不确定，不要编造，提醒主播现场确认。',
      '4. 输出 1 段，不超过 80 字。',
      session?.store_name ? `门店：${session.store_name}` : '',
      session?.title ? `本场直播：${session.title}` : '',
      session?.topic ? `直播主题：${session.topic}` : '',
      session?.current_offer ? `当前主推：${session.current_offer}` : '',
      kbText ? `知识库参考：\n${kbText}` : '',
      `用户问题：${question}`
    ].filter(Boolean).join('\n')
  }

  function buildScriptPrompt({ session, scene, kbText }) {
    const sceneMap = {
      opening: '开场欢迎',
      promo: '主推团购讲解',
      interaction: '互动提醒',
      closing: '收尾催单'
    }
    return [
      '你是抖音本地生活直播控场助手，请生成一段适合主播口播的直播话术。',
      '要求：',
      '1. 适合本地生活直播，不要像纯电商卖货文案。',
      '2. 要自然、接地气，像主播现场说的话。',
      '3. 重点突出门店特色、到店场景、团购利益点和轻度行动引导。',
      '4. 输出 1 段，120 字以内。',
      session?.store_name ? `门店：${session.store_name}` : '',
      session?.title ? `本场直播：${session.title}` : '',
      session?.topic ? `直播主题：${session.topic}` : '',
      session?.current_offer ? `当前主推：${session.current_offer}` : '',
      `场景：${sceneMap[scene] || scene}`,
      kbText ? `知识库参考：\n${kbText}` : ''
    ].filter(Boolean).join('\n')
  }

  function buildReminderPrompt({ session, kbText }) {
    return [
      '你是抖音本地生活直播控场助手，请给场控生成一份直播节奏提醒清单。',
      '要求：',
      '1. 分成 4 个阶段：预热、开场前10分钟、主推讲解、收尾催单。',
      '2. 每个阶段给 2 条短提醒。',
      '3. 每条提醒要像场控台上的执行动作，不要写成长段。',
      '4. 用“阶段：提醒”格式逐行输出。',
      session?.store_name ? `门店：${session.store_name}` : '',
      session?.title ? `直播标题：${session.title}` : '',
      session?.topic ? `直播主题：${session.topic}` : '',
      session?.current_offer ? `主推团购：${session.current_offer}` : '',
      kbText ? `知识库参考：\n${kbText}` : ''
    ].filter(Boolean).join('\n')
  }

  function parseReminderLines(text) {
    const stageMap = {
      '预热': 'warmup',
      '开场前10分钟': 'pre-open',
      '主推讲解': 'promo',
      '收尾催单': 'closing'
    }
    return String(text || '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .map((line, index) => {
        const parts = line.split(/[:：]/)
        const stageLabel = parts[0]?.trim() || '预热'
        const reminder = parts.slice(1).join('：').trim()
        return {
          stage: stageMap[stageLabel] || 'warmup',
          reminder: reminder || line,
          sort_order: index
        }
      })
      .filter(item => item.reminder)
  }

  function parseQuestionLines(rawText = '', sessionId = null) {
    return String(rawText || '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const high = /能不能|有没有|怎么|几点|在哪|停车|预约|周末|使用/.test(line)
        return {
          session_id: sessionId,
          question: line.replace(/^[\-*•\d.、\s]+/, '').trim(),
          priority: high ? 'high' : 'normal',
          source: 'bulk-import'
        }
      })
      .filter(item => item.question)
  }

  ipc.handle('douyin-live:inject-script', () => {
    try {
      const script = fs.readFileSync(path.join(__dirname, 'inject-scrape.js'), 'utf8')
      return { ok: true, script }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipc.handle('douyin-live:list-sessions', (_, { tenantId = 'default' } = {}) => {
    return { ok: true, sessions: listSessions(tenantId) }
  })

  ipc.handle('douyin-live:save-session', (_, { tenantId = 'default', id = null, session = {} } = {}) => {
    const title = String(session.title || '').trim()
    if (!title) return { ok: false, error: '直播标题不能为空' }
    const fields = {
      store_name: String(session.store_name || '').trim(),
      live_type: String(session.live_type || 'local-life').trim() || 'local-life',
      topic: String(session.topic || '').trim(),
      current_offer: String(session.current_offer || '').trim(),
      status: String(session.status || 'draft').trim() || 'draft'
    }
    if (id) {
      const current = storage.query(`SELECT * FROM douyin_live_sessions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, id)[0]
      if (!current) return { ok: false, error: '直播场次不存在' }
      storage.run(
        `UPDATE douyin_live_sessions
         SET title = ?, store_name = ?, live_type = ?, topic = ?, current_offer = ?, status = ?, updated_at = strftime('%s','now')
         WHERE tenant_id = ? AND id = ?`,
        title,
        fields.store_name,
        fields.live_type,
        fields.topic,
        fields.current_offer,
        fields.status,
        tenantId,
        id
      )
      return { ok: true, id }
    }

    const info = storage.run(
      `INSERT INTO douyin_live_sessions (tenant_id, title, store_name, live_type, topic, current_offer, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))`,
      tenantId,
      title,
      fields.store_name,
      fields.live_type,
      fields.topic,
      fields.current_offer,
      fields.status
    )
    return { ok: true, id: info.lastInsertRowid }
  })

  ipc.handle('douyin-live:list-questions', (_, opts = {}) => {
    return { ok: true, questions: listQuestions(opts) }
  })

  ipc.handle('douyin-live:add-question', (_, { tenantId = 'default', question = {} } = {}) => {
    const text = String(question.question || '').trim()
    if (!text) return { ok: false, error: '问题不能为空' }
    const info = storage.run(
      `INSERT INTO douyin_live_questions (tenant_id, session_id, question, answer_hint, priority, status, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))`,
      tenantId,
      question.session_id || null,
      text,
      String(question.answer_hint || '').trim(),
      String(question.priority || 'normal').trim(),
      String(question.status || 'pending').trim(),
      String(question.source || 'manual').trim()
    )
    return { ok: true, id: info.lastInsertRowid }
  })

  ipc.handle('douyin-live:bulk-import-questions', (_, { tenantId = 'default', sessionId = null, rawText = '' } = {}) => {
    const items = parseQuestionLines(rawText, sessionId)
    if (!items.length) return { ok: false, error: '没有解析出问题，请一行写一个问题' }
    items.forEach(item => {
      storage.run(
        `INSERT INTO douyin_live_questions (tenant_id, session_id, question, answer_hint, priority, status, source, updated_at)
         VALUES (?, ?, ?, '', ?, 'pending', ?, strftime('%s','now'))`,
        tenantId,
        item.session_id,
        item.question,
        item.priority,
        item.source
      )
    })
    return { ok: true, imported: items.length }
  })

  ipc.handle('douyin-live:update-question', (_, { tenantId = 'default', id, fields = {} } = {}) => {
    const current = storage.query(`SELECT * FROM douyin_live_questions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, id)[0]
    if (!current) return { ok: false, error: '问题不存在' }
    storage.run(
      `UPDATE douyin_live_questions
       SET question = ?, answer_hint = ?, priority = ?, status = ?, updated_at = strftime('%s','now')
       WHERE tenant_id = ? AND id = ?`,
      fields.question !== undefined ? String(fields.question).trim() : current.question,
      fields.answer_hint !== undefined ? String(fields.answer_hint).trim() : current.answer_hint,
      fields.priority !== undefined ? String(fields.priority).trim() : current.priority,
      fields.status !== undefined ? String(fields.status).trim() : current.status,
      tenantId,
      id
    )
    return { ok: true }
  })

  ipc.handle('douyin-live:delete-question', (_, { tenantId = 'default', id } = {}) => {
    const info = storage.run(`DELETE FROM douyin_live_questions WHERE tenant_id = ? AND id = ?`, tenantId, id)
    return { ok: info.changes > 0 }
  })

  ipc.handle('douyin-live:suggest-answer', async (_, { tenantId = 'default', sessionId = null, questionId = null, question = '' } = {}) => {
    let targetQuestion = String(question || '').trim()
    let dbQuestion = null
    if (questionId) {
      dbQuestion = storage.query(`SELECT * FROM douyin_live_questions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, questionId)[0]
      if (dbQuestion) targetQuestion = dbQuestion.question
    }
    if (!targetQuestion) return { ok: false, error: '请先提供问题' }
    const session = sessionId
      ? storage.query(`SELECT * FROM douyin_live_sessions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, sessionId)[0]
      : null
    const kbText = getKnowledgeContext(tenantId)
    const result = await ai.chat({
      messages: [{ role: 'user', content: buildAnswerPrompt({ session, question: targetQuestion, kbText }) }],
      maxTokens: 220,
      temperature: 0.6
    })
    const answer = String(result?.content || '').trim()
    if (!answer) return { ok: false, error: '底盘 AI 未返回建议话术' }

    if (dbQuestion) {
      storage.run(
        `UPDATE douyin_live_questions SET answer_hint = ?, status = 'answered', updated_at = strftime('%s','now') WHERE tenant_id = ? AND id = ?`,
        answer,
        tenantId,
        dbQuestion.id
      )
    }
    return { ok: true, answer }
  })

  ipc.handle('douyin-live:list-scripts', (_, opts = {}) => {
    return { ok: true, scripts: listScripts(opts) }
  })

  ipc.handle('douyin-live:generate-script', async (_, { tenantId = 'default', sessionId = null, scene = 'opening', focusQuestion = '' } = {}) => {
    const session = sessionId
      ? storage.query(`SELECT * FROM douyin_live_sessions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, sessionId)[0]
      : null
    const kbText = getKnowledgeContext(tenantId)
    const result = await ai.chat({
      messages: [{ role: 'user', content: [buildScriptPrompt({ session, scene, kbText }), focusQuestion ? `当前要重点讲清的问题：${focusQuestion}` : ''].filter(Boolean).join('\n') }],
      maxTokens: 260,
      temperature: 0.75
    })
    const content = String(result?.content || '').trim()
    if (!content) return { ok: false, error: '底盘 AI 未返回直播话术' }
    return { ok: true, script: { scene, content } }
  })

  ipc.handle('douyin-live:generate-product-pitch', async (_, { tenantId = 'default', sessionId = null, focusQuestion = '' } = {}) => {
    const session = sessionId
      ? storage.query(`SELECT * FROM douyin_live_sessions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, sessionId)[0]
      : null
    if (!session) return { ok: false, error: '请先选中一场直播' }
    const kbText = getKnowledgeContext(tenantId)
    const result = await ai.chat({
      messages: [{
        role: 'user',
        content: [
          '你是抖音本地生活直播控场助手，请生成一段团购商品讲解词。',
          '要求：',
          '1. 适合主播口播，像真人说话。',
          '2. 重点讲清适合谁、能获得什么、什么时候适合下单。',
          '3. 不要太长，控制在 120 字以内。',
          session.store_name ? `门店：${session.store_name}` : '',
          session.title ? `直播标题：${session.title}` : '',
          session.topic ? `直播主题：${session.topic}` : '',
          session.current_offer ? `当前主推团购：${session.current_offer}` : '',
          focusQuestion ? `这次要顺带讲清的问题：${focusQuestion}` : '',
          kbText ? `知识库参考：\n${kbText}` : ''
        ].filter(Boolean).join('\n')
      }],
      maxTokens: 260,
      temperature: 0.72
    })
    const content = String(result?.content || '').trim()
    if (!content) return { ok: false, error: '底盘 AI 未返回讲解词' }
    return { ok: true, pitch: content }
  })

  ipc.handle('douyin-live:save-script', (_, { tenantId = 'default', sessionId = null, scene = 'opening', content = '' } = {}) => {
    const text = String(content || '').trim()
    if (!text) return { ok: false, error: '话术内容不能为空' }
    const existing = storage.query(
      `SELECT * FROM douyin_live_scripts WHERE tenant_id = ? AND session_id IS ? AND scene = ? LIMIT 1`,
      tenantId,
      sessionId,
      scene
    )[0]
    if (existing) {
      storage.run(
        `UPDATE douyin_live_scripts SET content = ?, updated_at = strftime('%s','now') WHERE tenant_id = ? AND id = ?`,
        text,
        tenantId,
        existing.id
      )
      return { ok: true, id: existing.id }
    }
    const info = storage.run(
      `INSERT INTO douyin_live_scripts (tenant_id, session_id, scene, content, updated_at)
       VALUES (?, ?, ?, ?, strftime('%s','now'))`,
      tenantId,
      sessionId,
      scene,
      text
    )
    return { ok: true, id: info.lastInsertRowid }
  })

  ipc.handle('douyin-live:list-reminders', (_, opts = {}) => {
    return { ok: true, reminders: listReminders(opts) }
  })

  ipc.handle('douyin-live:generate-reminders', async (_, { tenantId = 'default', sessionId = null } = {}) => {
    const session = sessionId
      ? storage.query(`SELECT * FROM douyin_live_sessions WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, sessionId)[0]
      : null
    if (!session) return { ok: false, error: '请先选中一场直播' }
    const kbText = getKnowledgeContext(tenantId)
    const result = await ai.chat({
      messages: [{ role: 'user', content: buildReminderPrompt({ session, kbText }) }],
      maxTokens: 320,
      temperature: 0.6
    })
    const text = String(result?.content || '').trim()
    if (!text) return { ok: false, error: '底盘 AI 未返回提醒清单' }

    storage.run(`DELETE FROM douyin_live_reminders WHERE tenant_id = ? AND session_id = ?`, tenantId, sessionId)
    const reminders = parseReminderLines(text)
    reminders.forEach(item => {
      storage.run(
        `INSERT INTO douyin_live_reminders (tenant_id, session_id, stage, reminder, done, sort_order, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, strftime('%s','now'))`,
        tenantId,
        sessionId,
        item.stage,
        item.reminder,
        item.sort_order
      )
    })
    return { ok: true, reminders: listReminders({ tenantId, sessionId }) }
  })

  ipc.handle('douyin-live:update-reminder', (_, { tenantId = 'default', id, fields = {} } = {}) => {
    const current = storage.query(`SELECT * FROM douyin_live_reminders WHERE tenant_id = ? AND id = ? LIMIT 1`, tenantId, id)[0]
    if (!current) return { ok: false, error: '提醒不存在' }
    storage.run(
      `UPDATE douyin_live_reminders
       SET reminder = ?, done = ?, updated_at = strftime('%s','now')
       WHERE tenant_id = ? AND id = ?`,
      fields.reminder !== undefined ? String(fields.reminder).trim() : current.reminder,
      fields.done !== undefined ? (fields.done ? 1 : 0) : current.done,
      tenantId,
      id
    )
    return { ok: true }
  })

  ipc.handle('douyin-live:get-stats', (_, { tenantId = 'default', sessionId = null } = {}) => {
    const sessionCount = storage.query(`SELECT COUNT(*) AS n FROM douyin_live_sessions WHERE tenant_id = ?`, tenantId)[0]?.n || 0
    const questionBaseSql = sessionId
      ? `SELECT COUNT(*) AS n FROM douyin_live_questions WHERE tenant_id = ? AND session_id = ?`
      : `SELECT COUNT(*) AS n FROM douyin_live_questions WHERE tenant_id = ?`
    const questionArgs = sessionId ? [tenantId, sessionId] : [tenantId]
    const questionCount = storage.query(questionBaseSql, ...questionArgs)[0]?.n || 0
    const answeredSql = sessionId
      ? `SELECT COUNT(*) AS n FROM douyin_live_questions WHERE tenant_id = ? AND session_id = ? AND answer_hint != ''`
      : `SELECT COUNT(*) AS n FROM douyin_live_questions WHERE tenant_id = ? AND answer_hint != ''`
    const answeredCount = storage.query(answeredSql, ...questionArgs)[0]?.n || 0
    const scriptBaseSql = sessionId
      ? `SELECT COUNT(*) AS n FROM douyin_live_scripts WHERE tenant_id = ? AND session_id = ?`
      : `SELECT COUNT(*) AS n FROM douyin_live_scripts WHERE tenant_id = ?`
    const scriptCount = storage.query(scriptBaseSql, ...questionArgs)[0]?.n || 0
    const reminderBaseSql = sessionId
      ? `SELECT COUNT(*) AS n FROM douyin_live_reminders WHERE tenant_id = ? AND session_id = ?`
      : `SELECT COUNT(*) AS n FROM douyin_live_reminders WHERE tenant_id = ?`
    const reminderCount = storage.query(reminderBaseSql, ...questionArgs)[0]?.n || 0
    return { ok: true, stats: { sessionCount, questionCount, answeredCount, scriptCount, reminderCount } }
  })

  ipc.handle('douyin-live:seed-sample', (_, { tenantId = 'default' } = {}) => {
    const sessionInfo = storage.run(
      `INSERT INTO douyin_live_sessions (tenant_id, title, store_name, live_type, topic, current_offer, status, updated_at)
       VALUES (?, ?, ?, 'local-life', ?, ?, 'ready', strftime('%s','now'))`,
      tenantId,
      '周五晚场团购直播',
      '山城小酒馆',
      '夜生活团购专场',
      '双人微醺套餐'
    )
    const sessionId = sessionInfo.lastInsertRowid

    const sampleQuestions = [
      ['这个套餐周末能不能用？', 'high'],
      ['店在哪里，好不好停车？', 'normal'],
      ['需要提前预约吗？', 'normal']
    ]
    sampleQuestions.forEach(([question, priority]) => {
      storage.run(
        `INSERT INTO douyin_live_questions (tenant_id, session_id, question, priority, status, source, updated_at)
         VALUES (?, ?, ?, ?, 'pending', 'sample', strftime('%s','now'))`,
        tenantId,
        sessionId,
        question,
        priority
      )
    })

    storage.run(
      `INSERT INTO douyin_live_scripts (tenant_id, session_id, scene, content, updated_at)
       VALUES (?, ?, 'opening', ?, strftime('%s','now'))`,
      tenantId,
      sessionId,
      '家人们晚上好，今天给大家带来适合约会和朋友聚会的双人微醺套餐，想知道位置、停车和使用规则，评论区直接问我。'
    )

    const sampleReminders = [
      ['warmup', '提前把团购链接、门店地址、停车说明放到手边。'],
      ['pre-open', '开播前 10 分钟提醒主播先说清今天主推套餐和适合什么人来。'],
      ['promo', '每讲 3 分钟就提醒一次套餐包含内容和周末是否可用。'],
      ['closing', '最后一轮催单时提醒限时福利和到店使用规则。']
    ]
    sampleReminders.forEach(([stage, reminder], index) => {
      storage.run(
        `INSERT INTO douyin_live_reminders (tenant_id, session_id, stage, reminder, done, sort_order, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, strftime('%s','now'))`,
        tenantId,
        sessionId,
        stage,
        reminder,
        index
      )
    })

    return { ok: true, sessionId, seeded: 8 }
  })

  logger.info('[douyin-local-live-control] 积木注册完成')
}

module.exports = { manifest, register }
