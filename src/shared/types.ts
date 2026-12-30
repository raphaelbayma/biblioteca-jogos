export type PlatformId = 'pc' | 'gba' | 'nds' | 'switch'

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  pc: 'PC',
  gba: 'Game Boy Advance',
  nds: 'Nintendo DS',
  switch: 'Nintendo Switch'
}

/** Plataforma que depende de emulador: ROMs numa pasta + um executável que as abre. */
export interface EmulatedPlatformConfig {
  id: Exclude<PlatformId, 'pc'>
  /** Pastas de ROMs. Relativas são resolvidas a partir de `root`. */
  romDirs: string[]
  extensions: string[]
  emulator: {
    /** Caminhos tentados em ordem; o primeiro que existir é usado. */
    candidates: string[]
    /** Argumentos de linha de comando; `{rom}` é substituído pelo caminho da ROM. */
    args: string[]
  }
  /** Pastas de primeiro nível em `root` que pertencem a esta plataforma (não são jogos de PC). */
  ownedDirs: string[]
}

export interface LibraryConfig {
  root: string
  platforms: EmulatedPlatformConfig[]
  /** Pastas de primeiro nível que não são jogos nem pertencem a uma plataforma. */
  ignoredDirs: string[]
}

export interface ExeCandidate {
  path: string
  /** Caminho relativo à pasta do jogo, para exibição. */
  relPath: string
  sizeBytes: number
  score: number
}

export type ExeConfidence = 'high' | 'low' | 'none'

export interface ScannedGame {
  platform: PlatformId
  /** Pasta do jogo (PC) ou arquivo da ROM. É a chave única do jogo. */
  sourcePath: string
  /** Nome como está no disco (pasta ou arquivo sem extensão). */
  rawName: string
  /** Nome limpo para exibição. */
  title: string
  /** Região extraída do nome No-Intro, quando houver. */
  region: string | null
  /** PC: executável escolhido. ROMs: null (quem abre é o emulador). */
  exePath: string | null
  exeCandidates: ExeCandidate[]
  /** null para ROMs. */
  exeConfidence: ExeConfidence | null
  sizeBytes: number
  savePath: string | null
  saveModifiedAt: string | null
}

export interface EmulatorStatus {
  platform: PlatformId
  path: string | null
  found: boolean
  tried: string[]
}

export interface ScanReport {
  root: string
  scannedAt: string
  durationMs: number
  games: ScannedGame[]
  emulators: EmulatorStatus[]
  /** Pastas de primeiro nível que não viraram jogo, e por quê. */
  skippedDirs: { name: string; reason: string }[]
  warnings: string[]
}

export type GameStatus = 'backlog' | 'playing' | 'beaten' | 'completed' | 'abandoned'

export const STATUS_LABELS: Record<GameStatus, string> = {
  backlog: 'Na fila',
  playing: 'Jogando',
  beaten: 'Zerado',
  completed: '100%',
  abandoned: 'Abandonado'
}

export type MetaStatus = 'pending' | 'ok' | 'not_found' | 'error'

/** Linha da tabela `games`, como a interface consome. */
export interface GameRecord {
  id: number
  platform: PlatformId
  sourcePath: string
  rawName: string
  title: string
  titleLocked: boolean
  region: string | null
  exePath: string | null
  exeLocked: boolean
  exeCandidates: ExeCandidate[]
  exeConfidence: ExeConfidence | null
  sizeBytes: number
  savePath: string | null
  saveModifiedAt: string | null
  missing: boolean
  favorite: boolean
  hidden: boolean
  rating: number | null
  status: GameStatus | null
  notes: string | null
  addedAt: string
  lastSeenAt: string
  lastPlayedAt: string | null
  playtimeSeconds: number
  /** URL media:// pronta para <img>, com versão para furar o cache quando a capa muda. */
  coverUrl: string | null
  heroUrl: string | null
  coverSource: string | null
  metaStatus: MetaStatus
  metaError: string | null
  metaTerm: string | null
  description: string | null
  releaseDate: string | null
  developer: string | null
  genres: string[]
  tags: string[]
}

/** Campos que o usuário pode editar pela interface. */
export interface GamePatch {
  favorite?: boolean
  hidden?: boolean
  rating?: number | null
  status?: GameStatus | null
  notes?: string | null
  /** null = volta ao nome detectado pelo scan. */
  title?: string | null
  /** null = volta ao executável detectado pelo scan. */
  exePath?: string | null
  tags?: string[]
}

export interface SessionRecord {
  id: number
  gameId: number
  title: string
  platform: PlatformId
  startedAt: string
  endedAt: string | null
  seconds: number
  /** Horas lançadas à mão (jogadas antes do app). */
  manual: boolean
}

export interface StatsData {
  totalSeconds: number
  last30Seconds: number
  sessionCount: number
  gamesPlayed: number
  /** Últimas 12 semanas (segunda a domingo), da mais antiga para a atual. */
  weeks: { start: string; seconds: number; sessions: number }[]
  byPlatform: { platform: PlatformId; seconds: number }[]
  topGames: { gameId: number; title: string; platform: PlatformId; seconds: number; coverUrl: string | null }[]
  recent: SessionRecord[]
}

export interface PrivacyStatus {
  hasPassword: boolean
  locked: boolean
}

export interface Suggestion {
  igdbId: number
  title: string
  url: string | null
  summary: string | null
  year: number | null
  /** Nota agregada do IGDB (0–100). */
  rating: number | null
  /** Plataformas que o usuário joga onde o jogo existe. */
  platforms: PlatformId[]
  genres: string[]
  coverUrl: string | null
  reason: string
  score: number
}

export interface SuggestionsResult {
  status: 'ok' | 'no_keys' | 'error'
  error?: string
  items: Suggestion[]
  generatedAt: string | null
  topGenres: string[]
}

export interface SaveLocation {
  path: string
  kind: 'file' | 'dir'
  source: 'emulador' | 'catalogo' | 'manual'
  sizeBytes: number
  modifiedAt: string | null
}

export interface BackupInfo {
  id: string
  createdAt: string
  reason: 'auto' | 'manual' | 'antes-de-restaurar'
  totalBytes: number
  fileCount: number
  path: string
}

export interface SavesInfo {
  locations: SaveLocation[]
  backups: BackupInfo[]
  backupDir: string
}

export type ThemePreset = 'noite' | 'grafite' | 'oceano' | 'ameixa' | 'floresta' | 'claro'

export interface ThemePref {
  preset: ThemePreset
  /** Cor de destaque personalizada (#rrggbb); null = a do tema. */
  accent: string | null
}

export interface KeysStatus {
  steamGridDb: boolean
  igdb: boolean
}

export interface KeysInput {
  steamGridDb?: string
  igdbClientId?: string
  igdbClientSecret?: string
}

export interface KeysTestResult {
  steamGridDb: 'ok' | 'missing' | string
  igdb: 'ok' | 'missing' | string
  queued: number
}

export interface SyncResult {
  added: number
  updated: number
  markedMissing: number
}
