/**
 * Catálogo de onde cada jogo de PC guarda o save, mantido pelo projeto Ludusavi
 * (https://github.com/mtkennerly/ludusavi-manifest).
 *
 * O arquivo original tem ~17 MB de YAML. Na primeira vez ele é baixado e reduzido a um
 * índice pequeno (só caminhos de save válidos no Windows), guardado em cache por 7 dias.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import yaml from 'js-yaml'
import { cacheDir } from '../config'
import { getText } from '../metadata/http'
import { similarity } from '../metadata/match'

const MANIFEST_URL = 'https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml'
const TTL_MS = 7 * 24 * 3600 * 1000

export interface SaveIndexEntry {
  steam?: number
  files: string[]
}
type SaveIndex = Record<string, SaveIndexEntry>

interface ManifestFile {
  when?: { os?: string; store?: string }[]
  tags?: string[]
}
interface ManifestGame {
  files?: Record<string, ManifestFile>
  steam?: { id?: number }
}

let index: SaveIndex | null = null
let loading: Promise<SaveIndex> | null = null

function appliesToWindows(f: ManifestFile): boolean {
  if (!f.tags?.includes('save')) return false
  if (!f.when?.length) return true
  return f.when.some((w) => (!w.os || w.os === 'windows') && w.store !== 'microsoft')
}

/** Reduz o manifesto completo ao que o app usa. */
export function buildIndex(manifestYaml: string): SaveIndex {
  const manifest = yaml.load(manifestYaml) as Record<string, ManifestGame>
  const out: SaveIndex = {}
  for (const [name, game] of Object.entries(manifest)) {
    const files = Object.entries(game.files ?? {})
      .filter(([path, f]) => appliesToWindows(f) && !path.startsWith('<root>'))
      .map(([path]) => path)
    if (files.length) out[name] = { steam: game.steam?.id, files }
  }
  return out
}

async function load(): Promise<SaveIndex> {
  const file = join(cacheDir(), 'ludusavi-saves.json')
  try {
    const s = await stat(file)
    if (Date.now() - s.mtimeMs < TTL_MS) return JSON.parse(await readFile(file, 'utf8')) as SaveIndex
  } catch {
    /* sem cache */
  }
  try {
    const built = buildIndex(await getText(MANIFEST_URL))
    await mkdir(cacheDir(), { recursive: true })
    await writeFile(file, JSON.stringify(built))
    return built
  } catch (err) {
    // Sem internet: usa o cache vencido, se houver.
    try {
      return JSON.parse(await readFile(file, 'utf8')) as SaveIndex
    } catch {
      throw err
    }
  }
}

export async function saveIndex(): Promise<SaveIndex> {
  if (index) return index
  loading ??= load().then((i) => (index = i)).finally(() => (loading = null))
  return loading
}

const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Acha o jogo no catálogo pelo id da Steam e, se não houver, pelo nome. */
export function findInIndex(idx: SaveIndex, title: string, steamAppId: number | null): { name: string; entry: SaveIndexEntry } | null {
  if (steamAppId) {
    for (const [name, entry] of Object.entries(idx)) if (entry.steam === steamAppId) return { name, entry }
  }
  const t = norm(title)
  let best: { name: string; entry: SaveIndexEntry; score: number } | null = null
  for (const [name, entry] of Object.entries(idx)) {
    const n = norm(name)
    if (n === t) return { name, entry }
    if (Math.abs(n.length - t.length) > 12) continue
    const score = similarity(title, name)
    if (score >= 0.9 && (!best || score > best.score)) best = { name, entry, score }
  }
  return best
}
