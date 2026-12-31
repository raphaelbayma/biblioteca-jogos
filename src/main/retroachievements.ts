/**
 * Conquistas do RetroAchievements (retroachievements.org) para os jogos de GBA e DS.
 *
 * Quem desbloqueia é o RetroArch, com a conta em que você entrou nele. O app só LÊ o progresso, pela
 * Web API, com o seu usuário e a chave da Web API (tela de controle do site → Keys).
 *
 * Cada jogo do RetroAchievements aceita versões específicas da ROM, identificadas por um hash:
 * no GBA é o MD5 do arquivo inteiro; no DS é o MD5 do cabeçalho + código ARM9 + ARM7 + ícone
 * (rc_hash_nintendo_ds, no rcheevos). Por isso o app calcula o mesmo hash e procura na lista de
 * hashes do console, em vez de adivinhar pelo nome: se não bater, o RetroArch também não
 * reconheceria o jogo.
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { RaAchievement, RaGameProgress, RaProfile, RaSummary, RaSummaryGame } from '../shared/types'
import { cacheDir } from './config'
import { getPref, setPref } from './db/stats'
import { loadRaKey, saveRaKey } from './keys'
import { HttpError, getJson } from './metadata/http'

const API = 'https://retroachievements.org/API/'
const MEDIA = 'https://media.retroachievements.org'
/** IDs de console do RetroAchievements; confirmados pela API na primeira consulta (por nome). */
const CONSOLE_NAMES = { gba: 'Game Boy Advance', nds: 'Nintendo DS' } as const
const CONSOLE_FALLBACK = { gba: 5, nds: 18 } as const
const LIST_TTL_MS = 7 * 24 * 3600 * 1000
const LIST_RETRY_MS = 24 * 3600 * 1000
const PROGRESS_TTL_MS = 10 * 60 * 1000

type RaPlatform = keyof typeof CONSOLE_NAMES
type Json = Record<string, unknown>

interface GameRef {
  id: number
  platform: string
  source_path: string
  /** Nome na biblioteca e nome do arquivo, para achar o jogo no site quando a versão da ROM não bate. */
  titles?: string[]
}

interface ListEntry {
  id: number
  title: string
}

/** A documentação mostra exemplos em PascalCase e em camelCase; aceita os dois. */
function pick<T>(o: Json, ...names: string[]): T | undefined {
  for (const n of names) if (o[n] !== undefined && o[n] !== null) return o[n] as T
  return undefined
}

/** "2016-03-12 17:47:29" (UTC no RetroAchievements) ou ISO 8601 → ISO 8601. */
function toIso(v: string | undefined): string | null {
  if (!v) return null
  const s = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? v.replace(' ', 'T') + 'Z' : v
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function isRaPlatform(p: string): p is RaPlatform {
  return p === 'gba' || p === 'nds'
}

// ---------- Hash da ROM ----------

export function md5File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('md5')
    createReadStream(path, { highWaterMark: 1 << 20 })
      .on('data', (c) => h.update(c))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')))
  })
}

/** Igual a rc_hash_nintendo_ds: cabeçalho (0x160) + ARM9 + ARM7 + bloco do ícone (0xA00). */
export async function hashNds(path: string): Promise<string> {
  const f = await open(path, 'r')
  try {
    const read = async (pos: number, len: number): Promise<Buffer> => {
      const buf = Buffer.alloc(len)
      const { bytesRead } = await f.read(buf, 0, len, pos)
      return bytesRead < len ? Buffer.concat([buf.subarray(0, bytesRead), Buffer.alloc(len - bytesRead)]) : buf
    }
    let offset = 0
    let header = await read(0, 512)
    // Cabeçalho de flashcart SuperCard: o rcheevos pula os primeiros 512 bytes.
    if (
      header[0] === 0x2e && header[1] === 0x00 && header[2] === 0x00 && header[3] === 0xea &&
      header[0xb0] === 0x44 && header[0xb1] === 0x46 && header[0xb2] === 0x96 && header[0xb3] === 0
    ) {
      offset = 512
      header = await read(offset, 512)
    }
    const arm9Addr = header.readUInt32LE(0x20)
    const arm9Size = header.readUInt32LE(0x2c)
    const arm7Addr = header.readUInt32LE(0x30)
    const arm7Size = header.readUInt32LE(0x3c)
    const iconAddr = header.readUInt32LE(0x68)
    if (arm9Size + arm7Size > 16 * 1024 * 1024) throw new Error('arquivo não parece uma ROM de DS')

    const h = createHash('md5')
    h.update(header.subarray(0, 0x160))
    // O rcheevos lê "até" o tamanho pedido e passa o tamanho pedido ao MD5; um arquivo cortado no meio
    // do código daria hash diferente de qualquer forma, então completar com zeros é equivalente.
    h.update(await read(arm9Addr + offset, arm9Size))
    h.update(await read(arm7Addr + offset, arm7Size))
    h.update(await read(iconAddr + offset, 0xa00))
    return h.digest('hex')
  } finally {
    await f.close()
  }
}

