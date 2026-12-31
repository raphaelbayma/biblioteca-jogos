import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dataDir } from '../config'

/**
 * Migrações em ordem. Cada uma roda uma única vez; a versão fica em PRAGMA user_version.
 * Nunca editar uma migração já publicada: criar a próxima.
 */
const MIGRATIONS: string[] = [
  // 1 — schema inicial
  `
  CREATE TABLE games (
    id               INTEGER PRIMARY KEY,
    platform         TEXT    NOT NULL CHECK (platform IN ('pc','gba','nds','switch')),
    source_path      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    raw_name         TEXT    NOT NULL,
    title            TEXT    NOT NULL,
    title_locked     INTEGER NOT NULL DEFAULT 0,  -- 1 = título editado pelo usuário; o scan não sobrescreve
    region           TEXT,
    exe_path         TEXT,
    exe_locked       INTEGER NOT NULL DEFAULT 0,  -- 1 = executável escolhido pelo usuário
    exe_candidates   TEXT    NOT NULL DEFAULT '[]',
    exe_confidence   TEXT,
    launch_args      TEXT,
    size_bytes       INTEGER NOT NULL DEFAULT 0,
    save_path        TEXT,
    save_modified_at TEXT,
    favorite         INTEGER NOT NULL DEFAULT 0,
    hidden           INTEGER NOT NULL DEFAULT 0,
    rating           INTEGER CHECK (rating BETWEEN 1 AND 5),
    status           TEXT    CHECK (status IN ('backlog','playing','beaten','completed','abandoned')),
    notes            TEXT,
    missing          INTEGER NOT NULL DEFAULT 0,
    added_at         TEXT    NOT NULL,
    last_seen_at     TEXT    NOT NULL
  );

  CREATE TABLE sessions (
    id         INTEGER PRIMARY KEY,
    game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    started_at TEXT    NOT NULL,
    ended_at   TEXT,
    seconds    INTEGER NOT NULL DEFAULT 0,
    manual     INTEGER NOT NULL DEFAULT 0  -- 1 = horas lançadas à mão (jogadas antes do app)
  );
  CREATE INDEX sessions_game ON sessions(game_id, started_at);

  CREATE TABLE tags (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('user','genre'))
  );
  CREATE TABLE game_tags (
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    tag_id  INTEGER NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
    PRIMARY KEY (game_id, tag_id)
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE VIEW game_stats AS
    SELECT g.id AS game_id,
           COALESCE(SUM(s.seconds), 0) AS playtime_seconds,
           MAX(CASE WHEN s.manual = 0 THEN COALESCE(s.ended_at, s.started_at) END) AS last_played_at
      FROM games g
      LEFT JOIN sessions s ON s.game_id = g.id
     GROUP BY g.id;
  `,
  // 2 — metadados (capas, arte de fundo, descrição) vindos da web
  `
  ALTER TABLE games ADD COLUMN cover_file      TEXT;     -- relativo a mediaDir()
  ALTER TABLE games ADD COLUMN hero_file       TEXT;
  ALTER TABLE games ADD COLUMN cover_source    TEXT;     -- steam | libretro | steamgriddb | igdb
  ALTER TABLE games ADD COLUMN meta_status     TEXT NOT NULL DEFAULT 'pending'
                                               CHECK (meta_status IN ('pending','ok','not_found','error'));
  ALTER TABLE games ADD COLUMN meta_error      TEXT;
  ALTER TABLE games ADD COLUMN meta_fetched_at TEXT;
  ALTER TABLE games ADD COLUMN meta_term       TEXT;     -- termo de busca definido pelo usuário
  ALTER TABLE games ADD COLUMN steam_appid     INTEGER;
  ALTER TABLE games ADD COLUMN igdb_id         INTEGER;
  ALTER TABLE games ADD COLUMN description     TEXT;
  ALTER TABLE games ADD COLUMN release_date    TEXT;
  ALTER TABLE games ADD COLUMN developer       TEXT;
  `,
  // 3 — Fase 3: capa remota (Discord), pastas de save manuais, sugestões dispensadas
  `
  ALTER TABLE games ADD COLUMN cover_remote     TEXT;                       -- URL https da capa
  ALTER TABLE games ADD COLUMN save_dirs_custom TEXT NOT NULL DEFAULT '[]'; -- pastas de save escolhidas pelo usuário
  CREATE TABLE dismissed_suggestions (
    igdb_id      INTEGER PRIMARY KEY,
    title        TEXT NOT NULL,
    dismissed_at TEXT NOT NULL
  );
  `,
  // 4 — nota com meias estrelas (REAL) e nota por critério
  `
  ALTER TABLE games ADD COLUMN rating_half REAL CHECK (rating_half IS NULL OR rating_half BETWEEN 0.5 AND 5);
  UPDATE games SET rating_half = rating;
  ALTER TABLE games DROP COLUMN rating;
  ALTER TABLE games RENAME COLUMN rating_half TO rating;
  ALTER TABLE games ADD COLUMN rating_criteria TEXT NOT NULL DEFAULT '{}'; -- JSON {gameplay, fun, graphics, sound, story}
  `,
  // 5 — desempenho com muitas sessões: soma as sessões uma vez só (índice que cobre as colunas usadas)
  //     em vez de cruzar cada jogo com a tabela inteira; índice por data para "sessões recentes".
  `
  CREATE INDEX sessions_totals ON sessions(game_id, manual, seconds, started_at, ended_at);
  CREATE INDEX sessions_started ON sessions(started_at);
  DROP VIEW game_stats;
  CREATE VIEW game_stats AS
    SELECT g.id AS game_id,
           COALESCE(a.playtime_seconds, 0) AS playtime_seconds,
           a.last_played_at
      FROM games g
      LEFT JOIN (
        SELECT game_id,
               SUM(seconds) AS playtime_seconds,
               MAX(CASE WHEN manual = 0 THEN COALESCE(ended_at, started_at) END) AS last_played_at
          FROM sessions
         GROUP BY game_id
      ) a ON a.game_id = g.id;
  `,
  // 6 — conquistas: quando cada uma foi desbloqueada, e o histórico de status (para saber quando um
  //     jogo foi zerado e há quanto tempo estava na fila).
  `
  CREATE TABLE achievements (
    id TEXT PRIMARY KEY,
    unlocked_at TEXT NOT NULL,
    game_id INTEGER REFERENCES games(id) ON DELETE SET NULL
  );
  CREATE TABLE status_events (
    id INTEGER PRIMARY KEY,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX status_events_at ON status_events(at);
  CREATE INDEX status_events_game ON status_events(game_id, at);
  `
]

export function openDatabase(file = join(dataDir(), 'library.db')): DatabaseSync {
  mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  migrate(db)
  return db
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  let version = row.user_version
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version]!
    db.exec('BEGIN')
    try {
      db.exec(sql)
      db.exec(`PRAGMA user_version = ${version + 1}`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw new Error(`Falha na migração ${version + 1}: ${(err as Error).message}`)
    }
    version++
  }
}
