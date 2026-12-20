'use strict'

/**
 * 知识库积木入口
 * 通过 ctx 注入依赖，不直接 require 底盘内部模块
 */

const manifest = require('./manifest.json')
const { initSchema, kbList, kbAdd, kbUpdate, kbDelete, kbText } = require('./lib/kb')

function activate(ctx) {
  const { storage, ipc, logger } = ctx

  // 初始化表结构
  initSchema(storage)
  logger.info('[knowledge-base] 知识库表已就绪')

  // 注册 IPC
  ipc.handle('kb:list',   (_, { tenantId }) => kbList(storage, tenantId))
  ipc.handle('kb:add',    (_, { tenantId, item }) => kbAdd(storage, tenantId, item))
  ipc.handle('kb:update', (_, { tenantId, id, fields }) => kbUpdate(storage, tenantId, id, fields))
  ipc.handle('kb:delete', (_, { tenantId, id }) => kbDelete(storage, tenantId, id))
  ipc.handle('kb:text',   (_, { tenantId }) => kbText(storage, tenantId))

  logger.info('[knowledge-base] 积木注册完成')
}

function deactivate(ctx) {
  ctx.logger.info('[knowledge-base] 积木已停用，等待重新启用')
}

module.exports = { manifest, activate, deactivate }
