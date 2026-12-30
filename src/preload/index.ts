import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  GamePatch,
  GameRecord,
  KeysInput,
  KeysStatus,
  KeysTestResult,
  ScanReport,
  SessionRecord,
  StatsData,
  SyncResult
} from '../shared/types'

export interface GameRunStatus {
  gameId: number
  running: boolean
  seconds?: number
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  listGames: (): Promise<GameRecord[]> => ipcRenderer.invoke('library:list'),
  getGame: (id: number): Promise<GameRecord | null> => ipcRenderer.invoke('library:get', id),
  listTags: (): Promise<{ name: string; kind: 'user' | 'genre' }[]> => ipcRenderer.invoke('library:tags'),
  scan: (): Promise<{ report: ScanReport; sync: SyncResult }> => ipcRenderer.invoke('library:scan'),

  launch: (gameId: number): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('game:launch', gameId),
  runningGames: (): Promise<number[]> => ipcRenderer.invoke('game:running'),
  updateGame: (gameId: number, patch: GamePatch): Promise<GameRecord | null> =>
    ipcRenderer.invoke('game:update', gameId, patch),
  refetchMetadata: (gameId: number, term: string | null): Promise<void> =>
    ipcRenderer.invoke('game:refetch', gameId, term),
  openFolder: (gameId: number): Promise<void> => ipcRenderer.invoke('game:openFolder', gameId),

  getStats: (): Promise<StatsData> => ipcRenderer.invoke('stats:get'),
  listSessions: (gameId: number): Promise<SessionRecord[]> => ipcRenderer.invoke('sessions:list', gameId),
  setManualSeconds: (gameId: number, seconds: number): Promise<GameRecord | null> =>
    ipcRenderer.invoke('sessions:setManual', gameId, seconds),
  deleteSession: (sessionId: number, gameId: number): Promise<GameRecord | null> =>
    ipcRenderer.invoke('sessions:delete', sessionId, gameId),

  getPref: (key: string): Promise<string | null> => ipcRenderer.invoke('prefs:get', key),
  setPref: (key: string, value: string): Promise<void> => ipcRenderer.invoke('prefs:set', key, value),

  keysStatus: (): Promise<KeysStatus> => ipcRenderer.invoke('keys:status'),
  saveKeys: (input: KeysInput): Promise<KeysTestResult> => ipcRenderer.invoke('keys:save', input),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:openExternal', url),

  onGameStatus: (cb: (s: GameRunStatus) => void) => subscribe('game:status', cb),
  onGameUpdated: (cb: (gameId: number) => void) => subscribe('game:updated', cb)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
