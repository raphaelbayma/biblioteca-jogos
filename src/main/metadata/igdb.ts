/**
 * IGDB (Twitch) — gêneros, descrição, data e capa, inclusive de jogos de console.
 * Requer Client ID + Client Secret de um app em https://dev.twitch.tv/console/apps
 */
import type { PlatformId } from '../../shared/types'
import { getJson } from './http'
import { pickBest, searchVariants } from './match'

const PLATFORM_IDS: Record<PlatformId, number> = { pc: 6, gba: 24, nds: 20, switch: 130 }

/** Gêneros do IGDB traduzidos para os mesmos nomes que a Steam usa em português. */
const GENRE_PT: Record<string, string> = {
  'Role-playing (RPG)': 'RPG',
  Adventure: 'Aventura',
  Platform: 'Plataforma',
  Shooter: 'Tiro',
  Fighting: 'Luta',
  Racing: 'Corrida',
  Sport: 'Esportes',
  Strategy: 'Estratégia',
  'Real Time Strategy (RTS)': 'Estratégia',
  'Turn-based strategy (TBS)': 'Estratégia',
  Tactical: 'Tática',
  Simulator: 'Simulação',
  Puzzle: 'Quebra-cabeça',
  Music: 'Música',
  "Hack and slash/Beat 'em up": 'Hack and slash',
  Arcade: 'Arcade',
  Indie: 'Indie',
  'Visual Novel': 'Visual novel',
  'Card & Board Game': 'Cartas e tabuleiro',
  'Point-and-click': 'Point-and-click',
  'Quiz/Trivia': 'Quiz',
  Pinball: 'Pinball',
  MOBA: 'MOBA'
}

export interface IgdbKeys {
  clientId: string
  clientSecret: string
}

let token: { value: string; expiresAt: number; clientId: string } | null = null

async function getToken(keys: IgdbKeys): Promise<string> {
  if (token && token.clientId === keys.clientId && Date.now() < token.expiresAt) return token.value
  const url =
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(keys.clientId)}` +
    `&client_secret=${encodeURIComponent(keys.clientSecret)}&grant_type=client_credentials`
  const r = await getJson<{ access_token: string; expires_in: number }>(url, { method: 'POST' })
  token = { value: r.access_token, expiresAt: Date.now() + (r.expires_in - 300) * 1000, clientId: keys.clientId }
  return token.value
}

interface IgdbGame {
  id: number
  name: string
  summary?: string
  first_release_date?: number
  genres?: { name: string }[]
  themes?: { name: string }[]
  cover?: { image_id: string }
  involved_companies?: { developer: boolean; company: { name: string } }[]
}

export interface IgdbResult {
  id: number
  name: string
  genres: string[]
  description: string | null
  releaseDate: string | null
  developer: string | null
  coverUrl: string | null
}

/** Consulta qualquer endpoint do IGDB (games, genres, themes…) com a linguagem Apicalypse. */
export async function igdbQuery<T>(keys: IgdbKeys, endpoint: string, body: string): Promise<T[]> {
  const t = await getToken(keys)
  return getJson<T[]>(`https://api.igdb.com/v4/${endpoint}`, {
    method: 'POST',
    headers: { 'Client-ID': keys.clientId, Authorization: `Bearer ${t}`, 'Content-Type': 'text/plain' },
    body
  })
}

const query = (keys: IgdbKeys, body: string): Promise<IgdbGame[]> => igdbQuery<IgdbGame>(keys, 'games', body)

export const IGDB_PLATFORM_IDS = PLATFORM_IDS

/** Nome em português (como guardado nas tags) -> nomes de gênero do IGDB. */
export function igdbGenreNamesFor(ptName: string): string[] {
  return Object.entries(GENRE_PT)
    .filter(([, pt]) => pt === ptName)
    .map(([en]) => en)
    .concat(Object.values(GENRE_PT).includes(ptName) ? [] : [ptName])
}

export async function igdbSearch(keys: IgdbKeys, title: string, platform: PlatformId): Promise<IgdbResult | null> {
  for (const term of searchVariants(title)) {
    const safe = term.replace(/"/g, '\\"')
    const games = await query(
      keys,
      `search "${safe}"; fields name,summary,first_release_date,genres.name,themes.name,cover.image_id,` +
        `involved_companies.developer,involved_companies.company.name; where platforms = (${PLATFORM_IDS[platform]}); limit 10;`
    )
    const g = pickBest(term, games, (x) => x.name)
    if (!g) continue

    const genres = new Set<string>()
    for (const x of g.genres ?? []) genres.add(GENRE_PT[x.name] ?? x.name)
    if (g.themes?.some((t) => t.name === 'Action')) genres.add('Ação')

    return {
      id: g.id,
      name: g.name,
      genres: [...genres],
      description: g.summary ?? null,
      releaseDate: g.first_release_date
        ? new Date(g.first_release_date * 1000).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
        : null,
      developer: g.involved_companies?.filter((c) => c.developer).map((c) => c.company.name).join(', ') || null,
      coverUrl: g.cover ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${g.cover.image_id}.jpg` : null
    }
  }
  return null
}

export async function igdbTest(keys: IgdbKeys): Promise<void> {
  token = null
  await query(keys, 'fields name; limit 1;')
}

/** Nome de gênero do IGDB em português (o mesmo usado nas tags da biblioteca). */
export function genrePt(name: string): string {
  return GENRE_PT[name] ?? name
}
