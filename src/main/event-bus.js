const { EventEmitter } = require('events')
const { Logger } = require('./logger')

const logger = new Logger('event-bus')

class EventBus extends EventEmitter {
  constructor() {
    super()
    this.setMaxListeners(50)
    this._history = [] // 事件历史，最多保留200条
  }

  // 发布事件（带日志记录）
  publish(event, payload = {}) {
    const entry = {
      event,
      payload,
      ts: Date.now(),
      from: 'main'
    }
    this._record(entry)
    logger.info(`[bus] publish: ${event}`)
    this.emit(event, payload)
    this.emit('*', entry) // 通配符监听
  }

  // 记录历史
  _record(entry) {
    this._history.push(entry)
    if (this._history.length > 200) this._history.shift()
  }

  // 获取历史
  getHistory(limit = 50) {
    return this._history.slice(-limit)
  }

  // 清空历史
  clearHistory() {
    this._history = []
  }
}

// 单例
const bus = new EventBus()
module.exports = { bus }
