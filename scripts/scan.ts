/**
 * Fase 0: escaneia C:\Games, grava no banco e imprime um relatório para validação.
 *   npm run scan             -> escaneia e grava
 *   npm run scan -- --dry    -> só escaneia, não grava
 *   npm run scan -- --json   -> imprime o relatório em JSON
 */
import { DEFAULT_CONFIG, dataDir } from '../src/main/config'
import { openDatabase } from '../src/main/db'
import { listGames, syncScan } from '../src/main/db/library'
import { scanLibrary } from '../src/main/scanner'
import { PLATFORM_LABELS, type PlatformId } from '../src/shared/types'

const args = new Set(process.argv.slice(2))

function fmtSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

const CONFIDENCE: Record<string, string> = { high: 'ok', low: 'CONFIRMAR', none: 'SEM EXE' }

async function main(): Promise<void> {
  const report = await scanLibrary(DEFAULT_CONFIG)

  if (args.has('--json')) {
    console.log(JSON.stringify(report, null, 2))
    return
  }

  console.log(`\nRaiz: ${report.root}   |   ${report.games.length} jogos   |   ${report.durationMs} ms\n`)

  console.log('EMULADORES')
  for (const e of report.emulators) {
    console.log(`  ${e.platform.toUpperCase().padEnd(7)} ${e.found ? e.path : 'NÃO ENCONTRADO'}`)
  }

  const order: PlatformId[] = ['pc', 'gba', 'nds', 'switch']
  for (const p of order) {
    const games = report.games.filter((g) => g.platform === p)
    console.log(`\n${PLATFORM_LABELS[p].toUpperCase()} (${games.length})`)
    if (games.length === 0) console.log('  (nenhum)')
    for (const g of games) {
      if (p === 'pc') {
        console.log(`  ${g.title}`)
        console.log(`      pasta : ${g.rawName}   [${fmtSize(g.sizeBytes)}]`)
        const top = g.exeCandidates[0]
        console.log(`      exe   : ${top ? top.relPath : '-'}   [${CONFIDENCE[g.exeConfidence ?? 'none']}]`)
        for (const alt of g.exeCandidates.slice(1, 4)) {
          console.log(`              alternativa: ${alt.relPath} (pontos ${alt.score} vs ${top!.score})`)
        }
      } else {
        const save = g.savePath ? `save de ${g.saveModifiedAt!.slice(0, 10)}` : 'sem save'
        console.log(`  ${g.title}${g.region ? `  (${g.region})` : ''}   [${fmtSize(g.sizeBytes)}, ${save}]`)
      }
    }
  }

  if (report.skippedDirs.length) {
    console.log('\nPASTAS QUE NÃO VIRARAM JOGO DE PC')
    for (const s of report.skippedDirs) console.log(`  ${s.name}: ${s.reason}`)
  }
  if (report.warnings.length) {
    console.log('\nAVISOS')
    for (const w of report.warnings) console.log(`  - ${w}`)
  }

  if (!args.has('--dry')) {
    const db = openDatabase()
    const sync = syncScan(db, report)
    const total = listGames(db).length
    db.close()
    console.log(`\nBanco: ${dataDir()}\\library.db`)
    console.log(`  ${sync.added} novos, ${sync.updated} atualizados, ${sync.markedMissing} marcados como ausentes, ${total} no total`)
  }
  console.log('')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
