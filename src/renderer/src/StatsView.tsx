import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PLATFORM_LABELS, type StatsData } from '../../shared/types'
import { fmtLastPlayed, fmtPlaytime } from './format'

/**
 * Estatísticas de jogo. Todos os gráficos são de uma série só: usam a cor de destaque do tema,
 * sem legenda; o título diz o que está plotado. Barras finas, ponta arredondada, base reta.
 */

interface Props {
  /** Muda quando uma sessão começa ou termina, para recarregar. */
  version: number
  onOpenGame: (gameId: number) => void
}

const fmtHours = (s: number): string => fmtPlaytime(s, '0 min')

function fmtWeek(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '')
}

function fmtWeekRange(iso: string): string {
  const a = new Date(iso)
  const b = new Date(a)
  b.setDate(b.getDate() + 6)
  return `${fmtWeek(a.toISOString())} – ${fmtWeek(b.toISOString())}`
}

/** Escala "redonda" para o eixo: até 4 marcas, em horas ou minutos. */
function niceScale(maxSeconds: number): { max: number; ticks: number[]; unit: 'h' | 'min' } {
  const unit: 'h' | 'min' = maxSeconds >= 3600 ? 'h' : 'min'
  const div = unit === 'h' ? 3600 : 60
  const maxU = Math.max(maxSeconds / div, unit === 'h' ? 1 : 5)
  const steps = [1, 2, 5, 10, 15, 20, 30, 50, 100, 200, 500]
  const step = steps.find((s) => maxU / s <= 4) ?? 1000
  const top = Math.ceil(maxU / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v)
  return { max: top * div, ticks: ticks.map((t) => t * div), unit }
}

