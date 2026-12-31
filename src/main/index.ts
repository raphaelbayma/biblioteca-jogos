import { resolve, join, sep } from 'node:path'
import { evaluate, setShowcase, writeGoals } from './achievements'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, net, protocol, screen, shell } from 'electron'
import { PLATFORM_LABELS, type EmulatorChoice, type EmulatorInfo, type GamePatch, type Goals, type KeysInput, type KeysTestResult, type PlatformId } from '../shared/types'
import { DiscordPresence } from './discord'
import { Privacy } from './privacy'
import { SavesService } from './saves'
import { clearDismissed, dismissSuggestion, getSuggestions } from './suggestions'
import { DEFAULT_CONFIG, RETROARCH, dataDir, mediaDir } from './config'
import { openDatabase } from './db'
import { listAllTags, listGames, setMetaTerm, syncScan, updateGame } from './db/library'
import { closeDanglingSessions } from './db/sessions'
import { deleteSession, getPref, getStats, listSessions, setManualSeconds, setPref } from './db/stats'
import { keysStatus, loadKeys, saveKeys } from './keys'
import { GameLauncher, resolveEmulator, resolveRetroArch } from './launcher'
import { spawn } from 'node:child_process'
import { MetadataService, type MetadataKeys } from './metadata'
import { HttpError } from './metadata/http'
import { igdbTest } from './metadata/igdb'
import { sgdbTest } from './metadata/steamgriddb'
import { scanLibrary } from './scanner'
import { RetroAchievements } from './retroachievements'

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

/**
 * Uma única vez: jogos de console com capa de caixa (libretro) voltam para a fila, agora que a capa
 * vertical 600x900 do SteamGridDB tem preferência. Só roda com a chave do SteamGridDB configurada.
 */
function requeueBoxCovers(): void {
  if (!keys.steamGridDb || getPref(db, 'covers.vertical') === '1') return
  db.prepare(`UPDATE games SET meta_status = 'pending' WHERE platform <> 'pc' AND cover_source = 'libretro'`).run()
  setPref(db, 'covers.vertical', '1')
}
let keys: MetadataKeys = { steamGridDb: null, igdb: null }
let win: BrowserWindow | null = null
let saves: SavesService
let privacy: Privacy
let ra: RetroAchievements
let lockTimer: NodeJS.Timeout | null = null
const AUTO_LOCK_MS = 10 * 60 * 1000

/** Com a pasta de ocultos trancada, jogos ocultos não saem do processo principal. */
function visible<T extends { hidden: boolean }>(list: T[]): T[] {
  return privacy.isLocked() ? list.filter((g) => !g.hidden) : list
}
const discord = new DiscordPresence()

/** Application ID do Discord: o do usuário, se ele configurou um. */
function discordClientId(): string | null {
  if (getPref(db, 'discord.enabled') !== '1') return null
  const id = getPref(db, 'discord.clientId')?.trim()
  return id && /^\d{15,25}$/.test(id) ? id : null
}

/**
 * Jogo mostrado no Discord. Guarda o início (para o "jogando há…" não zerar a cada atualização) e,
 * nos jogos de GBA/DS reconhecidos, o progresso do RetroAchievements, conferido a cada 3 minutos.
 */
interface PresenceRa {
  earned: number
  total: number
  badge: string | null
  lastTitle: string | null
  url: string
}
let presence: { gameId: number; startedAt: number; ra: PresenceRa | null; timer: NodeJS.Timeout | null } | null = null
const RA_PRESENCE_POLL_MS = 3 * 60 * 1000

function stopPresence(): void {
  if (presence?.timer) clearTimeout(presence.timer)
  presence = null
}

type PresenceGame = { title: string; platform: PlatformId; cover_remote: string | null; source_path: string; raw_name: string }

