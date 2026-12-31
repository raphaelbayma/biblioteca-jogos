import { execFile, spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { ExeCandidate, LibraryConfig, PlatformId } from '../shared/types'
import { startSession, updateSession } from './db/sessions'
import { getPref } from './db/stats'
import { RETROARCH } from './config'

/** Intervalo de checagem de "o jogo ainda está aberto?". */
const POLL_MS = 15_000
/** Tempo para o jogo de PC aparecer depois do clique (launchers e telas de carregamento). */
const PC_GRACE_MS = 90_000
/** Checagens seguidas sem processo para considerar o jogo fechado. */
const PC_MISSES_TO_STOP = 2

export interface LaunchEvents {
  onStart(gameId: number): void
  onStop(gameId: number, seconds: number): void
}

interface GameRow {
  id: number
  platform: PlatformId
  title: string
  source_path: string
  exe_path: string | null
  exe_candidates: string
  missing: number
}

interface Running {
  sessionId: number
  startedAt: number
  timer: NodeJS.Timeout
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

export async function resolveEmulator(config: LibraryConfig, platform: PlatformId): Promise<string | null> {
  const p = config.platforms.find((x) => x.id === platform)
  if (!p) return null
  for (const c of p.emulator.candidates) {
    const full = isAbsolute(c) ? c : join(config.root, c)
    if (await exists(full)) return full
  }
  return null
}

/** RetroArch e o núcleo da plataforma, se os dois existirem. */
export async function resolveRetroArch(platform: PlatformId): Promise<{ exe: string; core: string } | null> {
  const coreFile = RETROARCH.cores[platform]
  if (!coreFile) return null
  const exe = join(RETROARCH.dir, RETROARCH.exe)
  const core = join(RETROARCH.dir, 'cores', coreFile)
  return (await exists(exe)) && (await exists(core)) ? { exe, core } : null
}

/** Inicia um processo desanexado do app (fechar a biblioteca não fecha o jogo). */
function spawnDetached(file: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, detached: true, stdio: 'ignore', windowsHide: false })
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
    child.once('error', reject)
  })
}

