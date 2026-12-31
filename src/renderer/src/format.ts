import type { PlatformId } from '../../shared/types'

export const PLATFORM_SHORT: Record<PlatformId, string> = { pc: 'PC', gba: 'GBA', nds: 'NDS', switch: 'Switch' }

export function fmtSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

export function fmtPlaytime(seconds: number, empty = '—'): string {
  if (seconds <= 0) return empty
  if (seconds < 60) return '< 1 min'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h >= 10) return `${h} h`
  return h > 0 ? `${h} h ${m.toString().padStart(2, '0')}` : `${m} min`
}

export function fmtLastPlayed(iso: string | null): string {
  if (!iso) return 'nunca jogado'
  const then = new Date(iso)
  const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(new Date()) - startOfDay(then)) / 86_400_000)
  if (days === 0) return `hoje, ${then.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  if (days === 1) return 'ontem'
  if (days < 7) return `há ${days} dias`
  return then.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Normaliza para busca: sem acento, minúsculas. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Cor estável por título, para a capa provisória de jogos sem imagem. */
export function hueFor(title: string): number {
  let h = 0
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

const PT_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Data de lançamento num formato só ("1 de maio de 2003"). A Steam manda "24/abr./2025" ou
 * "24 abr. 2025", o IGDB "1 de mai. de 2003" e às vezes vem em inglês ("May 1, 2003").
 */
export function fmtRelease(raw: string | null): string | null {
  if (!raw) return null
  const s = fold(raw)
  let d: Date | null = null
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (iso) d = new Date(+iso[1]!, +iso[2]! - 1, +iso[3]!)
  if (!d) {
    const m = /(\d{1,2})\D+([a-z]{3})[a-z]*\.?\D+(\d{4})/.exec(s)
    const mi = m ? (PT_MONTHS.indexOf(m[2]!) >= 0 ? PT_MONTHS.indexOf(m[2]!) : EN_MONTHS.indexOf(m[2]!)) : -1
    if (m && mi >= 0) d = new Date(+m[3]!, mi, +m[1]!)
  }
  if (!d) {
    const m = /([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s)
    const mi = m ? EN_MONTHS.indexOf(m[1]!) : -1
    if (m && mi >= 0) d = new Date(+m[3]!, mi, +m[2]!)
  }
  if (!d) {
    const y = /\b(19|20)\d{2}\b/.exec(s)
    return y ? y[0] : raw
  }
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
}

/** Descrição em inglês? (as do IGDB vêm em inglês; as da Steam, em português) */
export function looksEnglish(text: string | null): boolean {
  if (!text) return false
  const words = fold(text).match(/[a-z]+/g) ?? []
  if (words.length < 12) return false
  const en = new Set(['the', 'and', 'of', 'to', 'is', 'in', 'with', 'your', 'you', 'their', 'from', 'this'])
  const pt = new Set(['o', 'a', 'e', 'de', 'do', 'da', 'que', 'com', 'um', 'uma', 'para', 'seu', 'sua', 'os', 'as'])
  let e = 0
  let p = 0
  for (const w of words) {
    if (en.has(w)) e++
    if (pt.has(w)) p++
  }
  return e > p * 1.5
}
