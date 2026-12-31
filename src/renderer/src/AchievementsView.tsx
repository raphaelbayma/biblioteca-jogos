/**
 * Conquistas: nível de jogador, meta do ano, anéis da semana, semanas ativas, vitrine,
 * "quase lá", conquistas recentes e o catálogo completo. Os gráficos antigos ficam em "Números".
 *
 * Inspirações: troféus e níveis do PlayStation, vitrine e Replay da Steam, meta anual do
 * Goodreads, anéis do Apple Fitness e a ofensiva com congelamento do Duolingo (aqui por semana).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { TIER_LABELS, TIER_POINTS, type AchievementIcon, type AchievementState, type Goals, type JourneyData } from '../../shared/types'
import { Dialog } from './PrivacyDialogs'
import { StatsView } from './StatsView'
import { RaSummarySection } from './RetroAchievements'

interface Props {
  version: number
  onOpenGame: (gameId: number) => void
}

/* ---------- Ícones e medalhas ---------- */

const ICON_PATHS: Record<AchievementIcon, React.ReactNode> = {
  start: <path d="M9 7.5 17 12l-8 4.5Z" fill="currentColor" strokeLinejoin="round" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 8.5V12l2.5 2" />
    </>
  ),
  heart: <path d="M12 18s-6-3.7-6-8a3.4 3.4 0 0 1 6-2.2A3.4 3.4 0 0 1 18 10c0 4.3-6 8-6 8Z" />,
  flag: <path d="M7 19V5m0 1h9l-2 3 2 3H7" strokeLinejoin="round" />,
  star: <path d="m12 5.5 2 4.2 4.5.6-3.3 3.1.8 4.5-4-2.2-4 2.2.8-4.5-3.3-3.1 4.5-.6Z" strokeLinejoin="round" />,
  map: <path d="M5 7.5 9.5 6l5 2 4.5-1.5v10L14.5 18l-5-2L5 17.5Zm4.5-1.5v10m5-8v10" strokeLinejoin="round" />,
  moon: <path d="M15.5 16.5A6 6 0 0 1 10 6a6.5 6.5 0 1 0 8 8 6 6 0 0 1-2.5 2.5Z" strokeLinejoin="round" />,
  retro: (
    <>
      <rect x="7" y="4.5" width="10" height="15" rx="2" />
      <rect x="9" y="7" width="6" height="5" rx="0.8" />
      <path d="M10 15.5h1.5M14 15h.01M15 16.5h.01" />
    </>
  ),
  archive: <path d="M5 7h14v3H5Zm1 3v8h12v-8m-8 3h4" strokeLinejoin="round" />,
  fire: <path d="M12 19a5 5 0 0 0 5-5c0-3-2-4.5-3-7-1 2-2 2.5-3 2.5 0-1.5-.5-3-1-3.5-1.5 2-3 4-3 6.5a5 5 0 0 0 5 6.5Z" strokeLinejoin="round" />,
  trophy: <path d="M8 5h8v4a4 4 0 0 1-8 0Zm0 1.5H5.5a2.5 2.5 0 0 0 2.6 3M16 6.5h2.5a2.5 2.5 0 0 1-2.6 3M12 13v3m-3 3h6m-5-3h4" strokeLinejoin="round" />,
  shelf: <path d="M5 19h14M6.5 19V7h3v12m1 0V5h3v14m1.5 0 2-11 2.8.6L16 19" strokeLinejoin="round" />,
  mask: (
    <>
      <path d="M6 6h12v5a6 6 0 0 1-12 0Z" strokeLinejoin="round" />
      <path d="M9 10h.01M15 10h.01M9.5 13.5c1.5 1.3 3.5 1.3 5 0" />
    </>
  )
}

