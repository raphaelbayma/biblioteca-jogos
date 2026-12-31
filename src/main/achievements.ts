/**
 * Conquistas da biblioteca, metas e semanas ativas.
 *
 * As conquistas são calculadas a partir do que o app já sabe (sessões, horas, status, notas e
 * plataformas), então valem para qualquer jogo, com ou sem conquistas oficiais. Uma vez
 * desbloqueada, a conquista fica gravada com a data: apagar uma sessão depois não a tira.
 *
 * Semanas ativas: uma semana (segunda a domingo) conta quando tem ao menos uma sessão de 5 min.
 * A semana atual nunca quebra a sequência enquanto não acabou. Uma semana sem jogar por mês é
 * "pausada" e não quebra a sequência (a ideia é não transformar jogo em obrigação).
 */
import type { DatabaseSync } from 'node:sqlite'
import {
  DEFAULT_GOALS,
  RATING_CRITERIA,
  TIER_POINTS,
  type AchievementIcon,
  type AchievementState,
  type AchievementTier,
  type GameRecord,
  type Goals,
  type JourneyData,
  type WeekState
} from '../shared/types'
import { listGames } from './db/library'
import { getPref, setPref } from './db/stats'

const H = 3600
const DAY = 86_400_000
const ACTIVE_SESSION_SECONDS = 300

/* ---------- Métricas ---------- */

interface Metrics {
  games: GameRecord[]
  firstSessionAt: string | null
  /** Primeira sessão (não manual) com pelo menos N segundos: data e jogo. */
  firstLongSession: (seconds: number) => { at: string; gameId: number } | null
  longestSession: { seconds: number; gameId: number } | null
  owl: { at: string; gameId: number } | null
  totalSeconds: number
  retroSeconds: number
  topGame: GameRecord | null
  platformsPlayed: number
  genresPlayed: number
  beaten: GameRecord[]
  completed: GameRecord[]
  fullyRated: number
  rated: number
  favorites: number
  librarySize: number
  /** Um jogo zerado depois de 30+ dias na fila (data e jogo). */
  archaeologist: { at: string; gameId: number } | null
  streakBest: number
  yearCompleted: number
  yearTarget: number
}

function collect(db: DatabaseSync, goals: Goals, streakBest: number, yearCompleted: number): Metrics {
  const games = listGames(db).filter((g) => !g.missing)
  const one = <T>(sql: string, ...args: (string | number)[]): T | undefined => db.prepare(sql).get(...args) as T | undefined

  const first = one<{ at: string | null }>('SELECT MIN(started_at) AS at FROM sessions WHERE manual = 0')
  const longest = one<{ seconds: number; game_id: number }>(
    'SELECT seconds, game_id FROM sessions WHERE manual = 0 ORDER BY seconds DESC LIMIT 1'
  )
  // Sessão começada entre 0h e 5h (hora local).
  const owl = one<{ at: string; game_id: number }>(
    `SELECT COALESCE(ended_at, started_at) AS at, game_id FROM sessions
      WHERE manual = 0 AND seconds >= ? AND strftime('%H', started_at, 'localtime') < '05'
      ORDER BY started_at LIMIT 1`,
    ACTIVE_SESSION_SECONDS
  )

  const played = games.filter((g) => g.playtimeSeconds > 0)
  const done = (g: GameRecord): boolean => g.status === 'beaten' || g.status === 'completed'

  // Arqueólogo: saiu de "Na fila" para zerado, e estava na fila havia 30+ dias.
  let archaeologist: Metrics['archaeologist'] = null
  const finishes = db
    .prepare(
      `SELECT e.game_id, e.at FROM status_events e
        WHERE e.from_status = 'backlog' AND e.to_status IN ('beaten', 'completed') ORDER BY e.at`
    )
    .all() as { game_id: number; at: string }[]
  for (const f of finishes) {
    const since = one<{ at: string }>(
      `SELECT at FROM status_events WHERE game_id = ? AND to_status = 'backlog' AND at < ? ORDER BY at DESC LIMIT 1`,
      f.game_id,
      f.at
    )
    const start = since?.at ?? games.find((g) => g.id === f.game_id)?.addedAt
    if (start && new Date(f.at).getTime() - new Date(start).getTime() >= 30 * DAY) {
      archaeologist = { at: f.at, gameId: f.game_id }
      break
    }
  }

  return {
    games,
    firstSessionAt: first?.at ?? null,
    firstLongSession: (seconds) => {
      const r = one<{ at: string; game_id: number }>(
        `SELECT COALESCE(ended_at, started_at) AS at, game_id FROM sessions
          WHERE manual = 0 AND seconds >= ? ORDER BY started_at LIMIT 1`,
        seconds
      )
      return r ? { at: r.at, gameId: r.game_id } : null
    },
    longestSession: longest ? { seconds: longest.seconds, gameId: longest.game_id } : null,
    owl: owl ? { at: owl.at, gameId: owl.game_id } : null,
    totalSeconds: games.reduce((s, g) => s + g.playtimeSeconds, 0),
    retroSeconds: games.filter((g) => g.platform === 'gba' || g.platform === 'nds').reduce((s, g) => s + g.playtimeSeconds, 0),
    topGame: played.reduce<GameRecord | null>((best, g) => (!best || g.playtimeSeconds > best.playtimeSeconds ? g : best), null),
    platformsPlayed: new Set(played.map((g) => g.platform)).size,
    // Só o gênero principal de cada jogo: o IGDB dá vários gêneros por jogo e 2 jogos já somavam 5.
    genresPlayed: new Set(played.map((g) => g.genres[0]).filter(Boolean)).size,
    beaten: games.filter(done),
    completed: games.filter((g) => g.status === 'completed'),
    fullyRated: games.filter((g) => RATING_CRITERIA.every((k) => g.ratings[k] != null)).length,
    rated: games.filter((g) => g.rating !== null).length,
    favorites: games.filter((g) => g.favorite).length,
    librarySize: games.length,
    archaeologist,
    streakBest,
    yearCompleted,
    yearTarget: goals.yearTarget
  }
}

