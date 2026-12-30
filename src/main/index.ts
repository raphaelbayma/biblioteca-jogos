import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { DEFAULT_CONFIG, dataDir } from './config'
import { openDatabase } from './db'
import { listGames, syncScan } from './db/library'
import { closeDanglingSessions } from './db/sessions'
import { GameLauncher } from './launcher'
import { scanLibrary } from './scanner'

// Mesmo diretório de dados do script `npm run scan`.
app.setPath('userData', dataDir())
app.setAppUserModelId('biblioteca-jogos')

// Um app só: clicar no atalho de novo traz a janela existente para frente.
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let db: ReturnType<typeof openDatabase>
let launcher: GameLauncher
let win: BrowserWindow | null = null

const ICON = join(__dirname, '../../build/icon.png')

function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#11151c',
    title: 'Biblioteca de Jogos',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })
  win.on('closed', () => (win = null))

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(() => {
  db = openDatabase()
  closeDanglingSessions(db)

  launcher = new GameLauncher(db, DEFAULT_CONFIG, {
    onStart: (gameId) => {
      send('game:status', { gameId, running: true })
      win?.minimize()
    },
    onStop: (gameId, seconds) => {
      send('game:status', { gameId, running: false, seconds })
      if (win && launcher.runningIds().length === 0) {
        win.restore()
        win.focus()
      }
    }
  })

  ipcMain.handle('library:list', () => listGames(db))
  ipcMain.handle('library:scan', async () => {
    const report = await scanLibrary(DEFAULT_CONFIG)
    const sync = syncScan(db, report)
    return { report, sync }
  })
  ipcMain.handle('game:launch', async (_e, gameId: number) => {
    try {
      await launcher.launch(gameId)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('game:running', () => launcher.runningIds())

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  launcher?.shutdown()
  db?.close()
  app.quit()
})
