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
    // O botão Jogar segue a cor de destaque do tema; o verde fica só para "jogando agora" (--live).
    '--play': accent,
    '--play-hover': `color-mix(in srgb, ${accent} 84%, ${p.dark ? '#ffffff' : '#000000'})`,
    '--on-play': onColor(accent),
    '--live': p.dark ? '#8fcf6a' : '#3a7a18',
    '--danger': p.dark ? '#e57373' : '#c0392b',
    '--shadow': p.dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(30, 45, 60, 0.18)',
    '--hero-text-shadow': p.dark ? '0 2px 8px rgba(0, 0, 0, 0.6)' : 'none'
  }
  const root = document.documentElement
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.style.colorScheme = p.dark ? 'dark' : 'light'
}
