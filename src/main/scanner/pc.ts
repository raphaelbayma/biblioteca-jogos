import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import type { ExeCandidate, ExeConfidence, ScannedGame } from '../../shared/types'
import { cleanFolderName, normalizeForMatch, tokens } from './names'

/** Executáveis que nunca são o jogo. */
const EXCLUDED_EXE =
  /^(unins\d*|uninstall.*|setup.*|install.*|vc_?redist.*|dxsetup|dxwebsetup|directx.*|dotnet.*|ndp\d.*|oalinst|physx.*|ue[34]?prereq.*|uerprereq.*|crashreport.*|.*crashhandler.*|crashpad_handler|.*crash_?reporter.*|rapidcrc.*|notification_helper|easyanticheat_(setup|eos_setup)|eac_?launcher_?setup|cefsharp\.browsersubprocess|unitycrashhandler(32|64)?|zfgamebrowser|quicksfv|7z.*|winrar|unrar)$/i

/** Pastas onde não se procura executável (mas o tamanho continua contando). */
const EXCLUDED_DIRS =
  /^(_?redist|_commonredist|redistributables?|directx|dotnet|vcredist|support|installers?|__installer|prereq(uisites)?|crashreport.*|thirdparty|extras|swiftshader|locales)$/i

const EXE_MAX_DEPTH = 4

interface WalkResult {
  sizeBytes: number
  exes: { path: string; depth: number; sizeBytes: number }[]
}

async function walk(root: string): Promise<WalkResult> {
  const result: WalkResult = { sizeBytes: 0, exes: [] }

  async function visit(dir: string, depth: number, collectExe: boolean): Promise<void> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return // sem permissão ou caminho quebrado: ignora
    }
    const subdirs: Promise<void>[] = []
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        const collect = collectExe && depth + 1 <= EXE_MAX_DEPTH && !EXCLUDED_DIRS.test(entry.name)
        subdirs.push(visit(full, depth + 1, collect))
      } else if (entry.isFile()) {
        let size = 0
        try {
          size = (await stat(full)).size
        } catch {
          /* arquivo inacessível */
        }
        result.sizeBytes += size
        if (collectExe && extname(entry.name).toLowerCase() === '.exe') {
          const stem = basename(entry.name, extname(entry.name))
          if (!EXCLUDED_EXE.test(stem)) result.exes.push({ path: full, depth, sizeBytes: size })
        }
      }
    }
    await Promise.all(subdirs)
  }

  await visit(root, 0, true)
  return result
}

/** Quão parecido o nome do executável é com o nome do jogo (0–50). */
function nameSimilarity(exeStem: string, gameTitle: string): number {
  const exeNorm = normalizeForMatch(exeStem.replace(/-?(win64|win32|x64|x86|shipping|dx1[12]|vulkan)/gi, ''))
  const titleNorm = normalizeForMatch(gameTitle)
  if (!exeNorm || !titleNorm) return 0
  if (exeNorm === titleNorm) return 50
  if (titleNorm.includes(exeNorm) && exeNorm.length >= 4) return 40
  if (exeNorm.includes(titleNorm)) return 40

  const titleTokens = tokens(gameTitle)
  // Sigla: "Guitar Hero 3" -> "gh3"
  const acronym = titleTokens.map((t) => (/^\d+$/.test(t) ? t : t[0])).join('')
  if (acronym.length >= 2 && exeNorm === acronym) return 40

  // Palavras do título contidas no nome do exe
  const hits = titleTokens.filter((t) => t.length >= 3 && exeNorm.includes(t)).length
  return titleTokens.length ? Math.round((hits / titleTokens.length) * 35) : 0
}

function scoreExe(exe: { path: string; depth: number; sizeBytes: number }, gameTitle: string): number {
  const stem = basename(exe.path, extname(exe.path))
  let score = 0
  score += nameSimilarity(stem, gameTitle)
  score -= exe.depth * 8 // quanto mais fundo, menos provável ser o ponto de entrada
  score += Math.min(20, Math.max(0, Math.log2(exe.sizeBytes / 1024 / 1024 + 1) * 3)) // tamanho ajuda pouco
  if (/^(game|launcher|start|play)$/i.test(stem)) score += 10 // nomes genéricos de ponto de entrada
  if (/-shipping$/i.test(stem)) score -= 5 // Unreal: preferir o bootstrap da raiz, que chama o -Shipping
  if (/(server|editor|benchmark|config|settings|tool|helper|report|cli)$/i.test(stem)) score -= 25
  return Math.round(score)
}

export async function scanPcGame(folder: string): Promise<ScannedGame> {
  const rawName = basename(folder)
  const title = cleanFolderName(rawName)
  const { sizeBytes, exes } = await walk(folder)

  const candidates: ExeCandidate[] = exes
    .map((e) => ({
      path: e.path,
      relPath: relative(folder, e.path).split(sep).join('\\'),
      sizeBytes: e.sizeBytes,
      score: scoreExe(e, title)
    }))
    .sort((a, b) => b.score - a.score)

  let confidence: ExeConfidence
  if (candidates.length === 0) confidence = 'none'
  else if (candidates.length === 1) confidence = 'high'
  else confidence = candidates[0]!.score - candidates[1]!.score >= 15 ? 'high' : 'low'

  return {
    platform: 'pc',
    sourcePath: folder,
    rawName,
    title,
    region: null,
    exePath: candidates[0]?.path ?? null,
    exeCandidates: candidates.slice(0, 10),
    exeConfidence: confidence,
    sizeBytes,
    savePath: null,
    saveModifiedAt: null
  }
}
