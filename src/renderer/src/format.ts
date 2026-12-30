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
