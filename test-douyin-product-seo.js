'use strict'
/**
 * 抖音商品SEO积木测试
 * 用法: npx electron test-douyin-product-seo.js
 */
const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const plugin = require('./skills/douyin-product-seo')

const db = new Database(':memory:')
const storage = {
  run: (sql, ...params) => db.prepare(sql).run(...params),
  query: (sql, ...params) => db.prepare(sql).all(...params),
}

const handlers = new Map()
const events = []
const logger = { info: () => {}, warn: () => {}, error: () => {} }
let aiMode = 'success'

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

let passed = 0
let failed = 0

function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}

async function main() {
  const ai = {
    async chat() {
      if (aiMode !== 'success') throw new Error('AI unavailable')
      return { content: ['夜场微醺双人套餐 限时特惠', 'livehouse卡座双人酒水专享', '散台微醺套餐 夜场专享福利'].join('\n') }
    }
  }
  plugin.register({ storage, ipc, bus, logger, ai })
  const { config } = await ipc.invoke('douyin-seo:get-config')
  assert('默认不绑定门店或群聊', !config.groupid && !config.feishu_chat_id && !config.notify_feishu)

  console.log('\n=== 抖音商品SEO积木测试 ===')

  console.log('\n1. 基础分析')
  const titleResult = await ipc.invoke('douyin-seo:analyze-title', { title: '夜场双人微醺套餐' })
  assert('标题分析成功', titleResult.ok === true)
  assert('标题评分为数字', typeof titleResult.score === 'number')

  console.log('\n2. AI候选标题与兜底')
  const suggestAi = await ipc.invoke('douyin-seo:suggest-title', { title: '双人套餐', context: '主推夜场到店' })
  assert('AI建议成功返回3条', suggestAi.ok === true && suggestAi.suggestions.length === 3)

  aiMode = 'fallback'
  const suggestFallback = await ipc.invoke('douyin-seo:suggest-title', { title: '冬天福利双人套餐' })
  assert('AI失败时仍有兜底建议', suggestFallback.ok === true && suggestFallback.suggestions.length > 0)

  console.log('\n3. 缓存更新与报告')
  const cacheRes = await ipc.invoke('douyin-seo:update-cache', {
    cardData: {
      stats: { exposure: 1200, ctr: 2.5, orders: 16 },
      suggestions: [
        { id: 'p1', name: '超值双人套餐', suggestion: '建议配置专享价', op: '去创建', price: 99 },
        { id: 'p2', name: '招牌微醺桶', suggestion: '库存不足', stock: 3 }
      ],
      cards: [{ title: '超值双人套餐', exposure: 0 }]
    },
    products: [
      { id: 'p1', name: '超值双人套餐', sold: 220, price: 99 },
      { id: 'p2', name: '招牌微醺桶', sold: 180, price: 129 }
    ]
  })
  assert('缓存更新成功', cacheRes.ok === true)

  const report = await ipc.invoke('douyin-seo:get-report')
  assert('报告读取成功', report.ok === true)
  assert('总商品数正确', report.total_products === 2, JSON.stringify(report))

  await ipc.invoke('douyin-seo:check-health')
  assert('默认不推送', !events.some(e => e.name === 'feishu:send'))
  await ipc.invoke('douyin-seo:set-config', { notify_feishu: true, feishu_chat_id: 'test-chat', groupid: 'test-group' })
  const health = await ipc.invoke('douyin-seo:check-health')
  assert('健康检查返回结构正常', typeof health.ok === 'boolean' && health.summary)
  assert('识别出至少一个问题/警告', (health.issues.length + health.warnings.length) > 0)
  assert('健康检查触发飞书事件', events.some(e => e.name === 'feishu:send'))

  console.log('\n4. 标题应用与每日扫描')
  const apply = await ipc.invoke('douyin-seo:apply-title', { goodsId: 'p1', oldTitle: '旧标题', newTitle: '夜场微醺双人套餐 限时特惠' })
  assert('标题应用请求成功', apply.ok === true)
  assert('发布标题写入事件', events.some(e => e.name === 'douyin-seo:do-apply-title'))

  const dailyScan = await ipc.invoke('douyin-seo:daily-scan')
  assert('每日扫描成功', dailyScan.ok === true, JSON.stringify(dailyScan))
  assert('每日扫描请求抓取事件', events.some(e => e.name === 'douyin-seo:request-scrape'))

  console.log('\n5. 数据文件落盘')
  const dataFile = path.join(__dirname, 'skills', 'douyin-product-seo', 'data', 'products.json')
  assert('缓存文件已生成', fs.existsSync(dataFile))

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
