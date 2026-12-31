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

/** Critérios da nota. A nota geral é a média dos critérios avaliados. */
export const RATING_CRITERIA = ['gameplay', 'fun', 'graphics', 'sound', 'story'] as const
export type RatingCriterion = (typeof RATING_CRITERIA)[number]
export type RatingCriteria = Partial<Record<RatingCriterion, number>>

export const CRITERION_LABELS: Record<RatingCriterion, string> = {
  gameplay: 'Jogabilidade',
  fun: 'Diversão',
  graphics: 'Gráficos',
  sound: 'Som',
  story: 'História'
}

/** Arredonda para a meia estrela mais próxima, entre 0,5 e 5. */
export function snapRating(v: number): number {
  return Math.min(5, Math.max(0.5, Math.round(v * 2) / 2))
}

/** Mantém só critérios conhecidos com valores válidos (0,5 a 5, de meia em meia). */
export function cleanCriteria(c: RatingCriteria | null | undefined): RatingCriteria {
  const out: RatingCriteria = {}
  for (const k of RATING_CRITERIA) {
    const v = c?.[k]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = snapRating(v)
  }
  return out
}

/** Média dos critérios avaliados, na meia estrela mais próxima; null se nenhum foi avaliado. */
export function overallRating(c: RatingCriteria): number | null {
  const values = RATING_CRITERIA.map((k) => c[k]).filter((v): v is number => typeof v === 'number')
  if (values.length === 0) return null
  return snapRating(values.reduce((a, b) => a + b, 0) / values.length)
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
  /** Nota geral, de 0,5 a 5 em meias estrelas. Com critérios avaliados, é a média deles. */
  rating: number | null
  ratings: RatingCriteria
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
  /** Substitui todos os critérios; a nota geral é recalculada a partir deles. */
  ratings?: RatingCriteria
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

/* ---------- Conquistas e metas ---------- */

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum'

export const TIER_LABELS: Record<AchievementTier, string> = {
  bronze: 'Bronze',
  silver: 'Prata',
  gold: 'Ouro',
  platinum: 'Platina'
}

/** Pontos de cada nível de conquista (somam no nível de jogador). */
export const TIER_POINTS: Record<AchievementTier, number> = { bronze: 15, silver: 30, gold: 90, platinum: 180 }

export type AchievementIcon =
  | 'start' | 'clock' | 'heart' | 'flag' | 'star' | 'map' | 'moon' | 'retro' | 'archive' | 'fire' | 'trophy' | 'shelf' | 'mask'

export interface AchievementState {
  id: string
  title: string
  description: string
  tier: AchievementTier
  icon: AchievementIcon
  unlockedAt: string | null
  /** Jogo ligado à conquista (ex.: o da sessão de 6 h), quando houver e puder ser mostrado. */
  gameId: number | null
  gameTitle: string | null
  /** Progresso até desbloquear (só para as bloqueadas que dá para medir). */
  progress: { current: number; target: number; unit: 'h' | '' } | null
  /** Complemento do progresso, ex.: o jogo mais perto de chegar lá. */
  hint: string | null
}

export interface Goals {
  /** Jogos zerados no ano (0 = sem meta). */
  yearTarget: number
  weeklyHours: number
  weeklySessions: number
  /** Teto opcional de horas por semana (aviso gentil). */
  weeklyCapHours: number | null
}

export const DEFAULT_GOALS: Goals = { yearTarget: 12, weeklyHours: 8, weeklySessions: 4, weeklyCapHours: null }

export type WeekState = 'active' | 'frozen' | 'missed' | 'pending'

export interface JourneyData {
  points: number
  level: number
  /** Pontos que começaram o nível atual e que levam ao próximo. */
  levelFrom: number
  levelTo: number
  achievements: AchievementState[]
  showcase: string[]
  goals: Goals
  year: {
    year: number
    completed: number
    /** Quantos já deveriam estar zerados, no ritmo da meta, até hoje. */
    expected: number
    games: { gameId: number; title: string; at: string }[]
  }
  week: {
    start: string
    seconds: number
    sessions: number
    /** Algum jogo saiu de "Na fila" nesta semana. */
    backlogMoved: boolean
  }
  streak: {
    current: number
    best: number
    /** A pausa do mês (uma semana sem jogar que não quebra a sequência) já foi usada. */
    freezeUsedThisMonth: boolean
    /** Últimas 12 semanas, da mais antiga para a atual. */
    weeks: { start: string; state: WeekState }[]
  }
}

/* ---------- Emuladores (emulador próprio ou RetroArch) ---------- */

export type EmulatorChoice = 'native' | 'retroarch'

export interface EmulatorInfo {
  platform: 'gba' | 'nds'
  /** Nome do emulador próprio da plataforma (mGBA, melonDS). */
  nativeName: string
  nativeFound: boolean
  /** RetroArch e o núcleo da plataforma estão instalados. */
  retroarchFound: boolean
  choice: EmulatorChoice
}

// ---------- RetroAchievements ----------

export interface RaAchievement {
  id: number
  title: string
  description: string
  points: number
  /** Imagem da medalha (colorida; a versão bloqueada é feita com filtro no CSS). */
  badgeUrl: string
  /** ISO 8601 (UTC) de quando foi ganha, ou null se ainda não foi. */
  earnedAt: string | null
  hardcore: boolean
  /** progression, win_condition, missable ou null. */
  type: string | null
  /** Quantos jogadores já ganharam (para mostrar a raridade). */
  numAwarded: number
}

export type RaGameProgress =
  | { state: 'unconfigured' }
  | { state: 'unsupported' }
  /** A versão da ROM não é reconhecida pelo RetroAchievements (hash diferente). */
  | { state: 'unknown-rom'; hash: string; candidate: { raGameId: number; title: string; hashesUrl: string } | null }
  | { state: 'error'; message: string }
  | {
      state: 'ok'
      raGameId: number
      title: string
      total: number
      earned: number
      points: number
      earnedPoints: number
      /** beaten-softcore, beaten-hardcore, completed, mastered ou null. */
      award: string | null
      /** Jogadores distintos, para calcular a raridade de cada conquista. */
      players: number
      url: string
      achievements: RaAchievement[]
    }

export interface RaAccount {
  configured: boolean
  user: string | null
}

export interface RaProfile {
  user: string
  points: number
  softcorePoints: number
  avatarUrl: string | null
}

export interface RaSummaryGame {
  gameId: number
  raGameId: number
  title: string
  earned: number
  total: number
  award: string | null
  lastEarnedAt: string | null
}

export interface RaSummary {
  configured: boolean
  profile: RaProfile | null
  games: RaSummaryGame[]
  error: string | null
}
