'use strict'
/**
 * 美团复盘积木插件级测试
 * 用法: npx electron test-meituan-report-plugin.js
 */
const Database = require('better-sqlite3')
const plugin = require('./skills/meituan-report')

const db = new Database(':memory:')
const storage = {
  run: (sql, ...params) => db.prepare(sql).run(...params),
  query: (sql, ...params) => db.prepare(sql).all(...params),
}

const handlers = new Map()
const events = []
const ipc = {
  handle: (channel, handler) => handlers.set(channel, handler),
  invoke: async (channel, payload = {}) => {
    const handler = handlers.get(channel)
    if (!handler) throw new Error('missing ipc handler: ' + channel)
    return handler({}, payload)
  }
}
const bus = {
  publish: (name, payload) => events.push({ name, payload }),
  on: () => {}
}
const logger = { info: () => {}, warn: () => {}, error: () => {} }

let passed = 0
let failed = 0

function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}

async function main() {
  plugin.register({ storage, ipc, bus, logger })

  console.log('\n=== 美团复盘积木插件测试 ===')

  console.log('\n1. 注入脚本')
  const inject = await ipc.invoke('meituan-report:inject-script')
  assert('注入脚本成功', inject.ok === true)
  assert('注入脚本包含上报桥接', inject.script.includes('__jili_mt_report_data'))
  assert('注入脚本包含生成桥接', inject.script.includes('__jili_mt_generate'))

  console.log('\n2. 保存采集 section')
  const capturedAt = '2026-04-02T09:00:00.000Z'
  const trade = await ipc.invoke('meituan-report:save-section', {
    tenantId: 'T1',
    section: 'trade',
    data: { capturedAt, dateRange: { start: '2026-03-26', end: '2026-04-01' }, text: '成交金额 12580 较前7日 +8.3% 成交单数 126 成交人数 98 退款金额 1200' }
  })
  const flow = await ipc.invoke('meituan-report:save-section', {
    tenantId: 'T1',
    section: 'flow',
    data: { capturedAt, dateRange: { start: '2026-03-26', end: '2026-04-01' }, text: '曝光 45000 点击 3200 进店人数 2100 点击 +5.5% 曝光 +10.0%' }
  })
  const review = await ipc.invoke('meituan-report:save-section', {
    tenantId: 'T1',
    section: 'review',
    data: { capturedAt, dateRange: { start: '2026-03-26', end: '2026-04-01' }, text: '综合评分 4.6 新增评价 82 好评 76 差评 3' }
  })
  assert('3个section都保存成功', trade.ok && flow.ok && review.ok)
  assert('sessionId保持一致', trade.sessionId === flow.sessionId && flow.sessionId === review.sessionId)

  console.log('\n3. 生成与读取报告')
  const generated = await ipc.invoke('meituan-report:generate', { tenantId: 'T1', sessionId: trade.sessionId })
  assert('报告生成成功', generated.ok === true, JSON.stringify(generated))
  assert('报告包含交易模块', generated.report_md.includes('交易结果'))
  assert('报告json包含coverage', generated.report_json && generated.report_json.coverage)
  assert('生成后发布事件', events.some(e => e.name === 'meituan-report:generated'))

  const latest = await ipc.invoke('meituan-report:get', { tenantId: 'T1' })
  assert('读取最新报告成功', latest.ok === true)
  assert('读取到同一session', latest.sessionId === trade.sessionId)

  const list = await ipc.invoke('meituan-report:list', { tenantId: 'T1', limit: 5 })
  assert('报告列表成功', list.ok === true)
  assert('报告列表至少1条', list.reports.length >= 1)

  console.log('\n4. 租户隔离')
  const missing = await ipc.invoke('meituan-report:get', { tenantId: 'T2' })
  assert('其他租户读不到报告', missing.ok === false)

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