function WeeklyChart({ weeks }: { weeks: StatsData['weeks'] }): React.JSX.Element {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [asTable])

  const maxSec = Math.max(...weeks.map((w) => w.seconds))
  const header = (
    <div className="chart-head">
      <h3>Horas por semana</h3>
      <span className="muted small">últimas 12 semanas</span>
      <button className="link" onClick={() => setAsTable((v) => !v)}>
        {asTable ? 'Ver gráfico' : 'Ver tabela'}
      </button>
    </div>
  )

  if (asTable) {
    return (
      <div className="card-box">
        {header}
        <table className="data-table">
          <thead>
            <tr>
              <th>Semana</th>
              <th className="num">Tempo</th>
              <th className="num">Sessões</th>
            </tr>
          </thead>
          <tbody>
            {[...weeks].reverse().map((w) => (
              <tr key={w.start}>
                <td>{fmtWeekRange(w.start)}</td>
                <td className="num">{fmtHours(w.seconds)}</td>
                <td className="num">{w.sessions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  const H = 220
  const pad = { top: 12, right: 8, bottom: 28, left: 48 }
  const plotW = Math.max(100, width - pad.left - pad.right)
  const plotH = H - pad.top - pad.bottom
  const scale = niceScale(maxSec)
  const band = plotW / weeks.length
  const barW = Math.min(24, band * 0.6)
  const y = (s: number): number => pad.top + plotH - (s / scale.max) * plotH
  const labelEvery = band >= 52 ? 1 : 2
  const tickLabel = (s: number): string => (scale.unit === 'h' ? `${Math.round(s / 3600)} h` : `${Math.round(s / 60)} min`)

  return (
    <div className="card-box">
      {header}
      <div className="chart-wrap" ref={wrap}>
        {maxSec === 0 ? (
          <p className="chart-empty muted">Nenhuma sessão nas últimas 12 semanas.</p>
        ) : (
          <>
            <svg width={width} height={H} role="img" aria-label="Horas jogadas por semana nas últimas 12 semanas">
              {scale.ticks.map((t) => (
                <g key={t}>
                  <line className="grid-line" x1={pad.left} x2={pad.left + plotW} y1={y(t)} y2={y(t)} />
                  <text className="axis-text" x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                    {tickLabel(t)}
                  </text>
                </g>
              ))}
              {weeks.map((w, i) => {
                const cx = pad.left + band * i + band / 2
                const h = (w.seconds / scale.max) * plotH
                const x0 = cx - barW / 2
                const yb = pad.top + plotH
                const r = Math.min(4, h, barW / 2)
                return (
                  <g key={w.start}>
                    {h > 0 && (
                      <path
                        className={`bar${hover === i ? ' hot' : ''}`}
                        d={`M${x0},${yb} V${yb - h + r} Q${x0},${yb - h} ${x0 + r},${yb - h} H${x0 + barW - r} Q${x0 + barW},${yb - h} ${x0 + barW},${yb - h + r} V${yb} Z`}
                      />
                    )}
                    {i % labelEvery === (weeks.length - 1) % labelEvery && (
                      <text className="axis-text" x={cx} y={H - 8} textAnchor="middle">
                        {i === weeks.length - 1 ? 'esta semana' : fmtWeek(w.start)}
                      </text>
                    )}
                    <rect
                      className="hit"
                      x={pad.left + band * i}
                      y={pad.top}
                      width={band}
                      height={plotH}
                      onMouseEnter={() => setHover(i)}
                      onMouseLeave={() => setHover((v) => (v === i ? null : v))}
                    />
                  </g>
                )
              })}
            </svg>
            {hover !== null && (
              <div
                className="tooltip"
                style={(() => {
                  // Ao lado da barra (direita; esquerda se não couber), sem cobrir o topo dela.
                  const cx = pad.left + band * hover + band / 2
                  const right = cx + barW / 2 + 10
                  const left = right + 170 <= width ? right : cx - barW / 2 - 10 - 170
                  const top = Math.min(H - 80, Math.max(0, y(weeks[hover]!.seconds) - 10))
                  return { left, top }
                })()}
              >
                <strong>{fmtHours(weeks[hover]!.seconds)}</strong>
                <span>
                  {weeks[hover]!.sessions} {weeks[hover]!.sessions === 1 ? 'sessão' : 'sessões'}
                </span>
                <span className="muted">{fmtWeekRange(weeks[hover]!.start)}</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Barras horizontais ordenadas, valor na ponta. */
function RankedBars({
  title,
  rows,
  onRow
}: {
  title: string
  rows: { key: string | number; label: string; seconds: number; thumb?: string | null }[]
  onRow?: (key: string | number) => void
}): React.JSX.Element {
  const max = Math.max(1, ...rows.map((r) => r.seconds))
  return (
    <div className="card-box">
      <div className="chart-head">
        <h3>{title}</h3>
      </div>
      {rows.length === 0 ? (
        <p className="chart-empty muted">Ainda sem horas registradas.</p>
      ) : (
        <ul className="ranked">
          {rows.map((r) => (
            <li
              key={r.key}
              className={onRow ? 'clickable' : ''}
              onClick={() => onRow?.(r.key)}
              title={`${r.label}: ${fmtHours(r.seconds)}`}
            >
              {r.thumb !== undefined && (
                <span className="thumb">{r.thumb ? <img src={r.thumb} alt="" /> : null}</span>
              )}
              <span className="ranked-label">{r.label}</span>
              <span className="ranked-track">
                <span className="ranked-bar" style={{ width: `${Math.max(1.5, (r.seconds / max) * 100)}%` }} />
              </span>
              <span className="ranked-value">{fmtHours(r.seconds)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function StatsView({ version, onOpenGame }: Props): React.JSX.Element {
  const [data, setData] = useState<StatsData | null>(null)

  useEffect(() => {
    void window.api.getStats().then(setData)
  }, [version])

  if (!data) return <div className="stats-view" />

  const tiles = [
    { label: 'Tempo total', value: fmtHours(data.totalSeconds) },
    { label: 'Últimos 30 dias', value: fmtHours(data.last30Seconds) },
    { label: 'Sessões', value: data.sessionCount.toLocaleString('pt-BR') },
    { label: 'Jogos jogados', value: data.gamesPlayed.toLocaleString('pt-BR') }
  ]

  return (
    <div className="stats-view">
      <div className="kpis">
        {tiles.map((t) => (
          <div key={t.label} className="kpi">
            <span className="kpi-label">{t.label}</span>
            <span className="kpi-value">{t.value}</span>
          </div>
        ))}
      </div>

      <WeeklyChart weeks={data.weeks} />

      <div className="stats-cols">
        <RankedBars
          title="Mais jogados"
          rows={data.topGames.map((g) => ({ key: g.gameId, label: g.title, seconds: g.seconds, thumb: g.coverUrl }))}
          onRow={(k) => onOpenGame(Number(k))}
        />
        <RankedBars
          title="Por plataforma"
          rows={data.byPlatform.map((p) => ({ key: p.platform, label: PLATFORM_LABELS[p.platform], seconds: p.seconds }))}
        />
      </div>

      <div className="card-box">
        <div className="chart-head">
          <h3>Sessões recentes</h3>
        </div>
        {data.recent.length === 0 ? (
          <p className="chart-empty muted">Nenhuma sessão ainda. Abra um jogo pelo botão Jogar para começar a contar.</p>
        ) : (
          <table className="data-table">
            <tbody>
              {data.recent.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => onOpenGame(s.gameId)}>
                  <td>{s.title}</td>
                  <td className="muted">{PLATFORM_LABELS[s.platform]}</td>
                  <td className="muted">{fmtLastPlayed(s.startedAt)}</td>
                  <td className="num">{s.endedAt ? fmtHours(s.seconds) : 'em andamento'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small note">Horas lançadas à mão entram nos totais, mas não na linha do tempo.</p>
      </div>
    </div>
  )
}
