/**
 * AI Manager — 管理多个 AI 配置预设，提供统一调用入口
 */
const { AiClient } = require('./ai-client')
const { storage } = require('../storage')
const { Logger } = require('../logger')

const logger = new Logger('ai-manager')

const STORAGE_KEY = 'ai.configs'
const ACTIVE_KEY  = 'ai.active'

class AiManager {
  constructor() {
    this._clients = {} // { configId: AiClient }
  }

  // ===== 配置管理 =====

  /** 获取所有配置（不含 apiKey 明文，用 *** 遮蔽） */
  listConfigs() {
    const configs = this._loadConfigs()
    return configs.map(c => ({
      ...c,
      apiKey: c.apiKey ? c.apiKey.slice(0, 4) + '****' : ''
    }))
  }

  /** 保存/更新一个配置 */
  saveConfig(config) {
    if (!config.id) throw new Error('配置缺少 id')
    if (!config.baseUrl) throw new Error('配置缺少 baseUrl')
    const configs = this._loadConfigs()
    const idx = configs.findIndex(c => c.id === config.id)
    if (idx >= 0) {
      // 如果 apiKey 传的是 ****，保留原来的
      if (config.apiKey && config.apiKey.includes('****')) {
        config.apiKey = configs[idx].apiKey
      }
      configs[idx] = { ...configs[idx], ...config }
    } else {
      configs.push(config)
    }
    this._saveConfigs(configs)
    // 重建客户端缓存
    delete this._clients[config.id]
    logger.info(`配置已保存: ${config.id} (${config.name})`)
    return { ok: true }
  }

  /** 删除一个配置 */
  deleteConfig(configId) {
    const configs = this._loadConfigs().filter(c => c.id !== configId)
    this._saveConfigs(configs)
    delete this._clients[configId]
    logger.info(`配置已删除: ${configId}`)
    return { ok: true }
  }

  /** 设置当前激活配置 */
  setActive(configId) {
    storage.settingSet(ACTIVE_KEY, configId)
    logger.info(`激活配置: ${configId}`)
    return { ok: true }
  }

  /** 获取当前激活配置 id */
  getActiveId() {
    return storage.settingGet(ACTIVE_KEY, null)
  }

  // ===== 调用 =====

  /**
   * 用指定配置（或激活配置）发起 chat
   * @param {Object} opts - 同 AiClient.chat，额外支持 configId
   */
  async chat(opts = {}) {
    const configId = opts.configId || this.getActiveId()
    if (!configId) throw new Error('未设置 AI 配置，请先在设置页配置 API')
    const client = this._getClient(configId)
    return client.chat(opts)
  }

  /**
   * 测试指定配置连通性
   */
  async ping(configId) {
    const client = this._getClient(configId)
    return client.ping()
  }

  // ===== 内部 =====

  _getClient(configId) {
    if (!this._clients[configId]) {
      const configs = this._loadConfigs()
      const config = configs.find(c => c.id === configId)
      if (!config) throw new Error(`AI配置不存在: ${configId}`)
      this._clients[configId] = new AiClient(config)
    }
    return this._clients[configId]
  }

  _loadConfigs() {
    return storage.settingGet(STORAGE_KEY, [])
  }

  _saveConfigs(configs) {
    storage.settingSet(STORAGE_KEY, configs)
  }
}

const aiManager = new AiManager()
module.exports = { aiManager }
