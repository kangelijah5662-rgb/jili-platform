const { app, BrowserWindow, ipcMain, session } = require('electron')
const path = require('path')
const { WindowManager } = require('./window-manager')
const { IpcHandler } = require('./ipc-handler')
const { Logger } = require('./logger')
const { pluginManager } = require('./plugin-manager')
const { storage } = require('./storage')
const { JiliBrain } = require('./lib/brain')
const { connectorManager } = require('./connector/connector-manager')

const logger = new Logger('main')
let windowManager = null

app.whenReady().then(() => {
  logger.info('积力底盘启动...')
  
  windowManager = new WindowManager()

  // 初始化数据库
  storage.init()

  // 初始化积力大脑
  logger.info('启动积力大脑 (Jili Brain)...')
  const brain = new JiliBrain({ 
    storage, 
    ai: { 
      chat: (messages) => ipcHandler.bus.publish('ai:chat:request', { messages }) 
    } 
  })
  global.jiliBrain = brain
  logger.info('积力大脑已在线')

  // 先注册所有 IPC handler
  logger.info('注册 IPC handlers...')
  const ipcHandler = new IpcHandler(windowManager)
  ipcHandler.register()
  logger.info('IPC handlers 注册完成')

  // 加载所有插件
  logger.info('加载插件...')
  pluginManager.loadAll()
  logger.info('插件加载完成')

  // 加载所有连接器
  logger.info('加载连接器...')
  connectorManager.loadAll()
  logger.info('连接器加载完成')

  // 创建窗口
  logger.info('创建主窗口...')
  windowManager.createMainWindow()
  
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      windowManager.createMainWindow()
    }
  })
  
  logger.info('积力底盘就绪 ✓')
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  storage.close()
})

app.on('render-process-gone', (event, webContents, details) => {
  logger.error('渲染进程崩溃', details)
})

process.on('uncaughtException', (err) => {
  logger.error('主进程未捕获异常', err)
})
