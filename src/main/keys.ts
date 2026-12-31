/**
 * Chaves das APIs externas, guardadas na tabela `settings` criptografadas pelo Windows (DPAPI, via safeStorage).
 * Só o usuário do Windows que salvou consegue ler.
 */
import { safeStorage } from 'electron'
import type { DatabaseSync } from 'node:sqlite'
import type { KeysInput, KeysStatus } from '../shared/types'
import type { MetadataKeys } from './metadata'

const NAMES = {
  steamGridDb: 'key.steamgriddb',
  igdbClientId: 'key.igdb.client_id',
  igdbClientSecret: 'key.igdb.client_secret',
  retroAchievements: 'key.retroachievements'
} as const

function read(db: DatabaseSync, name: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(name) as { value: string } | undefined
  if (!row) return null
  try {
    return safeStorage.decryptString(Buffer.from(row.value, 'base64'))
  } catch {
    return null
  }
}

function write(db: DatabaseSync, name: string, value: string | undefined): void {
  if (value === undefined) return
  if (!value.trim()) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(name)
    return
  }
  const enc = safeStorage.encryptString(value.trim()).toString('base64')
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(name, enc)
}

export function loadKeys(db: DatabaseSync): MetadataKeys {
  const sgdb = read(db, NAMES.steamGridDb)
  const id = read(db, NAMES.igdbClientId)
  const secret = read(db, NAMES.igdbClientSecret)
  return {
    steamGridDb: sgdb,
    igdb: id && secret ? { clientId: id, clientSecret: secret } : null
  }
}

export function saveKeys(db: DatabaseSync, input: KeysInput): void {
  write(db, NAMES.steamGridDb, input.steamGridDb)
  write(db, NAMES.igdbClientId, input.igdbClientId)
  write(db, NAMES.igdbClientSecret, input.igdbClientSecret)
}

export function keysStatus(keys: MetadataKeys): KeysStatus {
  return { steamGridDb: !!keys.steamGridDb, igdb: !!keys.igdb }
}

/** Chave da Web API do RetroAchievements (lê o perfil e o progresso; não serve para entrar na conta). */
export function loadRaKey(db: DatabaseSync): string | null {
  return read(db, NAMES.retroAchievements)
}

export function saveRaKey(db: DatabaseSync, value: string): void {
  write(db, NAMES.retroAchievements, value)
}
