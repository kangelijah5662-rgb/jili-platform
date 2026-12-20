'use strict'
/**
 * 私信自动回复积木测试
 * 用法: npx electron test-auto-reply-private.js
 */
const Database = require('better-sqlite3')
const plugin = require('./skills/auto-reply-private')

const db = new Database(':memory:')
const storage = {
  run: (sql, ...params) => db.prepare(sql).run(...params),
  query: (sql, ...params) => db.prepare(sql).all(...params),
}

const handlers = new Map()
const events = []
const logs = []

const ipc = {
  handle: (channel, handler) => handlers.set(channel, handler),
  invoke: async (channel, payload = {}) => {
    if (channel === 'kb:text') return '【门店信息】\n营业时间：10:00-22:00'
    const handler = handlers.get(channel)
    if (!handler) throw new Error('missing ipc handler: ' + channel)
    return handler({}, payload)
  }
}

const bus = {
  publish: (name, payload) => events.push({ name, payload }),
  on: () => {}
}

const logger = {
  info: (msg) => logs.push('INFO:' + msg),
  error: (msg) => logs.push('ERROR:' + msg),
}

let passed = 0
let failed = 0

function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}

async function main() {
  let lastPrompt = ''
  const ai = {
    async chat({ systemPrompt }) {
      lastPrompt = systemPrompt
      return { content: '您好，营业到晚上十点，欢迎随时来店咨询。' }
    }
  }
  plugin.register({ storage, ipc, bus, logger, ai })

  try {
    console.log('\n=== 私信自动回复积木测试 ===')

    console.log('\n1. 注入与保存')
    const inject = await ipc.invoke('auto-reply-private:inject-script')
    assert('注入脚本返回ok', inject.ok === true)
    assert('注入脚本包含桥接函数', inject.script.includes('__jili_pm_save'))

    const save1 = await ipc.invoke('auto-reply-private:save-message', {
      tenantId: 'T1',
      platform: 'douyin',
      user_id: 'u1',
      content: '请问今天几点关门？',
      capturedAt: '2026-04-02T10:00:00.000Z',
    })
    assert('保存私信成功', save1.ok === true)

    const saveDup = await ipc.invoke('auto-reply-private:save-message', {
      tenantId: 'T1',
      platform: 'douyin',
      user_id: 'u1',
      content: '请问今天几点关门？',
      capturedAt: '2026-04-02T10:00:10.000Z',
    })
    assert('5分钟内重复消息去重', saveDup.duplicate === true)

    const list1 = await ipc.invoke('auto-reply-private:list-messages', { tenantId: 'T1' })
    assert('当前租户只有1条消息', list1.messages.length === 1)

    console.log('\n2. 配置与关键词回复')
    const setCfg = await ipc.invoke('auto-reply-private:set-config', {
      config: {
        enabled: '1',
        store_name: '积力测试门店',
        custom_prompt: '请优先参考知识库，语气温和。',
      },
      rules: [
        { keyword: '停车', reply: '门店门口可临停，详细位置可到店后咨询。', enabled: true }
      ]
    })
    assert('配置写入成功', setCfg.ok === true)

    const cfg = await ipc.invoke('auto-reply-private:get-config')
    assert('读取配置成功', cfg.ok === true)
    assert('关键词规则已保存', Array.isArray(cfg.rules) && cfg.rules.length === 1)

    const save2 = await ipc.invoke('auto-reply-private:save-message', {
      tenantId: 'T1',
      platform: 'douyin',
      user_id: 'u2',
      content: '你们停车方便吗？',
      capturedAt: '2026-04-02T10:05:00.000Z',
    })
    assert('第二条消息保存成功', save2.ok === true)

    const list2 = await ipc.invoke('auto-reply-private:list-messages', { tenantId: 'T1' })
    const keywordRow = list2.messages.find(row => row.user_id === 'u2')
    const keywordReply = await ipc.invoke('auto-reply-private:generate-reply', { msgId: keywordRow.id, tenantId: 'T1' })
    assert('关键词回复命中', keywordReply.ok === true && keywordReply.type === 'keyword')

    console.log('\n3. AI回复与知识库注入')
    const aiReply = await ipc.invoke('auto-reply-private:generate-reply', { msgId: list2.messages.find(row => row.user_id === 'u1').id, tenantId: 'T1' })
    assert('AI回复生成成功', aiReply.ok === true && aiReply.type === 'ai')
    assert('AI系统提示注入门店名', lastPrompt.includes('积力测试门店'))
    assert('AI系统提示注入知识库内容', lastPrompt.includes('营业时间'))
    assert('AI系统提示注入自定义提示', lastPrompt.includes('请优先参考知识库'))

    console.log('\n4. 发送与统计')
    const send = await ipc.invoke('auto-reply-private:send-reply', { msgId: keywordRow.id })
    assert('标记发送成功', send.ok === true)

    const stats = await ipc.invoke('auto-reply-private:get-stats', { tenantId: 'T1' })
    assert('统计返回ok', stats.ok === true)
    assert('统计总数为2', stats.total === 2, JSON.stringify(stats))
    assert('至少1条已回复', stats.replied >= 1, JSON.stringify(stats))

    console.log('\n5. 事件发布')
    assert('保存消息发布事件', events.some(e => e.name === 'auto-reply-private:new-message'))
  } finally {
    db.close()
  }

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
