const { ipcMain, dialog, Menu, MenuItem, clipboard } = require('electron')
const { Logger } = require('./logger')
const { bus } = require('./event-bus')
const { pluginManager } = require('./plugin-manager')
const { storage } = require('./storage')
const { connectorManager } = require('./connector/connector-manager')
const { aiManager } = require('./ai/ai-manager')

const logger = new Logger('ipc')

class IpcHandler {
  constructor(windowManager) {
    this.windowManager = windowManager
  }

  register() {
    // 渲染进程请求打开URL
    ipcMain.handle('webview:open', async (event, { tabId, url, partition }) => {
      logger.info(`打开webview: tabId=${tabId} url=${url}`)
      return { success: true }
    })

    // 渲染进程发来的日志
    ipcMain.on('log', (event, { level, tag, message }) => {
      logger[level]?.(`[renderer:${tag}] ${message}`)
    })

    // 弹出URL输入框
    ipcMain.handle('dialog:input-url', async (event) => {
      const win = this.windowManager.getMainWindow()
      const result = await dialog.showInputBox ? dialog.showInputBox(win, { message: '输入后台URL' }) : null
      // Electron没有showInputBox，用自定义输入窗口
      return null
    })

    // webview 右键菜单
    ipcMain.handle('webview:context-menu', async (event, { url, pageURL, hasSelection, selectionText }) => {
      const win = this.windowManager.getMainWindow()
      const menu = new Menu()

      menu.append(new MenuItem({
        label: '刷新页面',
        click: () => { win.webContents.send('webview:cmd', { cmd: 'reload' }) }
      }))

      menu.append(new MenuItem({ type: 'separator' }))

      if (hasSelection && selectionText) {
        menu.append(new MenuItem({
          label: `复制 "${selectionText.slice(0, 20)}${selectionText.length > 20 ? '...' : ''}"`,
          click: () => { clipboard.writeText(selectionText) }
        }))
      }

      menu.append(new MenuItem({
        label: '复制当前URL',
        click: () => { clipboard.writeText(pageURL || url || '') }
      }))

      menu.append(new MenuItem({ type: 'separator' }))

      menu.append(new MenuItem({
        label: '截图',
        click: () => { win.webContents.send('webview:cmd', { cmd: 'screenshot' }) }
      }))

      menu.popup({ window: win })
      logger.info(`右键菜单弹出: ${pageURL}`)
      return { success: true }
    })

    // 事件总线：渲染→主进程
    ipcMain.on('bus:publish', (event, { name, payload }) => {
      logger.info(`[bus] renderer→main: ${name}`)
      bus._record({ event: name, payload, ts: Date.now(), from: 'renderer' })
      bus.emit(name, payload)
      bus.emit('*', { event: name, payload, ts: Date.now(), from: 'renderer' })
    })

    // 事件总线：主进程→渲染进程（广播，只注册一次）
    if (!this._busListenerRegistered) {
      this._busListenerRegistered = true
      bus.on('*', (entry) => {
        // 只广播主进程发布的事件，不回传渲染进程事件（避免循环）
        if (entry.from !== 'renderer') {
          const win = this.windowManager.getMainWindow()
          if (win && !win.isDestroyed()) {
            win.webContents.send('bus:event', entry)
          }
        }
      })
    }

    // 获取事件历史
    ipcMain.handle('bus:history', async (event, { limit } = {}) => {
      return bus.getHistory(limit || 50)
    })

    // 主进程发布测试事件（供调试）
    ipcMain.handle('bus:publish-main', async (event, { name, payload }) => {
      bus.publish(name, payload)
      return { success: true }
    })

    // 心跳检测
    ipcMain.handle('ping', async () => {
      return { pong: true, ts: Date.now() }
    })

    // 插件管理
    ipcMain.handle('plugin:list', async () => {
      return pluginManager.list()
    })

    ipcMain.handle('plugin:get', async (event, { id }) => {
      return pluginManager.get(id)
    })

    ipcMain.handle('plugin:load', async (event, { id }) => {
      try {
        pluginManager.enable(id)
        return { success: true }
      } catch (e) {
        return { success: false, error: e.message }
      }
    })

    ipcMain.handle('plugin:unload', async (event, { id }) => {
      try {
        pluginManager.unload(id)
        return { success: true }
      } catch (e) {
        return { success: false, error: e.message }
      }
    })

    // ===== 连接器管理 =====
    ipcMain.handle('connector:list', async () => connectorManager.list())

    ipcMain.handle('connector:status', async (e, { id }) => connectorManager.getStatus(id))

    ipcMain.handle('connector:connect', async (e, { id }) => {
      try {
        return await connectorManager.connect(id)
      } catch(err) {
        return { id, status: 'error', error: err.message }
      }
    })

    ipcMain.handle('connector:disconnect', async (e, { id }) => {
      try {
        return await connectorManager.disconnect(id)
      } catch(err) {
        return { id, status: 'error', error: err.message }
      }
    })

    ipcMain.handle('connector:health-check', async (e, { id }) => {
      try {
        return await connectorManager.healthCheck(id)
      } catch(err) {
        return { id, healthy: false, error: err.message }
      }
    })

    // ===== KV 存储 =====
    ipcMain.handle('storage:kv:get', async (e, { key }) => storage.kvGet(key))
    ipcMain.handle('storage:kv:set', async (e, { key, value }) => storage.kvSet(key, value))
    ipcMain.handle('storage:kv:del', async (e, { key }) => storage.kvDel(key))
    ipcMain.handle('storage:kv:all', async () => storage.kvAll())
    ipcMain.handle('storage:kv:keys', async () => storage.kvKeys())

    // ===== 设置持久化 =====
    ipcMain.handle('storage:setting:get', async (e, { key, defaultValue }) => storage.settingGet(key, defaultValue))
    ipcMain.handle('storage:setting:set', async (e, { key, value }) => storage.settingSet(key, value))
    ipcMain.handle('storage:setting:all', async () => storage.settingGetAll())

    // 获取系统状态
    ipcMain.handle('system:status', async () => {
      return {
        platform: process.platform,
        version: process.versions.electron,
        uptime: process.uptime()
      }
    })

    // ===== AI 接口 =====
    ipcMain.handle('ai:configs:list', async () => aiManager.listConfigs())
    ipcMain.handle('ai:configs:save', async (e, config) => aiManager.saveConfig(config))
    ipcMain.handle('ai:configs:delete', async (e, { configId }) => aiManager.deleteConfig(configId))
    ipcMain.handle('ai:configs:setActive', async (e, { configId }) => aiManager.setActive(configId))
    ipcMain.handle('ai:configs:getActive', async () => aiManager.getActiveId())
    ipcMain.handle('ai:ping', async (e, { configId }) => aiManager.ping(configId))
    ipcMain.handle('ai:chat', async (e, opts) => {
      try { return await aiManager.chat(opts) }
      catch (err) { return { error: err.message } }
    })

    logger.info('IPC通道已注册')
  }
}

module.exports = { IpcHandler }
