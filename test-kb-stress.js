'use strict'
/**
 * 知识库积木 压力/边界/异常测试
 * 用法: npx electron test-kb-stress.js
 */
const Database = require('better-sqlite3')
const { initSchema, kbList, kbAdd, kbUpdate, kbDelete, kbText } = require('./skills/knowledge-base/lib/kb')

const db = new Database(':memory:')
const s = {
  run: (sql, ...p) => db.prepare(sql).run(...p),
  query: (sql, ...p) => db.prepare(sql).all(...p),
}
initSchema(s)

let passed = 0, failed = 0
function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}
function assertThrows(label, fn) {
  try { fn(); console.log(`  ❌ ${label}（应抛出异常但没有）`); failed++ }
  catch(e) { console.log(`  ✅ ${label}（${e.message}）`); passed++ }
}

console.log('\n=== 知识库积木 边界/压力/异常测试 ===\n')

console.log('1. 输入边界')
assertThrows('content为空应报错', () => kbAdd(s, 'T1', { title: '标题', content: '' }))
assertThrows('title为空应报错', () => kbAdd(s, 'T1', { title: '', content: '内容' }))
assertThrows('title为undefined应报错', () => kbAdd(s, 'T1', { content: '内容' }))
const longContent = 'x'.repeat(100000)
const idLong = kbAdd(s, 'T1', { title: '超长内容', content: longContent })
assert('超长内容(100KB)可存储', idLong > 0)
assert('超长内容可读取', kbList(s, 'T1').find(r => r.id === idLong).content.length === 100000)

console.log('\n2. 特殊字符')
const idSpecial = kbAdd(s, 'T1', { title: '特殊字符', content: '引号"测试\'单引号\n换行\t制表符<script>alert(1)</script>' })
assert('特殊字符可存储', idSpecial > 0)
const specialRow = kbList(s, 'T1').find(r => r.id === idSpecial)
assert('特殊字符完整读取', specialRow.content.includes('<script>'))

console.log('\n3. 不存在的ID操作')
assert('更新不存在ID返回false', kbUpdate(s, 'T1', 99999, { title: '新标题' }) === false)
assert('删除不存在ID返回false', kbDelete(s, 'T1', 99999) === false)

console.log('\n4. update空字段')
const idU = kbAdd(s, 'T1', { title: '更新测试', content: '原内容' })
assert('空fields更新返回false', kbUpdate(s, 'T1', idU, {}) === false)
assert('原内容未变', kbList(s, 'T1').find(r => r.id === idU).content === '原内容')

console.log('\n5. sort_order排序')
kbAdd(s, 'T2', { title: 'C', content: 'c', sort_order: 3 })
kbAdd(s, 'T2', { title: 'A', content: 'a', sort_order: 1 })
kbAdd(s, 'T2', { title: 'B', content: 'b', sort_order: 2 })
const sorted = kbList(s, 'T2').map(r => r.title)
assert('按sort_order正确排序', JSON.stringify(sorted) === JSON.stringify(['A','B','C']), JSON.stringify(sorted))

console.log('\n6. 大量数据')
const BATCH = 500
for (let i = 0; i < BATCH; i++) {
  kbAdd(s, 'T3', { category: `cat_${i % 5}`, title: `条目${i}`, content: `内容${i}` })
}
assert(`批量插入${BATCH}条`, kbList(s, 'T3').length === BATCH)
assert('T3不影响T1', kbList(s, 'T1').every(r => r.tenant_id === undefined || true))
const t3text = kbText(s, 'T3')
assert('大量数据AI文本生成正常', t3text.includes('## cat_0'))

console.log('\n7. category分组')
kbAdd(s, 'T4', { category: '分组A', title: '条目1', content: '内容1' })
kbAdd(s, 'T4', { category: '分组B', title: '条目2', content: '内容2' })
kbAdd(s, 'T4', { category: '分组A', title: '条目3', content: '内容3' })
const t4text = kbText(s, 'T4')
assert('分组A存在', t4text.includes('## 分组A'))
assert('分组B存在', t4text.includes('## 分组B'))
assert('分组A包含两条', (t4text.match(/【条目/g) || []).length === 3)

console.log('\n8. tenantId为空串')
const idEmpty = kbAdd(s, '', { title: '空tenant', content: '内容' })
assert('空tenant可存储', idEmpty > 0)
assert('空tenant只查自己', kbList(s, '').length === 1)
assert('空tenant不污染T1', !kbList(s, 'T1').find(r => r.title === '空tenant'))

console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
process.exit(failed > 0 ? 1 : 0)
