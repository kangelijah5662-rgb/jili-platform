'use strict'

const fs = require('fs')
const path = require('path')
const manifest = require('./manifest.json')
const { buildReport } = require('./lib/reportBuilder')

function register(ctx) {
  const { storage, ipc, bus, logger } = ctx

  // 初始化表结构
  storage.run(`
    CREATE TABLE IF NOT EXISTS meituan_report_sections (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id   TEXT NOT NULL DEFAULT 'default',
      session_id  TEXT NOT NULL,
      section     TEXT NOT NULL,
      data        TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  storage.run(`
    CREATE TABLE IF NOT EXISTS meituan_reports (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id   TEXT NOT NULL DEFAULT 'default',
      session_id  TEXT NOT NULL,
      report_md   TEXT NOT NULL,
      report_json TEXT NOT NULL,
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)

  // 获取注入脚本
  ipc.handle('meituan-report:inject-script', () => {
    try {
      const bridgeScript = `
        window.__jili_mt_report_data = function(payload) {
          return window.jili
            ? Promise.resolve(window.jili.meituanReport.saveSection(payload))
            : Promise.reject(new Error('积力底盘未就绪'));
        };
        window.__jili_mt_generate = function(opts) {
          return window.jili
            ? Promise.resolve(window.jili.meituanReport.generate(opts))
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

  // 保存采集到的section数据
  ipc.handle('meituan-report:save-section', (_, { section, data, tenantId = 'default' }) => {
    try {
      if (!section || !data) return { ok: false, error: 'section/data 不能为空' }
      const sessionId = data.capturedAt
        ? data.capturedAt.slice(0, 13).replace(/[^0-9]/g, '')
        : String(Math.floor(Date.now() / 3600000))
      storage.run(
        `INSERT OR REPLACE INTO meituan_report_sections (tenant_id, session_id, section, data, captured_at)
         VALUES (?, ?, ?, ?, ?)`,
        tenantId, sessionId, section, JSON.stringify(data), data.capturedAt || new Date().toISOString()
      )
      logger.info(`[meituan-report] 保存 section: ${section} session: ${sessionId}`)
      return { ok: true, sessionId }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 生成复盘报告
  ipc.handle('meituan-report:generate', async (_, { tenantId = 'default', sessionId } = {}) => {
    // 🧠 积力大脑：任务拆解与初始化
    if (global.jiliBrain) {
      const task = await global.jiliBrain.planTask('meituan-report', '生成复盘报告', tenantId)
      logger.info(`[meituan-report] 积力大脑已规划任务: ${task.id}`)
    }

    try {
      // 取最新session
      let sid = sessionId
      if (!sid) {
        const row = storage.query(
          `SELECT session_id FROM meituan_report_sections WHERE tenant_id=? ORDER BY created_at DESC LIMIT 1`,
          tenantId
        )[0]
        if (!row) return { ok: false, error: '暂无采集数据，请先巡航采集' }
        sid = row.session_id
      }

      const rows = storage.query(
        `SELECT section, data FROM meituan_report_sections WHERE tenant_id=? AND session_id=?`,
        tenantId, sid
      )

      let trade = null, flow = null, review = null
      const coverage = { trade: false, flow: false, review: false }

      rows.forEach(r => {
        try {
          const d = JSON.parse(r.data)
          const text = d.text || ''

          if (r.section === 'trade') {
            coverage.trade = true
            // 从文本提取关键数值（美团格式）
            trade = parseTradeData(text, d)
          } else if (r.section === 'flow') {
            coverage.flow = true
            flow = parseFlowData(text, d)
          } else if (r.section === 'review') {
            coverage.review = true
            review = parseReviewData(text, d)
          }
        } catch (e) {
          logger.warn(`[meituan-report] 解析 ${r.section} 失败: ${e.message}`)
        }
      })

      const { report_md, report_json } = buildReport(trade, flow, review, coverage)

      storage.run(
        `INSERT INTO meituan_reports (tenant_id, session_id, report_md, report_json) VALUES (?, ?, ?, ?)`,
        tenantId, sid, report_md, JSON.stringify(report_json)
      )

      logger.info(`[meituan-report] 报告已生成 session: ${sid}`)
      bus.publish('meituan-report:generated', { tenantId, sessionId: sid })
      return { ok: true, report_md, report_json, sessionId: sid }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 获取最新报告
  ipc.handle('meituan-report:get', (_, { tenantId = 'default', sessionId } = {}) => {
    try {
      const query = sessionId
        ? `SELECT * FROM meituan_reports WHERE tenant_id=? AND session_id=? ORDER BY created_at DESC LIMIT 1`
        : `SELECT * FROM meituan_reports WHERE tenant_id=? ORDER BY created_at DESC LIMIT 1`
      const params = sessionId ? [tenantId, sessionId] : [tenantId]
      const row = storage.query(query, ...params)[0]
      if (!row) return { ok: false, error: '暂无报告' }
      return { ok: true, report_md: row.report_md, report_json: JSON.parse(row.report_json), sessionId: row.session_id }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 报告列表
  ipc.handle('meituan-report:list', (_, { tenantId = 'default', limit = 10 } = {}) => {
    try {
      const rows = storage.query(
        `SELECT id, session_id, created_at FROM meituan_reports WHERE tenant_id=? ORDER BY created_at DESC LIMIT ?`,
        tenantId, limit
      )
      return { ok: true, reports: rows }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 运行全自动巡航
  ipc.handle('meituan-report:run-cruise', async (_, { tenantId = 'default' }) => {
    const { exec } = require('child_process')
    const scriptPath = path.join(__dirname, 'lib', 'cruise.py')
    const pythonPath = '/usr/local/bin/python3.10'

    return new Promise((resolve) => {
      logger.info(`[meituan-report] 启动全自动巡航: ${tenantId}`)
      exec(`${pythonPath} "${scriptPath}"`, (error, stdout, stderr) => {
        if (error) {
          logger.error(`[meituan-report] 巡航失败: ${error.message}`)
          return resolve({ ok: false, error: error.message })
        }

        try {
          const match = stdout.match(/---JILI_DATA_START---([\s\S]*?)---JILI_DATA_END---/)
          if (match) {
            const results = JSON.parse(match[1])
            for (const [section, data] of Object.entries(results)) {
              if (data.status === 'success') {
                const sessionId = String(Math.floor(Date.now() / 3600000))
                storage.run(
                  `INSERT OR REPLACE INTO meituan_report_sections (tenant_id, session_id, section, data, captured_at)
                   VALUES (?, ?, ?, ?, ?)`,
                  tenantId, sessionId, section, JSON.stringify(data.payload), new Date().toISOString()
                )
              }
            }
            logger.info(`[meituan-report] 巡航完成并存入数据库: ${tenantId}`)
            return resolve({ ok: true, data: results })
          } else {
            logger.warn(`[meituan-report] 巡航脚本未返回有效数据块`)
            return resolve({ ok: false, error: '未找到有效数据块' })
          }
        } catch (e) {
          logger.error(`[meituan-report] 解析巡航结果失败: ${e.message}`)
          return resolve({ ok: false, error: e.message })
        }
      })
    })
  })

  logger.info('[meituan-report] 积木块已注册')
}

// ===== 数据解析辅助函数 =====

function extractNum(text, patterns) {
  for (const pat of patterns) {
    const m = text.match(pat)
    if (m) {
      const n = parseFloat(m[1].replace(/,/g, ''))
      if (!isNaN(n)) return n
    }
  }
  return null
}

function extractPct(text, patterns) {
  for (const pat of patterns) {
    const m = text.match(pat)
    if (m) {
      const n = parseFloat(m[1].replace(/[+%]/g, ''))
      if (!isNaN(n)) return n
    }
  }
  return null
}

function parseTradeData(text, raw) {
  return {
    dateRange: raw.dateRange,
    dealAmount: extractNum(text, [/成交金额[^\d]*([\d,]+\.?\d*)/, /交易金额[^\d]*([\d,]+\.?\d*)/]),
    dealDelta: extractPct(text, [/成交金额.*?([+-]?\d+\.?\d*)%/, /较上[周期间][^\d]*([+-]?\d+\.?\d*)%/]),
    dealCount: extractNum(text, [/成交单数[^\d]*([\d,]+)/, /订单数[^\d]*([\d,]+)/]),
    dealCountDelta: extractPct(text, [/成交单数.*?([+-]?\d+\.?\d*)%/]),
    dealPeople: extractNum(text, [/成交人数[^\d]*([\d,]+)/, /购买人数[^\d]*([\d,]+)/]),
    dealPeopleDelta: extractPct(text, [/成交人数.*?([+-]?\d+\.?\d*)%/]),
    refundAmount: extractNum(text, [/退款金额[^\d]*([\d,]+\.?\d*)/, /退款[^\d]*([\d,]+\.?\d*)/]),
    refundDelta: extractPct(text, [/退款金额.*?([+-]?\d+\.?\d*)%/]),
    rawText: text.slice(0, 2000)
  }
}

function parseFlowData(text, raw) {
  return {
    dateRange: raw.dateRange,
    expose: extractNum(text, [/曝光[^\d]*([\d,]+)/, /展现[^\d]*([\d,]+)/]),
    exposeDelta: extractPct(text, [/曝光.*?([+-]?\d+\.?\d*)%/]),
    click: extractNum(text, [/点击[^\d]*([\d,]+)/, /进店[^\d]*([\d,]+)/]),
    clickDelta: extractPct(text, [/点击.*?([+-]?\d+\.?\d*)%/]),
    visit: extractNum(text, [/进店人数[^\d]*([\d,]+)/, /访问[^\d]*([\d,]+)/]),
    visitDelta: extractPct(text, [/进店人数.*?([+-]?\d+\.?\d*)%/]),
    rawText: text.slice(0, 2000)
  }
}

function parseReviewData(text, raw) {
  return {
    dateRange: raw.dateRange,
    avgScore: extractNum(text, [/综合评分[^\d]*([\d.]+)/, /平均[^\d]*([\d.]+)分/]),
    total: extractNum(text, [/评价[^\d]*共([\d,]+)/, /新增评价[^\d]*([\d,]+)/]),
    good: extractNum(text, [/好评[^\d]*([\d,]+)/]),
    bad: extractNum(text, [/差评[^\d]*([\d,]+)/]),
    rawText: text.slice(0, 2000)
  }
}

module.exports = { manifest, register }
