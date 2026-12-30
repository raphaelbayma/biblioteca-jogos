import { contextBridge, ipcRenderer } from 'electron'
import type { GameRecord, ScanReport, SyncResult } from '../shared/types'

const api = {
  listGames: (): Promise<GameRecord[]> => ipcRenderer.invoke('library:list'),
  scan: (): Promise<{ report: ScanReport; sync: SyncResult }> => ipcRenderer.invoke('library:scan')
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
