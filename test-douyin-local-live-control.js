'use strict'

const path = require('path')
const os = require('os')
const fs = require('fs')
const Database = require('better-sqlite3')
const { storage } = require('./src/main/storage')

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jili-dy-live-'))
  const dbPath = path.join(tempDir, 'test.db')

  storage._db = new Database(dbPath)
  storage._db.pragma('journal_mode = WAL')
  storage._db.exec(`
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
    CREATE TABLE IF NOT EXISTS knowledge_base (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      category TEXT DEFAULT '',
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `)
  storage._ready = true

  storage.run(
    `INSERT INTO knowledge_base (tenant_id, category, title, content, sort_order) VALUES (?, ?, ?, ?, 0)`,
    'tenant_demo',
    '门店基础信息',
    '停车说明',
    '门店附近有商场停车场，消费可领取停车券。'
  )

  const plugin = require('./skills/douyin-local-live-control')
  const handlers = new Map()
  plugin.register({
    storage,
    logger: { info() {}, warn() {}, error() {} },
    ai: {
      async chat({ messages }) {
        const prompt = messages?.[0]?.content || ''
        if (String(prompt).includes('直播节奏提醒清单')) {
          return { content: '预热：先把停车、预约、周末可用这些问题放到手边。\n开场前10分钟：提醒主播第一轮先讲今天主推套餐适合什么人。\n主推讲解：每隔几分钟重复一次套餐内容和使用规则。\n收尾催单：最后一轮提醒限时福利和下单后怎么用。' }
        }
        if (String(prompt).includes('团购商品讲解词')) {
          return { content: '家人们今天主推的是双人微醺套餐，特别适合约会和朋友小聚，到店氛围感很强，周末也能安排，想省心直接把这个先囤上。' }
        }
        if (String(prompt).includes('直播话术')) {
          return { content: '家人们晚上好，今天给大家上的是双人微醺套餐，位置好找、停车方便，评论区有问题直接问我。' }
        }
        return { content: '这个套餐周末也能用，店门口附近有停车场，方便到店，具体场次建议你下单前先确认一下。' }
      }
    },
    ipc: {
      handle(channel, fn) { handlers.set(channel, fn) }
    }
  })

  const invoke = (channel, payload) => handlers.get(channel)({}, payload)

  let res = await invoke('douyin-live:inject-script', {})
  assert(res.ok && String(res.script).includes('__jili_collect_live_questions'), '注入脚本获取失败')

  res = await invoke('douyin-live:save-session', {
    tenantId: 'tenant_demo',
    session: {
      title: '周五夜生活直播',
      store_name: '山城小酒馆',
      topic: '双人约会套餐',
      current_offer: '双人微醺套餐',
      status: 'ready'
    }
  })
  assert(res.ok && res.id, '保存直播场次失败')
  const sessionId = Number(res.id)

  res = await invoke('douyin-live:add-question', {
    tenantId: 'tenant_demo',
    question: {
      session_id: sessionId,
      question: '这个套餐周末能不能用？',
      priority: 'high'
    }
  })
  assert(res.ok, '新增问题失败')

  res = await invoke('douyin-live:list-questions', { tenantId: 'tenant_demo', sessionId })
  assert(res.ok && res.questions.length === 1, '问题列表异常')
  const questionId = res.questions[0].id

  res = await invoke('douyin-live:suggest-answer', { tenantId: 'tenant_demo', sessionId, questionId })
  assert(res.ok && res.answer.includes('周末'), '生成快捷答失败')

  res = await invoke('douyin-live:generate-script', { tenantId: 'tenant_demo', sessionId, scene: 'opening' })
  assert(res.ok && res.script.content.includes('晚上好'), '生成话术失败')

  res = await invoke('douyin-live:save-script', {
    tenantId: 'tenant_demo',
    sessionId,
    scene: 'opening',
    content: res.script.content
  })
  assert(res.ok, '保存话术失败')

  res = await invoke('douyin-live:generate-product-pitch', { tenantId: 'tenant_demo', sessionId })
  assert(res.ok && res.pitch.includes('双人微醺套餐'), '生成团购讲解词失败')

  res = await invoke('douyin-live:bulk-import-questions', {
    tenantId: 'tenant_demo',
    sessionId,
    rawText: '店在哪里？\n需要提前预约吗？'
  })
  assert(res.ok && res.imported === 2, '批量导入问题失败')

  res = await invoke('douyin-live:generate-reminders', { tenantId: 'tenant_demo', sessionId })
  assert(res.ok && res.reminders.length >= 4, '生成节奏提醒失败')

  res = await invoke('douyin-live:get-stats', { tenantId: 'tenant_demo', sessionId })
  assert(res.ok && res.stats.questionCount === 3 && res.stats.scriptCount === 1 && res.stats.reminderCount >= 4, '统计异常')

  res = await invoke('douyin-live:seed-sample', { tenantId: 'tenant_demo' })
  assert(res.ok && res.seeded >= 4, '导入示例失败')

  console.log('✅ douyin-local-live-control 基础链路通过')
  storage.close()
  fs.rmSync(tempDir, { recursive: true, force: true })
}

main().catch(err => {
  console.error('❌ douyin-local-live-control 测试失败:', err.message)
  process.exit(1)
})
