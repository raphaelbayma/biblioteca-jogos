/**
 * Conquistas no modo tela cheia: nível, meta do ano, semana, semanas ativas e o catálogo em
 * grade, tudo navegável pelo controle.
 *
 *   D-pad      escolher conquista      A        fixar / tirar da vitrine
 *   LB / RB    filtro                  B ou X   voltar        Start   sair da tela cheia
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { TIER_LABELS, TIER_POINTS, type AchievementState, type JourneyData } from '../../shared/types'
import { fmtDate, fmtNum, Medal, remaining, Ring } from './AchievementsView'
import { PillTabs } from './motion'
import { useNavigation } from './useNavigation'

type Filter = 'all' | 'unlocked' | 'locked'
const FILTERS: Filter[] = ['all', 'unlocked', 'locked']
const FILTER_LABELS: Record<Filter, string> = { all: 'Todas', unlocked: 'Desbloqueadas', locked: 'Bloqueadas' }
/** Colunas da grade (igual ao CSS de .bpa-grid). */
const COLS = 6

const ratio = (a: AchievementState): number => (a.progress ? a.progress.current / a.progress.target : 0)

/** Desbloqueadas primeiro (as mais novas antes), depois as bloqueadas mais perto de sair. */
function ordered(list: AchievementState[]): AchievementState[] {
  const on = list.filter((a) => a.unlockedAt).sort((a, b) => b.unlockedAt!.localeCompare(a.unlockedAt!))
  const off = list.filter((a) => !a.unlockedAt).sort((a, b) => ratio(b) - ratio(a))
  return [...on, ...off]
}

function yearPace(d: JourneyData): string {
  const { year, goals } = d
  if (goals.yearTarget <= 0) return 'Sem meta para o ano'
  if (year.completed >= goals.yearTarget) return 'Meta cumprida!'
  const diff = year.completed - year.expected
  if (diff > 0) return `${diff} à frente do esperado`
  if (diff === 0) return 'Dentro do esperado até hoje'
  return `${-diff} ${-diff === 1 ? 'jogo' : 'jogos'} atrás do esperado`
}

