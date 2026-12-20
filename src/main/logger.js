const fs = require('fs')
const path = require('path')
const { app } = require('electron')

class Logger {
  constructor(tag) {
    this.tag = tag
  }

  _write(level, message, extra) {
    const ts = new Date().toISOString()
    const extraStr = extra ? ' ' + JSON.stringify(extra) : ''
    const line = `[${ts}] [${level.toUpperCase()}] [${this.tag}] ${message}${extraStr}`
    console.log(line)
    // 后续可追加写入文件
  }

  info(msg, extra) { this._write('info', msg, extra) }
  warn(msg, extra) { this._write('warn', msg, extra) }
  error(msg, extra) { this._write('error', msg, extra) }
  debug(msg, extra) { this._write('debug', msg, extra) }
}

module.exports = { Logger }
