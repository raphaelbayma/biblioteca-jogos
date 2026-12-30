import type { DatabaseSync } from 'node:sqlite'
import type { PlatformId, SessionRecord, StatsData } from '../../shared/types'

const WEEKS = 12

/** Segunda-feira 00:00 (hora local) da semana de `d`. */
function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (x.getDay() + 6) % 7 // 0 = segunda
  x.setDate(x.getDate() - dow)
  return x
}

/** excludeHidden: com a pasta de ocultos trancada, jogos ocultos não entram em nenhum número. */
export function getStats(db: DatabaseSync, excludeHidden = false): StatsData {
  const sessions = db
    .prepare(`
      SELECT s.id, s.game_id, s.started_at, s.ended_at, s.seconds, s.manual, g.title, g.platform
        FROM sessions s JOIN games g ON g.id = s.game_id
       WHERE g.missing = 0${excludeHidden ? " AND g.hidden = 0" : ""}`)
    .all() as {
    id: number
    game_id: number
    started_at: string
    ended_at: string | null
    seconds: number
    manual: number
    title: string
    platform: PlatformId
  }[]

  const now = new Date()
  const thisWeek = weekStart(now)
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const start = new Date(thisWeek)
    start.setDate(start.getDate() - (WEEKS - 1 - i) * 7)
    return { start: start.toISOString(), seconds: 0, sessions: 0 }
  })
  const firstWeek = new Date(weeks[0]!.start).getTime()
  const since30 = now.getTime() - 30 * 86_400_000

  let totalSeconds = 0
  let last30Seconds = 0
  let sessionCount = 0
  const perPlatform = new Map<PlatformId, number>()
  const perGame = new Map<number, { title: string; platform: PlatformId; seconds: number }>()

  for (const s of sessions) {
    totalSeconds += s.seconds
    perPlatform.set(s.platform, (perPlatform.get(s.platform) ?? 0) + s.seconds)
    const g = perGame.get(s.game_id) ?? { title: s.title, platform: s.platform, seconds: 0 }
    g.seconds += s.seconds
    perGame.set(s.game_id, g)

    // Horas lançadas à mão não têm data real: entram nos totais, não na linha do tempo.
    if (s.manual) continue
    sessionCount++
    const t = new Date(s.started_at).getTime()
    if (t >= since30) last30Seconds += s.seconds
    if (t >= firstWeek) {
      const idx = Math.floor((weekStart(new Date(t)).getTime() - firstWeek) / (7 * 86_400_000))
      const w = weeks[Math.min(WEEKS - 1, Math.max(0, idx))]!
      w.seconds += s.seconds
      w.sessions++
    }
  }

  const covers = new Map(
    (db.prepare('SELECT id, cover_file, meta_fetched_at FROM games').all() as {
      id: number
      cover_file: string | null
      meta_fetched_at: string | null
    }[]).map((r) => [r.id, r.cover_file ? `media://local/${r.cover_file}?v=${encodeURIComponent(r.meta_fetched_at ?? '0')}` : null])
  )

  return {
    totalSeconds,
    last30Seconds,
    sessionCount,
    gamesPlayed: [...perGame.values()].filter((g) => g.seconds > 0).length,
    weeks,
    byPlatform: [...perPlatform.entries()]
      .map(([platform, seconds]) => ({ platform, seconds }))
      .filter((p) => p.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds),
    topGames: [...perGame.entries()]
      .map(([gameId, g]) => ({ gameId, ...g, coverUrl: covers.get(gameId) ?? null }))
      .filter((g) => g.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 10),
    recent: sessions
      .filter((s) => !s.manual)
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, 12)
      .map((s) => ({
        id: s.id,
        gameId: s.game_id,
        title: s.title,
        platform: s.platform,
        startedAt: s.started_at,
        endedAt: s.ended_at,
        seconds: s.seconds,
        manual: false
      }))
  }
}

export function listSessions(db: DatabaseSync, gameId: number): SessionRecord[] {
  const rows = db
    .prepare(`
      SELECT s.id, s.game_id, s.started_at, s.ended_at, s.seconds, s.manual, g.title, g.platform
        FROM sessions s JOIN games g ON g.id = s.game_id
       WHERE s.game_id = ?
       ORDER BY s.manual DESC, s.started_at DESC`)
    .all(gameId) as {
    id: number
    game_id: number
    started_at: string
    ended_at: string | null
    seconds: number
    manual: number
    title: string
    platform: PlatformId
  }[]
  return rows.map((s) => ({
    id: s.id,
    gameId: s.game_id,
    title: s.title,
    platform: s.platform,
    startedAt: s.started_at,
    endedAt: s.ended_at,
    seconds: s.seconds,
    manual: s.manual === 1
  }))
}

/**
 * Horas jogadas antes do app: guardadas como uma única sessão manual por jogo.
 * Definir 0 apaga. Não mexe no "último jogado".
 */
export function setManualSeconds(db: DatabaseSync, gameId: number, seconds: number): void {
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM sessions WHERE game_id = ? AND manual = 1').run(gameId)
    if (seconds > 0) {
      const t = new Date().toISOString()
      db.prepare('INSERT INTO sessions (game_id, started_at, ended_at, seconds, manual) VALUES (?, ?, ?, ?, 1)').run(
        gameId,
        t,
        t,
        Math.round(seconds)
      )
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** Apaga uma sessão (ex.: jogo aberto por engano). Sessão em andamento não pode ser apagada. */
export function deleteSession(db: DatabaseSync, sessionId: number): boolean {
  const r = db.prepare('DELETE FROM sessions WHERE id = ? AND ended_at IS NOT NULL').run(sessionId)
  return Number(r.changes) > 0
}

export function getPref(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`pref.${key}`) as { value: string } | undefined
  return row?.value ?? null
}

export function setPref(db: DatabaseSync, key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    `pref.${key}`,
    value
  )
}