/* ---------- Catálogo ---------- */

interface Def {
  id: string
  title: string
  description: string
  tier: AchievementTier
  icon: AchievementIcon
  /** Desbloqueada? Com data e jogo quando dá para saber; senão vale "agora". */
  check: (m: Metrics) => { ok: boolean; at?: string | null; gameId?: number | null }
  progress?: (m: Metrics) => { current: number; target: number; unit: 'h' | ''; gameId?: number | null }
}

function sessionDef(id: string, title: string, hours: number, tier: AchievementTier): Def {
  return {
    id,
    title,
    description: `Jogar ${hours} h seguidas numa única sessão`,
    tier,
    icon: 'clock',
    check: (m) => {
      const s = m.firstLongSession(hours * H)
      return s ? { ok: true, at: s.at, gameId: s.gameId } : { ok: false }
    },
    progress: (m) => ({ current: (m.longestSession?.seconds ?? 0) / H, target: hours, unit: 'h', gameId: m.longestSession?.gameId })
  }
}

function loyalDef(id: string, title: string, hours: number, tier: AchievementTier): Def {
  return {
    id,
    title,
    description: `Somar ${hours} h num mesmo jogo`,
    tier,
    icon: 'heart',
    check: (m) => {
      const g = m.games.find((x) => x.playtimeSeconds >= hours * H)
      return g ? { ok: true, gameId: g.id } : { ok: false }
    },
    progress: (m) => ({ current: (m.topGame?.playtimeSeconds ?? 0) / H, target: hours, unit: 'h', gameId: m.topGame?.id })
  }
}

function totalDef(id: string, title: string, hours: number, tier: AchievementTier): Def {
  return {
    id,
    title,
    description: `Somar ${hours} h jogadas na biblioteca`,
    tier,
    icon: 'clock',
    check: (m) => ({ ok: m.totalSeconds >= hours * H }),
    progress: (m) => ({ current: m.totalSeconds / H, target: hours, unit: 'h' })
  }
}

function streakDef(id: string, title: string, weeks: number, tier: AchievementTier): Def {
  return {
    id,
    title,
    description: `Chegar a ${weeks} semanas ativas seguidas`,
    tier,
    icon: 'fire',
    check: (m) => ({ ok: m.streakBest >= weeks }),
    progress: (m) => ({ current: m.streakBest, target: weeks, unit: '' })
  }
}

