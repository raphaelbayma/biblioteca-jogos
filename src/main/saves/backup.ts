/**
 * Backup e restauração de saves.
 *
 * Estrutura no disco:
 *   <pasta de backups>/<id> - <título>/<AAAA-MM-DD_HH-mm-ss>_<motivo>/
 *       manifest.json
 *       0/<arquivo ou pasta>   (um número por local de save)
 *       1/...
 */
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { BackupInfo, SaveLocation } from '../../shared/types'
import { measure } from './locate'

const KEEP_AUTO = 10
const KEEP_SAFETY = 5
const MAX_BYTES = 4 * 1024 ** 3

interface BackupManifest {
  version: 1
  gameId: number
  title: string
  createdAt: string
  reason: BackupInfo['reason']
  fingerprint: string
  totalBytes: number
  fileCount: number
  locations: { index: number; path: string; kind: 'file' | 'dir' }[]
}

export class BackupError extends Error {}

function safeName(s: string): string {
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'jogo'
}

export async function gameBackupDir(root: string, gameId: number, title: string): Promise<string> {
  // Reaproveita a pasta do jogo mesmo que o título tenha mudado.
  const entries = await readdir(root).catch(() => [] as string[])
  const existing = entries.find((e) => e.startsWith(`${gameId} - `))
  return join(root, existing ?? `${gameId} - ${safeName(title)}`)
}

/** Impressão digital do estado atual: caminhos, tamanhos e datas de todos os arquivos. */
async function fingerprint(locs: SaveLocation[]): Promise<string> {
  const h = createHash('sha1')
  for (const l of [...locs].sort((a, b) => a.path.localeCompare(b.path))) {
    if (l.kind === 'file') {
      const s = await stat(l.path).catch(() => null)
      h.update(`${l.path}|${s?.size}|${s?.mtimeMs}\n`)
      continue
    }
    const entries = await readdir(l.path, { recursive: true, withFileTypes: true }).catch(() => [])
    const lines: string[] = []
    for (const e of entries) {
      if (!e.isFile()) continue
      const p = join(e.parentPath, e.name)
      const s = await stat(p).catch(() => null)
      lines.push(`${p}|${s?.size}|${s?.mtimeMs}`)
    }
    h.update(lines.sort().join('\n'))
  }
  return h.digest('hex')
}

function stamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}

export async function listBackups(root: string, gameId: number, title: string): Promise<BackupInfo[]> {
  const dir = await gameBackupDir(root, gameId, title)
  const entries = await readdir(dir).catch(() => [] as string[])
  const out: BackupInfo[] = []
  for (const e of entries) {
    try {
      const m = JSON.parse(await readFile(join(dir, e, 'manifest.json'), 'utf8')) as BackupManifest
      out.push({ id: e, createdAt: m.createdAt, reason: m.reason, totalBytes: m.totalBytes, fileCount: m.fileCount, path: join(dir, e) })
    } catch {
      /* pasta que não é backup (ou incompleta) */
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export interface BackupResult {
  status: 'created' | 'unchanged' | 'nothing'
  backup?: BackupInfo
}

export async function createBackup(
  root: string,
  game: { id: number; title: string },
  locs: SaveLocation[],
  reason: BackupInfo['reason']
): Promise<BackupResult> {
  const present = locs.filter((l) => l.modifiedAt)
  if (!present.length) return { status: 'nothing' }

  const sizes = await Promise.all(present.map((l) => measure(l.path)))
  const totalBytes = sizes.reduce((a, m) => a + (m?.size ?? 0), 0)
  const fileCount = sizes.reduce((a, m) => a + (m?.files ?? 0), 0)
  if (totalBytes > MAX_BYTES) {
    throw new BackupError(`Os saves somam ${(totalBytes / 1024 ** 3).toFixed(1)} GB, acima do limite de 4 GB por backup.`)
  }

  const fp = await fingerprint(present)
  const existing = await listBackups(root, game.id, game.title)
  if (reason === 'auto' && existing[0]) {
    const last = JSON.parse(await readFile(join(existing[0].path, 'manifest.json'), 'utf8')) as BackupManifest
    if (last.fingerprint === fp) return { status: 'unchanged', backup: existing[0] }
  }

  const gameDir = await gameBackupDir(root, game.id, game.title)
  const createdAt = new Date()
  let id = `${stamp(createdAt)}_${reason}`
  for (let n = 2; existing.some((b) => b.id === id); n++) id = `${stamp(createdAt)}_${reason}-${n}`
  const target = join(gameDir, id)
  const tmp = `${target}.parcial`
  await mkdir(tmp, { recursive: true })
  try {
    for (const [i, l] of present.entries()) {
      await cp(l.path, join(tmp, String(i), basename(l.path)), { recursive: true, preserveTimestamps: true })
    }
    const manifest: BackupManifest = {
      version: 1,
      gameId: game.id,
      title: game.title,
      createdAt: createdAt.toISOString(),
      reason,
      fingerprint: fp,
      totalBytes,
      fileCount,
      locations: present.map((l, index) => ({ index, path: l.path, kind: l.kind }))
    }
    await writeFile(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2))
    // Renomeia só no fim: um backup interrompido nunca aparece como válido.
    await rename(tmp, target)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }

  await prune(root, game)
  const backup = (await listBackups(root, game.id, game.title)).find((b) => b.id === id)
  return { status: 'created', backup }
}

/** Mantém só os backups automáticos e de segurança mais recentes; os manuais ficam. */
async function prune(root: string, game: { id: number; title: string }): Promise<void> {
  const all = await listBackups(root, game.id, game.title)
  const drop = [
    ...all.filter((b) => b.reason === 'auto').slice(KEEP_AUTO),
    ...all.filter((b) => b.reason === 'antes-de-restaurar').slice(KEEP_SAFETY)
  ]
  for (const b of drop) await rm(b.path, { recursive: true, force: true })
}

export async function deleteBackup(root: string, game: { id: number; title: string }, backupId: string): Promise<void> {
  const b = (await listBackups(root, game.id, game.title)).find((x) => x.id === backupId)
  if (!b) throw new BackupError('Backup não encontrado.')
  await rm(b.path, { recursive: true, force: true })
}

/**
 * Restaura um backup: antes, guarda o estado atual como "antes-de-restaurar".
 * Arquivos do backup substituem os atuais; arquivos novos que não existiam no backup ficam.
 */
export async function restoreBackup(
  root: string,
  game: { id: number; title: string },
  backupId: string,
  currentLocs: SaveLocation[]
): Promise<{ safety: BackupInfo | null }> {
  const b = (await listBackups(root, game.id, game.title)).find((x) => x.id === backupId)
  if (!b) throw new BackupError('Backup não encontrado.')
  const manifest = JSON.parse(await readFile(join(b.path, 'manifest.json'), 'utf8')) as BackupManifest

  const safety = await createBackup(root, game, currentLocs, 'antes-de-restaurar')

  for (const loc of manifest.locations) {
    const src = join(b.path, String(loc.index), basename(loc.path))
    await cp(src, loc.path, { recursive: true, force: true, preserveTimestamps: true })
  }
  return { safety: safety.backup ?? null }
}
