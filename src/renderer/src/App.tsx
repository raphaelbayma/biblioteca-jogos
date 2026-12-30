import { useEffect, useState } from 'react'
import { PLATFORM_LABELS, type GameRecord, type PlatformId } from '../../shared/types'

/**
 * Tela da Fase 0: lista de validação do que o scanner detectou.
 * A grade de capas no estilo biblioteca entra na Fase 1.
 */

const PLATFORMS: PlatformId[] = ['pc', 'gba', 'nds', 'switch']

function fmtSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

export function App(): React.JSX.Element {
  const [games, setGames] = useState<GameRecord[]>([])
  const [filter, setFilter] = useState<PlatformId | 'all'>('all')
  const [scanning, setScanning] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function refresh(): Promise<void> {
    setGames(await window.api.listGames())
  }

  async function scan(): Promise<void> {
    setScanning(true)
    try {
      const { report, sync } = await window.api.scan()
      setMessage(
        `${report.games.length} jogos em ${report.durationMs} ms · ${sync.added} novos · ${sync.updated} atualizados` +
          (report.warnings.length ? ` · ${report.warnings.length} aviso(s)` : '')
      )
      await refresh()
    } finally {
      setScanning(false)
    }
  }

  useEffect(() => {
    void (async () => {
      const current = await window.api.listGames()
      setGames(current)
      // Primeira abertura com banco vazio: escaneia sozinho.
      if (current.length === 0) await scan()
    })()
  }, [])

  const visible = games.filter((g) => !g.missing && (filter === 'all' || g.platform === filter))
  const count = (p: PlatformId): number => games.filter((g) => !g.missing && g.platform === p).length

  return (
    <div className="app">
      <header className="topbar">
        <h1>Biblioteca</h1>
        <nav className="tabs">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            Todos <span>{games.filter((g) => !g.missing).length}</span>
          </button>
          {PLATFORMS.map((p) => (
            <button key={p} className={filter === p ? 'active' : ''} onClick={() => setFilter(p)}>
              {p === 'pc' ? 'PC' : p.toUpperCase()} <span>{count(p)}</span>
            </button>
          ))}
        </nav>
        <button className="primary" disabled={scanning} onClick={() => void scan()}>
          {scanning ? 'Escaneando…' : 'Escanear C:\\Games'}
        </button>
      </header>

      {message && <p className="status">{message}</p>}

      <table className="games">
        <thead>
          <tr>
            <th>Jogo</th>
            <th>Plataforma</th>
            <th>Abre com</th>
            <th>Tamanho</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((g) => (
            <tr key={g.id}>
              <td>
                <strong>{g.title}</strong>
                <small>{g.rawName}</small>
              </td>
              <td>{PLATFORM_LABELS[g.platform]}</td>
              <td>
                {g.platform === 'pc' ? (
                  <>
                    <code>{g.exeCandidates[0]?.relPath ?? '—'}</code>
                    {g.exeConfidence !== 'high' && <em className="warn">confirmar</em>}
                  </>
                ) : (
                  <span className="muted">emulador{g.savePath ? ' · tem save' : ''}</span>
                )}
              </td>
              <td className="num">{fmtSize(g.sizeBytes)}</td>
            </tr>
          ))}
          {visible.length === 0 && (
            <tr>
              <td colSpan={4} className="empty">
                Nenhum jogo nesta plataforma ainda.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
