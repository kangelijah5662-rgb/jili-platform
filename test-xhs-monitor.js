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
  const dbPath = path.join(os.tmpdir(), 'jili-xhs-monitor-test.db')
  try { fs.unlinkSync(dbPath) } catch (_) {}

  storage._db = new Database(dbPath)
  storage._db.pragma('journal_mode = WAL')
  storage._db.exec(`
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
  `)
  storage._ready = true

  const plugin = require('./skills/xiaohongshu-monitor')
  const handlers = new Map()
  plugin.register({
    storage,
    logger: { info() {}, warn() {}, error() {} },
    ai: {
      async chat() {
        return { content: '主题集中在氛围感与场景表达。\n亮点是套餐包装和拍照点位。\n可延伸夜生活与约会选题。' }
      }
    },
    ipc: {
      handle(channel, fn) { handlers.set(channel, fn) }
    }
  })

  const invoke = (channel, payload) => handlers.get(channel)({}, payload)

  let res = await invoke('xhs-monitor:add-keyword', { tenantId: 'tenant_demo', item: { keyword: '重庆探店', category: '选题' } })
  assert(res.ok, '新增关键词失败')

  res = await invoke('xhs-monitor:list-keywords', { tenantId: 'tenant_demo' })
  assert(res.ok && res.keywords.length === 1, '关键词列表异常')

  res = await invoke('xhs-monitor:add-note', {
    tenantId: 'tenant_demo',
    note: {
      keyword: '重庆探店',
      title: '重庆夜晚微醺好去处',
      author: '山城玩家',
      content: '这家店适合朋友聚会，灯光和驻唱很出片。',
      tags: '探店,酒吧'
    }
  })
  assert(res.ok, '新增内容池条目失败')

  res = await invoke('xhs-monitor:list-notes', { tenantId: 'tenant_demo' })
  assert(res.ok && res.notes.length === 1, '内容池列表异常')

  const noteId = res.notes[0].id
  res = await invoke('xhs-monitor:summarize-note', { tenantId: 'tenant_demo', id: noteId })
  assert(res.ok && res.summary.includes('主题'), '单条摘要失败')

  res = await invoke('xhs-monitor:build-brief', { tenantId: 'tenant_demo', keyword: '重庆探店', limit: 5 })
  assert(res.ok && res.brief.includes('亮点'), '监控简报失败')

  res = await invoke('xhs-monitor:bulk-import', {
    tenantId: 'tenant_demo',
    keyword: '重庆探店',
    rawText: `重庆夜生活氛围感酒吧推荐
作者：山城夜猫
标签：重庆探店, 夜生活
正文：适合朋友聚会，拍照和驻唱都不错。

Livehouse 约会场景推荐
作者：微醺玩家
正文：套餐名字记忆点强，适合情侣约会。`
  })
  assert(res.ok && res.imported === 2, '批量导入失败')

  res = await invoke('xhs-monitor:save-brief-to-kb', {
    tenantId: 'tenant_demo',
    keyword: '重庆探店',
    brief: '热门主题集中在氛围感和夜生活。'
  })
  assert(typeof res.ok === 'boolean', '写知识库接口应返回结构化结果')

  console.log('✅ xhs-monitor 基础链路通过')
}

main().catch(err => {
  console.error('❌ xhs-monitor 测试失败:', err.message)
  process.exit(1)
})
