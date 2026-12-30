import { join } from 'node:path'
import type { LibraryConfig } from '../shared/types'

/**
 * Configuração inicial, montada a partir da estrutura real de C:\Games.
 * Na Fase 1 ela passa a ser editável pela interface (tabela `settings`).
 */
export const DEFAULT_CONFIG: LibraryConfig = {
  root: 'C:\\Games',
  ignoredDirs: [],
  platforms: [
    {
      id: 'gba',
      romDirs: ['GBA\\Jogos'],
      extensions: ['.gba'],
      emulator: {
        // Hoje o mGBA está instalado em Program Files; se um dia ficar portátil dentro de GBA\, é achado primeiro.
        candidates: ['GBA\\mGBA\\mGBA.exe', 'C:\\Program Files\\mGBA\\mGBA.exe', 'C:\\Program Files (x86)\\mGBA\\mGBA.exe'],
        args: ['-f', '{rom}']
      },
      ownedDirs: ['GBA']
    },
    {
      id: 'nds',
      romDirs: ['NDS\\Jogos'],
      extensions: ['.nds'],
      emulator: {
        candidates: ['NDS\\Emulador\\melonDS.exe'],
        args: ['-f', '{rom}']
      },
      ownedDirs: ['NDS']
    },
    {
      id: 'switch',
      romDirs: ['Switch\\Jogos'],
      extensions: ['.nsp', '.xci', '.nsz', '.xcz'],
      emulator: {
        candidates: ['Emulador SW2\\eglantine.exe'],
        args: ['-f', '-g', '{rom}']
      },
      ownedDirs: ['Emulador SW2', 'Switch']
    }
  ]
}

/** Pasta de dados do app (banco, cache de capas). Igual para o Electron e para o script de linha de comando. */
export function dataDir(): string {
  const appData = process.env.APPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Roaming')
  return join(appData, 'biblioteca-jogos')
}