export const CATALOG: Def[] = [
  {
    id: 'start',
    title: 'Aperte Start',
    description: 'Jogar a primeira sessão pelo app',
    tier: 'bronze',
    icon: 'start',
    check: (m) => ({ ok: !!m.firstSessionAt, at: m.firstSessionAt })
  },
  totalDef('hours-10', 'Aquecendo', 10, 'bronze'),
  totalDef('hours-100', 'Veterano', 100, 'silver'),
  totalDef('hours-500', 'Lenda', 500, 'gold'),
  sessionDef('session-3', 'Maratona', 3, 'silver'),
  sessionDef('session-6', 'Ultramaratona', 6, 'gold'),
  loyalDef('loyal-50', 'Fiel', 50, 'gold'),
  loyalDef('loyal-100', 'Devoto', 100, 'platinum'),
  {
    id: 'beaten-1',
    title: 'Créditos finais',
    description: 'Marcar um jogo como Zerado',
    tier: 'silver',
    icon: 'flag',
    check: (m) => (m.beaten[0] ? { ok: true, gameId: m.beaten[0].id } : { ok: false }),
    progress: (m) => ({ current: m.beaten.length, target: 1, unit: '' })
  },
  {
    id: 'beaten-5',
    title: 'Caçador de créditos',
    description: 'Ter 5 jogos zerados',
    tier: 'gold',
    icon: 'flag',
    check: (m) => ({ ok: m.beaten.length >= 5 }),
    progress: (m) => ({ current: m.beaten.length, target: 5, unit: '' })
  },
  {
    id: 'completed-1',
    title: 'Perfeccionista',
    description: 'Marcar um jogo como 100%',
    tier: 'platinum',
    icon: 'trophy',
    check: (m) => (m.completed[0] ? { ok: true, gameId: m.completed[0].id } : { ok: false })
  },
  {
    id: 'archaeologist',
    title: 'Arqueólogo',
    description: 'Zerar um jogo que estava "Na fila" havia mais de 30 dias',
    tier: 'gold',
    icon: 'archive',
    check: (m) => (m.archaeologist ? { ok: true, at: m.archaeologist.at, gameId: m.archaeologist.gameId } : { ok: false })
  },
  {
    id: 'platforms-3',
    title: 'Viajante',
    description: 'Jogar em 3 plataformas diferentes',
    tier: 'silver',
    icon: 'map',
    check: (m) => ({ ok: m.platformsPlayed >= 3 }),
    progress: (m) => ({ current: m.platformsPlayed, target: 3, unit: '' })
  },
  {
    id: 'platforms-4',
    title: 'Globetrotter',
    description: 'Jogar nas 4 plataformas (PC, GBA, DS e Switch)',
    tier: 'gold',
    icon: 'map',
    check: (m) => ({ ok: m.platformsPlayed >= 4 }),
    progress: (m) => ({ current: m.platformsPlayed, target: 4, unit: '' })
  },
  {
    id: 'retro-10',
    title: 'Nostalgia',
    description: 'Somar 10 h em jogos de GBA e DS',
    tier: 'bronze',
    icon: 'retro',
    check: (m) => ({ ok: m.retroSeconds >= 10 * H }),
    progress: (m) => ({ current: m.retroSeconds / H, target: 10, unit: 'h' })
  },
  {
    id: 'genres-5',
    title: 'Eclético',
    description: 'Jogar jogos de 5 gêneros principais diferentes',
    tier: 'silver',
    icon: 'mask',
    check: (m) => ({ ok: m.genresPlayed >= 5 }),
    progress: (m) => ({ current: m.genresPlayed, target: 5, unit: '' })
  },
  {
    id: 'rated-1',
    title: 'Primeira impressão',
    description: 'Dar nota a um jogo',
    tier: 'bronze',
    icon: 'star',
    check: (m) => ({ ok: m.rated >= 1 })
  },
  {
    id: 'critic-10',
    title: 'Crítico',
    description: 'Avaliar os 5 critérios em 10 jogos',
    tier: 'silver',
    icon: 'star',
    check: (m) => ({ ok: m.fullyRated >= 10 }),
    progress: (m) => ({ current: m.fullyRated, target: 10, unit: '' })
  },
  {
    id: 'owl',
    title: 'Coruja',
    description: 'Começar uma sessão entre meia-noite e 5h',
    tier: 'bronze',
    icon: 'moon',
    check: (m) => (m.owl ? { ok: true, at: m.owl.at, gameId: m.owl.gameId } : { ok: false })
  },
  {
    id: 'favorites-5',
    title: 'Coração dividido',
    description: 'Marcar 5 jogos como favoritos',
    tier: 'bronze',
    icon: 'heart',
    check: (m) => ({ ok: m.favorites >= 5 }),
    progress: (m) => ({ current: m.favorites, target: 5, unit: '' })
  },
  {
    id: 'library-20',
    title: 'Estante cheia',
    description: 'Ter 20 jogos na biblioteca',
    tier: 'bronze',
    icon: 'shelf',
    check: (m) => ({ ok: m.librarySize >= 20 }),
    progress: (m) => ({ current: m.librarySize, target: 20, unit: '' })
  },
  streakDef('streak-4', 'Embalado', 4, 'silver'),
  streakDef('streak-12', 'Imparável', 12, 'gold'),
  {
    id: 'year-goal',
    title: 'Meta cumprida',
    description: 'Bater a meta de jogos zerados no ano',
    tier: 'platinum',
    icon: 'trophy',
    check: (m) => ({ ok: m.yearTarget > 0 && m.yearCompleted >= m.yearTarget }),
    progress: (m) => (m.yearTarget > 0 ? { current: m.yearCompleted, target: m.yearTarget, unit: '' } : { current: 0, target: 1, unit: '' })
  }
]

