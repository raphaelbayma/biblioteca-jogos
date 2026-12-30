/**
 * libretro-thumbnails — capas de jogos de console, sem chave.
 * Os arquivos seguem a nomenclatura No-Intro, a mesma das ROMs do usuário.
 * Primeiro tenta o nome exato do arquivo; senão compara com o índice da pasta (guardado em cache por 30 dias).
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PlatformId } from '../../shared/types'
import { cacheDir } from '../config'
import { cleanRomName, normalizeForMatch } from '../scanner/names'
import { getText, urlExists } from './http'
import { similarity } from './match'

const BASE = 'https://thumbnails.libretro.com/'
const FOLDERS: Partial<Record<PlatformId, string>> = {
  gba: 'Nintendo - Game Boy Advance',
  nds: 'Nintendo - Nintendo DS'
}
const INDEX_TTL_MS = 30 * 24 * 3600 * 1000

/** O acervo troca estes caracteres por "_" nos nomes de arquivo. */
const sanitize = (name: string): string => name.replace(/[&*/:`<>?\\|"]/g, '_')

const REGION_ALIASES: Record<string, string> = { e: 'europe', u: 'usa', j: 'japan', eu: 'europe', us: 'usa', jp: 'japan' }

function regionSet(region: string | null): Set<string> {
  if (!region) return new Set()
  return new Set(
    region
      .toLowerCase()
      .split(',')
      .map((r) => r.trim())
      .map((r) => REGION_ALIASES[r] ?? r)
  )
}

const memo = new Map<string, Set<string>>()

async function loadIndex(platform: PlatformId): Promise<Set<string>> {
  const folder = FOLDERS[platform]
  if (!folder) return new Set()
  const cached = memo.get(platform)
  if (cached) return cached

  const file = join(cacheDir(), `libretro-${platform}.json`)
  try {
    const s = await stat(file)
    if (Date.now() - s.mtimeMs < INDEX_TTL_MS) {
      const set = new Set(JSON.parse(await readFile(file, 'utf8')) as string[])
      memo.set(platform, set)
      return set
    }
  } catch {
    /* sem cache */
  }

  const html = await getText(`${BASE}${encodeURIComponent(folder)}/Named_Boxarts/`)
  const names = [...html.matchAll(/href="([^"]+)\.png"/g)].map((m) => decodeURIComponent(m[1]!))
  await mkdir(cacheDir(), { recursive: true })
  await writeFile(file, JSON.stringify(names))
  const set = new Set(names)
  memo.set(platform, set)
  return set
}

export function libretroSupports(platform: PlatformId): boolean {
  return platform in FOLDERS
}

/** Devolve a URL da capa, ou null se não houver correspondência confiável. */
export async function libretroCover(platform: PlatformId, rawName: string, title: string, region: string | null): Promise<string | null> {
  const folder = FOLDERS[platform]
  if (!folder) return null
  const index = await loadIndex(platform)
  const url = (name: string): string => `${BASE}${encodeURIComponent(folder)}/Named_Boxarts/${encodeURIComponent(name)}.png`

  const exact = sanitize(rawName)
  const wanted = normalizeForMatch(title)
  const regions = regionSet(region)
  const ranked: { name: string; score: number }[] = []
  for (const name of index) {
    const c = cleanRomName(name)
    let score = name === exact ? 2 : normalizeForMatch(c.title) === wanted ? 1 : similarity(title, c.title)
    if (score < 0.85) continue
    const cRegions = regionSet(c.region)
    if (regions.size && [...regions].some((r) => cRegions.has(r))) score += 0.1
    if (cRegions.has('usa')) score += 0.02 // empate: preferir a capa americana
    if (/\((hack|beta|proto|demo|sample)/i.test(name)) score -= 0.3
    ranked.push({ name, score })
  }
  ranked.sort((a, b) => b.score - a.score)

  // O índice lista alguns arquivos que o servidor não entrega (404): testa do melhor para o pior.
  for (const r of ranked.slice(0, 6)) {
    if (await urlExists(url(r.name))) return url(r.name)
  }
  return null
}
