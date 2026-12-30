import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { DEFAULT_CONFIG, dataDir } from './config'
import { openDatabase } from './db'
import { listGames, syncScan } from './db/library'
import { scanLibrary } from './scanner'

// Mesmo diretório de dados do script `npm run scan`.
app.setPath('userData', dataDir())

let db: ReturnType<typeof openDatabase>

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#11151c',
    title: 'Biblioteca de Jogos',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  db = openDatabase()

  ipcMain.handle('library:list', () => listGames(db))
  ipcMain.handle('library:scan', async () => {
    const report = await scanLibrary(DEFAULT_CONFIG)
    const sync = syncScan(db, report)
    return { report, sync }
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  db?.close()
  app.quit()
})