/* ---------- Semanas ---------- */

/** Segunda-feira (data local, AAAA-MM-DD) da semana de `d`. */
function mondayKey(d: Date): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return localDate(x)
}

function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function addWeeks(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return localDate(new Date(y, m - 1, d + n * 7))
}

function computeStreak(db: DatabaseSync): JourneyData['streak'] {
  // Semanas com sessão de 5+ min, agrupadas por segunda-feira no fuso local.
  const rows = db
    .prepare(
      `SELECT DISTINCT date(started_at, 'localtime', '-6 days', 'weekday 1') AS wk
         FROM sessions WHERE manual = 0 AND seconds >= ? ORDER BY wk`
    )
    .all(ACTIVE_SESSION_SECONDS) as { wk: string }[]
  const active = new Set(rows.map((r) => r.wk))
  const current = mondayKey(new Date())
  const states = new Map<string, WeekState>()
  const freezesUsed = new Set<string>()
  let run = 0
  let best = 0
  if (rows.length) {
    for (let wk = rows[0]!.wk; wk <= current; wk = addWeeks(wk, 1)) {
      if (active.has(wk)) {
        run++
        states.set(wk, 'active')
      } else if (wk === current) {
        states.set(wk, 'pending') // a semana ainda não acabou
      } else if (run > 0 && !freezesUsed.has(wk.slice(0, 7))) {
        freezesUsed.add(wk.slice(0, 7))
        states.set(wk, 'frozen')
      } else {
        run = 0
        states.set(wk, 'missed')
      }
      best = Math.max(best, run)
    }
  }
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const start = addWeeks(current, i - 11)
    return { start, state: states.get(start) ?? (start === current ? 'pending' : 'missed') }
  })
  return { current: run, best, freezeUsedThisMonth: freezesUsed.has(current.slice(0, 7)), weeks }
}

/* ---------- Metas ---------- */

export function readGoals(db: DatabaseSync): Goals {
  try {
    const raw = getPref(db, 'goals')
    const g = raw ? (JSON.parse(raw) as Partial<Goals>) : {}
    const num = (v: unknown, d: number, max: number): number =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d
    return {
      yearTarget: num(g.yearTarget, DEFAULT_GOALS.yearTarget, 365),
      weeklyHours: num(g.weeklyHours, DEFAULT_GOALS.weeklyHours, 168),
      weeklySessions: num(g.weeklySessions, DEFAULT_GOALS.weeklySessions, 100),
      weeklyCapHours: g.weeklyCapHours == null ? null : num(g.weeklyCapHours, 0, 168) || null
    }
  } catch {
    return DEFAULT_GOALS
  }
}

export function writeGoals(db: DatabaseSync, goals: Goals): void {
  setPref(db, 'goals', JSON.stringify(goals))
}

function yearProgress(db: DatabaseSync, target: number): JourneyData['year'] {
  const now = new Date()
  const year = now.getFullYear()
  const from = new Date(year, 0, 1).toISOString()
  const to = new Date(year + 1, 0, 1).toISOString()
  // Cada jogo conta uma vez no ano (Zerado e depois 100% não contam duas vezes).
  const rows = db
    .prepare(
      `SELECT e.game_id, MIN(e.at) AS at, g.title FROM status_events e JOIN games g ON g.id = e.game_id
        WHERE e.to_status IN ('beaten', 'completed') AND e.at >= ? AND e.at < ? AND g.missing = 0
        GROUP BY e.game_id ORDER BY at`
    )
    .all(from, to) as { game_id: number; at: string; title: string }[]
  // O ritmo conta a partir do primeiro uso do app no ano: quem começou em dezembro não aparece
  // "11 jogos atrás" só por ter chegado agora.
  const first = db.prepare('SELECT MIN(started_at) AS at FROM sessions WHERE manual = 0 AND started_at >= ?').get(from) as { at: string | null }
  const start = Math.max(new Date(year, 0, 1).getTime(), first.at ? new Date(first.at).getTime() : now.getTime())
  const end = new Date(year + 1, 0, 1).getTime()
  // Ritmo de "meta por ano" aplicado só ao tempo desde o começo (12/ano = 1 por mês de uso).
  const elapsed = Math.max(0, now.getTime() - start) / (end - new Date(year, 0, 1).getTime())
  return {
    year,
    completed: rows.length,
    expected: target > 0 ? Math.floor(target * elapsed) : 0,
    games: rows.map((r) => ({ gameId: r.game_id, title: r.title, at: r.at }))
  }
}

