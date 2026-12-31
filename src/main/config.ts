import { join } from 'node:path'
import type { LibraryConfig } from '../shared/types'

/**
 * Configuração inicial, montada a partir da estrutura real de C:\Games.
 * Emuladores abrem em modo janela (sem argumento de tela cheia).
 */
export const DEFAULT_CONFIG: LibraryConfig = {
  root: 'C:\\Games',
  // Pastas de C:\Games que não são jogos.
  ignoredDirs: ['Backups de Saves', 'RetroArch'],
  platforms: [
    {
      id: 'gba',
      romDirs: ['GBA\\Jogos'],
      extensions: ['.gba'],
      emulator: {
        // Hoje o mGBA está instalado em Program Files; se um dia ficar portátil dentro de GBA\, é achado primeiro.
        candidates: ['GBA\\mGBA\\mGBA.exe', 'C:\\Program Files\\mGBA\\mGBA.exe', 'C:\\Program Files (x86)\\mGBA\\mGBA.exe'],
        // -C fullscreen=0: o mGBA lembra a última tela cheia na configuração dele; isto força a janela.
        args: ['-C', 'fullscreen=0', '{rom}']
      },
      ownedDirs: ['GBA']
    },
    {
      id: 'nds',
      romDirs: ['NDS\\Jogos'],
      extensions: ['.nds'],
      emulator: {
        candidates: ['NDS\\Emulador\\melonDS.exe'],
        args: ['{rom}']
      },
      ownedDirs: ['NDS']
    },
    {
      id: 'switch',
      romDirs: ['Switch\\Jogos'],
      extensions: ['.nsp', '.xci', '.nsz', '.xcz'],
      emulator: {
        candidates: ['Emulador SW2\\eglantine.exe'],
        args: ['-g', '{rom}']
      },
      ownedDirs: ['Emulador SW2', 'Switch']
    }
  ]
}

/**
 * RetroArch portátil em C:\Games\RetroArch: emulador padrão de GBA e DS (traz o RetroAchievements).
 * Dá para voltar ao mGBA/melonDS por plataforma (preferência emulator.<plataforma> = native); sem o
 * RetroArch instalado, o app usa os emuladores próprios.
 */
export const RETROARCH = {
  dir: join(DEFAULT_CONFIG.root, 'RetroArch'),
  exe: 'retroarch.exe',
  cores: { gba: 'mgba_libretro.dll', nds: 'melondsds_libretro.dll' } as Partial<Record<string, string>>
}

/** Pasta de dados do app (banco, cache de capas). Igual para o Electron e para o script de linha de comando. */
export function dataDir(): string {
  // Permite rodar uma cópia de teste sem tocar nos dados reais (nem disputar a janela única).
  if (process.env.BIBLIOTECA_DATA_DIR) return process.env.BIBLIOTECA_DATA_DIR
  const appData = process.env.APPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Roaming')
  return join(appData, 'biblioteca-jogos')
}

/** Imagens baixadas (capas, artes de fundo). */
export function mediaDir(): string {
  return join(dataDir(), 'media')
}

/** Cache de índices e respostas de serviços externos. */
export function cacheDir(): string {
  // 'cache' colidia com a pasta Cache do próprio Chromium (o Windows não diferencia maiúsculas).
  return join(dataDir(), 'app-cache')
}

/** Pasta padrão dos backups de save: dentro de C:\Games, junto dos jogos. */
export function defaultBackupDir(): string {
  return join(DEFAULT_CONFIG.root, 'Backups de Saves')
}
