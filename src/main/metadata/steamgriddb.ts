/**
 * SteamGridDB — capas no formato da biblioteca da Steam, para qualquer jogo (inclusive fora da Steam e de console).
 * Requer chave gratuita: https://www.steamgriddb.com/profile/preferences/api
 */
import { getJson } from './http'
import { pickBest, searchVariants } from './match'

const API = 'https://www.steamgriddb.com/api/v2'

interface SgdbResponse<T> {
  success: boolean
  data: T
}

function headers(key: string): HeadersInit {
  return { Authorization: `Bearer ${key}` }
}

export async function sgdbFindGame(key: string, title: string, steamAppid: number | null): Promise<number | null> {
  if (steamAppid) {
    try {
      const r = await getJson<SgdbResponse<{ id: number }>>(`${API}/games/steam/${steamAppid}`, { headers: headers(key) })
      if (r.success) return r.data.id
    } catch {
      /* cai para a busca por nome */
    }
  }
  for (const term of searchVariants(title)) {
    const r = await getJson<SgdbResponse<{ id: number; name: string }[]>>(
      `${API}/search/autocomplete/${encodeURIComponent(term)}`,
      { headers: headers(key) }
    )
    const best = pickBest(term, r.data ?? [], (g) => g.name)
    if (best) return best.id
  }
  return null
}

async function firstImage(key: string, path: string): Promise<string | null> {
  const r = await getJson<SgdbResponse<{ url: string }[]>>(`${API}${path}`, { headers: headers(key) })
  return r.data?.[0]?.url ?? null
}

export function sgdbCover(key: string, gameId: number): Promise<string | null> {
  return firstImage(key, `/grids/game/${gameId}?dimensions=600x900&types=static&nsfw=false&humor=false`)
}

export function sgdbHero(key: string, gameId: number): Promise<string | null> {
  return firstImage(key, `/heroes/game/${gameId}?types=static&nsfw=false&humor=false`)
}

/** Usado pela tela de configurações para validar a chave. */
export async function sgdbTest(key: string): Promise<void> {
  await getJson(`${API}/search/autocomplete/zelda`, { headers: headers(key) })
}
