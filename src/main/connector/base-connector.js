// 连接器抽象基类
// 所有平台连接器必须继承此类并实现抽象方法

class BaseConnector {
  constructor(config = {}) {
    if (new.target === BaseConnector) {
      throw new Error('BaseConnector 是抽象类，不能直接实例化')
    }

    // 子类必须定义 static manifest
    const m = this.constructor.manifest
    if (!m || !m.id) throw new Error('连接器必须定义 static manifest.id')

    this.id = m.id
    this.name = m.name || m.id
    this.config = config
    this._status = 'idle'   // idle | connecting | connected | error | disconnected
    this._error = null
    this._ctx = null        // 由 ConnectorManager 注入 { bus, logger, storage }
  }

  // ===== 子类必须实现的方法 =====

  // 连接到平台（打开 webview / 建立 session）
  async connect() {
    throw new Error(`${this.id}.connect() 未实现`)
  }

  // 断开连接
  async disconnect() {
    throw new Error(`${this.id}.disconnect() 未实现`)
  }

  // 健康检查（返回 true/false）
  async healthCheck() {
    throw new Error(`${this.id}.healthCheck() 未实现`)
  }

  // ===== 子类可选覆盖的方法 =====

  // 连接器初始化（注入 ctx 后调用）
  async onInit() {}

  // 连接器销毁前调用
  async onDestroy() {}

  // ===== 基类提供的工具方法 =====

  // 设置状态并发布事件
  _setStatus(status, error = null) {
    const prev = this._status
    this._status = status
    this._error = error
    if (this._ctx) {
      this._ctx.bus.publish('connector:status', {
        id: this.id,
        status,
        prev,
        error: error ? error.message : null
      })
      this._ctx.logger.info(`[${this.id}] 状态: ${prev} → ${status}${error ? ' 错误: ' + error.message : ''}`)
    }
  }

  // 获取当前状态
  getStatus() {
    return {
      id: this.id,
      name: this.name,
      status: this._status,
      error: this._error ? this._error.message : null,
      manifest: this.constructor.manifest
    }
  }

  // 读取连接器配置（从 storage）
  async getConfig(key, defaultValue = null) {
    if (!this._ctx) return defaultValue
    return this._ctx.storage.settingGet(`connector.${this.id}.${key}`, defaultValue)
  }

  // 保存连接器配置（到 storage）
  async saveConfig(key, value) {
    if (!this._ctx) return false
    return this._ctx.storage.settingSet(`connector.${this.id}.${key}`, value)
  }
}

module.exports = { BaseConnector }
