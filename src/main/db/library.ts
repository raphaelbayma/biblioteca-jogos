import type { DatabaseSync } from 'node:sqlite'
import { cleanCriteria, overallRating, type ExeCandidate, type GamePatch, type GameRecord, type RatingCriteria, type ScanReport, type SyncResult } from '../../shared/types'

/**
 * Grava o resultado do scan no banco.
 * - Jogo novo: insere.
 * - Jogo existente: atualiza o que veio do disco, mas preserva título/executável travados pelo usuário,
 *   e tudo o que é do usuário (favorito, nota, status, tags, sessões).
 * - Jogo que sumiu do disco: marca `missing = 1` (não apaga, para não perder horas e tags).
 */
export function syncScan(db: DatabaseSync, report: ScanReport): SyncResult {
  const now = report.scannedAt
  const result: SyncResult = { added: 0, updated: 0, markedMissing: 0 }

  const findByPath = db.prepare('SELECT id FROM games WHERE source_path = ?')
  const insert = db.prepare(`
    INSERT INTO games (platform, source_path, raw_name, title, region, exe_path, exe_candidates, exe_confidence,
                       size_bytes, save_path, save_modified_at, added_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const update = db.prepare(`
    UPDATE games SET
      platform         = ?,
      raw_name         = ?,
      title            = CASE WHEN title_locked = 1 THEN title ELSE ? END,
      region           = ?,
      exe_path         = CASE WHEN exe_locked = 1 THEN exe_path ELSE ? END,
      exe_candidates   = ?,
      exe_confidence   = ?,
      size_bytes       = ?,
      save_path        = ?,
      save_modified_at = ?,
      missing          = 0,
      last_seen_at     = ?
    WHERE id = ?`)

  db.exec('BEGIN')
  try {
    for (const g of report.games) {
      const candidates = JSON.stringify(g.exeCandidates)
      const existing = findByPath.get(g.sourcePath) as { id: number } | undefined
      if (existing) {
        update.run(g.platform, g.rawName, g.title, g.region, g.exePath, candidates, g.exeConfidence,
          g.sizeBytes, g.savePath, g.saveModifiedAt, now, existing.id)
        result.updated++
      } else {
        insert.run(g.platform, g.sourcePath, g.rawName, g.title, g.region, g.exePath, candidates, g.exeConfidence,
          g.sizeBytes, g.savePath, g.saveModifiedAt, now, now)
        result.added++
      }
    }
    // Só marca como ausente se a raiz foi lida (evita "sumir" tudo com o disco desconectado).
    if (!report.warnings.some((w) => w.includes('não existe'))) {
      const r = db.prepare('UPDATE games SET missing = 1 WHERE last_seen_at < ? AND missing = 0').run(now)
      result.markedMissing = Number(r.changes)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return result
}

interface GameRow {
  id: number
  platform: GameRecord['platform']
  source_path: string
  raw_name: string
  title: string
  title_locked: number
  region: string | null
  exe_path: string | null
  exe_locked: number
  exe_candidates: string
  exe_confidence: GameRecord['exeConfidence']
  size_bytes: number
  save_path: string | null
  save_modified_at: string | null
  missing: number
  favorite: number
  hidden: number
  rating: number | null
  rating_criteria: string
  status: GameRecord['status']
  notes: string | null
  added_at: string
  last_seen_at: string
  last_played_at: string | null
  playtime_seconds: number
  cover_file: string | null
  hero_file: string | null
  cover_source: string | null
  meta_status: GameRecord['metaStatus']
  meta_error: string | null
  meta_term: string | null
  meta_fetched_at: string | null
  description: string | null
  release_date: string | null
  developer: string | null
}

function mediaUrl(file: string | null, version: string | null): string | null {
  if (!file) return null
  return `media://local/${file}?v=${encodeURIComponent(version ?? '0')}`
}

function tagsByGame(db: DatabaseSync, onlyId?: number): Map<number, { genres: string[]; tags: string[] }> {
  const rows = (
    onlyId === undefined
      ? db.prepare(`SELECT gt.game_id, t.name, t.kind FROM game_tags gt JOIN tags t ON t.id = gt.tag_id ORDER BY t.name COLLATE NOCASE`).all()
      : db
          .prepare(`SELECT gt.game_id, t.name, t.kind FROM game_tags gt JOIN tags t ON t.id = gt.tag_id WHERE gt.game_id = ? ORDER BY t.name COLLATE NOCASE`)
          .all(onlyId)
  ) as { game_id: number; name: string; kind: 'user' | 'genre' }[]
  const map = new Map<number, { genres: string[]; tags: string[] }>()
  for (const r of rows) {
    let entry = map.get(r.game_id)
    if (!entry) map.set(r.game_id, (entry = { genres: [], tags: [] }))
    ;(r.kind === 'genre' ? entry.genres : entry.tags).push(r.name)
  }
  return map
}

/** Lista padrão: último jogado primeiro; os nunca jogados depois, em ordem alfabética. */
export function listGames(db: DatabaseSync, onlyId?: number): GameRecord[] {
  // Um jogo só (a cada favorito, nota etc.): soma só as sessões dele, pelo índice, em vez da biblioteca toda.
  const rows = (
    onlyId === undefined
      ? db
          .prepare(`
      SELECT g.*, st.last_played_at, st.playtime_seconds
        FROM games g
        JOIN game_stats st ON st.game_id = g.id
       ORDER BY st.last_played_at IS NULL, st.last_played_at DESC, g.title COLLATE NOCASE`)
          .all()
      : db
          .prepare(`
      SELECT g.*,
             (SELECT MAX(CASE WHEN manual = 0 THEN COALESCE(ended_at, started_at) END) FROM sessions WHERE game_id = g.id) AS last_played_at,
             (SELECT COALESCE(SUM(seconds), 0) FROM sessions WHERE game_id = g.id) AS playtime_seconds
        FROM games g
       WHERE g.id = ?`)
          .all(onlyId)
  ) as unknown as GameRow[]
  const tags = tagsByGame(db, onlyId)

  return rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    sourcePath: r.source_path,
    rawName: r.raw_name,
    title: r.title,
    titleLocked: r.title_locked === 1,
    region: r.region,
    exePath: r.exe_path,
    exeLocked: r.exe_locked === 1,
    exeCandidates: JSON.parse(r.exe_candidates) as ExeCandidate[],
    exeConfidence: r.exe_confidence,
    sizeBytes: r.size_bytes,
    savePath: r.save_path,
    saveModifiedAt: r.save_modified_at,
    missing: r.missing === 1,
    favorite: r.favorite === 1,
    hidden: r.hidden === 1,
    rating: r.rating,
    ratings: cleanCriteria(JSON.parse(r.rating_criteria || '{}') as RatingCriteria),
    status: r.status,
    notes: r.notes,
    addedAt: r.added_at,
    lastSeenAt: r.last_seen_at,
    lastPlayedAt: r.last_played_at,
    playtimeSeconds: r.playtime_seconds,
    coverUrl: mediaUrl(r.cover_file, r.meta_fetched_at),
    heroUrl: mediaUrl(r.hero_file, r.meta_fetched_at),
    coverSource: r.cover_source,
    metaStatus: r.meta_status,
    metaError: r.meta_error,
    metaTerm: r.meta_term,
    description: r.description,
    releaseDate: r.release_date,
    developer: r.developer,
    genres: tags.get(r.id)?.genres ?? [],
    tags: tags.get(r.id)?.tags ?? []
  }))
}

