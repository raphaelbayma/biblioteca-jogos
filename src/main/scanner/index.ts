import { access, readdir } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { EmulatorStatus, LibraryConfig, ScanReport, ScannedGame } from '../../shared/types'
import { scanPcGame } from './pc'
import { scanRomDir } from './roms'

function resolveFrom(root: string, p: string): string {
  return isAbsolute(p) ? p : join(root, p)
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

export async function scanLibrary(config: LibraryConfig): Promise<ScanReport> {
  const started = Date.now()
  const { root } = config
  const warnings: string[] = []
  const skippedDirs: ScanReport['skippedDirs'] = []
  const games: ScannedGame[] = []

  if (!(await exists(root))) {
    return {
      root,
      scannedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      games: [],
      emulators: [],
      skippedDirs: [],
      warnings: [`A pasta raiz ${root} não existe.`]
    }
  }

  // Emuladores
  const emulators: EmulatorStatus[] = []
  for (const platform of config.platforms) {
    const tried = platform.emulator.candidates.map((c) => resolveFrom(root, c))
    let found: string | null = null
    for (const t of tried) {
      if (await exists(t)) {
        found = t
        break
      }
    }
    emulators.push({ platform: platform.id, path: found, found: found !== null, tried })
    if (!found) warnings.push(`Emulador de ${platform.id.toUpperCase()} não encontrado (procurado em: ${tried.join('; ')}).`)
  }

  // ROMs
  for (const platform of config.platforms) {
    let romCount = 0
    for (const dir of platform.romDirs) {
      const roms = await scanRomDir(resolveFrom(root, dir), platform)
      romCount += roms.length
      games.push(...roms)
    }
    if (romCount === 0) {
      const dirs = platform.romDirs.map((d) => resolveFrom(root, d)).join('; ')
      warnings.push(`Nenhuma ROM de ${platform.id.toUpperCase()} (${platform.extensions.join(', ')}) em: ${dirs}.`)
    }
  }

  // Jogos de PC: toda pasta de primeiro nível que não pertence a uma plataforma nem está ignorada
  const owned = new Map<string, string>()
  for (const p of config.platforms) for (const d of p.ownedDirs) owned.set(d.toLowerCase(), p.id)
  const ignored = new Set(config.ignoredDirs.map((d) => d.toLowerCase()))

  const top = await readdir(root, { withFileTypes: true })
  const pcFolders: string[] = []
  for (const entry of top) {
    if (!entry.isDirectory()) continue
    const key = entry.name.toLowerCase()
    if (owned.has(key)) {
      skippedDirs.push({ name: entry.name, reason: `pertence à plataforma ${owned.get(key)!.toUpperCase()}` })
    } else if (ignored.has(key)) {
      skippedDirs.push({ name: entry.name, reason: 'ignorada na configuração' })
    } else if (entry.name.startsWith('.') || entry.name.startsWith('$')) {
      skippedDirs.push({ name: entry.name, reason: 'pasta oculta/de sistema' })
    } else {
      pcFolders.push(join(root, entry.name))
    }
  }

  const pcGames = await Promise.all(pcFolders.map((f) => scanPcGame(f)))
  for (const g of pcGames) {
    if (g.exeConfidence === 'none') warnings.push(`${g.rawName}: nenhum executável encontrado.`)
    else if (g.exeConfidence === 'low') warnings.push(`${g.rawName}: mais de um executável possível; confirmar qual abre o jogo.`)
  }
  games.push(...pcGames)

  games.sort((a, b) => a.platform.localeCompare(b.platform) || a.title.localeCompare(b.title, 'pt-BR'))

  return {
    root,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    games,
    emulators,
    skippedDirs,
    warnings
  }
}
