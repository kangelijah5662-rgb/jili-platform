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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jili-xhs-publisher-'))
  const dbPath = path.join(tempDir, 'test.db')

  storage._db = new Database(dbPath)
  storage._db.pragma('journal_mode = WAL')
  storage._db.exec(`
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
  `)
  storage._ready = true

  const schedulerModule = require('./skills/scheduler')
  schedulerModule.register({
    storage,
    bus: { publish() {}, on() {} },
    logger: { info() {}, warn() {}, error() {} },
    ipc: { handle() {} }
  })

  storage.run(`
    CREATE TABLE IF NOT EXISTS xhs_monitor_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      keyword TEXT DEFAULT '',
      source TEXT DEFAULT 'manual',
      title TEXT NOT NULL,
      author TEXT DEFAULT '',
      content TEXT NOT NULL,
      url TEXT DEFAULT '',
      tags TEXT DEFAULT '[]',
      metrics TEXT DEFAULT '{}',
      ai_summary TEXT DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  storage.run(
    `INSERT INTO xhs_monitor_notes (tenant_id, keyword, title, author, content, tags, ai_summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    'tenant_demo',
    '重庆探店',
    '重庆夜生活探店',
    '山城玩家',
    '这家店适合微醺和拍照。',
    JSON.stringify(['重庆探店']),
    '亮点在于氛围感和朋友聚会场景。'
  )

  const publisher = require('./skills/xiaohongshu-publisher')
  const handlers = new Map()
  publisher.register({
    storage,
    logger: { info() {}, warn() {}, error() {} },
    ai: {
      async chat() {
        return { content: '重庆夜生活约会地推荐\n这是一篇适合发布的小红书正文，突出氛围感、约会场景和门店亮点。' }
      }
    },
    ipc: {
      handle(channel, fn) { handlers.set(channel, fn) }
    }
  })

  const invoke = (channel, payload) => handlers.get(channel)({}, payload)

  let res = await invoke('xhs-publisher:generate-draft', {
    tenantId: 'tenant_demo',
    topic: '重庆夜生活探店',
    angle: '约会氛围',
    sourceText: '适合朋友聚会，灯光和驻唱很有氛围。'
  })
  assert(res.ok && res.draft.title.includes('重庆'), 'AI 生成草稿失败')

  res = await invoke('xhs-publisher:add-draft', {
    tenantId: 'tenant_demo',
    draft: {
      topic: '重庆夜生活探店',
      title: res.draft.title,
      content: res.draft.content,
      tags: '重庆探店,夜生活'
    }
  })
  assert(res.ok, '保存草稿失败')

  res = await invoke('xhs-publisher:list-drafts', { tenantId: 'tenant_demo' })
  assert(res.ok && res.drafts.length === 1, '草稿列表异常')

  res = await invoke('xhs-publisher:import-from-monitor', { tenantId: 'tenant_demo', noteId: 1 })
  assert(res.ok, '从监控导入失败')

  res = await invoke('xhs-publisher:list-drafts', { tenantId: 'tenant_demo' })
  assert(res.ok && res.drafts.length === 2, '导入后草稿数量异常')

  const draftId = res.drafts[0].id
  res = await invoke('xhs-publisher:create-schedule-task', { tenantId: 'tenant_demo', draftId, interval: '1d' })
  assert(res.ok && res.id.includes('xhs-publish'), '创建计划任务失败')

  res = await invoke('xhs-publisher:create-order', {
    tenantId: 'tenant_demo',
    draftId,
    order: { publish_time: '2026-04-03 20:00' }
  })
  assert(res.ok, '创建发布单失败')

  res = await invoke('xhs-publisher:list-orders', { tenantId: 'tenant_demo' })
  assert(res.ok && res.orders.length === 1, '发布单列表异常')

  const orderId = res.orders[0].id
  res = await invoke('xhs-publisher:update-order', {
    tenantId: 'tenant_demo',
    id: orderId,
    fields: {
      order_name: '4月夜生活发布单',
      owner: '运营小王',
      status: 'ready',
      approval_status: 'approved',
      cover_assets: '首图封面A,首图封面B',
      material_list: '封面图1,门店视频',
      checklist: [{ label: '标题已确认', done: false }],
      approval_note: '内容和发布时间均已确认，可进入待发。',
      notes: '发布前再检查定位与门店标签。'
    }
  })
  assert(res.ok, '更新发布单失败')

  res = await invoke('xhs-publisher:list-orders', { tenantId: 'tenant_demo' })
  assert(res.ok && res.orders[0].owner === '运营小王', '发布负责人未保存')
  assert(res.orders[0].approval_status === 'approved', '审核状态未保存')
  assert(Array.isArray(res.orders[0].cover_assets) && res.orders[0].cover_assets.length === 2, '封面素材位未保存')

  console.log('✅ xhs-publisher 基础链路通过')
  schedulerModule.getScheduler().stopAll()
  storage.close()
  fs.rmSync(tempDir, { recursive: true, force: true })
}

main().catch(err => {
  console.error('❌ xhs-publisher 测试失败:', err.message)
  process.exit(1)
})
