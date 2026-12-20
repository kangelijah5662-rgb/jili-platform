'use strict'
/**
 * 评价管理积木测试
 * 用法: npx electron test-review-manager.js
 */
const Database = require('better-sqlite3')
const { initSchema, upsertReview, upsertReviews, listReviews, markReplied, deleteReview, getStats, fetchReviewsMock } = require('./skills/review-manager/lib/review')

const db = new Database(':memory:')
const s = {
  run: (sql, ...p) => db.prepare(sql).run(...p),
  query: (sql, ...p) => db.prepare(sql).all(...p),
}
initSchema(s)

let passed = 0, failed = 0
function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}
function assertThrows(label, fn) {
  try { fn(); console.log(`  ❌ ${label}（应抛出异常但没有）`); failed++ }
  catch(e) { console.log(`  ✅ ${label}（${e.message}）`); passed++ }
}

async function main() {
  console.log('\n=== 评价管理积木测试 ===')

  console.log('\n1. 基础CRUD')
  const now = Math.floor(Date.now() / 1000)
  upsertReview(s, { id: 'r1', tenantId: 'T1', platform: 'douyin', reviewer: '用户A', rating: 5, content: '非常好吃！', reviewTime: now - 100 })
  upsertReview(s, { id: 'r2', tenantId: 'T1', platform: 'douyin', reviewer: '用户B', rating: 3, content: '一般般', reviewTime: now - 200 })
  upsertReview(s, { id: 'r3', tenantId: 'T1', platform: 'meituan', reviewer: '用户C', rating: 1, content: '太难吃了', reviewTime: now - 300 })
  assert('插入3条', listReviews(s, { tenantId: 'T1' }).length === 3)

  // upsert更新
  upsertReview(s, { id: 'r1', tenantId: 'T1', platform: 'douyin', content: '非常好吃！（已更新）', reviewTime: now })
  assert('upsert更新内容', listReviews(s, { tenantId: 'T1' }).find(r => r.id === 'r1').content === '非常好吃！（已更新）')

  console.log('\n2. 筛选查询')
  assert('按平台筛选douyin=2', listReviews(s, { tenantId: 'T1', platform: 'douyin' }).length === 2)
  assert('按平台筛选meituan=1', listReviews(s, { tenantId: 'T1', platform: 'meituan' }).length === 1)
  assert('未回复=3', listReviews(s, { tenantId: 'T1', replied: false }).length === 3)
  assert('已回复=0', listReviews(s, { tenantId: 'T1', replied: true }).length === 0)

  console.log('\n3. 标记回复')
  assert('标记r1已回复', markReplied(s, { id: 'r1', tenantId: 'T1', replyText: '感谢您的好评！' }) === true)
  assert('回复后replied=1', listReviews(s, { tenantId: 'T1', replied: true }).length === 1)
  assert('回复文本保存正确', listReviews(s, { tenantId: 'T1', replied: true })[0].reply_text === '感谢您的好评！')
  assert('未回复剩2条', listReviews(s, { tenantId: 'T1', replied: false }).length === 2)
  assert('标记不存在ID返回false', markReplied(s, { id: 'r999', tenantId: 'T1', replyText: 'x' }) === false)
  assert('跨tenant标记无效', markReplied(s, { id: 'r2', tenantId: 'T2', replyText: 'x' }) === false)

  console.log('\n4. 删除')
  assert('删除r3成功', deleteReview(s, { id: 'r3', tenantId: 'T1' }) === true)
  assert('删除后剩2条', listReviews(s, { tenantId: 'T1' }).length === 2)
  assert('删除不存在返回false', deleteReview(s, { id: 'r999', tenantId: 'T1' }) === false)
  assert('跨tenant删除无效', deleteReview(s, { id: 'r2', tenantId: 'T2' }) === false)

  console.log('\n5. Tenant隔离')
  upsertReview(s, { id: 'r_b1', tenantId: 'T2', platform: 'meituan', content: 'T2的评价', reviewTime: now })
  assert('T1看不到T2数据', !listReviews(s, { tenantId: 'T1' }).find(r => r.id === 'r_b1'))
  assert('T2只有1条', listReviews(s, { tenantId: 'T2' }).length === 1)

  console.log('\n6. 统计')
  // T1: douyin(r1已回复,r2未回复), T2: meituan(r_b1未回复)
  const stats = getStats(s, { tenantId: 'T1' })
  assert('douyin total=2', stats.douyin?.total === 2)
  assert('douyin replied=1', stats.douyin?.replied === 1)
  assert('douyin pending=1', stats.douyin?.pending === 1)

  console.log('\n7. 批量upsert')
  const batch = [
    { id: 'b1', tenantId: 'T3', platform: 'douyin', content: '批量1', reviewTime: now },
    { id: 'b2', tenantId: 'T3', platform: 'douyin', content: '批量2', reviewTime: now },
    { id: '', tenantId: 'T3', platform: 'douyin', content: '无ID', reviewTime: now }, // 应跳过
  ]
  const count = upsertReviews(s, batch)
  assert('批量插入2条（跳过无效）', count === 2)
  assert('T3有2条', listReviews(s, { tenantId: 'T3' }).length === 2)

  console.log('\n8. 边界情况')
  assertThrows('缺少id报错', () => upsertReview(s, { tenantId: 'T1', platform: 'douyin', content: 'x' }))
  assertThrows('缺少content报错', () => upsertReview(s, { id: 'x', tenantId: 'T1', platform: 'douyin', content: '' }))

  console.log('\n9. Mock采集')
  const mockData = await fetchReviewsMock('douyin')
  assert('mock返回3条', mockData.length === 3)
  assert('mock有content', mockData.every(r => r.content && r.content.length > 0))
  assert('mock有rating', mockData.every(r => typeof r.rating === 'number'))

  console.log('\n10. 分页')
  for (let i = 0; i < 10; i++) {
    upsertReview(s, { id: `page_${i}`, tenantId: 'T4', platform: 'douyin', content: `评价${i}`, reviewTime: now - i })
  }
  assert('limit=5只返回5条', listReviews(s, { tenantId: 'T4', limit: 5 }).length === 5)
  assert('offset=5返回剩余5条', listReviews(s, { tenantId: 'T4', limit: 10, offset: 5 }).length === 5)

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => { console.error(e); process.exit(1) })