function tagId(db: DatabaseSync, name: string, kind: 'user' | 'genre'): number {
  const existing = db.prepare('SELECT id, kind FROM tags WHERE name = ?').get(name) as { id: number; kind: string } | undefined
  if (existing) return existing.id
  return Number(db.prepare('INSERT INTO tags (name, kind) VALUES (?, ?)').run(name, kind).lastInsertRowid)
}

function replaceTags(db: DatabaseSync, gameId: number, names: string[], kind: 'user' | 'genre'): void {
  db.prepare(
    `DELETE FROM game_tags WHERE game_id = ? AND tag_id IN (SELECT id FROM tags WHERE kind = ?)`
  ).run(gameId, kind)
  const link = db.prepare('INSERT OR IGNORE INTO game_tags (game_id, tag_id) VALUES (?, ?)')
  for (const n of [...new Set(names.map((x) => x.trim()).filter(Boolean))]) link.run(gameId, tagId(db, n, kind))
  // Tags do usuário que ficaram sem jogo somem da barra lateral.
  db.exec(`DELETE FROM tags WHERE kind = 'user' AND id NOT IN (SELECT tag_id FROM game_tags)`)
}

export function setGenres(db: DatabaseSync, gameId: number, genres: string[]): void {
  replaceTags(db, gameId, genres, 'genre')
}

