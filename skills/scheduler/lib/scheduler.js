'use strict'

/**
 * 定时任务核心逻辑（纯函数+类，通过 storage/bus 依赖注入）
 * 不依赖任何第三方 cron 库，用 setInterval 实现，简单可靠
 */

/**
 * 解析间隔字符串为毫秒
 * 支持: '5m', '1h', '30s', '1d', 或直接数字(ms)
 */
function parseInterval(val) {
  if (typeof val === 'number') return val
  const m = String(val).match(/^(\d+)(s|m|h|d)$/)
  if (!m) throw new Error(`无效的间隔格式: ${val}，支持 30s / 5m / 1h / 1d`)
  const n = parseInt(m[1])
  const unit = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]]
  return n * unit
}

class Scheduler {
  constructor({ storage, bus, logger }) {
    this._storage = storage
    this._bus = bus
    this._logger = logger
    this._timers = {} // { taskId: timerId }
    this._handlers = {} // { taskType: handlerFn }
    this._initSchema()
  }

  _initSchema() {
    this._storage.run(`
      CREATE TABLE IF NOT EXISTS scheduler_tasks (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        task_type   TEXT NOT NULL,
        payload     TEXT NOT NULL DEFAULT '{}',
        interval_ms INTEGER NOT NULL,
        enabled     INTEGER NOT NULL DEFAULT 1,
        last_run    INTEGER,
        next_run    INTEGER,
        run_count   INTEGER NOT NULL DEFAULT 0,
        created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      )
    `)
    this._storage.run(`
      CREATE TABLE IF NOT EXISTS scheduler_logs (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id   TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        duration_ms INTEGER,
        ok        INTEGER NOT NULL DEFAULT 1,
        error     TEXT,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      )
    `)
    this._logger.info('[scheduler] 表结构就绪')
  }

  /** 注册任务类型处理器 */
  registerHandler(taskType, fn) {
    this._handlers[taskType] = fn
    this._logger.info(`[scheduler] 注册处理器: ${taskType}`)
  }

  /** 启动所有已启用的任务 */
  startAll() {
    const tasks = this._storage.query(
      'SELECT * FROM scheduler_tasks WHERE enabled = 1'
    )
    for (const task of tasks) {
      this._scheduleTask(task)
    }
    this._logger.info(`[scheduler] 已启动 ${tasks.length} 个任务`)
  }

  /** 停止所有任务 */
  stopAll() {
    for (const id of Object.keys(this._timers)) {
      clearInterval(this._timers[id])
    }
    this._timers = {}
    this._logger.info('[scheduler] 所有任务已停止')
  }

  /** 新增任务 */
  addTask({ id, name, taskType, payload = {}, interval }) {
    if (!id || !name || !taskType || !interval) throw new Error('id/name/taskType/interval 不能为空')
    const intervalMs = parseInterval(interval)
    const now = Math.floor(Date.now() / 1000)
    this._storage.run(
      `INSERT OR REPLACE INTO scheduler_tasks (id, name, task_type, payload, interval_ms, enabled, next_run, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      id, name, taskType, JSON.stringify(payload), intervalMs, now + Math.floor(intervalMs / 1000), now
    )
    // 立即调度
    const task = this._storage.query('SELECT * FROM scheduler_tasks WHERE id = ?', id)[0]
    this._scheduleTask(task)
    this._logger.info(`[scheduler] 任务已添加: ${id} (${interval})`)
    return task
  }

  /** 删除任务 */
  removeTask(id) {
    if (this._timers[id]) { clearInterval(this._timers[id]); delete this._timers[id] }
    this._storage.run('DELETE FROM scheduler_tasks WHERE id = ?', id)
    this._storage.run('DELETE FROM scheduler_logs WHERE task_id = ?', id)
    this._logger.info(`[scheduler] 任务已删除: ${id}`)
    return true
  }

  /** 启用任务 */
  enableTask(id) {
    this._storage.run('UPDATE scheduler_tasks SET enabled = 1 WHERE id = ?', id)
    const task = this._storage.query('SELECT * FROM scheduler_tasks WHERE id = ?', id)[0]
    if (task) this._scheduleTask(task)
    return true
  }

  /** 禁用任务 */
  disableTask(id) {
    this._storage.run('UPDATE scheduler_tasks SET enabled = 0 WHERE id = ?', id)
    if (this._timers[id]) { clearInterval(this._timers[id]); delete this._timers[id] }
    return true
  }

  /** 立即执行一次 */
  async runNow(id) {
    const task = this._storage.query('SELECT * FROM scheduler_tasks WHERE id = ?', id)[0]
    if (!task) throw new Error(`任务不存在: ${id}`)
    return await this._runTask(task)
  }

  /** 查询任务列表 */
  listTasks() {
    return this._storage.query('SELECT * FROM scheduler_tasks ORDER BY created_at DESC')
      .map(t => ({ ...t, payload: JSON.parse(t.payload || '{}') }))
  }

  /** 查询任务日志 */
  getLogs(taskId, limit = 20) {
    return this._storage.query(
      'SELECT * FROM scheduler_logs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?',
      taskId, limit
    )
  }

  /** 内部：调度任务 */
  _scheduleTask(task) {
    if (this._timers[task.id]) { clearInterval(this._timers[task.id]); delete this._timers[task.id] }
    if (!task.enabled) return
    const timer = setInterval(() => this._runTask(task), task.interval_ms)
    this._timers[task.id] = timer
  }

  /** 内部：执行任务 */
  async _runTask(task) {
    const startedAt = Date.now()
    const handler = this._handlers[task.task_type]
    let ok = true, error = null

    try {
      if (!handler) throw new Error(`未找到处理器: ${task.task_type}`)
      const payload = typeof task.payload === 'string' ? JSON.parse(task.payload) : task.payload
      await handler(payload, task)
    } catch (e) {
      ok = false
      error = e.message
      this._logger.error(`[scheduler] 任务失败: ${task.id} → ${e.message}`)
    }

    const durationMs = Date.now() - startedAt
    const now = Math.floor(Date.now() / 1000)

    // 更新任务状态
    this._storage.run(
      'UPDATE scheduler_tasks SET last_run = ?, run_count = run_count + 1, next_run = ? WHERE id = ?',
      now, now + Math.floor(task.interval_ms / 1000), task.id
    )

    // 写入日志（只保留最近100条）
    this._storage.run(
      'INSERT INTO scheduler_logs (task_id, started_at, duration_ms, ok, error) VALUES (?, ?, ?, ?, ?)',
      task.id, Math.floor(startedAt / 1000), durationMs, ok ? 1 : 0, error
    )
    this._storage.run(
      'DELETE FROM scheduler_logs WHERE task_id = ? AND id NOT IN (SELECT id FROM scheduler_logs WHERE task_id = ? ORDER BY started_at DESC LIMIT 100)',
      task.id, task.id
    )

    // 发布事件
    this._bus.publish('scheduler:task:done', { taskId: task.id, ok, durationMs, error })

    return { ok, durationMs, error }
  }
}

module.exports = { Scheduler, parseInterval }
