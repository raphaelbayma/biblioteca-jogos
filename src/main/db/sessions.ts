import type { DatabaseSync } from 'node:sqlite'

export function startSession(db: DatabaseSync, gameId: number, startedAt: Date): number {
  const r = db
    .prepare('INSERT INTO sessions (game_id, started_at, seconds) VALUES (?, ?, 0)')
    .run(gameId, startedAt.toISOString())
  return Number(r.lastInsertRowid)
}

/** Atualiza a duração; com `endedAt`, fecha a sessão. Chamado periodicamente para não perder horas se o app cair. */
export function updateSession(db: DatabaseSync, sessionId: number, seconds: number, endedAt: Date | null): void {
  db.prepare('UPDATE sessions SET seconds = ?, ended_at = ? WHERE id = ?').run(
    Math.max(0, Math.round(seconds)),
    endedAt ? endedAt.toISOString() : null,
    sessionId
  )
}

/** Sessões que ficaram abertas (app fechado ou travado durante o jogo): fecha com a última duração registrada. */
export function closeDanglingSessions(db: DatabaseSync): number {
  const rows = db
    .prepare('SELECT id, started_at, seconds FROM sessions WHERE ended_at IS NULL')
    .all() as { id: number; started_at: string; seconds: number }[]
  const close = db.prepare('UPDATE sessions SET ended_at = ? WHERE id = ?')
  for (const r of rows) {
    close.run(new Date(new Date(r.started_at).getTime() + r.seconds * 1000).toISOString(), r.id)
  }
  return rows.length
}
