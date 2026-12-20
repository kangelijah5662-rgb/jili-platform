'use strict'
/**
 * 抖音数据复盘积木测试
 * 用法: npx electron test-report-douyin.js
 */
const Database = require('better-sqlite3')
const { buildReport } = require('./skills/report-douyin/lib/reportBuilder')
const fs = require('fs')
const path = require('path')

const db = new Database(':memory:')
const storage = {
  run: (sql, ...p) => db.prepare(sql).run(...p),
  query: (sql, ...p) => db.prepare(sql).all(...p),
}

let passed = 0, failed = 0
function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}

async function main() {
  console.log('\n=== 抖音数据复盘积木测试 ===')

  console.log('\n1. reportBuilder 基础功能')
  const trade = {
    dateRange: { start: '2026-03-21', end: '2026-03-27' },
    deal: { amount: 12580.5, delta: 8.3, cert: 126, certDelta: 5.1, people: 98, peopleDelta: 3.2 },
    verify: { amount: 9800, delta: 2.1 },
    refund: { amount: 1200, delta: -3.5 }
  }
  const flow = {
    dateRange: { start: '2026-03-21', end: '2026-03-27' },
    expose: { count: 45000, delta: 12.5 },
    visit: { count: 3200, delta: 8.1 },
    sources: []
  }
  const products = [
    { name: '招牌烤鸭套餐', pay: 5800, refund: 200 },
    { name: '双人套餐', pay: 3200, refund: 800 },
    { name: '单人午餐', pay: 1800, refund: 50 },
  ]
  const coverage = { trade: true, flow: true, tables: true }

  const { report_md, report_json } = buildReport(trade, flow, products, coverage)
  assert('报告生成非空', report_md && report_md.length > 100)
  assert('包含交易数据', report_md.includes('12,580') || report_md.includes('12580'))
  assert('包含流量数据', report_md.includes('45000') || report_md.includes('45,000'))
  assert('包含商品TOP5', report_md.includes('招牌烤鸭'))
  assert('包含快速诊断', report_md.includes('诊断') || report_md.includes('趋势'))
  assert('包含行动清单', report_md.includes('P0'))
  assert('report_json有dateRange', !!report_json.dateRange)
  assert('report_json有trade', !!report_json.trade)
  assert('report_json有topProducts', Array.isArray(report_json.topProducts))

  console.log('\n2. 缺失数据处理')
  const { report_md: md2 } = buildReport(null, flow, [], { trade: false, flow: true, tables: false })
  assert('无交易数据报告仍生成', md2 && md2.length > 50)
  assert('缺失数据显示缺失', md2.includes('缺失'))

  const { report_md: md3 } = buildReport(trade, null, products, { trade: true, flow: false, tables: true })
  assert('无流量数据报告仍生成', md3 && md3.length > 50)

  console.log('\n3. 注入脚本文件存在')
  const injectFile = path.join(__dirname, 'skills/report-douyin/inject-scrape.js')
  assert('inject-scrape.js存在', fs.existsSync(injectFile))
  const injectContent = fs.readFileSync(injectFile, 'utf8')
  assert('注入脚本无lobsterbot', !injectContent.includes('lobsterbot'))
  assert('注入脚本无getToken', !injectContent.includes('getToken'))
  assert('包含jili_report_data', injectContent.includes('__jili_report_data'))
  assert('包含jili_generate_report', injectContent.includes('__jili_generate_report'))
  assert('包含巡航采集按钮', injectContent.includes('cruiseBtn') || injectContent.includes('\u5de1\u822a'))

  console.log('\n4. 数据库表结构')
  storage.run(`CREATE TABLE IF NOT EXISTS douyin_report_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL DEFAULT 'default',
    session_id TEXT NOT NULL, section TEXT NOT NULL, data TEXT NOT NULL,
    captured_at TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  )`)
  storage.run(`CREATE TABLE IF NOT EXISTS douyin_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL DEFAULT 'default',
    session_id TEXT NOT NULL, report_md TEXT NOT NULL, report_json TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  )`)

  const now = new Date().toISOString()
  storage.run('INSERT INTO douyin_report_sections (tenant_id, session_id, section, data, captured_at) VALUES (?,?,?,?,?)',
    'T1', 'sess001', 'trade', JSON.stringify({ text: '成交金额 12580.5 核销金额 9800 退款金额 1200', tables: [] }), now)
  storage.run('INSERT INTO douyin_report_sections (tenant_id, session_id, section, data, captured_at) VALUES (?,?,?,?,?)',
    'T1', 'sess001', 'flow', JSON.stringify({ text: '曝光次数 45000 访问次数 3200', tables: [] }), now)

  const sections = storage.query('SELECT * FROM douyin_report_sections WHERE tenant_id = ?', 'T1')
  assert('保存2个section', sections.length === 2)
  assert('section数据可反序列化', !!JSON.parse(sections[0].data).text)

  storage.run('INSERT INTO douyin_reports (tenant_id, session_id, report_md, report_json) VALUES (?,?,?,?)',
    'T1', 'sess001', report_md, JSON.stringify(report_json))
  const reports = storage.query('SELECT * FROM douyin_reports WHERE tenant_id = ?', 'T1')
  assert('报告已存储', reports.length === 1)
  assert('报告json可反序列化', !!JSON.parse(reports[0].report_json).dateRange)

  console.log('\n5. Tenant隔离')
  storage.run('INSERT INTO douyin_report_sections (tenant_id, session_id, section, data, captured_at) VALUES (?,?,?,?,?)',
    'T2', 'sess002', 'trade', JSON.stringify({ text: 'T2数据' }), now)
  assert('T1看不到T2数据', storage.query('SELECT * FROM douyin_report_sections WHERE tenant_id = ?', 'T1').length === 2)
  assert('T2只有1条', storage.query('SELECT * FROM douyin_report_sections WHERE tenant_id = ?', 'T2').length === 1)

  console.log('\n6. 退款率/核销率计算')
  assert('核销率计算正确', Math.abs(report_json.trade.verifyRate - 9800/12580.5) < 0.001)
  assert('退款率计算正确', Math.abs(report_json.trade.refundRate - 1200/12580.5) < 0.001)
  assert('访问/曝光转化率', Math.abs(report_json.flow.visitRate - 3200/45000) < 0.001)

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => { console.error(e); process.exit(1) })
