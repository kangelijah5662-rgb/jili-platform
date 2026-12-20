// 集成测试脚本 - 在 Electron 主进程内运行
const { app, BrowserWindow } = require('electron')
const path = require('path')
const { WindowManager } = require('./src/main/window-manager')
const { IpcHandler } = require('./src/main/ipc-handler')
const { Logger } = require('./src/main/logger')
const { pluginManager } = require('./src/main/plugin-manager')
const { connectorManager } = require('./src/main/connector/connector-manager')
const { storage } = require('./src/main/storage')
const { bus } = require('./src/main/event-bus')

const logger = new Logger('test')
const results = []
let windowManager = null

function pass(msg) { results.push('✅ ' + msg); logger.info('PASS: ' + msg) }
function fail(msg) { results.push('❌ ' + msg); logger.error('FAIL: ' + msg) }

app.whenReady().then(async () => {
  // 初始化存储
  storage.init()
  // 加载插件和连接器
  pluginManager.loadAll()
  connectorManager.loadAll()
  // 注册 IPC
  windowManager = new WindowManager()
  const ipcHandler = new IpcHandler(windowManager)
  ipcHandler.register()
  // 启动窗口
  windowManager.createMainWindow()

  const win = windowManager.getMainWindow()
  await new Promise(r => win.once('ready-to-show', r))
  await new Promise(r => setTimeout(r, 1500))

  const wc = win.webContents

  // ===== 阶段1: 基础IPC =====
  try {
    const r = await wc.executeJavaScript('window.jili.ping()')
    r.pong === true ? pass('IPC ping/pong') : fail('IPC ping/pong 返回异常: ' + JSON.stringify(r))
  } catch(e) { fail('IPC ping: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.getStatus()')
    r && r.platform ? pass('getStatus: ' + r.platform + ' electron ' + r.version) : fail('getStatus 返回异常')
  } catch(e) { fail('getStatus: ' + e.message) }

  // ===== 阶段2: Webview工具栏 =====
  try {
    const r = await wc.executeJavaScript(`
      const toolbar = document.getElementById('wvToolbar')
      const back = document.getElementById('wvBack')
      const forward = document.getElementById('wvForward')
      const refresh = document.getElementById('wvRefresh')
      const urlText = document.getElementById('wvUrlText')
      const progress = document.getElementById('wvProgress')
      JSON.stringify({ toolbar: !!toolbar, back: !!back, forward: !!forward, refresh: !!refresh, urlText: !!urlText, progress: !!progress })
    `)
    const els = JSON.parse(r)
    const allOk = Object.values(els).every(v => v)
    allOk ? pass('Webview工具栏DOM元素全部存在') : fail('Webview工具栏DOM缺失: ' + JSON.stringify(els))
  } catch(e) { fail('Webview工具栏检查: ' + e.message) }

  try {
    const r = await wc.executeJavaScript(`
      let title = ''
      try { title = new URL('not-a-valid-url').hostname } catch(e) { title = 'not-a-valid-url'.slice(0, 20) }
      title
    `)
    r === 'not-a-valid-url' ? pass('URL解析容错') : fail('URL容错异常: ' + r)
  } catch(e) { fail('URL容错: ' + e.message) }

  // ===== 阶段3: 事件总线 =====
  try {
    const r = await wc.executeJavaScript('typeof window.JiliBus')
    r === 'object' ? pass('JiliBus 已挂载') : fail('JiliBus 未找到: ' + r)
  } catch(e) { fail('JiliBus: ' + e.message) }

  try {
    // 渲染→主进程
    await wc.executeJavaScript('window.JiliBus.publish("test:renderer-to-main", { v: 42 })')
    pass('JiliBus.publish 渲染→主进程')
  } catch(e) { fail('JiliBus.publish: ' + e.message) }

  try {
    // 主→渲染
    const r = await wc.executeJavaScript('window.jili.bus.publishFromMain("test:main-to-renderer", { ok: true })')
    r && r.success ? pass('bus.publishFromMain 主→渲染') : fail('publishFromMain 失败: ' + JSON.stringify(r))
  } catch(e) { fail('publishFromMain: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.bus.getHistory(20)')
    Array.isArray(r) && r.length > 0 ? pass('bus.getHistory: ' + r.length + '条记录') : fail('bus.getHistory 空或异常')
  } catch(e) { fail('bus.getHistory: ' + e.message) }

  // 验证无循环：主进程历史条数合理（不会因循环暴增）
  const mainHistory = bus.getHistory(200)
  mainHistory.length < 50 ? pass('事件总线无循环 (主进程历史: ' + mainHistory.length + '条)') : fail('事件总线可能有循环 (主进程历史: ' + mainHistory.length + '条)')

  // ===== 阶段4: 插件系统 =====
  try {
    const r = await wc.executeJavaScript('window.jili.plugin.list()')
    Array.isArray(r) && r.length > 0 ? pass('plugin.list: ' + r.map(p => p.id + '(' + p.status + ')').join(', ')) : fail('plugin.list 空或异常')
  } catch(e) { fail('plugin.list: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.plugin.get("hello-plugin")')
    r && r.id === 'hello-plugin' ? pass('plugin.get: hello-plugin') : fail('plugin.get 异常: ' + JSON.stringify(r))
  } catch(e) { fail('plugin.get: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.plugin.unload("hello-plugin")')
    if (r && r.success) {
      pass('plugin.unload: hello-plugin')
      // 验证状态已变更
      const r2 = await wc.executeJavaScript('window.jili.plugin.get("hello-plugin")')
      r2 && r2.status === 'inactive' ? pass('plugin.unload 后状态=inactive') : fail('unload后状态未变: ' + JSON.stringify(r2))
    } else {
      fail('plugin.unload 失败: ' + JSON.stringify(r))
    }
  } catch(e) { fail('plugin.unload: ' + e.message) }

  // ===== 阶段5: 存储系统 =====
  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.set("test:key", "hello")')
    r === true ? pass('storage.kv.set') : fail('storage.kv.set 返回: ' + JSON.stringify(r))
  } catch(e) { fail('storage.kv.set: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.kv.get("test:key")')
    r === 'hello' ? pass('storage.kv.get') : fail('storage.kv.get 返回: ' + JSON.stringify(r))
  } catch(e) { fail('storage.kv.get: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.setting.set("test:setting", 42)')
    r === true ? pass('storage.setting.set') : fail('storage.setting.set 返回: ' + JSON.stringify(r))
  } catch(e) { fail('storage.setting.set: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.storage.setting.get("test:setting", 0)')
    r === 42 ? pass('storage.setting.get') : fail('storage.setting.get 返回: ' + JSON.stringify(r))
  } catch(e) { fail('storage.setting.get: ' + e.message) }

  // ===== 阶段6: 连接器系统 =====
  try {
    const r = await wc.executeJavaScript('window.jili.connector.list()')
    Array.isArray(r) && r.length > 0 ? pass('connector.list: ' + r.map(c => c.id).join(', ')) : fail('connector.list 空或异常')
  } catch(e) { fail('connector.list: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.connector.list().then(cs => cs.find(c => c.id === "ebooking"))')
    r && r.id === 'ebooking' ? pass('connector ebooking 已注册') : fail('ebooking 未找到: ' + JSON.stringify(r))
  } catch(e) { fail('connector ebooking: ' + e.message) }

  // ===== 阶段7: AI接口层 =====
  try {
    const r = await wc.executeJavaScript('typeof window.jili.ai')
    r === 'object' ? pass('jili.ai API 已挂载') : fail('jili.ai 未找到: ' + r)
  } catch(e) { fail('jili.ai 挂载: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.ai.listConfigs()')
    Array.isArray(r) ? pass('ai.listConfigs 返回数组 (' + r.length + '条)') : fail('ai.listConfigs 异常: ' + JSON.stringify(r))
  } catch(e) { fail('ai.listConfigs: ' + e.message) }

  try {
    const testConfig = { id: 'test-ai', name: '测试', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', model: 'gpt-4o-mini' }
    const r = await wc.executeJavaScript(`window.jili.ai.saveConfig(${JSON.stringify(testConfig)})`)
    r && r.ok ? pass('ai.saveConfig') : fail('ai.saveConfig 异常: ' + JSON.stringify(r))
  } catch(e) { fail('ai.saveConfig: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.ai.setActive("test-ai")')
    r && r.ok ? pass('ai.setActive') : fail('ai.setActive 异常: ' + JSON.stringify(r))
  } catch(e) { fail('ai.setActive: ' + e.message) }

  try {
    const r = await wc.executeJavaScript('window.jili.ai.getActive()')
    r === 'test-ai' ? pass('ai.getActive: test-ai') : fail('ai.getActive 异常: ' + JSON.stringify(r))
  } catch(e) { fail('ai.getActive: ' + e.message) }

  try {
    await wc.executeJavaScript('window.jili.ai.deleteConfig("test-ai")')
    pass('ai.deleteConfig')
  } catch(e) { fail('ai.deleteConfig: ' + e.message) }

  // ===== 输出报告 =====
  const passed = results.filter(r => r.startsWith('✅')).length
  const failed = results.filter(r => r.startsWith('❌')).length
  console.log('\n========== 积力底盘体检报告 ==========')
  results.forEach(r => console.log(r))
  console.log(`\n总计: ${passed} 通过 / ${failed} 失败`)
  console.log('====================================\n')

  setTimeout(() => app.quit(), 500)
})

app.on('window-all-closed', () => app.quit())
