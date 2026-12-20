const { BrowserWindow, screen } = require('electron')
const path = require('path')
const { Logger } = require('./logger')

const logger = new Logger('window-manager')

class WindowManager {
  constructor() {
    this.mainWindow = null
  }

  createMainWindow() {
    const { width, height } = screen.getPrimaryDisplay().workAreaSize
    
    this.mainWindow = new BrowserWindow({
      width: Math.min(1400, width),
      height: Math.min(900, height),
      minWidth: 1100,
      minHeight: 700,
      title: '积力智能运营系统',
      backgroundColor: '#1a1a2e',
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        nodeIntegration: false,
        contextIsolation: true,
        webviewTag: true,        // 允许 <webview> 标签
        sandbox: false
      },
      show: false
    })

    this.mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
    
    this.mainWindow.once('ready-to-show', () => {
      this.mainWindow.show()
      logger.info('主窗口已显示')
    })

    this.mainWindow.on('closed', () => {
      this.mainWindow = null
    })

    // 开发时打开DevTools
    if (process.env.NODE_ENV === 'development') {
      this.mainWindow.webContents.openDevTools()
    }

    return this.mainWindow
  }

  getMainWindow() {
    return this.mainWindow
  }
}

module.exports = { WindowManager }
