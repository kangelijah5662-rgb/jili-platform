const { BaseConnector } = require('../../main/connector/base-connector')

class EBookingConnector extends BaseConnector {
  // 连接器元信息
  static manifest = {
    id: 'ebooking',
    name: 'eBooking酒店后台',
    version: '1.0.0',
    description: '连接 eBooking 酒店管理后台，支持订单管理、评价回复等功能',
    author: '积力团队',
    type: 'connector',
    platform: 'ebooking',
    loginUrl: 'https://ebooking.trip.com/',
    icon: '🏨',
  }

  constructor(config = {}) {
    super(config)
    this._tabId = null       // 对应的 webview tabId
    this._sessionValid = false
  }

  async onInit() {
    // 读取上次保存的登录配置
    const savedUrl = await this.getConfig('loginUrl', EBookingConnector.manifest.loginUrl)
    this.config.loginUrl = savedUrl
    this._ctx.logger.info(`eBooking连接器初始化完成，登录URL: ${savedUrl}`)
  }

  // 连接：通知渲染进程打开 webview
  async connect() {
    this._setStatus('connecting')
    try {
      const loginUrl = this.config.loginUrl || EBookingConnector.manifest.loginUrl
      // 发布事件，让渲染进程打开对应 tab
      this._ctx.bus.publish('connector:open-tab', {
        connectorId: this.id,
        url: loginUrl,
        title: EBookingConnector.manifest.name
      })
      this._setStatus('connected')
      await this.saveConfig('lastConnected', Date.now())
      return this.getStatus()
    } catch(e) {
      this._setStatus('error', e)
      throw e
    }
  }

  // 断开连接
  async disconnect() {
    this._setStatus('disconnected')
    // 发布事件，渲染进程可选择关闭对应 tab
    this._ctx.bus.publish('connector:close-tab', {
      connectorId: this.id
    })
    this._sessionValid = false
    return this.getStatus()
  }

  // 健康检查
  async healthCheck() {
    // 基础检查：状态是否为 connected
    if (this._status !== 'connected') return false
    // 发布检查事件（渲染层可以做更深度的页面检查）
    this._ctx.bus.publish('connector:health-check', { connectorId: this.id })
    return true
  }

  async onDestroy() {
    if (this._status === 'connected') {
      await this.disconnect().catch(() => {})
    }
    this._ctx.logger.info('eBooking连接器已销毁')
  }
}

module.exports = EBookingConnector
