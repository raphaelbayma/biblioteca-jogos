/**
 * Limpeza de nomes de pasta (PC) e de arquivo (ROMs No-Intro) para exibição.
 * O nome original fica guardado em `rawName`: é ele que a busca de capas
 * do libretro-thumbnails usa, porque o acervo segue a nomenclatura No-Intro.
 */

const COPY_SUFFIX = /\s*(?:-\s*)?\(?\b(?:c[oó]pia|copy)\b\)?(?:\s*\(\d+\))?\s*$/i

export function cleanFolderName(name: string): string {
  let out = name.replace(COPY_SUFFIX, '')
  out = out.replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
  return out || name
}

const REGION_WORDS = new Set([
  'usa', 'europe', 'japan', 'world', 'brazil', 'korea', 'china', 'australia', 'asia',
  'france', 'germany', 'spain', 'italy', 'netherlands', 'sweden', 'canada', 'taiwan',
  'hong kong', 'e', 'u', 'j', 'eu', 'us', 'jp', 'br'
])

export interface CleanRomName {
  title: string
  region: string | null
}

export function cleanRomName(baseName: string): CleanRomName {
  let name = baseName

  // Prefixo de número de lançamento: "1435 - Yu-Gi-Oh! ..."
  name = name.replace(/^\d{3,5}\s*-\s*/, '')

  // Região: primeiro grupo entre parênteses formado só por regiões.
  let region: string | null = null
  for (const match of name.matchAll(/\(([^)]*)\)/g)) {
    const parts = (match[1] ?? '').split(',').map((p) => p.trim().toLowerCase())
    if (parts.length > 0 && parts.every((p) => REGION_WORDS.has(p))) {
      region = match[1]!.trim()
      break
    }
  }

  // Remove todos os grupos (...) e [...] — região, revisão, idiomas, "NDSi Enhanced", etc.
  name = name.replace(/\s*[([][^)\]]*[)\]]/g, '')

  // No-Intro move o artigo para o fim: "Legend of Zelda, The - The Minish Cap"
  name = name.replace(/^(.+?), (The|A|An)\b(.*)$/, '$2 $1$3')

  // No-Intro escreve sem acento e com hífen: "Pokemon - White Version" -> "Pokémon White Version" (o nome oficial).
  name = name.replace(/\bPokemon\b/g, 'Pokémon').replace(/^Pokémon\s+-\s+/, 'Pokémon ')

  name = name.replace(/\s{2,}/g, ' ').trim()
  return { title: name || baseName, region }
}

/** Forma comparável: só letras e números, minúsculas, sem acento. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

export function tokens(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}
