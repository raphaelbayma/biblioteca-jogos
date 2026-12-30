import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { EmulatedPlatformConfig, ScannedGame } from '../../shared/types'
import { cleanRomName } from './names'

const SAVE_EXTENSIONS = ['.sav', '.dsv', '.srm']

async function findSave(romPath: string): Promise<{ path: string; mtime: string } | null> {
  const stem = romPath.slice(0, -extname(romPath).length)
  for (const ext of SAVE_EXTENSIONS) {
    try {
      const s = await stat(stem + ext)
      if (s.isFile()) return { path: stem + ext, mtime: s.mtime.toISOString() }
    } catch {
      /* não existe */
    }
  }
  return null
}

export async function scanRomDir(dir: string, platform: EmulatedPlatformConfig): Promise<ScannedGame[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const exts = new Set(platform.extensions.map((e) => e.toLowerCase()))
  const games: ScannedGame[] = []

  for (const entry of entries) {
    if (!entry.isFile()) continue
    const ext = extname(entry.name).toLowerCase()
    if (!exts.has(ext)) continue

    const full = join(dir, entry.name)
    const rawName = basename(entry.name, extname(entry.name))
    const { title, region } = cleanRomName(rawName)
    const size = (await stat(full)).size
    const save = await findSave(full)

    games.push({
      platform: platform.id,
      sourcePath: full,
      rawName,
      title,
      region,
      exePath: null,
      exeCandidates: [],
      exeConfidence: null,
      sizeBytes: size,
      savePath: save?.path ?? null,
      saveModifiedAt: save?.mtime ?? null
    })
  }
  return games
}
