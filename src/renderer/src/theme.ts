import type { ThemePref, ThemePreset } from '../../shared/types'

interface Palette {
  label: string
  dark: boolean
  bg: string
  bg2: string
  surface: string
  surface2: string
  line: string
  text: string
  muted: string
  accent: string
}

export const PRESETS: Record<ThemePreset, Palette> = {
  noite: {
    label: 'Noite', dark: true,
    bg: '#0f1318', bg2: '#141a21', surface: '#1b232c', surface2: '#26303b', line: '#222b35',
    text: '#e3e8ee', muted: '#8794a3', accent: '#4fa3e0'
  },
  grafite: {
    label: 'Grafite', dark: true,
    bg: '#121212', bg2: '#181818', surface: '#222222', surface2: '#2f2f2f', line: '#272727',
    text: '#ececec', muted: '#9a9a9a', accent: '#f0a04b'
  },
  oceano: {
    label: 'Oceano', dark: true,
    bg: '#0a1520', bg2: '#0e1c2a', surface: '#142638', surface2: '#1d344c', line: '#192c40',
    text: '#e2edf7', muted: '#87a0b8', accent: '#3fc1c9'
  },
  ameixa: {
    label: 'Ameixa', dark: true,
    bg: '#141018', bg2: '#1a141f', surface: '#241c2b', surface2: '#33283c', line: '#2a2031',
    text: '#ece4f0', muted: '#a191ab', accent: '#c38bfa'
  },
  floresta: {
    label: 'Floresta', dark: true,
    bg: '#0e1411', bg2: '#131b16', surface: '#1a251e', surface2: '#25332a', line: '#202e25',
    text: '#e4ede6', muted: '#8ea596', accent: '#d9b44a'
  },
  claro: {
    label: 'Claro', dark: false,
    bg: '#eef1f5', bg2: '#ffffff', surface: '#e6eaf0', surface2: '#d5dce5', line: '#dce2e9',
    text: '#16202b', muted: '#5a6878', accent: '#1f6fb2'
  }
}

export const DEFAULT_THEME: ThemePref = { preset: 'noite', accent: null }

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!
}

function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixHex(a: string, b: string, t: number): string {
  const x = rgb(a)
  const y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('')
}

/**
 * Variante da cor de destaque para TEXTO: aproxima do branco (tema escuro) ou do preto
 * (tema claro) até passar de 4,5:1 contra todos os fundos onde aparece texto.
 */
function readableOn(accent: string, backgrounds: string[], toward: string): string {
  for (let t = 0; t <= 1.0001; t += 0.04) {
    const c = mixHex(accent, toward, t)
    if (backgrounds.every((bg) => contrast(c, bg) >= 4.5)) return c
  }
  return toward
}

function hue(hex: string): number | null {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min < 0.12) return null // quase cinza: sem tom definido
  let h: number
  if (max === r) h = ((g - b) / (max - min)) % 6
  else if (max === g) h = (b - r) / (max - min) + 2
  else h = (r - g) / (max - min) + 4
  return (h * 60 + 360) % 360
}

/** "Jogando agora" é verde, a menos que o destaque já seja verde: aí vira ciano-claro, para não confundir com o foco. */
function liveColor(accent: string, dark: boolean): string {
  const h = hue(accent)
  const greenish = h !== null && h >= 70 && h <= 165
  if (greenish) return dark ? '#6fd3ee' : '#0b6f8c'
  return dark ? '#8fcf6a' : '#3a7a18'
}

/** Texto sobre a cor de destaque: preto ou branco, o que tiver mais contraste. */
function onColor(hex: string): string {
  const L = luminance(hex)
  return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? '#0b1118' : '#ffffff'
}

export function parseTheme(raw: string | null): ThemePref {
  if (!raw) return DEFAULT_THEME
  try {
    const t = JSON.parse(raw) as ThemePref
    if (!(t.preset in PRESETS)) return DEFAULT_THEME
    const accent = typeof t.accent === 'string' && /^#[0-9a-f]{6}$/i.test(t.accent) ? t.accent : null
    return { preset: t.preset, accent }
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme(pref: ThemePref): void {
  const p = PRESETS[pref.preset]
  const accent = pref.accent ?? p.accent
  const vars: Record<string, string> = {
    '--bg': p.bg,
    '--bg-2': p.bg2,
    '--surface': p.surface,
    '--surface-2': p.surface2,
    '--line': p.line,
    '--text': p.text,
    '--muted': p.muted,
    '--accent': accent,
    '--on-accent': onColor(accent),
    '--accent-text': readableOn(accent, [p.bg, p.bg2, p.surface], p.dark ? '#ffffff' : '#000000'),
    // O modo tela cheia é sempre escuro, então tem a sua própria variante.
    '--accent-text-dark': readableOn(accent, ['#07090c', '#141a21', '#1b232c'], '#ffffff'),
    // O botão Jogar segue a cor de destaque do tema; o verde fica só para "jogando agora" (--live).
    '--play': accent,
    '--play-hover': `color-mix(in srgb, ${accent} 84%, ${p.dark ? '#ffffff' : '#000000'})`,
    '--on-play': onColor(accent),
    '--live': liveColor(accent, p.dark),
    '--danger': p.dark ? '#e57373' : '#c0392b',
    '--shadow': p.dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(30, 45, 60, 0.18)',
    '--hero-text-shadow': p.dark ? '0 2px 8px rgba(0, 0, 0, 0.6)' : 'none'
  }
  const root = document.documentElement
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.style.colorScheme = p.dark ? 'dark' : 'light'
}
