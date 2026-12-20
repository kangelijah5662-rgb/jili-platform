const path = require('path')
const fs = require('fs')
const { ipcMain } = require('electron')
const { Logger } = require('./logger')
const { bus } = require('./event-bus')
const { storage } = require('./storage')
const { aiManager } = require('./ai/ai-manager')

const logger = new Logger('plugin-manager')

class PluginManager {
  constructor() {
    this._registry = {} // { pluginId: { manifest, module, status } }
    this._ipcHandlers = new Map()
    this._pluginDirs = [
      path.join(__dirname, '../../skills'),
      path.join(__dirname, '../plugins')
    ]
  }

  // 扫描并加载所有插件
  loadAll() {
    this._pluginDirs.forEach(baseDir => {
      if (!fs.existsSync(baseDir)) {
        logger.info(`插件目录不存在，跳过: ${baseDir}`)
        return
      }

      const dirs = fs.readdirSync(baseDir).filter(f => {
        if (f.startsWith('.')) return false
        if (f.includes('.bak')) return false
        if (f.includes('.audit')) return false
        return fs.statSync(path.join(baseDir, f)).isDirectory()
      })

      dirs.forEach(dir => {
        try {
          this.load(path.join(baseDir, dir))
        } catch (e) {
          logger.error(`加载插件失败: ${dir}`, e.message)
        }
      })
    })

    logger.info(`已加载 ${Object.keys(this._registry).length} 个插件`)
  }

  // 加载单个插件
  load(pluginPath) {
    const pkg = require(path.join(pluginPath, 'index.js'))
    const { manifest } = pkg
    if (!manifest || !manifest.id) throw new Error('插件缺少 manifest.id')

    if (this._registry[manifest.id]) {
      const existing = this._registry[manifest.id]
      if (existing.status === 'active') {
        logger.info(`插件已存在，跳过: ${manifest.id}`)
        return existing
      }
      return this.enable(manifest.id)
    }

    const activate = pkg.activate || pkg.register
    const deactivate = pkg.deactivate || pkg.unregister
    if (typeof activate !== 'function') {
      throw new Error('插件缺少 activate/register 入口')
    }

    const entry = {
      manifest,
      pluginPath,
      module: pkg,
      activate,
      deactivateHook: deactivate,
      ctx: null,
      cleanup: [],
      ipcChannels: new Set(),
      status: 'inactive',
      loadedAt: Date.now()
    }
    this._registry[manifest.id] = entry
    this._activateEntry(entry)

    bus.publish('plugin:loaded', { id: manifest.id, name: manifest.name })
    logger.info(`插件已激活: ${manifest.id} v${manifest.version}`)
    return entry
  }

  enable(pluginId) {
    const entry = this._registry[pluginId]
    if (!entry) throw new Error(`插件不存在: ${pluginId}`)
    if (entry.status === 'active') return entry

    this._activateEntry(entry)
    bus.publish('plugin:loaded', { id: pluginId, name: entry.manifest.name })
    logger.info(`插件已重新激活: ${pluginId}`)
    return entry
  }

  // 卸载插件
  unload(pluginId) {
    const entry = this._registry[pluginId]
    if (!entry) throw new Error(`插件不存在: ${pluginId}`)
    if (entry.status !== 'active') return

    try {
      if (typeof entry.deactivateHook === 'function') {
        entry.deactivateHook(entry.ctx)
      }
    } catch (e) {
      logger.error(`插件 deactivate 异常: ${pluginId}`, e.message)
    }

    entry.cleanup.forEach(fn => {
      try {
        fn()
      } catch (e) {
        logger.error(`插件清理异常: ${pluginId}`, e.message)
      }
    })
    entry.cleanup = []
    entry.ipcChannels.clear()
    entry.ctx = null

    entry.status = 'inactive'
    bus.publish('plugin:unloaded', { id: pluginId })
    logger.info(`插件已停用: ${pluginId}`)
  }

  // 获取注册表列表
  list() {
    return Object.values(this._registry).map(e => ({
      ...e.manifest,
      status: e.status,
      loadedAt: e.loadedAt
    }))
  }

  // 获取单个插件信息
  get(pluginId) {
    const entry = this._registry[pluginId]
    if (!entry) return null
    return { ...entry.manifest, status: entry.status, loadedAt: entry.loadedAt }
  }

  _activateEntry(entry) {
    entry.cleanup = []
    entry.ipcChannels = new Set()
    entry.ctx = this._createContext(entry)
    try {
      entry.activate(entry.ctx)
      entry.status = 'active'
    } catch (error) {
      entry.cleanup.forEach(fn => {
        try { fn() } catch (_) {}
      })
      entry.cleanup = []
      entry.ipcChannels.clear()
      entry.ctx = null
      entry.status = 'inactive'
      throw error
    }
  }

  _createContext(entry) {
    const trackedBus = {
      publish: (event, payload) => bus.publish(event, payload),
      on: (event, handler) => {
        bus.on(event, handler)
        entry.cleanup.push(() => bus.off(event, handler))
      },
      once: (event, handler) => {
        const wrapped = (...args) => {
          try { handler(...args) }
          finally { bus.off(event, wrapped) }
        }
        bus.on(event, wrapped)
        entry.cleanup.push(() => bus.off(event, wrapped))
      },
      off: (event, handler) => bus.off(event, handler)
    }

    const trackedIpc = {
      handle: (channel, handler) => {
        if (entry.ipcChannels.has(channel)) {
          ipcMain.removeHandler(channel)
          entry.ipcChannels.delete(channel)
        }
        ipcMain.handle(channel, handler)
        this._ipcHandlers.set(channel, handler)
        entry.ipcChannels.add(channel)
        entry.cleanup.push(() => {
          if (entry.ipcChannels.has(channel)) {
            ipcMain.removeHandler(channel)
            entry.ipcChannels.delete(channel)
          }
          if (this._ipcHandlers.get(channel) === handler) {
            this._ipcHandlers.delete(channel)
          }
        })
      },
      on: (channel, handler) => {
        ipcMain.on(channel, handler)
        entry.cleanup.push(() => ipcMain.off(channel, handler))
      },
      invoke: async (channel, payload = {}, event = {}) => {
        const handler = this._ipcHandlers.get(channel)
        if (typeof handler !== 'function') {
          throw new Error(`IPC handler 不存在: ${channel}`)
        }
        return handler(event, payload)
      }
    }

    return {
      manifest: entry.manifest,
      pluginPath: entry.pluginPath,
      bus: trackedBus,
      ipc: trackedIpc,
      ai: {
        chat: (opts = {}) => aiManager.chat(opts),
        ping: (configId) => aiManager.ping(configId),
        getActiveId: () => aiManager.getActiveId(),
        listConfigs: () => aiManager.listConfigs(),
      },
      storage,
      logger: new Logger(`plugin:${entry.manifest.id}`)
    }
  }
}

const pluginManager = new PluginManager()
module.exports = { pluginManager }
