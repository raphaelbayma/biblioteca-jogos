/** Saves de um jogo: onde estão, backups, restauração e pastas adicionadas à mão. */
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { BackupInfo, PlatformId, SavesInfo } from '../../shared/types'
import { getPref } from '../db/stats'
import { BackupError, createBackup, deleteBackup, listBackups, restoreBackup, type BackupResult } from './backup'
import { locateSaves, type KnownFolders, type SaveGame } from './locate'

export { BackupError }

interface Row {
  id: number
  platform: PlatformId
  title: string
  source_path: string
  steam_appid: number | null
  save_dirs_custom: string
}

export class SavesService {
  /** Evita dois backups/restaurações do mesmo jogo ao mesmo tempo. */
  private busy = new Map<number, Promise<unknown>>()

  constructor(
    private db: DatabaseSync,
    private folders: KnownFolders
  ) {}

  backupRoot(): string {
    return getPref(this.db, 'backup.dir') || join(this.folders.documents, 'Biblioteca de Jogos - Saves')
  }

  autoEnabled(): boolean {
    return getPref(this.db, 'backup.auto') !== '0'
  }

  private game(gameId: number): SaveGame {
    const r = this.db
      .prepare('SELECT id, platform, title, source_path, steam_appid, save_dirs_custom FROM games WHERE id = ?')
      .get(gameId) as unknown as Row | undefined
    if (!r) throw new BackupError('Jogo não encontrado.')
    let customDirs: string[] = []
    try {
      customDirs = JSON.parse(r.save_dirs_custom) as string[]
    } catch {
      /* vazio */
    }
    return { id: r.id, platform: r.platform, title: r.title, sourcePath: r.source_path, steamAppId: r.steam_appid, customDirs }
  }

  private exclusive<T>(gameId: number, job: () => Promise<T>): Promise<T> {
    if (this.busy.has(gameId)) return Promise.reject(new BackupError('Já há um backup deste jogo em andamento.'))
    const p = job().finally(() => this.busy.delete(gameId))
    this.busy.set(gameId, p)
    return p
  }

  async info(gameId: number): Promise<SavesInfo> {
    const g = this.game(gameId)
    const [locations, backups] = await Promise.all([
      locateSaves(g, this.folders),
      listBackups(this.backupRoot(), g.id, g.title)
    ])
    return { locations, backups, backupDir: this.backupRoot() }
  }

  backup(gameId: number, reason: BackupInfo['reason']): Promise<BackupResult> {
    return this.exclusive(gameId, async () => {
      const g = this.game(gameId)
      return createBackup(this.backupRoot(), g, await locateSaves(g, this.folders), reason)
    })
  }

  restore(gameId: number, backupId: string): Promise<{ safety: BackupInfo | null }> {
    return this.exclusive(gameId, async () => {
      const g = this.game(gameId)
      return restoreBackup(this.backupRoot(), g, backupId, await locateSaves(g, this.folders))
    })
  }

  remove(gameId: number, backupId: string): Promise<void> {
    const g = this.game(gameId)
    return deleteBackup(this.backupRoot(), g, backupId)
  }

  setCustomDirs(gameId: number, dirs: string[]): void {
    const unique = [...new Set(dirs.map((d) => d.trim()).filter(Boolean))]
    this.db.prepare('UPDATE games SET save_dirs_custom = ? WHERE id = ?').run(JSON.stringify(unique), gameId)
  }

  customDirs(gameId: number): string[] {
    return this.game(gameId).customDirs
  }

  /** Backup de todos os jogos que têm save; devolve quantos backups novos foram feitos. */
  async backupAll(): Promise<{ created: number; unchanged: number; failed: string[] }> {
    const ids = (this.db.prepare('SELECT id, title FROM games WHERE missing = 0').all() as { id: number; title: string }[])
    let created = 0
    let unchanged = 0
    const failed: string[] = []
    for (const { id, title } of ids) {
      try {
        const r = await this.backup(id, 'auto')
        if (r.status === 'created') created++
        else if (r.status === 'unchanged') unchanged++
      } catch (err) {
        failed.push(`${title}: ${(err as Error).message}`)
      }
    }
    return { created, unchanged, failed }
  }
}
