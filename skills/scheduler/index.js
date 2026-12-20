'use strict'

/**
 * 定时任务积木入口
 * 通过 ctx 注入依赖，不直接 require 底盘内部模块
 */

const manifest = require('./manifest.json')
const { Scheduler } = require('./lib/scheduler')

let _scheduler = null

function register(ctx) {
  const { storage, ipc, bus, logger } = ctx

  _scheduler = new Scheduler({ storage, bus, logger })

  // 启动所有已启用的持久化任务
  _scheduler.startAll()

  // IPC 接口
  ipc.handle('scheduler:list',    (_, {}) => _scheduler.listTasks())
  ipc.handle('scheduler:add',     (_, opts) => _scheduler.addTask(opts))
  ipc.handle('scheduler:remove',  (_, { id }) => _scheduler.removeTask(id))
  ipc.handle('scheduler:enable',  (_, { id }) => _scheduler.enableTask(id))
  ipc.handle('scheduler:disable', (_, { id }) => _scheduler.disableTask(id))
  ipc.handle('scheduler:run-now', (_, { id }) => _scheduler.runNow(id))
  ipc.handle('scheduler:logs',    (_, { id, limit }) => _scheduler.getLogs(id, limit))

  // 暴露 registerHandler 给其他积木（通过 bus 注册）
  bus.on('scheduler:register-handler', ({ taskType, handlerKey }) => {
    logger.info(`[scheduler] 收到处理器注册请求: ${taskType}`)
  })

  logger.info('[scheduler] 积木注册完成')
}

/** 供其他积木直接调用（同进程内） */
function getScheduler() {
  return _scheduler
}

module.exports = { manifest, register, getScheduler }
