/**
 * Loja da Steam — APIs públicas, sem chave.
 * - storesearch: título -> appid
 * - IStoreBrowseService/GetItems: caminhos das artes (capa vertical 600x900 e arte de fundo).
 *   Jogos recentes usam caminhos com hash, que só essa API informa.
 * - appdetails: gêneros (em português), descrição, desenvolvedora, lançamento.
 */
import { getJson } from './http'
import { pickBest, searchVariants } from './match'

const CDN = 'https://shared.steamstatic.com/store_item_assets/'

export interface SteamMatch {
  appid: number
  name: string
}

export async function searchSteam(title: string): Promise<SteamMatch | null> {
  for (const term of searchVariants(title)) {
    const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=BR`
    const res = await getJson<{ items?: { id: number; name: string; type: string }[] }>(url)
    const best = pickBest(term, (res.items ?? []).filter((i) => i.type === 'app'), (i) => i.name)
    if (best) return { appid: best.id, name: best.name }
  }
  return null
}

export interface SteamArt {
  coverUrl: string | null
  heroUrl: string | null
}

export async function steamArt(appid: number): Promise<SteamArt> {
  const input = {
    ids: [{ appid }],
    context: { language: 'brazilian', country_code: 'BR' },
    data_request: { include_assets: true }
  }
  const url = `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`
  const res = await getJson<{
    response?: { store_items?: { assets?: Record<string, string> }[] }
  }>(url)
  const a = res.response?.store_items?.[0]?.assets
  if (!a?.asset_url_format) return { coverUrl: null, heroUrl: null }
  const make = (file?: string): string | null => (file ? CDN + a.asset_url_format!.replace('${FILENAME}', file) : null)
  return {
    coverUrl: make(a.library_capsule_2x ?? a.library_capsule),
    heroUrl: make(a.library_hero_2x ?? a.library_hero)
  }
}

export interface SteamDetails {
  genres: string[]
  description: string | null
  developer: string | null
  releaseDate: string | null
}

export async function steamDetails(appid: number): Promise<SteamDetails | null> {
  const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&l=brazilian&cc=BR`
  const res = await getJson<
    Record<
      string,
      {
        success: boolean
        data?: {
          genres?: { description: string }[]
          short_description?: string
          developers?: string[]
          release_date?: { date?: string }
        }
      }
    >
  >(url)
  const d = res[String(appid)]
  if (!d?.success || !d.data) return null
  return {
    genres: (d.data.genres ?? []).map((g) => g.description),
    description: d.data.short_description ? decodeEntities(d.data.short_description) : null,
    developer: d.data.developers?.join(', ') || null,
    releaseDate: d.data.release_date?.date || null
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}
