const { app } = require('electron')

app.whenReady().then(() => {
  try {
    const Database = require('better-sqlite3')
    const db = new Database(':memory:')
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)')
    db.prepare('INSERT INTO t VALUES (1, ?)').run('hello')
    const row = db.prepare('SELECT * FROM t').get()
    console.log('✅ better-sqlite3 in Electron OK:', JSON.stringify(row))
  } catch(e) {
    console.error('❌ better-sqlite3 失败:', e.message)
  }
  app.quit()
})

app.on('window-all-closed', () => app.quit())
