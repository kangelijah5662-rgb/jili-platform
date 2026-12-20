'use strict'

/**
 * 知识库核心逻辑（纯函数，通过 storage 依赖注入，方便测试）
 */

function initSchema(storage) {
  storage.run(`
    CREATE TABLE IF NOT EXISTS knowledge_base (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id  TEXT    NOT NULL,
      category   TEXT    NOT NULL DEFAULT '',
      title      TEXT    NOT NULL,
      content    TEXT    NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  storage.run(`
    CREATE INDEX IF NOT EXISTS idx_kb_tenant
    ON knowledge_base (tenant_id, category, sort_order)
  `)
}

function kbList(storage, tenantId) {
  return storage.query(
    'SELECT id, category, title, content, sort_order, created_at, updated_at FROM knowledge_base WHERE tenant_id = ? ORDER BY category, sort_order, id',
    tenantId
  )
}

function kbAdd(storage, tenantId, { category = '', title, content, sort_order = 0 }) {
  if (!title || !content) throw new Error('title 和 content 不能为空')
  const info = storage.run(
    'INSERT INTO knowledge_base (tenant_id, category, title, content, sort_order) VALUES (?, ?, ?, ?, ?)',
    tenantId, category, title, content, sort_order
  )
  return info.lastInsertRowid
}

function kbUpdate(storage, tenantId, id, fields) {
  const allowed = ['category', 'title', 'content', 'sort_order']
  const sets = []
  const vals = []
  for (const key of allowed) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = ?`)
      vals.push(fields[key])
    }
  }
  if (sets.length === 0) return false
  sets.push(`updated_at = strftime('%s','now')`)
  vals.push(id, tenantId)
  const info = storage.run(
    `UPDATE knowledge_base SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`,
    ...vals
  )
  return info.changes > 0
}

function kbDelete(storage, tenantId, id) {
  const info = storage.run(
    'DELETE FROM knowledge_base WHERE id = ? AND tenant_id = ?',
    id, tenantId
  )
  return info.changes > 0
}

function kbText(storage, tenantId) {
  const rows = kbList(storage, tenantId)
  if (rows.length === 0) return '（知识库为空）'
  const groups = {}
  for (const row of rows) {
    const cat = row.category || '通用'
    if (!groups[cat]) groups[cat] = []
    groups[cat].push(`【${row.title}】\n${row.content}`)
  }
  return Object.entries(groups)
    .map(([cat, items]) => `## ${cat}\n${items.join('\n\n')}`)
    .join('\n\n')
}

module.exports = { initSchema, kbList, kbAdd, kbUpdate, kbDelete, kbText }
