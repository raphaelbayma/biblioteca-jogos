/**
 * Orquestra a busca de capas, arte de fundo e gêneros para cada jogo.
 *
 *   PC:          Steam (sem chave) -> SteamGridDB (capa que faltar) -> IGDB (gêneros que faltarem)
 *   GBA / NDS:   SteamGridDB (capa vertical 600x900 + arte) -> libretro (caixa, sem chave) -> IGDB (gêneros, descrição)
 *   Switch:      IGDB -> SteamGridDB
 *
 * As imagens são baixadas para mediaDir()/<id>/ e servidas à interface pelo protocolo media://.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { PlatformId } from '../../shared/types'
import { mediaDir } from '../config'
import { setGenres } from '../db/library'
import { getBinary } from './http'
import { igdbSearch, type IgdbKeys } from './igdb'
import { libretroCover, libretroSupports } from './libretro'
import { sgdbCover, sgdbFindGame, sgdbHero } from './steamgriddb'
import { searchSteam, steamArt, steamDetails } from './steam'

export interface MetadataKeys {
  steamGridDb: string | null
  igdb: IgdbKeys | null
}

interface GameRow {
  id: number
  platform: PlatformId
  title: string
  raw_name: string
  region: string | null
  meta_term: string | null
  steam_appid: number | null
}

interface Found {
  coverUrl: string | null
  coverSource: string | null
  heroUrl: string | null
  genres: string[]
  description: string | null
  developer: string | null
  releaseDate: string | null
  steamAppid: number | null
  igdbId: number | null
}

const CONCURRENCY = 2

async function download(url: string, gameId: number, kind: 'cover' | 'hero'): Promise<string> {
  const { data, contentType } = await getBinary(url)
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg'
  const dir = join(mediaDir(), String(gameId))
  await mkdir(dir, { recursive: true })
  const rel = `${gameId}/${kind}.${ext}`
  await writeFile(join(mediaDir(), rel), data)
  return rel
}

export class MetadataService {
  private queue: number[] = []
  private active = 0

  constructor(
    private db: DatabaseSync,
    private getKeys: () => MetadataKeys,
    private onUpdated: (gameId: number) => void
  ) {}

  /** Coloca na fila os jogos que ainda não têm capa ou gêneros (ou que nunca foram buscados). */
  enqueueMissing(): number {
    const keys = this.getKeys()
    const rows = this.db
      .prepare(`
        SELECT g.id FROM games g
         WHERE g.missing = 0 AND (
               g.meta_status IN ('pending', 'error')
            OR (g.meta_status = 'not_found' AND ?)
            OR (g.cover_file IS NOT NULL AND g.cover_remote IS NULL)   -- capas de antes da Fase 3
            OR (g.hero_file IS NULL AND ?)
            OR (NOT EXISTS (SELECT 1 FROM game_tags gt JOIN tags t ON t.id = gt.tag_id
                             WHERE gt.game_id = g.id AND t.kind = 'genre') AND ?))`)
      .all(
        keys.steamGridDb || keys.igdb ? 1 : 0, // com chave nova, vale tentar de novo os não encontrados
        keys.steamGridDb ? 1 : 0,
        keys.igdb ? 1 : 0
      ) as { id: number }[]
    for (const r of rows) this.enqueue(r.id)
    return rows.length
  }

  enqueue(gameId: number): void {
    if (!this.queue.includes(gameId)) this.queue.push(gameId)
    this.pump()
  }

  private pump(): void {
    while (this.active < CONCURRENCY && this.queue.length) {
      const id = this.queue.shift()!
      this.active++
      void this.process(id).finally(() => {
        this.active--
        this.pump()
      })
    }
  }

  /** Busca e grava os metadados de um jogo. Exposto para o teste de linha de comando. */
  async process(gameId: number): Promise<void> {
    const game = this.db
      .prepare('SELECT id, platform, title, raw_name, region, meta_term, steam_appid FROM games WHERE id = ?')
      .get(gameId) as GameRow | undefined
    if (!game) return

    try {
      const found = await this.lookup(game)
      const coverFile = found.coverUrl ? await download(found.coverUrl, game.id, 'cover').catch(() => null) : null
      const heroFile = found.heroUrl ? await download(found.heroUrl, game.id, 'hero').catch(() => null) : null

      this.db
        .prepare(`
          UPDATE games SET
            cover_file      = COALESCE(?, cover_file),
            cover_source    = COALESCE(?, cover_source),
            cover_remote    = COALESCE(?, cover_remote),
            hero_file       = COALESCE(?, hero_file),
            description     = COALESCE(?, description),
            developer       = COALESCE(?, developer),
            release_date    = COALESCE(?, release_date),
            steam_appid     = COALESCE(?, steam_appid),
            igdb_id         = COALESCE(?, igdb_id),
            meta_status     = CASE WHEN COALESCE(?, cover_file) IS NOT NULL THEN 'ok' ELSE 'not_found' END,
            meta_error      = NULL,
            meta_fetched_at = ?
          WHERE id = ?`)
        .run(
          coverFile, coverFile ? found.coverSource : null, coverFile ? found.coverUrl : null, heroFile,
          found.description, found.developer, found.releaseDate,
          found.steamAppid, found.igdbId,
          coverFile,
          new Date().toISOString(), game.id
        )
      if (found.genres.length) setGenres(this.db, game.id, found.genres)
    } catch (err) {
      this.db
        .prepare(`UPDATE games SET meta_status = 'error', meta_error = ?, meta_fetched_at = ? WHERE id = ?`)
        .run((err as Error).message, new Date().toISOString(), game.id)
    }
    this.onUpdated(game.id)
  }

  private async lookup(game: GameRow): Promise<Found> {
    const keys = this.getKeys()
    const term = game.meta_term?.trim() || game.title
    const f: Found = {
      coverUrl: null, coverSource: null, heroUrl: null, genres: [],
      description: null, developer: null, releaseDate: null, steamAppid: null, igdbId: null
    }
    const setCover = (url: string | null, source: string): void => {
      if (url && !f.coverUrl) {
        f.coverUrl = url
        f.coverSource = source
      }
    }

    let sgdbTried = false

    // 1) Capa e arte principais
    if (game.platform === 'pc') {
      // Com termo personalizado, refaz a busca em vez de reaproveitar o appid antigo.
      const appid = game.meta_term ? (await searchSteam(term))?.appid : (game.steam_appid ?? (await searchSteam(term))?.appid)
      if (appid) {
        f.steamAppid = appid
        const [art, details] = await Promise.all([steamArt(appid), steamDetails(appid)])
        setCover(art.coverUrl, 'steam')
        f.heroUrl = art.heroUrl
        if (details) {
          f.genres = details.genres
          f.description = details.description
          f.developer = details.developer
          f.releaseDate = details.releaseDate
        }
      }
    } else {
      // Consoles: capa vertical 600x900 do SteamGridDB primeiro, no mesmo formato das capas de PC.
      // A caixa do libretro (quadrada ou deitada) fica como reserva.
      if (keys.steamGridDb) {
        sgdbTried = true
        const id = await sgdbFindGame(keys.steamGridDb, term, null).catch(() => null)
        if (id) {
          setCover(await sgdbCover(keys.steamGridDb, id).catch(() => null), 'steamgriddb')
          f.heroUrl = await sgdbHero(keys.steamGridDb, id).catch(() => null)
        }
      }
      if (libretroSupports(game.platform)) {
        setCover(await libretroCover(game.platform, game.meta_term ? term : game.raw_name, term, game.region), 'libretro')
      }
    }

    // 2) IGDB: gêneros e descrição que faltarem; capa como último recurso
    let igdbHit: Awaited<ReturnType<typeof igdbSearch>> | undefined
    if (keys.igdb && (!f.genres.length || !f.description)) {
      const r = (igdbHit = await igdbSearch(keys.igdb, term, game.platform).catch(() => null))
      if (r) {
        f.igdbId = r.id
        if (!f.genres.length) f.genres = r.genres
        f.description ??= r.description
        f.developer ??= r.developer
        f.releaseDate ??= r.releaseDate
        if (!f.coverUrl && !keys.steamGridDb) setCover(r.coverUrl, 'igdb')
      }
    }

    // 3) SteamGridDB: capa e arte de fundo que faltarem
    if (keys.steamGridDb && !sgdbTried && (!f.coverUrl || !f.heroUrl)) {
      const id = await sgdbFindGame(keys.steamGridDb, term, f.steamAppid).catch(() => null)
      if (id) {
        if (!f.coverUrl) setCover(await sgdbCover(keys.steamGridDb, id).catch(() => null), 'steamgriddb')
        if (!f.heroUrl) f.heroUrl = await sgdbHero(keys.steamGridDb, id).catch(() => null)
      }
    }

    // Último recurso para a capa: IGDB (quando há as duas chaves e o SteamGridDB não achou)
    if (!f.coverUrl && keys.igdb) {
      const r = igdbHit !== undefined ? igdbHit : await igdbSearch(keys.igdb, term, game.platform).catch(() => null)
      setCover(r?.coverUrl ?? null, 'igdb')
    }

    return f
  }
}
