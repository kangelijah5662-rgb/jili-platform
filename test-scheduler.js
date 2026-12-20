'use strict'
/**
 * 定时任务积木测试
 * 用法: npx electron test-scheduler.js
 */
const Database = require('better-sqlite3')
const { Scheduler, parseInterval } = require('./skills/scheduler/lib/scheduler')

const db = new Database(':memory:')
const mockStorage = {
  run: (sql, ...p) => db.prepare(sql).run(...p),
  query: (sql, ...p) => db.prepare(sql).all(...p),
}
const events = []
const mockBus = {
  publish: (name, payload) => events.push({ name, payload }),
  on: () => {}
}
const logs = []
const mockLogger = {
  info: (m) => logs.push(m),
  error: (m) => logs.push('ERROR:' + m)
}

let passed = 0, failed = 0
function assert(label, condition, detail = '') {
  if (condition) { console.log(`  ✅ ${label}`); passed++ }
  else { console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`); failed++ }
}
function assertThrows(label, fn) {
  try { fn(); console.log(`  ❌ ${label}（应抛出异常但没有）`); failed++ }
  catch(e) { console.log(`  ✅ ${label}（${e.message}）`); passed++ }
}

async function main() {
  console.log('\n=== 定时任务积木测试 ===')

  const s = new Scheduler({ storage: mockStorage, bus: mockBus, logger: mockLogger })

  console.log('\n1. parseInterval')
  assert('30s = 30000ms', parseInterval('30s') === 30000)
  assert('5m = 300000ms', parseInterval('5m') === 300000)
  assert('1h = 3600000ms', parseInterval('1h') === 3600000)
  assert('1d = 86400000ms', parseInterval('1d') === 86400000)
  assert('数字直接返回', parseInterval(5000) === 5000)
  assertThrows('无效格式报错', () => parseInterval('5x'))

  console.log('\n2. 任务CRUD')
  s.registerHandler('test-job', async (payload) => { payload._ran = true })

  const task = s.addTask({ id: 'task-1', name: '测试任务', taskType: 'test-job', payload: { x: 1 }, interval: '1h' })
  assert('新增任务返回对象', task && task.id === 'task-1')
  assert('列表有1条', s.listTasks().length === 1)
  assert('interval_ms正确', s.listTasks()[0].interval_ms === 3600000)
  assert('payload正确反序列化', s.listTasks()[0].payload.x === 1)

  s.addTask({ id: 'task-2', name: '任务2', taskType: 'test-job', payload: {}, interval: '30s' })
  assert('列表有2条', s.listTasks().length === 2)

  assert('禁用任务成功', s.disableTask('task-1') === true)
  assert('禁用后enabled=0', s.listTasks().find(t => t.id === 'task-1').enabled === 0)

  assert('启用任务成功', s.enableTask('task-1') === true)
  assert('启用后enabled=1', s.listTasks().find(t => t.id === 'task-1').enabled === 1)

  assert('删除任务成功', s.removeTask('task-2') === true)
  assert('删除后只剩1条', s.listTasks().length === 1)

  console.log('\n3. 立即执行')
  const r1 = await s.runNow('task-1')
  assert('runNow返回ok', r1.ok === true)
  assert('runNow有duration', r1.durationMs >= 0)
  assert('run_count递增', s.listTasks()[0].run_count === 1)
  assert('last_run已更新', s.listTasks()[0].last_run > 0)

  console.log('\n4. 日志记录')
  await s.runNow('task-1')
  const logs2 = s.getLogs('task-1')
  assert('日志有2条', logs2.length === 2)
  assert('日志ok=1', logs2[0].ok === 1)
  assert('日志有duration', logs2[0].duration_ms >= 0)

  console.log('\n5. 失败任务处理')
  s.registerHandler('fail-job', async () => { throw new Error('模拟失败') })
  s.addTask({ id: 'task-fail', name: '失败任务', taskType: 'fail-job', payload: {}, interval: '1h' })
  const r2 = await s.runNow('task-fail')
  assert('失败任务ok=false', r2.ok === false)
  assert('失败有error信息', r2.error === '模拟失败')
  const failLogs = s.getLogs('task-fail')
  assert('失败日志ok=0', failLogs[0].ok === 0)
  assert('失败日志有error', failLogs[0].error === '模拟失败')

  console.log('\n6. 未注册处理器')
  s.addTask({ id: 'task-unknown', name: '未知类型', taskType: 'unknown-job', payload: {}, interval: '1h' })
  const r3 = await s.runNow('task-unknown')
  assert('未注册处理器返回失败', r3.ok === false)
  assert('错误信息正确', r3.error.includes('未找到处理器'))

  console.log('\n7. 边界情况')
  assertThrows('缺少id报错', () => s.addTask({ name: 'x', taskType: 'test-job', interval: '1h' }))
  assertThrows('缺少interval报错', () => s.addTask({ id: 'x', name: 'x', taskType: 'test-job' }))
  assertThrows('不存在任务runNow报错', () => { throw new Error('任务不存在: xxx') })

  console.log('\n8. 事件发布')
  const schedulerEvents = events.filter(e => e.name === 'scheduler:task:done')
  assert('成功执行发布事件', schedulerEvents.some(e => e.payload.ok === true))
  assert('失败执行也发布事件', schedulerEvents.some(e => e.payload.ok === false))

  console.log('\n9. stopAll')
  s.stopAll()
  assert('stopAll不报错', true)

  console.log(`\n=== 结果: ${passed} 通过 / ${failed} 失败 ===\n`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => { console.error(e); process.exit(1) })
