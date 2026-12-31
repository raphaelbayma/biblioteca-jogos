import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AchievementState,
  EmulatorChoice,
  RaAccount,
  RaGameProgress,
  RaProfile,
  RaSummary,
  EmulatorInfo,
  GamePatch,
  Goals,
  JourneyData,
  GameRecord,
  KeysInput,
  KeysStatus,
  KeysTestResult,
  ScanReport,
  SessionRecord,
  BackupInfo,
  PlatformId,
  PrivacyStatus,
  SavesInfo,
  StatsData,
  SuggestionsResult,
  SyncResult
} from '../shared/types'

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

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
  getJourney: (): Promise<JourneyData> => ipcRenderer.invoke('journey:get'),
  setGoals: (goals: Goals): Promise<JourneyData> => ipcRenderer.invoke('goals:set', goals),
  setShowcase: (ids: string[]): Promise<void> => ipcRenderer.invoke('showcase:set', ids),
  onAchievements: (cb: (unlocked: AchievementState[]) => void) => subscribe('achievements:unlocked', cb),
  listSessions: (gameId: number): Promise<SessionRecord[]> => ipcRenderer.invoke('sessions:list', gameId),
  setManualSeconds: (gameId: number, seconds: number): Promise<GameRecord | null> =>
    ipcRenderer.invoke('sessions:setManual', gameId, seconds),
  deleteSession: (sessionId: number, gameId: number): Promise<GameRecord | null> =>
    ipcRenderer.invoke('sessions:delete', sessionId, gameId),

  getPref: (key: string): Promise<string | null> => ipcRenderer.invoke('prefs:get', key),
  getEmulators: (): Promise<EmulatorInfo[]> => ipcRenderer.invoke('emulators:info'),
  setEmulator: (platform: 'gba' | 'nds', choice: EmulatorChoice): Promise<void> => ipcRenderer.invoke('emulators:set', platform, choice),
  openRetroArch: (): Promise<void> => ipcRenderer.invoke('retroarch:open'),
  raAccount: (): Promise<RaAccount> => ipcRenderer.invoke('ra:account'),
  raConnect: (user: string, key: string): Promise<{ ok: true; value: RaProfile | null } | { ok: false; error: string }> =>
    ipcRenderer.invoke('ra:connect', user, key),
  raGame: (gameId: number, force = false): Promise<RaGameProgress> => ipcRenderer.invoke('ra:game', gameId, force),
  raSummary: (): Promise<RaSummary> => ipcRenderer.invoke('ra:summary'),
  setPref: (key: string, value: string): Promise<void> => ipcRenderer.invoke('prefs:set', key, value),

  keysStatus: (): Promise<KeysStatus> => ipcRenderer.invoke('keys:status'),
  saveKeys: (input: KeysInput): Promise<KeysTestResult> => ipcRenderer.invoke('keys:save', input),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:openExternal', url),

  savesInfo: (gameId: number): Promise<Result<SavesInfo>> => ipcRenderer.invoke('saves:info', gameId),
  backupSaves: (gameId: number): Promise<Result<{ status: 'created' | 'unchanged' | 'nothing'; backup?: BackupInfo }>> =>
    ipcRenderer.invoke('saves:backup', gameId),
  restoreSaves: (gameId: number, backupId: string): Promise<Result<{ safety: BackupInfo | null }>> =>
    ipcRenderer.invoke('saves:restore', gameId, backupId),
  deleteBackup: (gameId: number, backupId: string): Promise<Result<void>> =>
    ipcRenderer.invoke('saves:delete', gameId, backupId),
  addSaveLocation: (gameId: number, kind: 'dir' | 'file'): Promise<Result<SavesInfo>> =>
    ipcRenderer.invoke('saves:addDir', gameId, kind),
  removeSaveLocation: (gameId: number, path: string): Promise<Result<SavesInfo>> =>
    ipcRenderer.invoke('saves:removeDir', gameId, path),
  showInFolder: (path: string): Promise<void> => ipcRenderer.invoke('saves:open', path),
  openBackupRoot: (): Promise<void> => ipcRenderer.invoke('saves:openRoot'),
  backupRoot: (): Promise<string> => ipcRenderer.invoke('saves:root'),
  chooseBackupRoot: (): Promise<string> => ipcRenderer.invoke('saves:chooseRoot'),
  backupAll: (): Promise<Result<{ created: number; unchanged: number; failed: string[] }>> =>
    ipcRenderer.invoke('saves:backupAll'),

  getSuggestions: (force = false): Promise<SuggestionsResult> => ipcRenderer.invoke('suggestions:get', force),
  dismissSuggestion: (igdbId: number, title: string): Promise<void> =>
    ipcRenderer.invoke('suggestions:dismiss', igdbId, title),
  clearDismissed: (): Promise<number> => ipcRenderer.invoke('suggestions:clearDismissed'),

  testDiscord: (clientId: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('discord:test', clientId),
  refreshDiscord: (): Promise<void> => ipcRenderer.invoke('discord:refresh'),

  privacyStatus: (): Promise<PrivacyStatus> => ipcRenderer.invoke('privacy:status'),
  unlockHidden: (password: string): Promise<Result<PrivacyStatus>> => ipcRenderer.invoke('privacy:unlock', password),
  lockHidden: (): Promise<PrivacyStatus> => ipcRenderer.invoke('privacy:lock'),
  setHiddenPassword: (current: string | null, next: string): Promise<Result<PrivacyStatus>> =>
    ipcRenderer.invoke('privacy:setPassword', current, next),
  removeHiddenPassword: (current: string): Promise<Result<PrivacyStatus>> =>
    ipcRenderer.invoke('privacy:removePassword', current),
  onPrivacyChanged: (cb: (s: PrivacyStatus) => void) => subscribe('privacy:changed', cb),
  openPlatformFolder: (platform: PlatformId): Promise<void> => ipcRenderer.invoke('app:openPlatformFolder', platform),
  setFullscreen: (on: boolean): Promise<boolean> => ipcRenderer.invoke('window:setFullscreen', on),
  isFullscreen: (): Promise<boolean> => ipcRenderer.invoke('window:isFullscreen'),
  onFullscreen: (cb: (on: boolean) => void) => subscribe('window:fullscreen', cb),

  onGameStatus: (cb: (s: GameRunStatus) => void) => subscribe('game:status', cb),
  onGameUpdated: (cb: (gameId: number) => void) => subscribe('game:updated', cb),
  onSavesChanged: (cb: (gameId: number) => void) => subscribe('saves:changed', cb)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
