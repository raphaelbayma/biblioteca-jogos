/**
 * Descobre onde estão os saves de um jogo:
 *  - ROMs: arquivos com o mesmo nome da ROM (.sav, .srm, .dsv, save states…), na pasta da ROM e nas
 *    pastas saves e states do RetroArch;
 *  - PC: caminhos do catálogo do Ludusavi, com os marcadores (<winLocalAppData>, <base>…) resolvidos;
 *  - qualquer jogo: pastas ou arquivos adicionados à mão pelo usuário.
 */
import { readdir, stat } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, sep } from 'node:path'
import type { PlatformId, SaveLocation } from '../../shared/types'
import { RETROARCH } from '../config'
import { findInIndex, saveIndex } from './ludusavi'

export interface KnownFolders {
  appData: string
  localAppData: string
  documents: string
  home: string
}

export interface SaveGame {
  id: number
  platform: PlatformId
  title: string
  sourcePath: string
  steamAppId: number | null
  customDirs: string[]
}

const EMU_SAVE_EXT = /^\.(sav|srm|dsv|sgm|ss[0-9]|ml[1-8]|state[0-9]*)$/i

export function defaultFolders(): KnownFolders {
  const home = homedir()
  return {
    home,
    appData: process.env.APPDATA ?? join(home, 'AppData', 'Roaming'),
    localAppData: process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'),
    documents: join(home, 'Documents')
  }
}

/** Troca os marcadores do Ludusavi por pastas reais. Devolve null se houver marcador que não sabemos resolver. */
export function resolvePlaceholders(path: string, game: SaveGame, f: KnownFolders): string | null {
  const map: Record<string, string> = {
    '<base>': game.sourcePath,
    '<game>': basename(game.sourcePath),
    '<home>': f.home,
    '<winAppData>': f.appData,
    '<winLocalAppData>': f.localAppData,
    '<winLocalAppDataLow>': join(dirname(f.localAppData), 'LocalLow'),
    '<winDocuments>': f.documents,
    '<winPublic>': process.env.PUBLIC ?? 'C:\\Users\\Public',
    '<winProgramData>': process.env.ProgramData ?? 'C:\\ProgramData',
    '<winDir>': process.env.WINDIR ?? 'C:\\Windows',
    '<storeUserId>': '*',
    '<osUserName>': userInfo().username
  }
  let out = path
  for (const [k, v] of Object.entries(map)) out = out.split(k).join(v.replace(/\\/g, '/'))
  if (/<[a-zA-Z]+>/.test(out)) return null
  return out
}

function toRegex(segment: string): RegExp {
  const esc = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
  return new RegExp(`^${esc}$`, 'i')
}

/** Expansão simples de glob (* e ? dentro de um nível, ** para qualquer profundidade). */
export async function expandGlob(pattern: string, maxResults = 200): Promise<string[]> {
  const parts = pattern.replace(/\\/g, '/').split('/').filter((p, i) => p !== '' || i === 0)
  // Começo absoluto, ex.: "C:"
  let current: string[] = [parts.shift()! + sep]
  for (const part of parts) {
    const next: string[] = []
    for (const base of current) {
      if (part === '**') {
        next.push(base, ...(await walkDirs(base, 6)))
      } else if (/[*?]/.test(part)) {
        const re = toRegex(part)
        const entries = await readdir(base).catch(() => [] as string[])
        for (const e of entries) if (re.test(e)) next.push(join(base, e))
      } else {
        next.push(join(base, part))
      }
      if (next.length > maxResults) break
    }
    current = next
    if (!current.length) return []
  }
  const exists = await Promise.all(current.map((p) => stat(p).then(() => true, () => false)))
  return current.filter((_, i) => exists[i])
}

async function walkDirs(base: string, depth: number): Promise<string[]> {
  if (depth <= 0) return []
  const entries = await readdir(base, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const p = join(base, e.name)
    out.push(p, ...(await walkDirs(p, depth - 1)))
  }
  return out
}

/** Tamanho total e data mais recente de um arquivo ou pasta. */
export async function measure(path: string): Promise<{ kind: 'file' | 'dir'; size: number; mtime: number; files: number } | null> {
  const s = await stat(path).catch(() => null)
  if (!s) return null
  if (s.isFile()) return { kind: 'file', size: s.size, mtime: s.mtimeMs, files: 1 }
  let size = 0
  let mtime = s.mtimeMs
  let files = 0
  const entries = await readdir(path, { recursive: true, withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (!e.isFile()) continue
    const fs = await stat(join(e.parentPath, e.name)).catch(() => null)
    if (!fs) continue
    size += fs.size
    files++
    if (fs.mtimeMs > mtime) mtime = fs.mtimeMs
  }
  return { kind: 'dir', size, mtime, files }
}

async function emulatorSaves(game: SaveGame): Promise<string[]> {
  const stem = basename(game.sourcePath, extname(game.sourcePath)).toLowerCase()
  const out: string[] = []
  for (const dir of [dirname(game.sourcePath), join(RETROARCH.dir, 'saves'), join(RETROARCH.dir, 'states')]) {
    const entries = await readdir(dir).catch(() => [] as string[])
    for (const e of entries) if (EMU_SAVE_EXT.test(extname(e)) && basename(e, extname(e)).toLowerCase() === stem) out.push(join(dir, e))
  }
  return out
}

/** Remove caminhos que estão dentro de outro caminho já listado. */
function dedupe(locs: SaveLocation[]): SaveLocation[] {
  const sorted = [...locs].sort((a, b) => a.path.length - b.path.length)
  const out: SaveLocation[] = []
  for (const l of sorted) {
    const lower = l.path.toLowerCase()
    if (out.some((o) => lower === o.path.toLowerCase() || (o.kind === 'dir' && lower.startsWith(o.path.toLowerCase() + sep))))
      continue
    out.push(l)
  }
  return out
}

export async function locateSaves(game: SaveGame, folders: KnownFolders): Promise<SaveLocation[]> {
  const found: { path: string; source: SaveLocation['source'] }[] = []

  if (game.platform === 'gba' || game.platform === 'nds') {
    for (const p of await emulatorSaves(game)) found.push({ path: p, source: 'emulador' })
  }

  if (game.platform === 'pc') {
    try {
      const hit = findInIndex(await saveIndex(), game.title, game.steamAppId)
      for (const raw of hit?.entry.files ?? []) {
        const resolved = resolvePlaceholders(raw, game, folders)
        if (!resolved) continue
        for (const p of await expandGlob(resolved)) found.push({ path: p, source: 'catalogo' })
      }
    } catch {
      /* sem catálogo (offline e sem cache): segue só com as pastas manuais */
    }
  }

  for (const p of game.customDirs) if (isAbsolute(p)) found.push({ path: p, source: 'manual' })

  const locs: SaveLocation[] = []
  for (const f of found) {
    const m = await measure(f.path)
    if (!m) {
      // Pasta manual que não existe mais continua listada, para o usuário poder removê-la.
      if (f.source === 'manual') locs.push({ path: f.path, kind: 'dir', source: 'manual', sizeBytes: 0, modifiedAt: null })
      continue
    }
    locs.push({
      path: f.path,
      kind: m.kind,
      source: f.source,
      sizeBytes: m.size,
      modifiedAt: new Date(m.mtime).toISOString()
    })
  }
  return dedupe(locs)
}
