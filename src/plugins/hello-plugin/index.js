// 示例插件：hello-plugin
// 所有插件必须导出 manifest 和 activate/deactivate

const manifest = {
  id: 'hello-plugin',
  name: '你好插件',
  version: '1.0.0',
  description: '积力平台示例插件，验证插件系统可用性',
  author: '积力团队',
  type: 'skill', // 'skill' | 'connector'
}

function activate(ctx) {
  // ctx: { bus, logger }
  ctx.logger.info('[hello-plugin] 已激活')
  ctx.bus.publish('plugin:hello', { msg: '你好，积力！' })

  // 注册一个总线监听
  ctx.bus.on('app:ready', (payload) => {
    ctx.logger.info('[hello-plugin] 收到 app:ready 事件')
  })
}

function deactivate(ctx) {
  ctx.logger.info('[hello-plugin] 已停用')
}

module.exports = { manifest, activate, deactivate }
