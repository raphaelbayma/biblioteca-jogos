/**
 * Sugestões de jogos que o usuário não tem, a partir do que ele mais joga.
 *
 * Perfil: cada jogo da biblioteca pesa pelas horas jogadas, nota, favorito e progresso.
 * Candidatos (IGDB):
 *   1. "parecidos" (similar_games) dos jogos de maior peso;
 *   2. os mais bem avaliados dos gêneros de maior peso.
 * Ficam só jogos lançados, das plataformas que o usuário joga (PC, GBA, DS, Switch),
 * que ele não tem e não dispensou. Resultado guardado em cache por 24 h.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { PlatformId, Suggestion, SuggestionsResult } from '../shared/types'
import { cacheDir } from './config'
import { IGDB_PLATFORM_IDS, genrePt, igdbGenreNamesFor, igdbQuery, type IgdbKeys } from './metadata/igdb'
import { similarity } from './metadata/match'

const CACHE_TTL_MS = 24 * 3600 * 1000
const MAX_RESULTS = 30
const PLATFORM_BY_IGDB = new Map(Object.entries(IGDB_PLATFORM_IDS).map(([k, v]) => [v, k as PlatformId]))
const PLAYABLE = Object.values(IGDB_PLATFORM_IDS)

interface OwnedGame {
  id: number
  title: string
  igdb_id: number | null
  playtime: number
  rating: number | null
  favorite: number
  status: string | null
  genres: string | null
}

interface IgdbCandidate {
  id: number
  name: string
  url?: string
  summary?: string
  first_release_date?: number
  total_rating?: number
  total_rating_count?: number
  platforms?: number[]
  cover?: { image_id: string }
  genres?: { id: number; name: string }[]
  themes?: { id: number; name: string }[]
}

const FIELDS =
  'fields name,url,summary,first_release_date,total_rating,total_rating_count,platforms,cover.image_id,genres.name,themes.name;'

function weightOf(g: OwnedGame): number {
  let w = 0.5 // todo jogo da biblioteca conta um pouco, mesmo sem horas
  w += Math.min(g.playtime / 3600, 60) // horas, com teto para um jogo não dominar tudo
  if (g.rating) w += (g.rating - 3) * 4
  if (g.favorite) w += 6
  if (g.status === 'beaten' || g.status === 'completed') w += 3
  if (g.status === 'abandoned') w -= 4
  return Math.max(0, w)
}

function ownedGames(db: DatabaseSync): OwnedGame[] {
  return db
    .prepare(`
      SELECT g.id, g.title, g.igdb_id, st.playtime_seconds AS playtime, g.rating, g.favorite, g.status,
             (SELECT group_concat(t.name, '|') FROM game_tags gt JOIN tags t ON t.id = gt.tag_id
               WHERE gt.game_id = g.id AND t.kind = 'genre') AS genres
        FROM games g JOIN game_stats st ON st.game_id = g.id
       WHERE g.missing = 0 AND g.hidden = 0`)
    .all() as unknown as OwnedGame[]
}

/** Assinatura do perfil: muda quando horas, notas ou a biblioteca mudam o suficiente para valer recalcular. */
function signature(owned: OwnedGame[]): string {
  return owned
    .map((g) => `${g.id}:${Math.round(weightOf(g))}`)
    .sort()
    .join(',')
}