const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`

/**
 * Plano B para executáveis que pedem administrador ou que o spawn direto recusa:
 * Start-Process usa o mesmo mecanismo do duplo clique no Explorer (mostra o UAC se preciso).
 */
function shellStart(file: string, cwd: string): Promise<void> {
  const cmd = `Start-Process -FilePath ${psQuote(file)} -WorkingDirectory ${psQuote(cwd)}`
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true }, (err) =>
      err ? reject(err) : resolve()
    )
  })
}

interface ProcInfo {
  pid: number
  name: string
  path: string | null
}

/** Lista todos os processos (PowerShell + WMI: ~0,4 s de CPU e ~75 MB por chamada; usar pouco). */
export function listProcesses(): Promise<ProcInfo[]> {
  const cmd =
    'Get-CimInstance Win32_Process -Property ProcessId,Name,ExecutablePath | ForEach-Object { "$($_.ProcessId)|$($_.Name)|$($_.ExecutablePath)" }'
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve([])
        resolve(
          stdout
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => {
              const [pid = '', name = '', ...rest] = line.split('|')
              const path = rest.join('|').trim()
              return { pid: Number(pid), name: name.toLowerCase(), path: path || null }
            })
            .filter((p) => p.pid > 0)
        )
      }
    )
  })
}

/**
 * Processos do jogo: qualquer um rodando de dentro da pasta dele.
 * Isso cobre launchers que abrem o executável real e se fecham em seguida.
 * Processos elevados não informam o caminho; para esses, compara pelo nome do executável.
 */
export async function findGameProcesses(folder: string, exeNames: Set<string>): Promise<number[]> {
  const prefix = (folder.endsWith(sep) ? folder : folder + sep).toLowerCase()
  const procs = await listProcesses()
  return procs.filter((p) => (p.path ? p.path.toLowerCase().startsWith(prefix) : exeNames.has(p.name))).map((p) => p.pid)
}

/** Pergunta ao Windows se o processo existe, sem abrir nada (instantâneo). EPERM = existe, mas é elevado. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export class GameLauncher {
  private running = new Map<number, Running>()

  constructor(
    private db: DatabaseSync,
    private config: LibraryConfig,
    private events: LaunchEvents
  ) {}

  runningIds(): number[] {
    return [...this.running.keys()]
  }

  async launch(gameId: number): Promise<void> {
    if (this.running.has(gameId)) throw new Error('Este jogo já está aberto.')

    const game = this.db
      .prepare('SELECT id, platform, title, source_path, exe_path, exe_candidates, missing FROM games WHERE id = ?')
      .get(gameId) as GameRow | undefined
    if (!game) throw new Error('Jogo não encontrado no banco.')
    if (game.missing) throw new Error(`${game.title} não está mais em ${game.source_path}.`)

    if (game.platform === 'pc') await this.launchPc(game)
    else await this.launchEmulated(game)
  }

  private async launchPc(game: GameRow): Promise<void> {
    const exe = game.exe_path
    if (!exe || !(await exists(exe))) throw new Error(`Executável de ${game.title} não encontrado.`)

    try {
      await spawnDetached(exe, [], dirname(exe))
    } catch {
      await shellStart(exe, dirname(exe))
    }

    const exeNames = new Set(
      (JSON.parse(game.exe_candidates) as ExeCandidate[]).map((c) => basename(c.path).toLowerCase())
    )
    exeNames.add(basename(exe).toLowerCase())

    const startedAt = Date.now()
    let lastSeen = startedAt
    let misses = 0
    const sessionId = startSession(this.db, game.id, new Date(startedAt))

    // Depois de achar os processos do jogo, só confere se esses PIDs continuam vivos (instantâneo).
    // A lista completa de processos (cara) só roda de novo se todos sumirem, por exemplo quando
    // o launcher fecha e o jogo de verdade abre.
    let pids: number[] = []
    const timer = setInterval(async () => {
      pids = pids.filter(pidAlive)
      if (!pids.length) pids = await findGameProcesses(game.source_path, exeNames)
      const alive = pids.length > 0
      const now = Date.now()
      if (alive) {
        lastSeen = now
        misses = 0
      } else if (now - startedAt > PC_GRACE_MS) {
        misses++
      }
      const seconds = (lastSeen - startedAt) / 1000
      if (misses >= PC_MISSES_TO_STOP) this.finish(game.id, seconds, new Date(lastSeen))
      else updateSession(this.db, sessionId, seconds, null)
    }, POLL_MS)

    this.running.set(game.id, { sessionId, startedAt, timer })
    this.events.onStart(game.id)
  }

  private async launchEmulated(game: GameRow): Promise<void> {
    if (!(await exists(game.source_path))) throw new Error(`ROM de ${game.title} não encontrada.`)
    let emulator: string
    let args: string[]
    const explicit = getPref(this.db, `emulator.${game.platform}`)
    // O RetroArch é o padrão; sem ele instalado (e sem escolha explícita), abre no emulador próprio.
    const ra = explicit === 'native' ? null : await resolveRetroArch(game.platform)
    if (explicit === 'retroarch' && !ra) throw new Error(`RetroArch ou o núcleo de ${game.platform.toUpperCase()} não encontrado em ${RETROARCH.dir}.`)
    if (ra) {
      emulator = ra.exe
      args = ['-L', ra.core, game.source_path]
    } else {
      const found = await resolveEmulator(this.config, game.platform)
      if (!found) throw new Error(`Emulador de ${game.platform.toUpperCase()} não encontrado.`)
      emulator = found
      const platform = this.config.platforms.find((p) => p.id === game.platform)!
      args = platform.emulator.args.map((a) => a.replace('{rom}', game.source_path))
    }

    const child = spawn(emulator, args, { cwd: dirname(emulator), detached: true, stdio: 'ignore' })
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', (e) => reject(new Error(`Não foi possível abrir o emulador: ${e.message}`)))
    })
    child.unref()

    const startedAt = Date.now()
    const sessionId = startSession(this.db, game.id, new Date(startedAt))
    const timer = setInterval(() => updateSession(this.db, sessionId, (Date.now() - startedAt) / 1000, null), POLL_MS)
    child.once('exit', () => this.finish(game.id, (Date.now() - startedAt) / 1000, new Date()))

    this.running.set(game.id, { sessionId, startedAt, timer })
    this.events.onStart(game.id)
  }

  private finish(gameId: number, seconds: number, endedAt: Date): void {
    const r = this.running.get(gameId)
    if (!r) return
    clearInterval(r.timer)
    this.running.delete(gameId)
    updateSession(this.db, r.sessionId, seconds, endedAt)
    this.events.onStop(gameId, seconds)
  }

  /** Ao fechar o app: grava o tempo até agora. Os jogos continuam abertos. */
  shutdown(): void {
    for (const [gameId, r] of this.running) {
      this.finish(gameId, (Date.now() - r.startedAt) / 1000, new Date())
    }
  }
}
