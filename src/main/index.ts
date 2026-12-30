import { resolve, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, net, protocol, screen, shell } from 'electron'
import type { GamePatch, KeysInput, KeysTestResult } from '../shared/types'
import { DEFAULT_CONFIG, dataDir, mediaDir } from './config'
import { openDatabase } from './db'
import { listAllTags, listGames, setMetaTerm, syncScan, updateGame } from './db/library'
import { closeDanglingSessions } from './db/sessions'
import { deleteSession, getPref, getStats, listSessions, setManualSeconds, setPref } from './db/stats'
import { keysStatus, loadKeys, saveKeys } from './keys'
import { GameLauncher } from './launcher'
import { MetadataService, type MetadataKeys } from './metadata'
import { HttpError } from './metadata/http'
import { igdbTest } from './metadata/igdb'
import { sgdbTest } from './metadata/steamgriddb'
import { scanLibrary } from './scanner'

// Mesmo diretório de dados do script `npm run scan`.
app.setPath('userData', dataDir())
app.setAppUserModelId('biblioteca-jogos')

// Um app só: clicar no atalho de novo traz a janela existente para frente.
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

// media://local/<id>/cover.jpg -> arquivo em mediaDir()
protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

let db: ReturnType<typeof openDatabase>
let launcher: GameLauncher
let metadata: MetadataService
let keys: MetadataKeys = { steamGridDb: null, igdb: null }
let win: BrowserWindow | null = null

const ICON = join(__dirname, '../../build/icon.png')

function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function createWindow(): void {
  // Cabe na tela; em telas menores que o tamanho ideal, abre maximizada.
  const area = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1440, area.width)
  const height = Math.min(900, area.height)
  win = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(1000, area.width),
    minHeight: Math.min(600, area.height),
    show: false,
    backgroundColor: '#0f1318',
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
  win.once('ready-to-show', () => {
    if (area.width < 1440 || area.height < 900) win?.maximize()
    win?.show()
  })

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
  const root = resolve(mediaDir())
  protocol.handle('media', (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
    const file = resolve(root, rel)
    if (!file.startsWith(root + sep)) return new Response('proibido', { status: 403 })
    return net.fetch(pathToFileURL(file).toString())
  })

  db = openDatabase()
  closeDanglingSessions(db)
  keys = loadKeys(db)

  metadata = new MetadataService(db, () => keys, (gameId) => send('game:updated', gameId))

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

  // Biblioteca
  ipcMain.handle('library:list', () => listGames(db))
  ipcMain.handle('library:get', (_e, id: number) => listGames(db, id)[0] ?? null)
  ipcMain.handle('library:tags', () => listAllTags(db))
  ipcMain.handle('library:scan', async () => {
    const report = await scanLibrary(DEFAULT_CONFIG)
    const sync = syncScan(db, report)
    metadata.enqueueMissing()
    return { report, sync }
  })

  // Jogo
  ipcMain.handle('game:launch', async (_e, gameId: number) => {
    try {
      await launcher.launch(gameId)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('game:running', () => launcher.runningIds())
  ipcMain.handle('game:update', (_e, gameId: number, patch: GamePatch) => {
    updateGame(db, gameId, patch)
    return listGames(db, gameId)[0] ?? null
  })
  ipcMain.handle('game:refetch', (_e, gameId: number, term: string | null) => {
    setMetaTerm(db, gameId, term)
    metadata.enqueue(gameId)
  })
  ipcMain.handle('game:openFolder', (_e, gameId: number) => {
    const g = listGames(db, gameId)[0]
    if (!g) return
    if (g.platform === 'pc') void shell.openPath(g.sourcePath)
    else shell.showItemInFolder(g.sourcePath)
  })

  // Sessões e estatísticas
  ipcMain.handle('stats:get', () => getStats(db))
  ipcMain.handle('sessions:list', (_e, gameId: number) => listSessions(db, gameId))
  ipcMain.handle('sessions:setManual', (_e, gameId: number, seconds: number) => {
    setManualSeconds(db, gameId, Math.max(0, Math.min(seconds, 100_000 * 3600)))
    return listGames(db, gameId)[0] ?? null
  })
  ipcMain.handle('sessions:delete', (_e, sessionId: number, gameId: number) => {
    deleteSession(db, sessionId)
    return listGames(db, gameId)[0] ?? null
  })

  // Preferências (não secretas)
  ipcMain.handle('prefs:get', (_e, key: string) => getPref(db, key))
  ipcMain.handle('prefs:set', (_e, key: string, value: string) => setPref(db, key, value))

  // Chaves das APIs
  ipcMain.handle('keys:status', () => keysStatus(keys))
  ipcMain.handle('keys:save', async (_e, input: KeysInput): Promise<KeysTestResult> => {
    saveKeys(db, input)
    keys = loadKeys(db)
    const result: KeysTestResult = { steamGridDb: 'missing', igdb: 'missing', queued: 0 }
    const explain = (e: Error): string =>
      e instanceof HttpError && [400, 401, 403].includes(e.status)
        ? 'chave recusada pelo serviço. Confira se copiou inteira.'
        : `não foi possível testar agora (${e.message}).`
    // Chave recusada não fica salva, para não voltar como "configurada" na próxima abertura.
    if (keys.steamGridDb) {
      result.steamGridDb = await sgdbTest(keys.steamGridDb).then(() => 'ok', explain)
      if (result.steamGridDb !== 'ok') {
        keys.steamGridDb = null
        saveKeys(db, { steamGridDb: '' })
      }
    }
    if (keys.igdb) {
      result.igdb = await igdbTest(keys.igdb).then(() => 'ok', explain)
      if (result.igdb !== 'ok') {
        keys.igdb = null
        saveKeys(db, { igdbClientId: '', igdbClientSecret: '' })
      }
    }
    result.queued = metadata.enqueueMissing()
    return result
  })
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })

  createWindow()
  metadata.enqueueMissing()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  launcher?.shutdown()
  db?.close()
  app.quit()
})
