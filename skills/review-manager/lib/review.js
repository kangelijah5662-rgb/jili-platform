'use strict'

/**
 * 评价管理核心逻辑（纯函数，通过 storage 依赖注入）
 */

function initSchema(storage) {
  storage.run(`
    CREATE TABLE IF NOT EXISTS reviews (
      id           TEXT PRIMARY KEY,
      tenant_id    TEXT NOT NULL,
      platform     TEXT NOT NULL,
      reviewer     TEXT,
      rating       INTEGER,
      content      TEXT NOT NULL,
      replied      INTEGER NOT NULL DEFAULT 0,
      reply_text   TEXT,
      replied_at   INTEGER,
      review_time  INTEGER,
      raw          TEXT,
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  storage.run(`
    CREATE INDEX IF NOT EXISTS idx_reviews_tenant
    ON reviews (tenant_id, platform, replied, review_time)
  `)
}

/** 保存/更新评价（upsert） */
function upsertReview(storage, { id, tenantId, platform, reviewer, rating, content, reviewTime, raw }) {
  if (!id || !tenantId || !platform || !content) throw new Error('id/tenantId/platform/content 不能为空')
  storage.run(`
    INSERT INTO reviews (id, tenant_id, platform, reviewer, rating, content, review_time, raw)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      content = excluded.content,
      reviewer = excluded.reviewer,
      rating = excluded.rating,
      review_time = excluded.review_time,
      raw = excluded.raw
  `, id, tenantId, platform, reviewer || '', rating || 0, content, reviewTime || 0, raw ? JSON.stringify(raw) : null)
  return id
}

/** 批量upsert */
function upsertReviews(storage, reviews) {
  let count = 0
  for (const r of reviews) {
    try { upsertReview(storage, r); count++ }
    catch (e) { /* 跳过单条错误 */ }
  }
  return count
}

/** 查询评价列表 */
function listReviews(storage, { tenantId, platform, replied, limit = 50, offset = 0 }) {
  let sql = 'SELECT * FROM reviews WHERE tenant_id = ?'
  const params = [tenantId]
  if (platform) { sql += ' AND platform = ?'; params.push(platform) }
  if (replied !== undefined) { sql += ' AND replied = ?'; params.push(replied ? 1 : 0) }
  sql += ' ORDER BY review_time DESC, created_at DESC LIMIT ? OFFSET ?'
  params.push(limit, offset)
  return storage.query(sql, ...params).map(r => ({
    ...r,
    raw: r.raw ? JSON.parse(r.raw) : null
  }))
}

/** 标记已回复 */
function markReplied(storage, { id, tenantId, replyText }) {
  const info = storage.run(
    `UPDATE reviews SET replied = 1, reply_text = ?, replied_at = strftime('%s','now') WHERE id = ? AND tenant_id = ?`,
    replyText || '', id, tenantId
  )
  return info.changes > 0
}

/** 删除评价 */
function deleteReview(storage, { id, tenantId }) {
  const info = storage.run('DELETE FROM reviews WHERE id = ? AND tenant_id = ?', id, tenantId)
  return info.changes > 0
}

/** 统计 */
function getStats(storage, { tenantId, platform }) {
  let sql = 'SELECT platform, replied, COUNT(*) as count FROM reviews WHERE tenant_id = ?'
  const params = [tenantId]
  if (platform) { sql += ' AND platform = ?'; params.push(platform) }
  sql += ' GROUP BY platform, replied'
  const rows = storage.query(sql, ...params)
  const stats = {}
  for (const row of rows) {
    if (!stats[row.platform]) stats[row.platform] = { total: 0, replied: 0, pending: 0 }
    stats[row.platform].total += row.count
    if (row.replied) stats[row.platform].replied += row.count
    else stats[row.platform].pending += row.count
  }
  return stats
}

/**
 * Mock采集器（实际采集需要平台Cookie，这里返回模拟数据）
 * 真实实现需在各平台connector里做
 */
async function fetchReviewsMock(platform, options = {}) {
  const now = Math.floor(Date.now() / 1000)
  return [
    { id: `${platform}_mock_1`, platform, reviewer: '用户A', rating: 5, content: '菜品非常好，服务也很热情！', reviewTime: now - 3600 },
    { id: `${platform}_mock_2`, platform, reviewer: '用户B', rating: 3, content: '口味一般，上菜有点慢。', reviewTime: now - 7200 },
    { id: `${platform}_mock_3`, platform, reviewer: '用户C', rating: 1, content: '服务态度差，不会再来了。', reviewTime: now - 10800 },
  ]
}

module.exports = { initSchema, upsertReview, upsertReviews, listReviews, markReplied, deleteReview, getStats, fetchReviewsMock }
