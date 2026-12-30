import { tokens as rawTokens } from '../scanner/names'

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' }

/** Palavras normalizadas, com algarismos romanos convertidos ("Guitar Hero III" = "Guitar Hero 3"). */
const tokens = (s: string): string[] => rawTokens(s).map((t) => ROMAN[t] ?? t)

/** Palavras que indicam que o resultado não é o jogo em si. */
const NOT_THE_GAME =
  /\b(soundtrack|ost|season pass|dlc|upgrade|expansion pack|bundle|demo|playtest|artbook|art book|costume|pack|benchmark|dedicated server|sdk|editor)\b/i

/** Variações de um título para tentar em buscas: "A - B" vira "A: B" e "A B". */
export function searchVariants(title: string): string[] {
  const variants = [title, title.replace(/\s+-\s+/g, ': '), title.replace(/\s+-\s+/g, ' ')]
  return [...new Set(variants.map((v) => v.trim()).filter(Boolean))]
}

/** Coeficiente de Dice sobre palavras (0–1), ignorando pontuação e acentos. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a)
  const tb = tokens(b)
  if (!ta.length || !tb.length) return 0
  if (ta.join('') === tb.join('')) return 1
  const setB = new Set(tb)
  const common = ta.filter((t) => setB.has(t)).length
  return (2 * common) / (ta.length + tb.length)
}

/** Nota de um resultado de busca para o título procurado; abaixo de ~0.75 não é aceito. */
export function scoreResult(query: string, candidateName: string): number {
  let s = similarity(query, candidateName)
  if (NOT_THE_GAME.test(candidateName) && !NOT_THE_GAME.test(query)) s -= 0.5
  // Números diferentes quase sempre são outro jogo da série ("Nioh 2" ≠ "Nioh 3").
  const numsQ = tokens(query).filter((t) => /^\d+$/.test(t)).join(',')
  const numsC = tokens(candidateName).filter((t) => /^\d+$/.test(t)).join(',')
  if (numsQ !== numsC) s -= 0.3
  return s
}

export const MIN_SCORE = 0.75

export function pickBest<T>(query: string, items: T[], name: (t: T) => string): T | null {
  let best: T | null = null
  let bestScore = MIN_SCORE
  for (const it of items) {
    const s = scoreResult(query, name(it))
    if (s > bestScore || (s === bestScore && best === null)) {
      best = it
      bestScore = s
    }
  }
  return best
}