export function BigPictureAchievements({
  data,
  onClose,
  onExit,
  onShowcase
}: {
  data: JourneyData
  onClose: () => void
  onExit: () => void
  onShowcase: (ids: string[]) => void
}): React.JSX.Element {
  const [filter, setFilter] = useState<Filter>('all')
  const [idx, setIdx] = useState(0)
  const [bump, setBump] = useState<{ i: number; n: number } | null>(null)
  const gridRef = useRef<HTMLUListElement>(null)

  const list = useMemo(
    () => ordered(data.achievements.filter((a) => (filter === 'all' ? true : filter === 'unlocked' ? !!a.unlockedAt : !a.unlockedAt))),
    [data.achievements, filter]
  )
  const cur = list[Math.min(idx, list.length - 1)] ?? null
  const unlocked = data.achievements.filter((a) => a.unlockedAt).length

  useEffect(() => setIdx(0), [filter])
  useEffect(() => {
    gridRef.current?.querySelector('.bpa-tile.focused')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [idx, filter])

  const edge = (): void => setBump((b) => ({ i: idx, n: (b?.n ?? 0) + 1 }))
  const cycle = (d: 1 | -1): void => setFilter((f) => FILTERS[(FILTERS.indexOf(f) + d + FILTERS.length) % FILTERS.length]!)

  const togglePin = (a: AchievementState | null): void => {
    if (!a?.unlockedAt) return
    const pinned = data.showcase.includes(a.id)
    if (!pinned && data.showcase.length >= 6) return edge()
    onShowcase(pinned ? data.showcase.filter((x) => x !== a.id) : [...data.showcase, a.id])
  }

  useNavigation(
    {
      move: (dx, dy) => {
        if (!list.length) return
        const next = idx + dx + dy * COLS
        // Para os lados não pula de linha; para baixo, na última linha incompleta, vai até o último.
        if (dx && Math.floor(next / COLS) !== Math.floor(idx / COLS)) return edge()
        if (next < 0) return edge()
        if (next >= list.length) {
          if (dy > 0 && Math.floor(idx / COLS) < Math.floor((list.length - 1) / COLS)) return setIdx(list.length - 1)
          return edge()
        }
        setIdx(next)
      },
      confirm: () => togglePin(cur),
      details: () => {},
      back: onClose,
      extra: onClose,
      prevTab: () => cycle(-1),
      nextTab: () => cycle(1),
      start: onExit
    },
    true
  )

  const { goals, week, year, streak } = data
  const weekHours = week.seconds / 3600
  const levelPct = Math.max(0, Math.min(1, (data.points - data.levelFrom) / (data.levelTo - data.levelFrom)))
  const pinned = cur ? data.showcase.includes(cur.id) : false

  return (
    <div className="bpa" role="dialog" aria-label="Conquistas">
      <header className="bpa-head">
        <h2>Conquistas</h2>
        <span className="bpa-count">
          {unlocked} de {data.achievements.length}
        </span>
        <span className="bp-shoulder">LB</span>
        <PillTabs<Filter>
          label="Filtrar conquistas"
          className="bp-tabs"
          value={filter}
          onChange={setFilter}
          items={FILTERS.map((f) => ({ id: f, label: FILTER_LABELS[f] }))}
        />
        <span className="bp-shoulder">RB</span>
        <button className="bp-ghost bpa-back" onClick={onClose}>
          <span className="bp-key key-b">B</span>
          Voltar
        </button>
      </header>

      <section className="bpa-summary">
        <div className="bpa-box bpa-level">
          <span className="bpa-level-num">{data.level}</span>
          <div>
            <h3>Nível de jogador</h3>
            <div className="ach-bar" role="progressbar" aria-valuemin={data.levelFrom} aria-valuemax={data.levelTo} aria-valuenow={data.points}>
              <span style={{ width: `${Math.round(levelPct * 100)}%` }} />
            </div>
            <p>
              {data.points} pontos · faltam {data.levelTo - data.points} para o nível {data.level + 1}
            </p>
          </div>
        </div>

        <div className="bpa-box">
          <Ring value={year.completed} max={goals.yearTarget || 1} size={84} stroke={8}>
            <b>{year.completed}</b>
            <small>de {goals.yearTarget}</small>
          </Ring>
          <div>
            <h3>Meta de {year.year}</h3>
            <p className="bpa-strong">{yearPace(data)}</p>
            <p>{year.games.length ? `Último: ${year.games[year.games.length - 1]!.title}` : 'Zerado ou 100% conta aqui'}</p>
          </div>
        </div>

        <div className="bpa-box bpa-week">
          <h3>Esta semana</h3>
          <div className="bpa-rings">
            <span>
              <Ring value={weekHours} max={goals.weeklyHours || 1} size={58} stroke={6}>
                <b>{fmtNum(weekHours, 'h').replace(' h', '')}</b>
              </Ring>
              horas
            </span>
            <span>
              <Ring value={week.sessions} max={goals.weeklySessions || 1} size={58} stroke={6}>
                <b>{week.sessions}</b>
              </Ring>
              sessões
            </span>
            <span>
              <Ring value={week.backlogMoved ? 1 : 0} max={1} size={58} stroke={6}>
                <b>{week.backlogMoved ? '✓' : '—'}</b>
              </Ring>
              tirar 1 da fila
            </span>
          </div>
        </div>

        <div className="bpa-box bpa-streak">
          <span className="bpa-level-num">{streak.current}</span>
          <div>
            <h3>{streak.current === 1 ? 'Semana ativa seguida' : 'Semanas ativas seguidas'}</h3>
            <ol className="ach-weeks" aria-label="Últimas 12 semanas">
              {streak.weeks.map((w) => (
                <li key={w.start} className={`wk-${w.state}`} />
              ))}
            </ol>
            <p>Melhor: {streak.best}</p>
          </div>
        </div>
      </section>

      <ul className="bpa-grid" ref={gridRef} key={filter}>
        {list.map((a, i) => (
          <li
            key={a.id}
            className={`bpa-tile${i === idx ? ' focused' : ''}${a.unlockedAt ? '' : ' locked'}${bump?.i === i ? ` bpa-bump-${bump.n % 2}` : ''}`}
            style={{ '--i': Math.min(i, 18) } as React.CSSProperties}
            onClick={() => (i === idx ? togglePin(a) : setIdx(i))}
          >
            <Medal a={a} size={64} />
            <b>{a.title}</b>
            {data.showcase.includes(a.id) && <span className="bpa-pin" aria-label="Na vitrine">★</span>}
            {!a.unlockedAt && a.progress && (
              <span className="ach-bar thin">
                <span style={{ width: `${Math.round(ratio(a) * 100)}%` }} />
              </span>
            )}
          </li>
        ))}
        {list.length === 0 && <li className="bpa-empty">Nenhuma conquista aqui ainda.</li>}
      </ul>

      <footer className="bpa-detail" aria-live="polite">
        {cur && (
          <>
            <Medal a={cur} size={76} />
            <div className="bpa-detail-text">
              <p className="bpa-tier">
                {TIER_LABELS[cur.tier]} · {TIER_POINTS[cur.tier]} pontos
              </p>
              <h3>{cur.title}</h3>
              <p>{cur.description}</p>
              <p className="bpa-sub">
                {cur.unlockedAt
                  ? `Desbloqueada em ${fmtDate(cur.unlockedAt)}${cur.gameTitle ? ` · ${cur.gameTitle}` : ''}`
                  : cur.progress
                    ? `${fmtNum(cur.progress.current, cur.progress.unit)} de ${fmtNum(cur.progress.target, cur.progress.unit)} · ${remaining(cur)}${cur.hint ? ` · ${cur.hint}` : ''}`
                    : 'Bloqueada'}
              </p>
            </div>
            {cur.unlockedAt && (
              <span className="bp-prompt bpa-detail-action">
                <span className="bp-key key-a">A</span>
                {pinned ? 'Tirar da vitrine' : data.showcase.length >= 6 ? 'Vitrine cheia (6)' : 'Fixar na vitrine'}
              </span>
            )}
          </>
        )}
      </footer>
    </div>
  )
}

/**
 * Aviso de conquista no estilo dos consoles: uma de cada vez, no alto da tela.
 * Mostra também quando o nível sobe.
 */
export function BpUnlockBanner({ queue, level, onDone }: { queue: AchievementState[]; level: number | null; onDone: () => void }): React.JSX.Element | null {
  const a = queue[0]
  useEffect(() => {
    if (!a) return
    const t = window.setTimeout(onDone, 4200)
    return () => window.clearTimeout(t)
  }, [a, onDone])
  if (!a) return null
  return (
    <div className="bpa-unlock" role="status" key={a.id}>
      <Medal a={a} size={56} />
      <div>
        <p className="bpa-tier">Conquista desbloqueada · {TIER_LABELS[a.tier]}</p>
        <b>{a.title}</b>
        <small>
          +{TIER_POINTS[a.tier]} pontos{queue.length === 1 && level !== null ? ` · nível ${level} alcançado` : ''}
        </small>
      </div>
    </div>
  )
}