/** Nome comparável: sem acentos, marcas como ~Hack~, região entre parênteses, pontuação e palavras vazias. */
function normTitle(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/~[^~]*~/g, ' ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|version)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Jogo do site com o mesmo nome, para indicar a página de versões aceitas quando a ROM não bate.
 * Nome igual vale mais que nome contido ("Radical Red" em "Pokémon Radical Red"); hacks, demos e
 * homebrew (marcados com ~) perdem para o jogo original de mesmo nome.
 */
export function findByTitle(entries: ListEntry[], titles: string[]): ListEntry | null {
  let best: { e: ListEntry; score: number } | null = null
  for (const q of new Set(titles.map(normTitle).filter((t) => t.length >= 3))) {
    for (const e of entries) {
      const n = normTitle(e.title)
      if (!n) continue
      let score = 0
      if (n === q) score = 100
      else {
        const [short, long] = n.length < q.length ? [n, q] : [q, n]
        if (short.split(' ').length >= 2 && ` ${long} `.includes(` ${short} `)) score = 50 - (long.split(' ').length - short.split(' ').length)
      }
      if (score && e.title.includes('~')) score -= 10
      if (score > 0 && (!best || score > best.score)) best = { e, score }
    }
  }
  return best?.e ?? null
}

export class RetroAchievements {
  private user: string | null
  private key: string | null
  private consoles: Promise<Record<RaPlatform, number>> | null = null
  private lists = new Map<number, { at: number; byHash: Map<string, ListEntry>; entries: ListEntry[] }>()
  private progress = new Map<number, { at: number; value: RaGameProgress }>()
  private profileCache: { at: number; value: RaProfile } | null = null

  constructor(private db: DatabaseSync) {
    this.user = getPref(db, 'ra.user')
    this.key = loadRaKey(db)
  }

  account(): { configured: boolean; user: string | null } {
    return { configured: !!(this.user && this.key), user: this.user }
  }

  /** Testa o usuário e a chave; só salva se o site aceitar. Chave vazia desconecta. */
  async connect(user: string, key: string): Promise<RaProfile | null> {
    user = user.trim()
    key = key.trim()
    if (!key) {
      saveRaKey(this.db, '')
      this.key = null
      this.clear()
      return null
    }
    if (!user) throw new Error('Informe o seu usuário do RetroAchievements.')
    const profile = await this.fetchProfile(user, key).catch((e: Error) => {
      if (e instanceof HttpError && [401, 403].includes(e.status)) throw new Error('Chave recusada pelo RetroAchievements. Confira se copiou a chave da Web API inteira.')
      if (e instanceof HttpError && [404, 422].includes(e.status)) throw new Error(`Usuário "${user}" não encontrado no RetroAchievements.`)
      throw new Error(`Não foi possível falar com o RetroAchievements agora (${e.message}).`)
    })
    setPref(this.db, 'ra.user', profile.user)
    saveRaKey(this.db, key)
    this.user = profile.user
    this.key = key
    this.clear()
    this.profileCache = { at: Date.now(), value: profile }
    return profile
  }

  /** Esquece o progresso guardado de um jogo (ao fechar o jogo, para buscar as conquistas novas). */
  invalidate(gameId: number): void {
    this.progress.delete(gameId)
    this.profileCache = null
  }

  private clear(): void {
    this.progress.clear()
    this.profileCache = null
  }

  private async call<T>(endpoint: string, params: Record<string, string | number>, key = this.key): Promise<T> {
    if (!key) throw new Error('RetroAchievements não configurado.')
    const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), y: key })
    return getJson<T>(`${API}${endpoint}?${q}`)
  }

  private async fetchProfile(user: string, key: string | null = this.key): Promise<RaProfile> {
    const p = await this.call<Json>('API_GetUserProfile.php', { u: user }, key)
    const name = pick<string>(p, 'User', 'user')
    if (!name) throw new HttpError(404, API)
    const pic = pick<string>(p, 'UserPic', 'userPic')
    return {
      user: name,
      points: Number(pick(p, 'TotalPoints', 'totalPoints') ?? 0),
      softcorePoints: Number(pick(p, 'TotalSoftcorePoints', 'totalSoftcorePoints') ?? 0),
      avatarUrl: pic ? `${MEDIA}${pic.startsWith('/') ? '' : '/'}${pic}` : null
    }
  }

  private consoleIds(): Promise<Record<RaPlatform, number>> {
    this.consoles ??= this.call<Json[]>('API_GetConsoleIDs.php', {})
      .then((list) => {
        const out = { ...CONSOLE_FALLBACK } as Record<RaPlatform, number>
        for (const p of Object.keys(CONSOLE_NAMES) as RaPlatform[]) {
          const hit = list.find((c) => pick<string>(c, 'Name', 'name') === CONSOLE_NAMES[p])
          const id = hit && Number(pick(hit, 'ID', 'id'))
          if (id) out[p] = id
        }
        return out
      })
      .catch(() => {
        this.consoles = null
        return { ...CONSOLE_FALLBACK }
      })
    return this.consoles
  }

  /** Lista de jogos do console com os hashes aceitos, guardada em disco por uma semana. */
  private async gameList(consoleId: number, force = false): Promise<Map<string, ListEntry>> {
    const mem = this.lists.get(consoleId)
    if (mem && !force) return mem.byHash
    const file = join(cacheDir(), `retroachievements-${consoleId}.json`)
    let raw: Json[] | null = null
    let at = Date.now()
    if (!force) {
      try {
        const s = await stat(file)
        if (Date.now() - s.mtimeMs < LIST_TTL_MS) {
          raw = JSON.parse(await readFile(file, 'utf8')) as Json[]
          at = s.mtimeMs
        }
      } catch {
        /* sem cache */
      }
    }
    if (!raw) {
      raw = await this.call<Json[]>('API_GetGameList.php', { i: consoleId, h: 1, f: 1 })
      await mkdir(cacheDir(), { recursive: true })
      await writeFile(file, JSON.stringify(raw))
      at = Date.now()
    }
    const byHash = new Map<string, ListEntry>()
    const entries: ListEntry[] = []
    for (const g of raw) {
      const entry = { id: Number(pick(g, 'ID', 'id')), title: String(pick(g, 'Title', 'title') ?? '') }
      entries.push(entry)
      for (const h of pick<string[]>(g, 'Hashes', 'hashes') ?? []) byHash.set(h.toLowerCase(), entry)
    }
    this.lists.set(consoleId, { at, byHash, entries })
    return byHash
  }

  /** Hash da ROM, guardado junto com tamanho e data do arquivo para não reler a cada consulta. */
  private async romHash(game: GameRef): Promise<string> {
    const s = await stat(game.source_path)
    const sig = `${s.size}:${Math.round(s.mtimeMs)}`
    const saved = getPref(this.db, `ra.hash.${game.id}`)
    if (saved?.startsWith(sig + ':')) return saved.slice(sig.length + 1)
    const hash = game.platform === 'nds' ? await hashNds(game.source_path) : await md5File(game.source_path)
    setPref(this.db, `ra.hash.${game.id}`, `${sig}:${hash}`)
    return hash
  }

  /** ID do jogo no RetroAchievements, ou { hash } quando a versão da ROM não é reconhecida. */
  private async resolve(game: GameRef): Promise<{ id: number; title: string } | { hash: string }> {
    const platform = game.platform as RaPlatform
    const consoleId = (await this.consoleIds())[platform]
    const hash = await this.romHash(game)
    let hit = (await this.gameList(consoleId)).get(hash)
    // Jogo adicionado ao site depois do último download da lista: tenta uma lista nova (no máximo 1x/dia).
    if (!hit && Date.now() - (this.lists.get(consoleId)?.at ?? 0) > LIST_RETRY_MS) hit = (await this.gameList(consoleId, true)).get(hash)
    return hit ?? { hash }
  }

  async gameProgress(game: GameRef, force = false): Promise<RaGameProgress> {
    if (!isRaPlatform(game.platform)) return { state: 'unsupported' }
    if (!this.user || !this.key) return { state: 'unconfigured' }
    const cached = this.progress.get(game.id)
    if (cached && !force && Date.now() - cached.at < PROGRESS_TTL_MS) return cached.value

    let value: RaGameProgress
    try {
      const r = await this.resolve(game)
      if ('hash' in r) {
        const consoleId = (await this.consoleIds())[game.platform as RaPlatform]
        const candidate = findByTitle(this.lists.get(consoleId)?.entries ?? [], game.titles ?? [])
        value = {
          state: 'unknown-rom',
          hash: r.hash,
          candidate: candidate && { raGameId: candidate.id, title: candidate.title.replace(/~[^~]*~\s*/g, "").trim(), hashesUrl: `https://retroachievements.org/game/${candidate.id}/hashes` }
        }
      } else {
        const g = await this.call<Json>('API_GetGameInfoAndUserProgress.php', { g: r.id, u: this.user, a: 1 })
        const map = (pick<Record<string, Json>>(g, 'Achievements', 'achievements') ?? {}) as Record<string, Json>
        const list: (RaAchievement & { order: number })[] = Object.values(map).map((a) => {
          const hc = toIso(pick<string>(a, 'DateEarnedHardcore', 'dateEarnedHardcore'))
          const sc = toIso(pick<string>(a, 'DateEarned', 'dateEarned'))
          const badge = String(pick(a, 'BadgeName', 'badgeName') ?? '')
          return {
            id: Number(pick(a, 'ID', 'id')),
            title: String(pick(a, 'Title', 'title') ?? ''),
            description: String(pick(a, 'Description', 'description') ?? ''),
            points: Number(pick(a, 'Points', 'points') ?? 0),
            badgeUrl: badge ? `${MEDIA}/Badge/${encodeURIComponent(badge)}.png` : '',
            earnedAt: hc ?? sc,
            hardcore: !!hc,
            type: (pick<string>(a, 'type', 'Type') as string | undefined) || null,
            numAwarded: Number(pick(a, 'NumAwarded', 'numAwarded') ?? 0),
            order: Number(pick(a, 'DisplayOrder', 'displayOrder') ?? 0)
          }
        })
        list.sort((a, b) => a.order - b.order || a.id - b.id)
        const achievements = list.map(({ order: _o, ...a }) => a)
        const earned = achievements.filter((a) => a.earnedAt)
        value = {
          state: 'ok',
          raGameId: r.id,
          title: String(pick(g, 'Title', 'title') ?? r.title),
          total: achievements.length,
          earned: earned.length,
          points: achievements.reduce((s, a) => s + a.points, 0),
          earnedPoints: earned.reduce((s, a) => s + a.points, 0),
          award: (pick<string>(g, 'HighestAwardKind', 'highestAwardKind') as string | undefined) || null,
          players: Number(pick(g, 'NumDistinctPlayers', 'numDistinctPlayers') ?? 0),
          url: `https://retroachievements.org/game/${r.id}`,
          achievements
        }
      }
    } catch (e) {
      const err = e as Error
      const message =
        err instanceof HttpError && [401, 403].includes(err.status)
          ? 'O RetroAchievements recusou a chave. Confira em ⚙ → Emuladores.'
          : (err as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'ROM não encontrada no disco.'
            : `Não foi possível buscar as conquistas agora (${err.message}).`
      return { state: 'error', message }
    }
    this.progress.set(game.id, { at: Date.now(), value })
    return value
  }

  /** Perfil e progresso por jogo da biblioteca (para a aba Conquistas). */
  async summary(games: GameRef[]): Promise<RaSummary> {
    if (!this.user || !this.key) return { configured: false, profile: null, games: [], error: null }
    try {
      if (!this.profileCache || Date.now() - this.profileCache.at > PROGRESS_TTL_MS) {
        this.profileCache = { at: Date.now(), value: await this.fetchProfile(this.user) }
      }
      const done = await this.call<Json>('API_GetUserCompletionProgress.php', { u: this.user, c: 500 })
      const byRaId = new Map<number, Json>()
      for (const r of pick<Json[]>(done, 'Results', 'results') ?? []) byRaId.set(Number(pick(r, 'GameID', 'gameId')), r)

      const out: RaSummaryGame[] = []
      for (const game of games.filter((g) => isRaPlatform(g.platform))) {
        const r = await this.resolve(game).catch(() => null)
        if (!r || 'hash' in r) continue
        const row = byRaId.get(r.id)
        const cached = this.progress.get(game.id)?.value
        out.push({
          gameId: game.id,
          raGameId: r.id,
          title: r.title,
          earned: row ? Number(pick(row, 'NumAwarded', 'numAwarded') ?? 0) : 0,
          total: row ? Number(pick(row, 'MaxPossible', 'maxPossible') ?? 0) : cached?.state === 'ok' ? cached.total : 0,
          award: row ? ((pick<string>(row, 'HighestAwardKind', 'highestAwardKind') as string | undefined) || null) : null,
          lastEarnedAt: row ? toIso(pick<string>(row, 'MostRecentAwardedDate', 'mostRecentAwardedDate')) : null
        })
      }
      out.sort((a, b) => (b.lastEarnedAt ?? '').localeCompare(a.lastEarnedAt ?? '') || b.earned - a.earned)
      return { configured: true, profile: this.profileCache.value, games: out, error: null }
    } catch (e) {
      const err = e as Error
      return {
        configured: true,
        profile: this.profileCache?.value ?? null,
        games: [],
        error:
          err instanceof HttpError && [401, 403].includes(err.status)
            ? 'O RetroAchievements recusou a chave. Confira em ⚙ → Emuladores.'
            : `Não foi possível falar com o RetroAchievements agora (${err.message}).`
      }
    }
  }
}