function showPresence(gameId: number, refreshRa = true): void {
  const clientId = discordClientId()
  if (!clientId) return
  const g = db.prepare('SELECT title, platform, cover_remote, source_path, raw_name FROM games WHERE id = ? AND hidden = 0').get(gameId) as
    | PresenceGame
    | undefined
  if (!g) return
  if (presence?.gameId !== gameId) {
    stopPresence()
    presence = { gameId, startedAt: Date.now(), ra: null, timer: null }
  }
  const showRa = getPref(db, 'discord.ra') !== '0'
  const r = showRa ? presence.ra : null
  void discord.set(clientId, {
    details: g.title,
    state: r ? `${PLATFORM_LABELS[g.platform]} · 🏆 ${r.earned} de ${r.total} conquistas` : PLATFORM_LABELS[g.platform],
    startedAt: presence.startedAt,
    largeImage: g.cover_remote,
    largeText: g.title,
    smallImage: r?.badge ?? null,
    smallText: r?.lastTitle ? `Última conquista: ${r.lastTitle}` : undefined,
    buttons: r ? [{ label: 'Conquistas no RetroAchievements', url: r.url }] : undefined
  })
  if (refreshRa && showRa && (g.platform === 'gba' || g.platform === 'nds')) void refreshPresenceRa(gameId, g, false)
}

async function refreshPresenceRa(gameId: number, g: PresenceGame, force: boolean): Promise<void> {
  if (presence?.timer) clearTimeout(presence.timer)
  if (getPref(db, 'discord.ra') === '0' || !discordClientId()) return
  const p = await ra.gameProgress({ id: gameId, platform: g.platform, source_path: g.source_path, titles: [g.title, g.raw_name] }, force)
  if (presence?.gameId !== gameId) return
  if (p.state !== 'ok' || p.total === 0) return
  const last = p.achievements.filter((a) => a.earnedAt).sort((a, b) => b.earnedAt!.localeCompare(a.earnedAt!))[0]
  const changed = presence.ra?.earned !== p.earned
  presence.ra = { earned: p.earned, total: p.total, badge: last?.badgeUrl || null, lastTitle: last?.title ?? null, url: p.url }
  if (changed) showPresence(gameId, false)
  // Enquanto o jogo estiver aberto, confere de novo: o RetroArch envia as conquistas ao site na hora.
  presence.timer = setTimeout(() => void refreshPresenceRa(gameId, g, true), RA_PRESENCE_POLL_MS)
}

const ICON = join(__dirname, '../../build/icon.png')

/**
 * Confere conquistas pouco depois de algo mudar (fim de sessão, status, nota...). Várias mudanças
 * seguidas viram uma conferência só. As novas vão para a tela como aviso.
 */
