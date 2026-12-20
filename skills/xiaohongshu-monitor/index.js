'use strict'

const manifest = require('./manifest.json')
const { getScheduler } = require('../scheduler')

function register(ctx) {
  const { storage, ipc, logger, ai } = ctx

  storage.run(`
    CREATE TABLE IF NOT EXISTS xhs_monitor_keywords (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id   TEXT NOT NULL DEFAULT 'default',
      keyword     TEXT NOT NULL,
      category    TEXT DEFAULT '',
      note        TEXT DEFAULT '',
      enabled     INTEGER NOT NULL DEFAULT 1,
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  storage.run(`
    CREATE TABLE IF NOT EXISTS xhs_monitor_notes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id   TEXT NOT NULL DEFAULT 'default',
      keyword     TEXT DEFAULT '',
      source      TEXT DEFAULT 'manual',
      title       TEXT NOT NULL,
      author      TEXT DEFAULT '',
      content     TEXT NOT NULL,
      url         TEXT DEFAULT '',
      tags        TEXT DEFAULT '[]',
      metrics     TEXT DEFAULT '{}',
      ai_summary  TEXT DEFAULT '',
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  function listKeywords(tenantId = 'default') {
    return storage.query(
      `SELECT * FROM xhs_monitor_keywords WHERE tenant_id = ? ORDER BY created_at DESC, id DESC`,
      tenantId
    )
  }

  function listNotes({ tenantId = 'default', keyword = '', search = '', limit = 50 } = {}) {
    let sql = `SELECT * FROM xhs_monitor_notes WHERE tenant_id = ?`
    const params = [tenantId]
    if (keyword) {
      sql += ` AND keyword = ?`
      params.push(keyword)
    }
    if (search) {
      sql += ` AND (title LIKE ? OR author LIKE ? OR content LIKE ?)`
      const q = `%${search}%`
      params.push(q, q, q)
    }
    sql += ` ORDER BY created_at DESC, id DESC LIMIT ?`
    params.push(limit)
    return storage.query(sql, ...params).map(row => ({
      ...row,
      tags: safeParse(row.tags, []),
      metrics: safeParse(row.metrics, {})
    }))
  }

  function buildNotePrompt(note) {
    const metrics = note.metrics && Object.keys(note.metrics).length
      ? `互动数据：${JSON.stringify(note.metrics, null, 2)}\n`
      : ''
    const tags = Array.isArray(note.tags) && note.tags.length ? `标签：${note.tags.join('、')}\n` : ''
    return [
      '你是内容运营分析助手，请阅读下面的小红书笔记信息，输出简洁中文摘要。',
      '',
      '输出要求：',
      '1. 用 3 段短句总结：核心主题、亮点卖点、可复用启发。',
      '2. 总字数控制在120字以内。',
      '3. 不要加编号，不要输出额外解释。',
      '',
      `标题：${note.title}`,
      note.author ? `作者：${note.author}` : '',
      note.keyword ? `监控关键词：${note.keyword}` : '',
      tags,
      metrics,
      '正文：',
      note.content
    ].filter(Boolean).join('\n')
  }

  function buildBriefPrompt(notes, keyword) {
    const blocks = notes.map((note, idx) => [
      `笔记${idx + 1}`,
      `标题：${note.title}`,
      note.author ? `作者：${note.author}` : '',
      note.keyword ? `关键词：${note.keyword}` : '',
      `内容：${truncate(note.content, 220)}`
    ].filter(Boolean).join('\n')).join('\n\n')

    return [
      '你是小红书内容监控运营助手，请基于以下笔记样本生成监控简报。',
      '输出格式：',
      '1. 热门主题',
      '2. 常见表达/卖点',
      '3. 可执行选题建议',
      '4. 适合沉淀进知识库的信息',
      '每部分 2-3 条，使用简洁中文短句。',
      keyword ? `监控关键词：${keyword}` : '',
      '',
      blocks
    ].filter(Boolean).join('\n')
  }

  async function buildBrief({ tenantId = 'default', keyword = '', limit = 8 } = {}) {
    const notes = listNotes({ tenantId, keyword, limit: Math.max(1, Math.min(limit, 20)) })
    if (!notes.length) return { ok: false, error: '暂无可用于简报的笔记内容' }

    const result = await ai.chat({
      messages: [{ role: 'user', content: buildBriefPrompt(notes, keyword) }],
      maxTokens: 500,
      temperature: 0.7
    })
    const brief = String(result?.content || '').trim()
    if (!brief) return { ok: false, error: '底盘 AI 未返回简报' }
    return { ok: true, brief }
  }

  function saveBriefToKnowledgeBase({ tenantId = 'default', keyword = '', brief, category = '小红书内容监控简报' } = {}) {
    if (!brief) return { ok: false, error: 'brief 不能为空' }
    const title = keyword ? `小红书监控简报 - ${keyword}` : `小红书监控简报 - ${new Date().toLocaleDateString('zh-CN')}`
    try {
      storage.run(
        `INSERT INTO knowledge_base (tenant_id, category, title, content, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
        tenantId,
        category,
        title,
        brief,
        0
      )
      return { ok: true, title }
    } catch (err) {
      return { ok: false, error: '知识库未就绪，请先启用知识库积木' }
    }
  }

  ipc.handle('xhs-monitor:list-keywords', (_, { tenantId = 'default' } = {}) => {
    return { ok: true, keywords: listKeywords(tenantId) }
  })

  ipc.handle('xhs-monitor:add-keyword', (_, { tenantId = 'default', item = {} } = {}) => {
    const keyword = String(item.keyword || '').trim()
    if (!keyword) return { ok: false, error: 'keyword 不能为空' }
    storage.run(
      `INSERT INTO xhs_monitor_keywords (tenant_id, keyword, category, note, enabled) VALUES (?, ?, ?, ?, ?)`,
      tenantId,
      keyword,
      String(item.category || '').trim(),
      String(item.note || '').trim(),
      item.enabled === false ? 0 : 1
    )
    return { ok: true }
  })

  ipc.handle('xhs-monitor:delete-keyword', (_, { tenantId = 'default', id } = {}) => {
    const info = storage.run(`DELETE FROM xhs_monitor_keywords WHERE tenant_id = ? AND id = ?`, tenantId, id)
    return { ok: info.changes > 0 }
  })

  ipc.handle('xhs-monitor:list-notes', (_, opts = {}) => {
    return { ok: true, notes: listNotes(opts) }
  })

  ipc.handle('xhs-monitor:add-note', (_, { tenantId = 'default', note = {} } = {}) => {
    const title = String(note.title || '').trim()
    const content = String(note.content || '').trim()
    if (!title || !content) return { ok: false, error: 'title/content 不能为空' }
    storage.run(
      `INSERT INTO xhs_monitor_notes (tenant_id, keyword, source, title, author, content, url, tags, metrics, ai_summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tenantId,
      String(note.keyword || '').trim(),
      String(note.source || 'manual').trim(),
      title,
      String(note.author || '').trim(),
      content,
      String(note.url || '').trim(),
      JSON.stringify(Array.isArray(note.tags) ? note.tags : splitTags(note.tags)),
      JSON.stringify(note.metrics && typeof note.metrics === 'object' ? note.metrics : {}),
      String(note.ai_summary || '').trim()
    )
    return { ok: true }
  })

  ipc.handle('xhs-monitor:bulk-import', (_, { tenantId = 'default', keyword = '', rawText = '' } = {}) => {
    const items = parseBulkNotes(rawText, keyword)
    if (!items.length) return { ok: false, error: '没有解析出可导入的内容，请按“一条笔记一段”的方式粘贴' }
    items.forEach(note => {
      storage.run(
        `INSERT INTO xhs_monitor_notes (tenant_id, keyword, source, title, author, content, url, tags, metrics, ai_summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '')`,
        tenantId,
        note.keyword,
        'bulk-import',
        note.title,
        note.author,
        note.content,
        note.url,
        JSON.stringify(note.tags),
        JSON.stringify(note.metrics)
      )
    })
    return { ok: true, imported: items.length }
  })

  ipc.handle('xhs-monitor:delete-note', (_, { tenantId = 'default', id } = {}) => {
    const info = storage.run(`DELETE FROM xhs_monitor_notes WHERE tenant_id = ? AND id = ?`, tenantId, id)
    return { ok: info.changes > 0 }
  })

  ipc.handle('xhs-monitor:summarize-note', async (_, { tenantId = 'default', id } = {}) => {
    const note = storage.query(
      `SELECT * FROM xhs_monitor_notes WHERE tenant_id = ? AND id = ? LIMIT 1`,
      tenantId,
      id
    )[0]
    if (!note) return { ok: false, error: '笔记不存在' }

    const fullNote = {
      ...note,
      tags: safeParse(note.tags, []),
      metrics: safeParse(note.metrics, {})
    }

    const result = await ai.chat({
      messages: [{ role: 'user', content: buildNotePrompt(fullNote) }],
      maxTokens: 220,
      temperature: 0.6
    })
    const summary = String(result?.content || '').trim()
    if (!summary) return { ok: false, error: '底盘 AI 未返回摘要' }

    storage.run(
      `UPDATE xhs_monitor_notes SET ai_summary = ? WHERE tenant_id = ? AND id = ?`,
      summary,
      tenantId,
      id
    )
    logger.info(`[xhs-monitor] 已生成笔记摘要: ${id}`)
    return { ok: true, summary }
  })

  ipc.handle('xhs-monitor:build-brief', async (_, opts = {}) => buildBrief(opts))

  ipc.handle('xhs-monitor:save-brief-to-kb', (_, opts = {}) => {
    return saveBriefToKnowledgeBase(opts)
  })

  ipc.handle('xhs-monitor:create-brief-task', (_, { tenantId = 'default', keyword = '', interval = '1d' } = {}) => {
    const scheduler = getScheduler()
    if (!scheduler) return { ok: false, error: '定时任务积木未启用' }
    const safeKeyword = keyword ? keyword.replace(/[^\w\u4e00-\u9fa5-]+/g, '-').slice(0, 24) : 'all'
    const id = `xhs-brief-${safeKeyword}`
    scheduler.addTask({
      id,
      name: keyword ? `小红书监控简报 - ${keyword}` : '小红书监控简报',
      taskType: 'xhs-monitor:build-brief',
      interval,
      payload: { tenantId, keyword, saveToKb: true }
    })
    return { ok: true, id }
  })

  ipc.handle('xhs-monitor:get-stats', (_, { tenantId = 'default' } = {}) => {
    const keywordCount = storage.query(`SELECT COUNT(*) AS n FROM xhs_monitor_keywords WHERE tenant_id = ?`, tenantId)[0]?.n || 0
    const noteCount = storage.query(`SELECT COUNT(*) AS n FROM xhs_monitor_notes WHERE tenant_id = ?`, tenantId)[0]?.n || 0
    const summarizedCount = storage.query(
      `SELECT COUNT(*) AS n FROM xhs_monitor_notes WHERE tenant_id = ? AND ai_summary != ''`,
      tenantId
    )[0]?.n || 0
    return { ok: true, stats: { keywordCount, noteCount, summarizedCount } }
  })

  ipc.handle('xhs-monitor:seed-sample', (_, { tenantId = 'default' } = {}) => {
    const existing = storage.query(`SELECT COUNT(*) AS n FROM xhs_monitor_notes WHERE tenant_id = ?`, tenantId)[0]?.n || 0
    if (existing > 0) return { ok: true, seeded: 0 }

    const seedKeywords = [
      ['重庆探店', '探店选题', '关注夜生活、本地酒吧和情绪价值内容'],
      ['livehouse酒吧', '门店经营', '关注夜场场景、氛围表达、套餐包装']
    ]
    seedKeywords.forEach(([keyword, category, note]) => {
      storage.run(
        `INSERT INTO xhs_monitor_keywords (tenant_id, keyword, category, note, enabled) VALUES (?, ?, ?, ?, 1)`,
        tenantId, keyword, category, note
      )
    })

    const samples = [
      {
        keyword: '重庆探店',
        title: '重庆微醺夜晚好去处，livehouse氛围直接拉满',
        author: '山城玩咖',
        content: '这家店真的很适合朋友聚会，灯光和驻唱氛围很好，卡座适合拍照，套餐搭配也比较适合第一次来的人。',
        tags: ['重庆探店', '酒吧', 'livehouse'],
        metrics: { likes: 1280, saves: 640, comments: 98 },
        source: 'sample'
      },
      {
        keyword: 'livehouse酒吧',
        title: '夜场约会不知道去哪？这家 livehouse 很会拿捏氛围感',
        author: '微醺指南',
        content: '适合情侣约会，也适合闺蜜聚会。酒水套餐名字包装得比较有记忆点，进店动线顺，拍照点位明确。',
        tags: ['夜生活', '约会', '氛围感'],
        metrics: { likes: 920, saves: 410, comments: 66 },
        source: 'sample'
      }
    ]
    samples.forEach(note => {
      storage.run(
        `INSERT INTO xhs_monitor_notes (tenant_id, keyword, source, title, author, content, url, tags, metrics, ai_summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '')`,
        tenantId,
        note.keyword,
        note.source,
        note.title,
        note.author,
        note.content,
        '',
        JSON.stringify(note.tags),
        JSON.stringify(note.metrics)
      )
    })
    return { ok: true, seeded: samples.length }
  })

  const scheduler = getScheduler()
  if (scheduler) {
    scheduler.registerHandler('xhs-monitor:build-brief', async (payload = {}) => {
      const result = await buildBrief(payload)
      if (!result.ok) throw new Error(result.error || '生成监控简报失败')
      if (payload.saveToKb) {
        const saveResult = saveBriefToKnowledgeBase({
          tenantId: payload.tenantId || 'default',
          keyword: payload.keyword || '',
          brief: result.brief
        })
        if (!saveResult.ok) throw new Error(saveResult.error || '写入知识库失败')
      }
    })
  }

  logger.info('[xhs-monitor] 积木注册完成')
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

function truncate(text, maxLength) {
  const value = String(text || '')
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value
}

function parseBulkNotes(rawText, keyword) {
  const blocks = String(rawText || '')
    .split(/\n{2,}/)
    .map(block => block.trim())
    .filter(Boolean)

  return blocks.map(block => {
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean)
    const title = lines[0] || '未命名笔记'
    let author = ''
    let url = ''
    let tags = []
    const contentLines = []

    lines.slice(1).forEach(line => {
      if (!author && /^作者[:：]/.test(line)) {
        author = line.replace(/^作者[:：]\s*/, '')
      } else if (!url && /^链接[:：]/.test(line)) {
        url = line.replace(/^链接[:：]\s*/, '')
      } else if (!tags.length && /^标签[:：]/.test(line)) {
        tags = splitTags(line.replace(/^标签[:：]\s*/, ''))
      } else {
        contentLines.push(line)
      }
    })

    return {
      keyword: keyword || '',
      title,
      author,
      url,
      tags,
      metrics: {},
      content: contentLines.join('\n') || block
    }
  }).filter(item => item.title && item.content)
}

module.exports = { manifest, register }
