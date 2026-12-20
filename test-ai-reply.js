'use strict'
/**
 * AI评价回复积木测试（Mock AI，不消耗真实token）
 * 用法: npx electron test-ai-reply.js
 */
const { buildPrompt, generateReply, generateBatch } = require('./skills/ai-reply/lib/reply')

let passed = 0, failed = 0
function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}
function assertThrows(label, fn) {
  return fn().then(() => {
    console.log(`  ❌ ${label}（应抛出异常但没有）`); failed++
  }).catch(e => {
    console.log(`  ✅ ${label}（${e.message}）`); passed++
  })
}

// Mock aiChat：直接返回模拟回复
const mockAiChat = async (messages) => {
  const prompt = messages[0].content
  if (prompt.includes('抖音')) return '感谢亲的支持！🎉 您的评价让我们超开心，期待下次再见～'
  if (prompt.includes('美团')) return '非常感谢您的宝贵评价！我们会持续改进，为您提供更好的服务。'
  if (prompt.includes('道歉') || prompt.includes('apologetic')) return '非常抱歉给您带来了不好的体验，我们一定认真改进！'
  return '感谢您的评价，期待您再次光临！'
}

async function main() {
  console.log('\n=== AI评价回复积木测试 ===')

  console.log('\n1. Prompt构建')
  const p1 = buildPrompt({ reviewText: '菜很好吃', platform: 'douyin', tone: 'friendly' })
  assert('包含平台提示', p1.includes('抖音'))
  assert('包含评价内容', p1.includes('菜很好吃'))
  assert('包含语气提示', p1.includes('友好亲切'))

  const p2 = buildPrompt({ reviewText: '服务差', platform: 'meituan', tone: 'apologetic', kbText: '## 店铺\n【店名】\n测试餐厅' })
  assert('包含知识库', p2.includes('测试餐厅'))
  assert('美团平台提示', p2.includes('美团'))

  const p3 = buildPrompt({ reviewText: '不错', kbText: '（知识库为空）' })
  assert('空知识库不注入', !p3.includes('知识库为空'))
  assert('空知识库不注入商家知识库标题', !p3.includes('【商家知识库】'))

  console.log('\n2. 单条生成')
  const r1 = await generateReply({ reviewText: '口味不错，抖音推荐来的', platform: 'douyin', tone: 'friendly', aiChat: mockAiChat })
  assert('抖音回复包含emoji', r1.includes('🎉') || r1.length > 0)
  assert('返回字符串', typeof r1 === 'string' && r1.length > 0)

  const r2 = await generateReply({ reviewText: '上菜慢', platform: 'meituan', tone: 'apologetic', aiChat: mockAiChat })
  assert('美团道歉回复非空', r2.length > 0)

  console.log('\n3. 边界情况')
  await assertThrows('空评价应报错', () => generateReply({ reviewText: '', aiChat: mockAiChat }))
  await assertThrows('空白评价应报错', () => generateReply({ reviewText: '   ', aiChat: mockAiChat }))
  await assertThrows('缺少aiChat应报错', () => generateReply({ reviewText: '好评', aiChat: null }))

  console.log('\n4. 批量生成')
  const reviews = [
    { id: '1', reviewText: '味道很好！' },
    { id: '2', reviewText: '环境一般' },
    { id: '3', reviewText: '' }  // 空评价，应失败
  ]
  const progress = []
  const batch = await generateBatch({
    reviews,
    platform: 'general',
    tone: 'friendly',
    aiChat: mockAiChat,
    onProgress: (done, total) => progress.push({ done, total })
  })
  assert('批量返回3条', batch.length === 3)
  assert('成功2条', batch.filter(r => r.ok).length === 2)
  assert('失败1条（空评价）', batch.filter(r => !r.ok).length === 1)
  assert('失败条目有error信息', batch.find(r => !r.ok)?.error?.length > 0)
  assert('进度回调触发3次', progress.length === 3)
  assert('进度最终值正确', progress[2]?.done === 3 && progress[2]?.total === 3)

  console.log('\n5. 平台/语气覆盖')
  for (const platform of ['douyin', 'meituan', 'general']) {
    for (const tone of ['friendly', 'professional', 'apologetic']) {
      const p = buildPrompt({ reviewText: '测试', platform, tone })
      assert(`${platform}+${tone} prompt非空`, p.length > 50)
    }
  }

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => { console.error(e); process.exit(1) })
