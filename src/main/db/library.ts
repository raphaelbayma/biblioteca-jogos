import type { DatabaseSync } from 'node:sqlite'
import type { ExeCandidate, GameRecord, ScanReport, SyncResult } from '../../shared/types'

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
  region: string | null
  exe_path: string | null
  exe_candidates: string
  exe_confidence: GameRecord['exeConfidence']
  size_bytes: number
  save_path: string | null
  save_modified_at: string | null
  missing: number
  favorite: number
  hidden: number
  rating: number | null
  status: string | null
  added_at: string
  last_seen_at: string
  last_played_at: string | null
  playtime_seconds: number
}

/** Lista padrão: último jogado primeiro; os nunca jogados depois, em ordem alfabética. */
export function listGames(db: DatabaseSync): GameRecord[] {
  const rows = db
    .prepare(`
      SELECT g.*, st.last_played_at, st.playtime_seconds
        FROM games g
        JOIN game_stats st ON st.game_id = g.id
       ORDER BY st.last_played_at IS NULL, st.last_played_at DESC, g.title COLLATE NOCASE`)
    .all() as unknown as GameRow[]

  return rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    sourcePath: r.source_path,
    rawName: r.raw_name,
    title: r.title,
    region: r.region,
    exePath: r.exe_path,
    exeCandidates: JSON.parse(r.exe_candidates) as ExeCandidate[],
    exeConfidence: r.exe_confidence,
    sizeBytes: r.size_bytes,
    savePath: r.save_path,
    saveModifiedAt: r.save_modified_at,
    missing: r.missing === 1,
    favorite: r.favorite === 1,
    hidden: r.hidden === 1,
    rating: r.rating,
    status: r.status,
    addedAt: r.added_at,
    lastSeenAt: r.last_seen_at,
    lastPlayedAt: r.last_played_at,
    playtimeSeconds: r.playtime_seconds
  }))
}
