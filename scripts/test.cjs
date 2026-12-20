'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const electron = require('electron')

const root = path.resolve(__dirname, '..')
const suites = [
  'ai-reply', 'auto-reply-private', 'douyin-local-live-control',
  'douyin-product-seo', 'kb', 'kb-stress', 'meituan-report-plugin',
  'report-douyin', 'review-manager', 'scheduler', 'xhs-monitor', 'xhs-publisher'
]

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'jili-tests-'))
const failed = []
try {
  for (const dir of ['src', 'skills']) {
    fs.cpSync(path.join(root, dir), path.join(temp, dir), {
      recursive: true,
      filter: file => !['data', 'node_modules'].includes(path.basename(file))
    })
  }
  for (const suite of suites) {
    const file = 'test-' + suite + '.js'
    fs.copyFileSync(path.join(root, file), path.join(temp, file))
    const result = spawnSync(electron, [file], {
      cwd: temp, stdio: 'inherit', timeout: 60000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TMPDIR: temp, TMP: temp, TEMP: temp,
        NODE_PATH: [path.join(root, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter) }
    })
    if (result.status !== 0) {
      failed.push(suite)
      console.error(file, result.error || result.signal || result.status)
    }
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
console.log('通过 ' + (suites.length - failed.length) + '/' + suites.length + ' 组测试')
if (failed.length) {
  console.error('未通过', failed)
  process.exitCode = 1
}
