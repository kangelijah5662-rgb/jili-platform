const path = require('path')
const fs = require('fs')
const { Logger } = require('../logger')
const { bus } = require('../event-bus')
const { storage } = require('../storage')

const logger = new Logger('connector-manager')

class ConnectorManager {
  constructor() {
    this._registry = {} // { connectorId: ConnectorInstance }
    this._connectorsDir = path.join(__dirname, '../../connectors')
  }

  // 扫描并注册所有连接器
  loadAll() {
    if (!fs.existsSync(this._connectorsDir)) {
      logger.info('connectors目录不存在，跳过加载')
      return
    }
    const dirs = fs.readdirSync(this._connectorsDir).filter(f =>
      fs.statSync(path.join(this._connectorsDir, f)).isDirectory()
    )
    dirs.forEach(dir => {
      try {
        this.register(path.join(this._connectorsDir, dir))
      } catch(e) {
        logger.error(`加载连接器失败: ${dir} - ${e.message}`)
      }
    })
    logger.info(`已加载 ${Object.keys(this._registry).length} 个连接器`)
  }

  // 注册单个连接器
  register(connectorPath) {
    const ConnectorClass = require(path.join(connectorPath, 'index.js'))
    const manifest = ConnectorClass.manifest
    if (!manifest || !manifest.id) throw new Error('连接器缺少 static manifest.id')

    if (this._registry[manifest.id]) {
      logger.info(`连接器已存在，跳过: ${manifest.id}`)
      return
    }

    // 读取保存的配置
    const savedConfig = storage.settingGet(`connector.${manifest.id}._config`, {})
    const instance = new ConnectorClass(savedConfig)

    // 注入 ctx
    instance._ctx = {
      bus,
      logger: new Logger(`connector:${manifest.id}`),
      storage
    }

    // 调用初始化钩子
    instance.onInit().catch(e => logger.error(`${manifest.id}.onInit 失败: ${e.message}`))

    this._registry[manifest.id] = instance
    bus.publish('connector:registered', { id: manifest.id, name: manifest.name })
    logger.info(`连接器已注册: ${manifest.id} v${manifest.version}`)
    return instance
  }

  // 连接
  async connect(connectorId) {
    const c = this._get(connectorId)
    await c.connect()
    return c.getStatus()
  }

  // 断开
  async disconnect(connectorId) {
    const c = this._get(connectorId)
    await c.disconnect()
    return c.getStatus()
  }

  // 健康检查
  async healthCheck(connectorId) {
    const c = this._get(connectorId)
    const ok = await c.healthCheck()
    return { id: connectorId, healthy: ok }
  }

  // 获取状态
  getStatus(connectorId) {
    const c = this._get(connectorId)
    return c.getStatus()
  }

  // 列出所有连接器
  list() {
    return Object.values(this._registry).map(c => c.getStatus())
  }

  // 卸载连接器
  async unregister(connectorId) {
    const c = this._get(connectorId)
    if (c._status === 'connected') await c.disconnect().catch(() => {})
    await c.onDestroy().catch(() => {})
    delete this._registry[connectorId]
    bus.publish('connector:unregistered', { id: connectorId })
    logger.info(`连接器已卸载: ${connectorId}`)
  }

  _get(connectorId) {
    const c = this._registry[connectorId]
    if (!c) throw new Error(`连接器不存在: ${connectorId}`)
    return c
  }
}

const connectorManager = new ConnectorManager()
module.exports = { connectorManager }
