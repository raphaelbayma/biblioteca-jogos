import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { GameRecord, ScanReport, SyncResult } from '../shared/types'

export interface GameStatus {
  gameId: number
  running: boolean
  seconds?: number
}

const api = {
  listGames: (): Promise<GameRecord[]> => ipcRenderer.invoke('library:list'),
  scan: (): Promise<{ report: ScanReport; sync: SyncResult }> => ipcRenderer.invoke('library:scan'),
  launch: (gameId: number): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('game:launch', gameId),
  runningGames: (): Promise<number[]> => ipcRenderer.invoke('game:running'),
  onGameStatus: (cb: (status: GameStatus) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, status: GameStatus): void => cb(status)
    ipcRenderer.on('game:status', listener)
    return () => ipcRenderer.removeListener('game:status', listener)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
