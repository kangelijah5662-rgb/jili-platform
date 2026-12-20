'use strict'

/**
 * 抖音数据复盘积木入口
 * 采集抖音来客三个页面（trade/flow/product）数据，AI生成经营复盘报告
 */

const fs = require('fs')
const path = require('path')
const manifest = require('./manifest.json')
const { buildReport } = require('./lib/reportBuilder')

function register(ctx) {
  const { storage, ipc, bus, logger } = ctx

  // 初始化表结构
  storage.run(`
    CREATE TABLE IF NOT EXISTS douyin_report_sections (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id  TEXT NOT NULL DEFAULT 'default',
      session_id TEXT NOT NULL,
      section    TEXT NOT NULL,
      data       TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  storage.run(`
    CREATE TABLE IF NOT EXISTS douyin_reports (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id  TEXT NOT NULL DEFAULT 'default',
      session_id TEXT NOT NULL,
      report_md  TEXT NOT NULL,
      report_json TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  // 获取注入脚本（含桥接函数）
  ipc.handle('report-douyin:inject-script', (_, {}) => {
    try {
      const bridgeScript = `
        window.__jili_report_data = function(payload) {
          return window.jili
            ? Promise.resolve(window.jili.reportDouyin.saveSection(payload))
            : Promise.reject(new Error('积力底盘未就绪'));
        };
        window.__jili_generate_report = function() {
          return window.jili
            ? Promise.resolve(window.jili.reportDouyin.generate({}))
            : Promise.reject(new Error('积力底盘未就绪'));
        };
      `
      const injectFile = path.join(__dirname, 'inject-scrape.js')
      const injectScript = fs.readFileSync(injectFile, 'utf8')
      return { ok: true, script: bridgeScript + '\n' + injectScript }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // Webview 采集到数据后上报
  ipc.handle('report-douyin:save-section', (_, { section, data, tenantId = 'default' }) => {
    try {
      if (!section || !data) return { ok: false, error: 'section/data 不能为空' }
      // 用时间戳作为 session_id（同一次巡航共享）
      const sessionId = data.capturedAt
        ? data.capturedAt.slice(0, 13).replace(/[^0-9]/g, '')
        : String(Math.floor(Date.now() / 3600000))
      storage.run(
        `INSERT OR REPLACE INTO douyin_report_sections (tenant_id, session_id, section, data, captured_at)
         VALUES (?, ?, ?, ?, ?)`,
        tenantId, sessionId, section, JSON.stringify(data), data.capturedAt || new Date().toISOString()
      )
      logger.info(`[report-douyin] 保存 section: ${section} session: ${sessionId}`)
      return { ok: true, sessionId }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 生成复盘报告（解析最新 session 数据）
  ipc.handle('report-douyin:generate', async (_, { tenantId = 'default', sessionId } = {}) => {
    try {
      // 取最新 session
      let sid = sessionId
      if (!sid) {
        const latest = storage.query(
          'SELECT session_id FROM douyin_report_sections WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1',
          tenantId
        )[0]
        if (!latest) return { ok: false, error: '没有采集数据，请先巡航采集' }
        sid = latest.session_id
      }

      const sections = storage.query(
        'SELECT section, data FROM douyin_report_sections WHERE tenant_id = ? AND session_id = ?',
        tenantId, sid
      )
      if (!sections.length) return { ok: false, error: '该session无数据' }

      // 解析各 section 数据
      const raw = {}
      for (const row of sections) {
        raw[row.section] = JSON.parse(row.data)
      }

      // 用 AI 解析原始文本（调底盘 AI）
      // 这里先用 buildReport 做基础报告（DOM模式，不需要AI）
      const coverage = {
        trade: !!raw.trade,
        flow: !!raw.flow,
        tables: sections.some(s => JSON.parse(s.data).tables?.length > 0)
      }

      // 简单解析文本数据为 buildReport 所需格式
      const { report_md, report_json } = buildReport(
        raw.trade ? parseTrade(raw.trade) : null,
        raw.flow ? parseFlow(raw.flow) : null,
        raw.product ? parseProducts(raw.product) : [],
        coverage
      )

      // 存储报告
      storage.run(
        'INSERT INTO douyin_reports (tenant_id, session_id, report_md, report_json) VALUES (?, ?, ?, ?)',
        tenantId, sid, report_md, JSON.stringify(report_json)
      )

      logger.info(`[report-douyin] 报告生成完成 session: ${sid}`)
      bus.publish('report-douyin:generated', { tenantId, sessionId: sid })
      return { ok: true, report_md, report_json, sessionId: sid }
    } catch (e) {
      logger.error(`[report-douyin] 生成失败: ${e.message}`)
      return { ok: false, error: e.message }
    }
  })

  // 查询报告列表
  ipc.handle('report-douyin:list', (_, { tenantId = 'default', limit = 10 } = {}) => {
    const rows = storage.query(
      'SELECT id, session_id, created_at, substr(report_md, 1, 200) as preview FROM douyin_reports WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?',
      tenantId, limit
    )
    return { ok: true, reports: rows }
  })

  // 查询单份报告
  ipc.handle('report-douyin:get', (_, { id, tenantId = 'default' } = {}) => {
    const row = storage.query(
      'SELECT * FROM douyin_reports WHERE id = ? AND tenant_id = ?',
      id, tenantId
    )[0]
    if (!row) return { ok: false, error: '报告不存在' }
    return { ok: true, report: { ...row, report_json: JSON.parse(row.report_json) } }
  })

  logger.info('[report-douyin] 积木注册完成')
}

// ===== 简单文本解析器（DOM抓取的文本 → buildReport 所需格式）=====
function parseNumber(text, keywords) {
  for (const kw of keywords) {
    const m = text.match(new RegExp(kw + '[^\\d]*([\\d,.]+)'))
    if (m) return parseFloat(m[1].replace(/,/g, ''))
  }
  return null
}

function parseTrade(data) {
  const text = data.text || ''
  return {
    dateRange: extractDateRange(text),
    deal: {
      amount: parseNumber(text, ['成交金额']),
      delta: parseNumber(text, ['成交金额.*?([+-]?\\d+\\.?\\d*)%']),
      cert: parseNumber(text, ['成交券数', '券数']),
      certDelta: null,
      people: parseNumber(text, ['成交人数', '人数']),
      peopleDelta: null
    },
    verify: {
      amount: parseNumber(text, ['核销金额']),
      delta: null
    },
    refund: {
      amount: parseNumber(text, ['退款金额']),
      delta: null
    }
  }
}

function parseFlow(data) {
  const text = data.text || ''
  return {
    dateRange: extractDateRange(text),
    expose: { count: parseNumber(text, ['曝光次数', '曝光']), delta: null },
    visit: { count: parseNumber(text, ['访问次数', '访问']), delta: null },
    sources: []
  }
}

function parseProducts(data) {
  // 从 tables 里解析商品数据
  const products = []
  for (const table of (data.tables || [])) {
    const lines = table.split('\n').filter(l => l.trim())
    for (const line of lines) {
      const nums = line.match(/[\d,.]+/g)
      if (nums && nums.length >= 2 && line.length < 200) {
        products.push({
          name: line.replace(/[\d,.¥%\s]/g, '').trim().slice(0, 30) || '商品',
          pay: parseFloat((nums[0] || '0').replace(/,/g, '')),
          refund: parseFloat((nums[1] || '0').replace(/,/g, ''))
        })
      }
    }
  }
  return products.slice(0, 20)
}

function extractDateRange(text) {
  const m = text.match(/(\d{4}[-./]\d{1,2}[-./]\d{1,2})[^\d]+(\d{4}[-./]\d{1,2}[-./]\d{1,2})/)
  if (m) return { start: m[1], end: m[2] }
  return null
}

module.exports = { manifest, register }
