const { app } = require('electron')
const fs = require('fs')
const { storage } = require('./src/main/storage')
const { Logger } = require('./src/main/logger')

const logger = new Logger('test-storage')
const results = []

function pass(msg) { results.push('✅ ' + msg); logger.info('PASS: ' + msg) }
function fail(msg) { results.push('❌ ' + msg); logger.error('FAIL: ' + msg) }

app.whenReady().then(() => {
  storage.init()

  // ===== KV 测试 =====
  try {
    storage.kvSet('hello', 'world')
    const v = storage.kvGet('hello')
    v === 'world' ? pass('kv string set/get') : fail('kv string: ' + v)
  } catch(e) { fail('kv string: ' + e.message) }

  try {
    storage.kvSet('obj', { a: 1, b: [2, 3] })
    const v = storage.kvGet('obj')
    v && v.a === 1 && v.b[1] === 3 ? pass('kv object set/get') : fail('kv object: ' + JSON.stringify(v))
  } catch(e) { fail('kv object: ' + e.message) }

  try {
    storage.kvSet('toDel', 'bye')
    const deleted = storage.kvDel('toDel')
    const after = storage.kvGet('toDel')
    deleted && after === null ? pass('kv del') : fail('kv del: deleted=' + deleted + ' after=' + after)
  } catch(e) { fail('kv del: ' + e.message) }

  try {
    const keys = storage.kvKeys()
    Array.isArray(keys) && keys.includes('hello') ? pass('kv keys: ' + keys.join(',')) : fail('kv keys: ' + JSON.stringify(keys))
  } catch(e) { fail('kv keys: ' + e.message) }

  try {
    const all = storage.kvAll()
    all && all.hello === 'world' ? pass('kv all: ' + Object.keys(all).join(',')) : fail('kv all: ' + JSON.stringify(all))
  } catch(e) { fail('kv all: ' + e.message) }

  // ===== Settings 测试 =====
  try {
    storage.settingSet('theme', 'dark')
    const v = storage.settingGet('theme')
    v === 'dark' ? pass('setting string set/get') : fail('setting string: ' + v)
  } catch(e) { fail('setting string: ' + e.message) }

  try {
    storage.settingSet('windowSize', { w: 1400, h: 900 })
    const v = storage.settingGet('windowSize')
    v && v.w === 1400 ? pass('setting object set/get') : fail('setting object: ' + JSON.stringify(v))
  } catch(e) { fail('setting object: ' + e.message) }

  try {
    const v = storage.settingGet('notExist', 'default_val')
    v === 'default_val' ? pass('setting defaultValue') : fail('setting defaultValue: ' + v)
  } catch(e) { fail('setting defaultValue: ' + e.message) }

  try {
    const all = storage.settingGetAll()
    all && all.theme === 'dark' ? pass('setting all: ' + Object.keys(all).join(',')) : fail('setting all: ' + JSON.stringify(all))
  } catch(e) { fail('setting all: ' + e.message) }

  // ===== 持久化验证（写后重开DB）=====
  try {
    storage.kvSet('persist_test', { ts: Date.now() })
    storage.close()
    storage.init()
    const v = storage.kvGet('persist_test')
    v && v.ts ? pass('持久化: 重开DB数据仍存在') : fail('持久化: 数据丢失 ' + JSON.stringify(v))
  } catch(e) { fail('持久化: ' + e.message) }

  // ===== 输出报告 =====
  const passed = results.filter(r => r.startsWith('✅')).length
  const failed = results.filter(r => r.startsWith('❌')).length
  console.log('\n========== 阶段5 数据存储体检报告 ==========')
  results.forEach(r => console.log(r))
  console.log(`\n总计: ${passed} 通过 / ${failed} 失败`)
  console.log('==========================================\n')

  storage.close()
  // 写结果到文件
  const report = results.join('\n') + `\n\n总计: ${passed} 通过 / ${failed} 失败`
  fs.writeFileSync('/tmp/jili-storage-result.txt', report)
  logger.info('测试完成，结果已写入 /tmp/jili-storage-result.txt')
  setTimeout(() => app.quit(), 300)
})

app.on('window-all-closed', () => app.quit())