export async function getSuggestions(
  db: DatabaseSync,
  keys: IgdbKeys | null,
  force = false
): Promise<SuggestionsResult> {
  if (!keys) return { status: 'no_keys', items: [], generatedAt: null, topGenres: [] }

  const owned = ownedGames(db)
  const sig = signature(owned)
  const cacheFile = join(cacheDir(), 'suggestions.json')
  const dismissed = new Set(
    (db.prepare('SELECT igdb_id FROM dismissed_suggestions').all() as { igdb_id: number }[]).map((r) => r.igdb_id)
  )

  if (!force) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, 'utf8')) as SuggestionsResult & { sig: string }
      if (cached.sig === sig && Date.now() - new Date(cached.generatedAt!).getTime() < CACHE_TTL_MS) {
        return {
          ...cached,
          items: cached.items
            .filter((s) => !dismissed.has(s.igdbId))
            .map((s) => ({ ...s, genres: [...new Set(s.genres.map(genrePt))] }))
        }
      }
    } catch {
      /* sem cache */
    }
  }

  // Perfil por gênero
  const genreWeight = new Map<string, number>()
  for (const g of owned) {
    const w = weightOf(g)
    for (const name of g.genres?.split('|') ?? []) genreWeight.set(name, (genreWeight.get(name) ?? 0) + w)
  }
  const topGenres = [...genreWeight.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const totalGenreWeight = [...genreWeight.values()].reduce((a, b) => a + b, 0) || 1

  // Sementes para "parecidos": jogos de maior peso que têm id no IGDB
  const seeds = owned
    .filter((g) => g.igdb_id)
    .map((g) => ({ ...g, w: weightOf(g) }))
    .sort((a, b) => b.w - a.w)
    .slice(0, 6)

  const candidates = new Map<number, { game: IgdbCandidate; score: number; because: { kind: 'similar' | 'genre'; label: string; w: number }[] }>()
  const add = (game: IgdbCandidate, score: number, reason: { kind: 'similar' | 'genre'; label: string; w: number }): void => {
    const c = candidates.get(game.id) ?? { game, score: 0, because: [] }
    c.score += score
    c.because.push(reason)
    candidates.set(game.id, c)
  }

  const now = Date.now() / 1000
  const playableWhere = `platforms = (${PLAYABLE.join(',')}) & first_release_date < ${Math.floor(now)} & version_parent = null`

  // 1) Parecidos com os jogos de maior peso
  if (seeds.length) {
    const seedRows = await igdbQuery<{ id: number; similar_games?: number[] }>(
      keys,
      'games',
      `fields similar_games; where id = (${seeds.map((s) => s.igdb_id).join(',')}); limit ${seeds.length};`
    )
    const simIds = new Map<number, { seedTitle: string; w: number }[]>()
    for (const row of seedRows) {
      const seed = seeds.find((s) => s.igdb_id === row.id)!
      for (const id of row.similar_games ?? []) {
        const arr = simIds.get(id) ?? []
        arr.push({ seedTitle: seed.title, w: seed.w })
        simIds.set(id, arr)
      }
    }
    if (simIds.size) {
      const games = await igdbQuery<IgdbCandidate>(
        keys,
        'games',
        `${FIELDS} where id = (${[...simIds.keys()].slice(0, 200).join(',')}) & ${playableWhere}; limit 200;`
      )
      const maxSeedW = Math.max(...seeds.map((s) => s.w), 1)
      for (const g of games) {
        for (const s of simIds.get(g.id) ?? []) add(g, 3 + 4 * (s.w / maxSeedW), { kind: 'similar', label: s.seedTitle, w: s.w })
      }
    }
  }

  // 2) Mais bem avaliados dos gêneros favoritos
  if (topGenres.length) {
    const igdbNames = topGenres.flatMap(([pt]) => igdbGenreNamesFor(pt))
    const quoted = igdbNames.map((n) => `"${n.replace(/"/g, '\\"')}"`).join(',')
    const [genres, themes] = await Promise.all([
      igdbQuery<{ id: number; name: string }>(keys, 'genres', `fields name; where name = (${quoted}); limit 50;`),
      igdbQuery<{ id: number; name: string }>(keys, 'themes', `fields name; where name = (${quoted},"Action"); limit 50;`)
    ])
    for (const [pt, w] of topGenres) {
      const names = new Set(igdbGenreNamesFor(pt))
      const gIds = genres.filter((x) => names.has(x.name)).map((x) => x.id)
      // "Ação" não é gênero no IGDB, é tema
      const tIds = pt === 'Ação' ? themes.filter((x) => x.name === 'Action').map((x) => x.id) : []
      const filter = gIds.length ? `genres = (${gIds.join(',')})` : tIds.length ? `themes = (${tIds.join(',')})` : null
      if (!filter) continue
      const games = await igdbQuery<IgdbCandidate>(
        keys,
        'games',
        `${FIELDS} where ${filter} & ${playableWhere} & total_rating_count > 60; sort total_rating desc; limit 40;`
      )
      for (const g of games) add(g, 2 * (w / totalGenreWeight) * 3, { kind: 'genre', label: pt, w })
    }
  }

  // Filtra o que o usuário já tem ou dispensou; ordena
  const ownedIgdb = new Set(owned.map((g) => g.igdb_id).filter(Boolean))
  const items: Suggestion[] = []
  for (const c of candidates.values()) {
    const g = c.game
    if (ownedIgdb.has(g.id) || dismissed.has(g.id)) continue
    if (owned.some((o) => similarity(o.title, g.name) >= 0.85)) continue
    const platforms = [...new Set((g.platforms ?? []).map((p) => PLATFORM_BY_IGDB.get(p)).filter(Boolean))] as PlatformId[]
    if (!platforms.length) continue
    const rating = g.total_rating ?? null
    const score = c.score + (rating ? (rating - 70) / 15 : 0)
    const best = [...c.because].sort((a, b) => (a.kind === b.kind ? b.w - a.w : a.kind === 'similar' ? -1 : 1))[0]!
    items.push({
      igdbId: g.id,
      title: g.name,
      url: g.url ?? null,
      summary: g.summary ?? null,
      year: g.first_release_date ? new Date(g.first_release_date * 1000).getFullYear() : null,
      rating: rating ? Math.round(rating) : null,
      platforms,
      genres: [...new Set((g.genres ?? []).map((x) => genrePt(x.name)))],
      coverUrl: g.cover ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${g.cover.image_id}.jpg` : null,
      reason: best.kind === 'similar' ? `Parecido com ${best.label}` : `Porque você joga ${best.label}`,
      score
    })
  }
  items.sort((a, b) => b.score - a.score)

  const result: SuggestionsResult = {
    status: 'ok',
    items: items.slice(0, MAX_RESULTS),
    generatedAt: new Date().toISOString(),
    topGenres: topGenres.map(([g]) => g)
  }
  await mkdir(cacheDir(), { recursive: true })
  await writeFile(cacheFile, JSON.stringify({ ...result, sig }))
  return result
}

export function dismissSuggestion(db: DatabaseSync, igdbId: number, title: string): void {
  db.prepare('INSERT OR REPLACE INTO dismissed_suggestions (igdb_id, title, dismissed_at) VALUES (?, ?, ?)').run(
    igdbId,
    title,
    new Date().toISOString()
  )
}

export function clearDismissed(db: DatabaseSync): number {
  return Number(db.prepare('DELETE FROM dismissed_suggestions').run().changes)
}