function weekProgress(db: DatabaseSync): JourneyData['week'] {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const iso = start.toISOString()
  const s = db
    .prepare('SELECT COALESCE(SUM(seconds), 0) AS seconds, COUNT(*) AS sessions FROM sessions WHERE manual = 0 AND started_at >= ?')
    .get(iso) as { seconds: number; sessions: number }
  const moved = db
    .prepare(`SELECT 1 FROM status_events WHERE from_status = 'backlog' AND to_status IS NOT NULL AND at >= ? LIMIT 1`)
    .get(iso)
  return { start: iso, seconds: s.seconds, sessions: s.sessions, backlogMoved: !!moved }
}

/* ---------- Nível ---------- */

/** Do nível N para o N+1 são 50 + 25·(N−1) pontos: os primeiros níveis sobem rápido. */
export function levelFor(points: number): { level: number; from: number; to: number } {
  let level = 1
  let from = 0
  let need = 50
  while (points >= from + need) {
    from += need
    level++
    need = 50 + 25 * (level - 1)
  }
  return { level, from, to: from + need }
}

/* ---------- Avaliação ---------- */

/**
 * Recalcula tudo, grava as conquistas novas e devolve o estado.
 * hideGame: com a pasta de ocultos trancada, nomes de jogos ocultos não aparecem.
 */
export function evaluate(db: DatabaseSync, hideHidden: boolean): { data: JourneyData; unlocked: AchievementState[] } {
  const goals = readGoals(db)
  const streak = computeStreak(db)
  const year = yearProgress(db, goals.yearTarget)
  const m = collect(db, goals, streak.best, year.completed)

  const stored = new Map(
    (db.prepare('SELECT id, unlocked_at, game_id FROM achievements').all() as { id: string; unlocked_at: string; game_id: number | null }[]).map(
      (r) => [r.id, r]
    )
  )
  const now = new Date().toISOString()
  const insert = db.prepare('INSERT OR IGNORE INTO achievements (id, unlocked_at, game_id) VALUES (?, ?, ?)')
  const fresh: string[] = []
  for (const d of CATALOG) {
    if (stored.has(d.id)) continue
    const r = d.check(m)
    if (!r.ok) continue
    const row = { id: d.id, unlocked_at: r.at ?? now, game_id: r.gameId ?? null }
    insert.run(row.id, row.unlocked_at, row.game_id)
    stored.set(d.id, row)
    fresh.push(d.id)
  }

  const byId = new Map(m.games.map((g) => [g.id, g]))
  const visibleTitle = (id: number | null | undefined): string | null => {
    if (id == null) return null
    const g = byId.get(id)
    if (!g || (hideHidden && g.hidden)) return null
    return g.title
  }

  const achievements: AchievementState[] = CATALOG.map((d) => {
    const s = stored.get(d.id)
    const p = !s && d.progress ? d.progress(m) : null
    const gameId = s ? s.game_id : (p?.gameId ?? null)
    const title = visibleTitle(gameId)
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      tier: d.tier,
      icon: d.icon,
      unlockedAt: s?.unlocked_at ?? null,
      gameId: title ? gameId : null,
      gameTitle: title,
      progress: p ? { current: Math.min(p.current, p.target), target: p.target, unit: p.unit } : null,
      hint: !s && title ? title : null
    }
  })

  const points = achievements.filter((a) => a.unlockedAt).reduce((s, a) => s + TIER_POINTS[a.tier], 0)
  const lv = levelFor(points)
  let showcase: string[] = []
  try {
    showcase = (JSON.parse(getPref(db, 'achievements.showcase') ?? '[]') as string[]).filter((id) => stored.has(id)).slice(0, 6)
  } catch {
    showcase = []
  }

  return {
    data: {
      points,
      level: lv.level,
      levelFrom: lv.from,
      levelTo: lv.to,
      achievements,
      showcase,
      goals,
      year: { ...year, games: year.games.filter((g) => !hideHidden || !byId.get(g.gameId)?.hidden) },
      week: weekProgress(db),
      streak
    },
    unlocked: achievements.filter((a) => fresh.includes(a.id))
  }
}

export function setShowcase(db: DatabaseSync, ids: string[]): void {
  setPref(db, 'achievements.showcase', JSON.stringify([...new Set(ids)].slice(0, 6)))
}