export function updateGame(db: DatabaseSync, gameId: number, patch: GamePatch): void {
  const sets: string[] = []
  const values: (string | number | null)[] = []
  const set = (sql: string, v: string | number | null): void => {
    sets.push(sql)
    values.push(v)
  }

  if (patch.favorite !== undefined) set('favorite = ?', patch.favorite ? 1 : 0)
  if (patch.hidden !== undefined) set('hidden = ?', patch.hidden ? 1 : 0)
  if (patch.ratings !== undefined) {
    const criteria = cleanCriteria(patch.ratings)
    set('rating_criteria = ?', JSON.stringify(criteria))
    set('rating = ?', overallRating(criteria))
  } else if (patch.rating !== undefined) {
    set('rating = ?', patch.rating === null ? null : Math.min(5, Math.max(0.5, Math.round(patch.rating * 2) / 2)))
  }
  if (patch.status !== undefined) {
    set('status = ?', patch.status)
    // Histórico de status: dá a data em que um jogo foi zerado e há quanto tempo estava na fila.
    const cur = db.prepare('SELECT status FROM games WHERE id = ?').get(gameId) as { status: string | null } | undefined
    if (cur && cur.status !== patch.status) {
      db.prepare('INSERT INTO status_events (game_id, from_status, to_status, at) VALUES (?, ?, ?, ?)').run(
        gameId,
        cur.status,
        patch.status,
        new Date().toISOString()
      )
    }
  }
  if (patch.notes !== undefined) set('notes = ?', patch.notes?.trim() || null)
  if (patch.title !== undefined) {
    if (patch.title && patch.title.trim()) {
      set('title = ?', patch.title.trim())
      sets.push('title_locked = 1')
    } else {
      sets.push('title_locked = 0') // o próximo scan restaura o nome detectado
    }
  }
  if (patch.exePath !== undefined) {
    if (patch.exePath) {
      set('exe_path = ?', patch.exePath)
      sets.push('exe_locked = 1')
    } else {
      sets.push(`exe_locked = 0, exe_path = json_extract(exe_candidates, '$[0].path')`)
    }
  }

  db.exec('BEGIN')
  try {
    if (sets.length) db.prepare(`UPDATE games SET ${sets.join(', ')} WHERE id = ?`).run(...values, gameId)
    if (patch.tags) replaceTags(db, gameId, patch.tags, 'user')
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** Define o termo de busca de capa (null = usar o nome do jogo) e marca para buscar de novo. */
export function setMetaTerm(db: DatabaseSync, gameId: number, term: string | null): void {
  db.prepare(`UPDATE games SET meta_term = ?, meta_status = 'pending' WHERE id = ?`).run(term?.trim() || null, gameId)
}

export function listAllTags(db: DatabaseSync): { name: string; kind: 'user' | 'genre' }[] {
  return db.prepare('SELECT name, kind FROM tags ORDER BY name COLLATE NOCASE').all() as {
    name: string
    kind: 'user' | 'genre'
  }[]
}
