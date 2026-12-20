// 渲染进程事件总线
// 轻量 pub/sub，支持通配符 '*'
const RendererEventBus = (() => {
  const _listeners = {} // { event: [fn, ...] }
  const _history = []  // 最多200条

  function _record(entry) {
    _history.push(entry)
    if (_history.length > 200) _history.shift()
  }

  function on(event, fn) {
    if (!_listeners[event]) _listeners[event] = []
    _listeners[event].push(fn)
  }

  function off(event, fn) {
    if (!_listeners[event]) return
    _listeners[event] = _listeners[event].filter(f => f !== fn)
  }

  function publish(event, payload = {}, from = 'renderer') {
    const entry = { event, payload, ts: Date.now(), from }
    _record(entry)

    // 本地派发
    ;(_listeners[event] || []).forEach(fn => fn(payload, entry))
    ;(_listeners['*'] || []).forEach(fn => fn(payload, entry))

    // 同步到主进程
    if (window.jili && window.jili.bus && typeof window.jili.bus.publish === 'function') {
      window.jili.bus.publish(event, payload)
    }
  }

  function getHistory(limit = 50) {
    return _history.slice(-limit)
  }

  function clearHistory() {
    _history.length = 0
  }

  return { on, off, publish, getHistory, clearHistory, _listeners }
})()

window.JiliBus = RendererEventBus