export function Medal({ a, size = 52 }: { a: AchievementState; size?: number }): React.JSX.Element {
  return (
    <span
      className={`ach-medal tier-${a.tier}${a.unlockedAt ? '' : ' locked'}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        {ICON_PATHS[a.icon]}
      </svg>
    </span>
  )
}

/* ---------- Anel de progresso ---------- */

export function Ring({ value, max, size = 64, stroke = 7, children }: { value: number; max: number; size?: number; stroke?: number; children?: React.ReactNode }): React.JSX.Element {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = max > 0 ? Math.min(1, value / max) : 0
  return (
    <span className={`ach-ring${pct >= 1 ? ' full' : ''}`} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="ach-ring-track" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="ach-ring-fill"
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ach-ring-label">{children}</span>
    </span>
  )
}

/* ---------- Formatação ---------- */

export const fmtNum = (v: number, unit: 'h' | ''): string =>
  unit === 'h' ? `${v < 10 ? v.toFixed(1).replace('.', ',') : Math.floor(v)} h` : String(Math.floor(v))

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '')
}

export function remaining(a: AchievementState): string {
  if (!a.progress) return ''
  const left = a.progress.target - a.progress.current
  return a.progress.unit === 'h' ? `faltam ${fmtNum(left, 'h')}` : `faltam ${Math.ceil(left)}`
}

/* ---------- Metas ---------- */

function GoalsDialog({ goals, onClose, onSave }: { goals: Goals; onClose: () => void; onSave: (g: Goals) => void }): React.JSX.Element {
  const [g, setG] = useState(goals)
  const [cap, setCap] = useState(goals.weeklyCapHours !== null)
  const num = (k: keyof Goals) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setG((x) => ({ ...x, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))
  return (
    <Dialog title="Metas" onClose={onClose} shake={0}>
      <form
        className="pw-form ach-goals-form"
        onSubmit={(e) => {
          e.preventDefault()
          onSave({ ...g, weeklyCapHours: cap ? Math.max(1, g.weeklyCapHours ?? 20) : null })
        }}
      >
        <label>
          <span>Jogos zerados no ano</span>
          <input type="number" min={0} max={365} value={g.yearTarget} onChange={num('yearTarget')} />
        </label>
        <label>
          <span>Horas por semana</span>
          <input type="number" min={0} max={168} value={g.weeklyHours} onChange={num('weeklyHours')} />
        </label>
        <label>
          <span>Sessões por semana</span>
          <input type="number" min={0} max={100} value={g.weeklySessions} onChange={num('weeklySessions')} />
        </label>
        <label className="ach-cap">
          <input type="checkbox" checked={cap} onChange={(e) => setCap(e.target.checked)} />
          <span>Avisar quando a semana passar de</span>
          <input
            type="number"
            min={1}
            max={168}
            disabled={!cap}
            value={g.weeklyCapHours ?? 20}
            onChange={num('weeklyCapHours')}
            aria-label="Teto de horas por semana"
          />
          <span>h</span>
        </label>
        <p className="muted small">Uma semana conta como ativa com pelo menos uma sessão de 5 min. Uma semana sem jogar por mês fica pausada e não quebra a sequência.</p>
        <footer>
          <button type="button" className="secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            Salvar metas
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

/* ---------- Tela ---------- */

export function AchievementsView({ version, onOpenGame }: Props): React.JSX.Element {
  const [data, setData] = useState<JourneyData | null>(null)
  const [editingGoals, setEditingGoals] = useState(false)
  const [editingShowcase, setEditingShowcase] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all')

  const load = useCallback(() => void window.api.getJourney().then(setData), [])
  useEffect(load, [load, version])
  useEffect(() => window.api.onAchievements(load), [load])

  const byId = useMemo(() => new Map((data?.achievements ?? []).map((a) => [a.id, a])), [data])
  if (!data) return <div className="ach-view" />

  const unlocked = data.achievements.filter((a) => a.unlockedAt)
  const recent = [...unlocked].sort((a, b) => b.unlockedAt!.localeCompare(a.unlockedAt!)).slice(0, 8)
  const almost = data.achievements
    .filter((a) => !a.unlockedAt && a.progress && a.progress.current > 0)
    .sort((a, b) => b.progress!.current / b.progress!.target - a.progress!.current / a.progress!.target)
    .slice(0, 4)
  // A próxima conquista: a bloqueada mais perto de sair (ou a primeira bloqueada).
  const next = almost[0] ?? data.achievements.find((a) => !a.unlockedAt) ?? null
  const showcase = data.showcase.map((id) => byId.get(id)).filter((a): a is AchievementState => !!a)
  const catalog = data.achievements
    .filter((a) => (filter === 'all' ? true : filter === 'unlocked' ? !!a.unlockedAt : !a.unlockedAt))
    .sort((a, b) => Number(!!b.unlockedAt) - Number(!!a.unlockedAt))

  const { goals, week, year, streak } = data
  const weekHours = week.seconds / 3600
  const overCap = goals.weeklyCapHours !== null && weekHours > goals.weeklyCapHours
  const yearDiff = year.completed - year.expected
  const levelPct = (data.points - data.levelFrom) / (data.levelTo - data.levelFrom)

  const toggleShowcase = (id: string): void => {
    const cur = data.showcase
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 6 ? cur : [...cur, id]
    setData({ ...data, showcase: next })
    void window.api.setShowcase(next)
  }

  const gameLink = (a: AchievementState): React.ReactNode =>
    a.gameId !== null && a.gameTitle ? (
      <button className="ach-game" onClick={() => onOpenGame(a.gameId!)}>
        {a.gameTitle}
      </button>
    ) : null

  return (
    <div className="ach-view">
      {/* Destaque: o nível e a próxima conquista. O resto vem abaixo, menor. */}
      <section className="ach-hero" aria-labelledby="ach-hero-title">
        <div className="ach-hero-level">
          <span className="ach-level-num" aria-hidden="true">{data.level}</span>
          <div className="ach-level-info">
            <h2 id="ach-hero-title">Nível {data.level}</h2>
            <div className="ach-bar" role="progressbar" aria-label="Progresso até o próximo nível" aria-valuemin={data.levelFrom} aria-valuemax={data.levelTo} aria-valuenow={data.points}>
              <span style={{ width: `${Math.round(levelPct * 100)}%` }} />
            </div>
            <p className="muted small">
              {data.points} pontos · faltam {data.levelTo - data.points} para o nível {data.level + 1} · {unlocked.length} de {data.achievements.length} conquistas
            </p>
          </div>
        </div>
        {next && (
          <div className="ach-hero-next">
            <Medal a={next} size={56} />
            <div>
              <span className="ach-eyebrow">Próxima conquista</span>
              <b>{next.title}</b>
              <small className="muted">
                {next.progress ? `${fmtNum(next.progress.current, next.progress.unit)} de ${fmtNum(next.progress.target, next.progress.unit)} · ${remaining(next)}` : next.description}
              </small>
            </div>
          </div>
        )}
      </section>

      {/* Metas numa faixa só: ano, semana e sequência. */}
      <section className="ach-strip" aria-label="Metas">
        <div className="ach-strip-item">
          <div className="ach-box-head">
            <h2>Meta de {year.year}</h2>
            <button className="more-btn" onClick={() => setEditingGoals(true)}>
              Editar metas
            </button>
          </div>
          {goals.yearTarget > 0 ? (
            <div className="ach-year-row">
              <Ring value={year.completed} max={goals.yearTarget} size={64} stroke={7}>
                <b>{year.completed}</b>
              </Ring>
              <div>
                <p className="ach-strong">
                  {year.completed} de {goals.yearTarget} jogos terminados
                </p>
                <p className="muted small">
                  {year.completed >= goals.yearTarget
                    ? 'Meta cumprida!'
                    : yearDiff > 0
                      ? `${yearDiff} à frente do esperado até hoje`
                      : yearDiff === 0
                        ? 'Dentro do esperado até hoje'
                        : `${-yearDiff} ${-yearDiff === 1 ? 'jogo' : 'jogos'} atrás do esperado até hoje`}
                </p>
                <p className="muted small">
                  {year.games.length
                    ? `Último: ${year.games[year.games.length - 1]!.title}`
                    : 'Marque um jogo como Zerado ou 100% para contar.'}
                </p>
              </div>
            </div>
          ) : (
            <p className="muted small">Sem meta para o ano.</p>
          )}
        </div>

        <div className="ach-strip-item">
          <h2>Esta semana</h2>
          <ul className="ach-week-list">
            <li>
              <span className="ach-week-bar"><span style={{ width: `${Math.min(100, (weekHours / (goals.weeklyHours || 1)) * 100)}%` }} /></span>
              <b>{fmtNum(weekHours, 'h')}</b> <span className="muted">de {goals.weeklyHours} h jogadas</span>
            </li>
            <li>
              <span className="ach-week-bar"><span style={{ width: `${Math.min(100, (week.sessions / (goals.weeklySessions || 1)) * 100)}%` }} /></span>
              <b>{week.sessions}</b> <span className="muted">de {goals.weeklySessions} sessões</span>
            </li>
            <li>
              <span className={`ach-week-check${week.backlogMoved ? ' done' : ''}`} aria-hidden="true">{week.backlogMoved ? '✓' : ''}</span>
              {week.backlogMoved ? 'Você tirou um jogo da fila esta semana' : <span className="muted">Tirar 1 jogo da fila esta semana</span>}
            </li>
          </ul>
          {overCap && <p className="ach-cap-note">Você passou de {goals.weeklyCapHours} h nesta semana. Que tal uma pausa?</p>}
        </div>

        <div className="ach-strip-item">
          <h2>Semanas ativas</h2>
          <div className="ach-streak-row">
            <span className="ach-streak-num">{streak.current}</span>
            <div>
              <p className="ach-strong">{streak.current === 1 ? 'semana seguida jogando' : 'semanas seguidas jogando'}</p>
              <p className="muted small">Melhor sequência: {streak.best}</p>
            </div>
          </div>
          <ol className="ach-weeks" aria-label="Últimas 12 semanas">
            {streak.weeks.map((w) => (
              <li
                key={w.start}
                className={`wk-${w.state}`}
                title={`${fmtDate(w.start)}: ${{ active: 'ativa', frozen: 'folga usada', missed: 'sem jogar', pending: 'em andamento' }[w.state]}`}
              />
            ))}
          </ol>
          <p className="muted small">
            Folga do mês: {streak.freezeUsedThisMonth ? 'já usada' : 'disponível'} (1 semana sem jogar por mês não quebra a sequência)
          </p>
        </div>
      </section>

      {/* Vitrine: só aparece quando há algo fixado (ou durante a edição). */}
      {(showcase.length > 0 || editingShowcase) && (
        <section className="ach-section">
          <div className="ach-box-head">
            <h2>Vitrine</h2>
            <button className="more-btn" onClick={() => setEditingShowcase((v) => !v)}>
              {editingShowcase ? 'Concluir' : 'Editar vitrine'}
            </button>
          </div>
          {showcase.length ? (
            <ul className="ach-showcase">
              {showcase.map((a) => (
                <li key={a.id}>
                  <Medal a={a} size={64} />
                  <b>{a.title}</b>
                  <small>{TIER_LABELS[a.tier]}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Clique em "Fixar" nas conquistas desbloqueadas abaixo (até 6).</p>
          )}
        </section>
      )}

      <div className="ach-cols">
        <section className="ach-section">
          <h2>Quase lá</h2>
          {almost.length ? (
            <ul className="ach-list">
              {almost.map((a) => (
                <li key={a.id}>
                  <Medal a={a} size={40} />
                  <div>
                    <b>{a.title}</b>
                    <div className="ach-bar thin">
                      <span style={{ width: `${Math.round((a.progress!.current / a.progress!.target) * 100)}%` }} />
                    </div>
                    <small className="muted">
                      {fmtNum(a.progress!.current, a.progress!.unit)} de {fmtNum(a.progress!.target, a.progress!.unit)} · {remaining(a)}
                      {a.hint && <> · {gameLink(a)}</>}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Jogue um pouco e as próximas conquistas aparecem aqui.</p>
          )}
        </section>

        <section className="ach-section">
          <h2>Recentes</h2>
          {recent.length ? (
            <ul className="ach-list">
              {recent.map((a) => (
                <li key={a.id}>
                  <Medal a={a} size={40} />
                  <div>
                    <b>{a.title}</b>
                    <small className="muted">
                      {TIER_LABELS[a.tier]} · {fmtDate(a.unlockedAt!)}
                      {a.gameTitle && <> · {gameLink(a)}</>}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nenhuma conquista ainda.</p>
          )}
        </section>
      </div>

      <RaSummarySection version={version} onOpenGame={onOpenGame} />

      {/* Catálogo */}
      <section className="ach-section">
        <div className="ach-box-head">
          <h2>
            Todas as conquistas <span className="muted">· {unlocked.length} de {data.achievements.length}</span>
          </h2>
          {!editingShowcase && showcase.length === 0 && unlocked.length > 0 && (
            <button className="more-btn" onClick={() => setEditingShowcase(true)}>
              Montar vitrine
            </button>
          )}
          <div className="ach-filter" role="group" aria-label="Filtrar conquistas">
            {(['all', 'unlocked', 'locked'] as const).map((f) => (
              <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                {{ all: 'Todas', unlocked: 'Desbloqueadas', locked: 'Bloqueadas' }[f]}
              </button>
            ))}
          </div>
        </div>
        <ul className="ach-grid">
          {catalog.map((a) => {
            const pinned = data.showcase.includes(a.id)
            return (
              <li key={a.id} className={a.unlockedAt ? '' : 'locked'}>
                <Medal a={a} />
                <div className="ach-grid-text">
                  <b>{a.title}</b>
                  <span>{a.description}</span>
                  <small>
                    {TIER_LABELS[a.tier]} · {TIER_POINTS[a.tier]} pts
                    {a.unlockedAt ? ` · ${fmtDate(a.unlockedAt)}` : a.progress ? ` · ${fmtNum(a.progress.current, a.progress.unit)}/${fmtNum(a.progress.target, a.progress.unit)}` : ''}
                  </small>
                </div>
                {editingShowcase && a.unlockedAt && (
                  <button
                    className={`ach-pin${pinned ? ' on' : ''}`}
                    disabled={!pinned && data.showcase.length >= 6}
                    onClick={() => toggleShowcase(a.id)}
                  >
                    {pinned ? 'Fixada' : 'Fixar'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <details className="ach-numbers">
        <summary>Números</summary>
        <StatsView version={version} onOpenGame={onOpenGame} />
      </details>

      {editingGoals && (
        <GoalsDialog
          goals={goals}
          onClose={() => setEditingGoals(false)}
          onSave={(g) => {
            setEditingGoals(false)
            void window.api.setGoals(g).then(setData)
          }}
        />
      )}
    </div>
  )
}