let achievementsTimer: NodeJS.Timeout | null = null
function checkAchievements(delay = 400): void {
  if (achievementsTimer) clearTimeout(achievementsTimer)
  achievementsTimer = setTimeout(() => {
    achievementsTimer = null
    try {
      const { unlocked } = evaluate(db, privacy.isLocked())
      if (unlocked.length) send('achievements:unlocked', unlocked)
    } catch (err) {
      console.warn('conquistas:', (err as Error).message)
    }
  }, delay)
}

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
      sandbox: true,
      spellcheck: false // o corretor baixa dicionários e mantém um serviço na memória; aqui não faz falta
    }
  })
  win.on('closed', () => (win = null))
  win.on('enter-full-screen', () => send('window:fullscreen', true))
  // Minimizar para jogar não conta como sair da tela cheia.
  win.on('leave-full-screen', () => win && !win.isMinimized() && send('window:fullscreen', false))
  // Pasta de ocultos tranca sozinha depois de 10 min com a janela em segundo plano.
  win.on('blur', () => {
    if (lockTimer || !privacy.hasPassword() || privacy.isLocked()) return
    lockTimer = setTimeout(() => {
      lockTimer = null
      privacy.lock()
      send('privacy:changed', privacy.status())
    }, AUTO_LOCK_MS)
  })
  win.on('focus', () => {
    if (lockTimer) clearTimeout(lockTimer)
    lockTimer = null
  })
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
  privacy = new Privacy(db)
  closeDanglingSessions(db)
  checkAchievements(3000)
  keys = loadKeys(db)
  ra = new RetroAchievements(db)

  metadata = new MetadataService(db, () => keys, (gameId) => send('game:updated', gameId))

  launcher = new GameLauncher(db, DEFAULT_CONFIG, {
    onStart: (gameId) => {
      send('game:status', { gameId, running: true })
      win?.minimize()
      showPresence(gameId)
    },
    onStop: (gameId, seconds) => {
      send('game:status', { gameId, running: false, seconds })
      // O RetroArch envia as conquistas ao site na hora; na próxima consulta o painel busca de novo.
      ra.invalidate(gameId)
      checkAchievements(1500)
      if (presence?.gameId === gameId) stopPresence()
      const still = launcher.runningIds()
      if (still.length) showPresence(still[0]!)
      else discord.clear()
      if (win && still.length === 0) {
        win.restore()
        win.focus()
      }
      // Backup automático do save logo depois de jogar (pula se nada mudou).
      if (saves.autoEnabled()) {
        saves.backup(gameId, 'auto').then(
          (r) => r.status === 'created' && send('saves:changed', gameId),
          (err) => console.warn('backup automático falhou:', (err as Error).message)
        )
      }
    }
  })

  saves = new SavesService(db, {
    home: app.getPath('home'),
    appData: app.getPath('appData'),
    localAppData: process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local'),
    documents: app.getPath('documents')
  })

  const wrap = async <T>(job: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> => {
    try {
      return { ok: true, value: await job() }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  // Pasta de ocultos com senha
  ipcMain.handle('privacy:status', () => privacy.status())
  ipcMain.handle('privacy:unlock', (_e, password: string) =>
    wrap(async () => {
      if (!(await privacy.unlock(password))) throw new Error('Senha incorreta.')
      return privacy.status()
    })
  )
  ipcMain.handle('privacy:lock', () => {
    privacy.lock()
    return privacy.status()
  })
  ipcMain.handle('privacy:setPassword', (_e, current: string | null, next: string) =>
    wrap(async () => {
      await privacy.setPassword(current, next)
      return privacy.status()
    })
  )
  ipcMain.handle('privacy:removePassword', (_e, current: string) =>
    wrap(async () => {
      await privacy.removePassword(current)
      return privacy.status()
    })
  )

  // Modo tela cheia (estilo Big Picture)
  ipcMain.handle('window:setFullscreen', (_e, on: boolean) => {
    if (!win) return false
    win.setFullScreen(on)
    return on
  })
  ipcMain.handle('window:isFullscreen', () => win?.isFullScreen() ?? false)

  // Abre a pasta onde as ROMs de uma plataforma devem ficar (usado no Descobrir).
  ipcMain.handle('app:openPlatformFolder', async (_e, platform: PlatformId) => {
    const { mkdir } = await import('node:fs/promises')
    const p = DEFAULT_CONFIG.platforms.find((x) => x.id === platform)
    const dir = p?.romDirs[0] ? join(DEFAULT_CONFIG.root, p.romDirs[0]) : DEFAULT_CONFIG.root
    await mkdir(dir, { recursive: true })
    void shell.openPath(dir)
  })

  // Saves
  ipcMain.handle('saves:info', (_e, gameId: number) => wrap(() => saves.info(gameId)))
  ipcMain.handle('saves:backup', (_e, gameId: number) => wrap(() => saves.backup(gameId, 'manual')))
  ipcMain.handle('saves:restore', (_e, gameId: number, backupId: string) =>
    wrap(async () => {
      if (launcher.runningIds().includes(gameId)) throw new Error('Feche o jogo antes de restaurar o save.')
      return saves.restore(gameId, backupId)
    })
  )
  ipcMain.handle('saves:delete', (_e, gameId: number, backupId: string) => wrap(() => saves.remove(gameId, backupId)))
  ipcMain.handle('saves:addDir', async (_e, gameId: number, kind: 'dir' | 'file') => {
    const opts: Electron.OpenDialogOptions = {
      title: kind === 'dir' ? 'Pasta onde o jogo guarda o save' : 'Arquivo de save',
      properties: kind === 'dir' ? ['openDirectory'] : ['openFile']
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return wrap(() => saves.info(gameId))
    saves.setCustomDirs(gameId, [...saves.customDirs(gameId), r.filePaths[0]])
    return wrap(() => saves.info(gameId))
  })
  ipcMain.handle('saves:removeDir', (_e, gameId: number, path: string) => {
    saves.setCustomDirs(gameId, saves.customDirs(gameId).filter((p) => p !== path))
    return wrap(() => saves.info(gameId))
  })
  ipcMain.handle('saves:open', (_e, path: string) => shell.showItemInFolder(path))
  ipcMain.handle('saves:openRoot', async () => {
    const { mkdir } = await import('node:fs/promises')
    await mkdir(saves.backupRoot(), { recursive: true })
    void shell.openPath(saves.backupRoot())
  })
  ipcMain.handle('saves:root', () => saves.backupRoot())
  ipcMain.handle('saves:chooseRoot', async () => {
    const opts: Electron.OpenDialogOptions = {
      title: 'Pasta para guardar os backups de save',
      defaultPath: saves.backupRoot(),
      properties: ['openDirectory', 'createDirectory']
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (!r.canceled && r.filePaths[0]) setPref(db, 'backup.dir', r.filePaths[0])
    return saves.backupRoot()
  })
  ipcMain.handle('saves:backupAll', () => wrap(() => saves.backupAll()))

  // Sugestões
  ipcMain.handle('suggestions:get', (_e, force: boolean) =>
    getSuggestions(db, keys.igdb, force).catch((err: Error) => ({
      status: 'error' as const,
      error: err.message,
      items: [],
      generatedAt: null,
      topGenres: []
    }))
  )
  ipcMain.handle('suggestions:dismiss', (_e, igdbId: number, title: string) => dismissSuggestion(db, igdbId, title))
  ipcMain.handle('suggestions:clearDismissed', () => clearDismissed(db))

  // Discord
  ipcMain.handle('discord:test', async (_e, clientId: string) => {
    if (!/^\d{15,25}$/.test(clientId.trim())) return { ok: false, error: 'O Application ID é um número de 17 a 20 dígitos.' }
    const ok = await discord.set(clientId.trim(), {
      details: 'Biblioteca de Jogos',
      state: 'Teste de status',
      startedAt: Date.now()
    })
    if (ok) setTimeout(() => (launcher.runningIds().length ? undefined : discord.clear()), 15_000)
    return ok ? { ok: true } : { ok: false, error: discord.lastError ?? 'Não foi possível falar com o Discord.' }
  })
  ipcMain.handle('discord:refresh', () => {
    const running = launcher.runningIds()
    if (!discordClientId()) {
      stopPresence()
      discord.disconnect()
    } else if (running.length) showPresence(running[0]!)
  })

  // Biblioteca
  ipcMain.handle('library:list', () => visible(listGames(db)))
  ipcMain.handle('library:get', (_e, id: number) => visible(listGames(db, id))[0] ?? null)
  ipcMain.handle('library:tags', () => listAllTags(db))
  ipcMain.handle('library:scan', async () => {
    const report = await scanLibrary(DEFAULT_CONFIG)
    const sync = syncScan(db, report)
    metadata.enqueueMissing()
    checkAchievements()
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
    if (patch.status !== undefined || patch.ratings !== undefined || patch.rating !== undefined || patch.favorite !== undefined) {
      checkAchievements()
    }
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
  ipcMain.handle('stats:get', () => getStats(db, privacy.isLocked()))

  // Conquistas e metas
  ipcMain.handle('journey:get', () => {
    const { data, unlocked } = evaluate(db, privacy.isLocked())
    if (unlocked.length) send('achievements:unlocked', unlocked)
    return data
  })
  ipcMain.handle('goals:set', (_e, goals: Goals) => {
    writeGoals(db, goals)
    const { data, unlocked } = evaluate(db, privacy.isLocked())
    if (unlocked.length) send('achievements:unlocked', unlocked)
    return data
  })
  ipcMain.handle('showcase:set', (_e, ids: string[]) => setShowcase(db, Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : []))
  ipcMain.handle('sessions:list', (_e, gameId: number) => listSessions(db, gameId))
  ipcMain.handle('sessions:setManual', (_e, gameId: number, seconds: number) => {
    setManualSeconds(db, gameId, Math.max(0, Math.min(seconds, 100_000 * 3600)))
    checkAchievements()
    return listGames(db, gameId)[0] ?? null
  })
  ipcMain.handle('sessions:delete', (_e, sessionId: number, gameId: number) => {
    deleteSession(db, sessionId)
    return listGames(db, gameId)[0] ?? null
  })

  // Preferências (não secretas)
  ipcMain.handle('prefs:get', (_e, key: string) => getPref(db, key))
  ipcMain.handle('prefs:set', (_e, key: string, value: string) => setPref(db, key, value))

  // Emulador de cada plataforma: o próprio (mGBA, melonDS) ou o RetroArch.
  ipcMain.handle('emulators:info', async (): Promise<EmulatorInfo[]> => {
    const names = { gba: 'mGBA', nds: 'melonDS' } as const
    return Promise.all(
      (['gba', 'nds'] as const).map(async (p) => ({
        platform: p,
        nativeName: names[p],
        nativeFound: !!(await resolveEmulator(DEFAULT_CONFIG, p)),
        retroarchFound: !!(await resolveRetroArch(p)),
        choice: (getPref(db, `emulator.${p}`) === 'native' ? 'native' : 'retroarch') as EmulatorChoice
      }))
    )
  })
  ipcMain.handle('emulators:set', (_e, platform: 'gba' | 'nds', choice: EmulatorChoice) =>
    setPref(db, `emulator.${platform}`, choice === 'retroarch' ? 'retroarch' : 'native')
  )
  // Abre o RetroArch sem jogo (para entrar na conta do RetroAchievements, por exemplo).
  ipcMain.handle('retroarch:open', async () => {
    const ra = await resolveRetroArch('gba')
    if (!ra) throw new Error(`RetroArch não encontrado em ${RETROARCH.dir}.`)
    spawn(ra.exe, [], { cwd: RETROARCH.dir, detached: true, stdio: 'ignore' }).unref()
  })

  // RetroAchievements: o app só lê o progresso (quem desbloqueia é o RetroArch, com a conta dele).
  const raRef = (g: { id: number; platform: string; sourcePath: string; title: string; rawName: string }) => ({
    id: g.id,
    platform: g.platform,
    source_path: g.sourcePath,
    titles: [g.title, g.rawName]
  })
  ipcMain.handle('ra:account', () => ra.account())
  ipcMain.handle('ra:connect', (_e, user: string, key: string) => wrap(() => ra.connect(String(user ?? ''), String(key ?? ''))))
  ipcMain.handle('ra:game', async (_e, gameId: number, force: boolean) => {
    const g = visible(listGames(db, gameId))[0]
    return g ? ra.gameProgress(raRef(g), !!force) : { state: 'error', message: 'Jogo não encontrado.' }
  })
  ipcMain.handle('ra:summary', () => ra.summary(visible(listGames(db)).map(raRef)))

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
    requeueBoxCovers()
    result.queued = metadata.enqueueMissing()
    return result
  })
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })

  createWindow()
  requeueBoxCovers()
  metadata.enqueueMissing()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  launcher?.shutdown()
  discord.disconnect()
  db?.close()
  app.quit()
})
