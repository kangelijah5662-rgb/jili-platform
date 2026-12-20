'use strict'
/**
 * 知识库积木测试（验证独立可插拔结构）
 * 用法: npx electron test-kb.js
 */
const Database = require('better-sqlite3')
const { initSchema, kbList, kbAdd, kbUpdate, kbDelete, kbText } = require('./skills/knowledge-base/lib/kb')

// 模拟底盘 storage（内存DB）
const db = new Database(':memory:')
const mockStorage = {
  run: (sql, ...p) => db.prepare(sql).run(...p),
  query: (sql, ...p) => db.prepare(sql).all(...p),
}

let passed = 0, failed = 0
function assert(label, condition) {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}`); failed++ }
}

initSchema(mockStorage)
console.log('\n=== 知识库积木测试（独立结构）===\n')

console.log('1. 基础 CRUD')
const id1 = kbAdd(mockStorage, 'tenant_A', { category: '店铺信息', title: '店名', content: '积力测试餐厅' })
const id2 = kbAdd(mockStorage, 'tenant_A', { category: '店铺信息', title: '特色', content: '正宗川菜' })
const id3 = kbAdd(mockStorage, 'tenant_A', { category: '回复规范', title: '语气', content: '热情友好' })
assert('新增返回 ID', id1 > 0 && id2 > 0 && id3 > 0)
assert('列表返回3条', kbList(mockStorage, 'tenant_A').length === 3)
assert('更新成功', kbUpdate(mockStorage, 'tenant_A', id1, { content: '积力智能餐厅（已更新）' }) === true)
assert('更新内容正确', kbList(mockStorage, 'tenant_A').find(r => r.id === id1).content === '积力智能餐厅（已更新）')
assert('删除成功', kbDelete(mockStorage, 'tenant_A', id3) === true)
assert('删除后剩2条', kbList(mockStorage, 'tenant_A').length === 2)

console.log('\n2. Tenant 隔离')
kbAdd(mockStorage, 'tenant_B', { title: 'B的店名', content: 'B餐厅' })
assert('A只看到自己2条', kbList(mockStorage, 'tenant_A').length === 2)
assert('B只看到自己1条', kbList(mockStorage, 'tenant_B').length === 1)
assert('A看不到B数据', !kbList(mockStorage, 'tenant_A').find(r => r.title === 'B的店名'))

console.log('\n3. 跨 tenant 防护')
const bId = kbList(mockStorage, 'tenant_B')[0].id
assert('A无法删除B数据', kbDelete(mockStorage, 'tenant_A', bId) === false)
assert('B数据仍然存在', kbList(mockStorage, 'tenant_B').length === 1)

console.log('\n4. 边缘情况')
assert('空知识库提示', kbText(mockStorage, 'tenant_empty') === '（知识库为空）')
try { kbAdd(mockStorage, 'tenant_A', { title: '', content: 'x' }); assert('空title应报错', false) }
catch(e) { assert('空title正确报错', e.message.includes('不能为空')) }

console.log('\n5. AI文本格式')
const text = kbText(mockStorage, 'tenant_A')
assert('包含分类标题', text.includes('## 店铺信息'))
assert('包含条目内容', text.includes('积力智能餐厅'))
console.log('  AI文本预览: ' + text.split('\n')[0] + ' ...')

console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
process.exit(failed > 0 ? 1 : 0)
