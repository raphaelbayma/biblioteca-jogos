import { useEffect, useState } from 'react'
import { PLATFORM_LABELS, type GameRecord, type PlatformId } from '../../shared/types'

/**
 * Lista da biblioteca com o botão Jogar e as horas jogadas.
 * A grade de capas entra na Fase 1.
 */

const PLATFORMS: PlatformId[] = ['pc', 'gba', 'nds', 'switch']

function fmtSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

function fmtPlaytime(seconds: number): string {
  if (seconds <= 0) return '—'
  if (seconds < 60) return '< 1 min'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h > 0 ? `${h} h ${m.toString().padStart(2, '0')} min` : `${m} min`
}

function fmtLastPlayed(iso: string | null): string {
  if (!iso) return 'nunca'
  const then = new Date(iso)
  const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(new Date()) - startOfDay(then)) / 86_400_000)
  if (days === 0) return `hoje, ${then.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  if (days === 1) return 'ontem'
  if (days < 7) return `há ${days} dias`
  return then.toLocaleDateString('pt-BR')
}

export function App(): React.JSX.Element {
  const [games, setGames] = useState<GameRecord[]>([])
  const [filter, setFilter] = useState<PlatformId | 'all'>('all')
  const [scanning, setScanning] = useState(false)
  const [running, setRunning] = useState<Set<number>>(new Set())
  const [launching, setLaunching] = useState<number | null>(null)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)

  async function refresh(): Promise<void> {
    setGames(await window.api.listGames())
  }

  async function scan(): Promise<void> {
    setScanning(true)
    try {
      const { report, sync } = await window.api.scan()
      setMessage({
        text:
          `${report.games.length} jogos em ${report.durationMs} ms · ${sync.added} novos · ${sync.updated} atualizados` +
          (report.warnings.length ? ` · ${report.warnings.length} aviso(s)` : '')
      })
      await refresh()
    } finally {
      setScanning(false)
    }
  }

  async function play(game: GameRecord): Promise<void> {
    if (running.has(game.id) || launching !== null) return
    setLaunching(game.id)
    setMessage(null)
    const result = await window.api.launch(game.id)
    setLaunching(null)
    if (!result.ok) setMessage({ text: result.error ?? 'Não foi possível abrir o jogo.', error: true })
  }

  useEffect(() => {
    void (async () => {
      const current = await window.api.listGames()
      setGames(current)
      setRunning(new Set(await window.api.runningGames()))
      // Primeira abertura com banco vazio: escaneia sozinho.
      if (current.length === 0) await scan()
    })()

    return window.api.onGameStatus((status) => {
      setRunning((prev) => {
        const next = new Set(prev)
        if (status.running) next.add(status.gameId)
        else next.delete(status.gameId)
        return next
      })
      // Atualiza horas e a ordem por último jogado.
      void refresh()
    })
  }, [])

  const present = games.filter((g) => !g.missing)
  const visible = present.filter((g) => filter === 'all' || g.platform === filter)
  const count = (p: PlatformId): number => present.filter((g) => g.platform === p).length

  return (
    <div className="app">
      <header className="topbar">
        <h1>Biblioteca</h1>
        <nav className="tabs">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            Todos <span>{present.length}</span>
          </button>
          {PLATFORMS.map((p) => (
            <button key={p} className={filter === p ? 'active' : ''} onClick={() => setFilter(p)}>
              {p === 'pc' ? 'PC' : p.toUpperCase()} <span>{count(p)}</span>
            </button>
          ))}
        </nav>
        <button className="secondary" disabled={scanning} onClick={() => void scan()}>
          {scanning ? 'Escaneando…' : 'Escanear C:\\Games'}
        </button>
      </header>

      {message && <p className={message.error ? 'status error' : 'status'}>{message.text}</p>}

      <table className="games">
        <thead>
          <tr>
            <th className="play-col" />
            <th>Jogo</th>
            <th>Plataforma</th>
            <th className="num">Horas jogadas</th>
            <th>Último</th>
            <th className="num">Tamanho</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((g) => {
            const isRunning = running.has(g.id)
            const isLaunching = launching === g.id
            return (
              <tr key={g.id} className={isRunning ? 'running' : ''} onDoubleClick={() => void play(g)}>
                <td className="play-col">
                  <button
                    className="play"
                    disabled={isRunning || launching !== null}
                    onClick={() => void play(g)}
                    title={g.platform === 'pc' ? (g.exeCandidates[0]?.relPath ?? '') : 'Abre no emulador'}
                  >
                    {isRunning ? 'Jogando' : isLaunching ? 'Abrindo…' : '▶ Jogar'}
                  </button>
                </td>
                <td>
                  <strong>{g.title}</strong>
                  <small>{g.rawName}</small>
                </td>
                <td>{PLATFORM_LABELS[g.platform]}</td>
                <td className="num">{fmtPlaytime(g.playtimeSeconds)}</td>
                <td className="muted">{isRunning ? 'agora' : fmtLastPlayed(g.lastPlayedAt)}</td>
                <td className="num muted">{fmtSize(g.sizeBytes)}</td>
              </tr>
            )
          })}
          {visible.length === 0 && (
            <tr>
              <td colSpan={6} className="empty">
                {filter === 'switch'
                  ? 'Nenhum jogo de Switch ainda. Coloque os arquivos .nsp ou .xci em C:\\Games\\Switch\\Jogos e clique em Escanear.'
                  : 'Nenhum jogo nesta plataforma ainda.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
