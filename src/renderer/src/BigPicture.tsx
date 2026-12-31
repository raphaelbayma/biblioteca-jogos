/**
 * Modo tela cheia para jogar com controle, no estilo "sala de estar".
 *
 *   D-pad / analógico   navegar          A   jogar
 *   Y                   detalhes         B   voltar
 *   LB / RB             plataforma       Start   sair da tela cheia
 *   X                   conquistas e nível (nos detalhes: avaliar e marcar)
 *
 * O Select não sai mais da tela cheia: um toque sem querer levava de volta ao desktop.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CRITERION_LABELS, PLATFORM_LABELS, RATING_CRITERIA, STATUS_LABELS, TIER_LABELS, type AchievementState, type GamePatch, type GameRecord, type GameStatus, type JourneyData, type PlatformId } from '../../shared/types'
import { Medal, Ring } from './AchievementsView'
import { BigPictureAchievements, BpUnlockBanner } from './BigPictureAchievements'
import { Cover } from './GameCard'
import { fmtLastPlayed, fmtPlaytime, fmtRelease, looksEnglish, PLATFORM_SHORT } from './format'
import { PillTabs, tagForTransition, usePulse, withViewTransition } from './motion'
import { PLATFORM_TABS } from './Sidebar'
import { useNavigation } from './useNavigation'
import { fmtRating, Stars } from './StarRating'
import { useFlip } from './useFlip'
import { RA_AWARD, RaBadge, useRaProgress } from './RetroAchievements'

/** Cartões desenhados antes e depois da posição atual de cada fileira (a faixa pode ter milhares de jogos). */
const BP_BEHIND = 3
const BP_AHEAD = 16

interface Props {
  games: GameRecord[]
  running: Set<number>
  launching: number | null
  /** Último erro ao abrir um jogo: aparece dentro da tela cheia (o aviso normal fica atrás dela). */
  launchError: { id: number; text: string } | null
  onPlay: (id: number) => void
  onPatch: (id: number, p: GamePatch) => void
  onExit: () => void
}

const STATUS_CYCLE: (GameStatus | null)[] = [null, 'backlog', 'playing', 'beaten', 'completed', 'abandoned']

/**
 * Avaliar e marcar pelo controle, sem sair do sofá: progresso, favorito e a nota de cada critério.
 *
 *   ↑ ↓   escolher a linha      ← →   mudar o valor      A   favoritar (na linha Favorito)      B ou X   voltar
 */
function BpQuickEdit({ game, onPatch, onClose }: { game: GameRecord; onPatch: (p: GamePatch) => void; onClose: () => void }): React.JSX.Element {
  const [row, setRow] = useState(0)
  const rows = 2 + RATING_CRITERIA.length
  const change = (dir: 1 | -1, r = row): void => {
    if (r === 0) {
      const i = STATUS_CYCLE.indexOf(game.status)
      onPatch({ status: STATUS_CYCLE[(i + dir + STATUS_CYCLE.length) % STATUS_CYCLE.length]! })
    } else if (r === 1) {
      onPatch({ favorite: !game.favorite })
    } else {
      const k = RATING_CRITERIA[r - 2]!
      const v = Math.min(5, Math.max(0, (game.ratings[k] ?? 0) + dir * 0.5))
      const next = { ...game.ratings }
      if (v === 0) delete next[k]
      else next[k] = v
      onPatch({ ratings: next })
    }
  }
  useNavigation(
    {
      move: (dx, dy) => {
        if (dy) setRow((r) => Math.min(rows - 1, Math.max(0, r + dy)))
        else if (dx) change(dx as 1 | -1)
      },
      confirm: () => (row === 1 ? change(1) : row === 0 ? change(1) : undefined),
      details: () => {},
      back: onClose,
      extra: onClose,
      prevTab: () => {},
      nextTab: () => {}
    },
    true
  )
  const line = (i: number, label: string, value: React.ReactNode): React.JSX.Element => (
    <li className={i === row ? 'focused' : undefined} onMouseEnter={() => setRow(i)}>
      <span className="bpq-label">{label}</span>
      <button className="bpq-arrow" aria-label={`${label}: anterior`} onClick={() => change(-1, i)}>‹</button>
      <span className="bpq-value">{value}</span>
      <button className="bpq-arrow" aria-label={`${label}: próximo`} onClick={() => change(1, i)}>›</button>
    </li>
  )
  return (
    <div className="bpq-backdrop" onClick={onClose}>
      <section className="bpq" role="dialog" aria-label={`Avaliar ${game.title}`} onClick={(e) => e.stopPropagation()}>
        <h2>Avaliar e marcar</h2>
        <p className="bpq-sub">{game.title}</p>
        <ul>
          {line(0, 'Progresso', game.status ? STATUS_LABELS[game.status] : 'Sem marcação')}
          {line(1, 'Favorito', game.favorite ? '♥ Sim' : 'Não')}
          {RATING_CRITERIA.map((k, j) => {
            const v = game.ratings[k] ?? null
            return line(2 + j, CRITERION_LABELS[k], v === null ? <span className="muted">sem nota</span> : <><Stars value={v} size={20} /> {fmtRating(v)}</>)
          })}
        </ul>
        <footer className="bpq-foot">
          <Btn k="↑↓">Escolher</Btn>
          <Btn k="←→">Mudar</Btn>
          <Btn k="B">Voltar</Btn>
        </footer>
      </section>
    </div>
  )
}

interface Row {
  title: string
  games: GameRecord[]
}

type Bump = { key: string; dir: 'left' | 'right' | 'up' | 'down'; n: number } | null

const bpCardId = (el: HTMLElement): string => el.dataset.id ?? ''

/**
 * Uma fileira de capas. Quando a ordem muda (ex.: o jogo que você acabou de fechar sobe em
 * "Continuar jogando"), as capas deslizam até o novo lugar, como na biblioteca.
 */
const BpRow = memo(function BpRow({
  row,
  ri,
  current,
  col,
  running,
  bump,
  onPick,
  onPlay
}: {
  row: Row
  ri: number
  current: boolean
  col: number
  running: Set<number>
  bump: Bump
  onPick: (ri: number, ci: number) => void
  onPlay: (id: number) => void
}): React.JSX.Element {
  const stripRef = useRef<HTMLDivElement>(null)
  const orderKey = useMemo(() => row.games.map((g) => g.id).join(','), [row.games])
  useFlip(stripRef, '.bp-card', bpCardId, orderKey)

  // Só os cartões perto da tela entram no DOM (a faixa pode ter milhares de jogos).
  const offset = Math.max(0, col - 2)
  const start = Math.max(0, offset - BP_BEHIND)
  const slice = row.games.slice(start, offset + BP_AHEAD)
  return (
    <section className={`bp-row${current ? ' current' : ''}`} data-row={ri} style={{ '--i': ri } as React.CSSProperties}>
      <h2>{row.title}</h2>
      <div className="bp-track">
        <div
          ref={stripRef}
          className="bp-strip"
          style={{
            transform: `translateX(calc(${-offset} * (var(--bp-card) + var(--bp-gap))))`,
            paddingLeft: `calc(${start} * (var(--bp-card) + var(--bp-gap)))`
          }}
        >
          {slice.map((g, j) => {
            const ci = start + j
            const focused = current && ci === col
            const b = focused && bump?.key === `${ri}:${ci}` ? bump : null
            return (
              <div
                key={`${g.id}-${b?.n ?? 0}`}
                data-id={g.id}
                className={`bp-card${focused ? ' focused' : ''}${running.has(g.id) ? ' running' : ''}${b ? ` bump-${b.dir}` : ''}`}
                onClick={() => onPick(ri, ci)}
                onDoubleClick={() => onPlay(g.id)}
              >
                <Cover game={g} />
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
})

type Key = 'A' | 'B' | 'Y' | 'X' | 'LB' | 'RB' | 'Start' | '↑↓' | '←→'
const keyClass = (k: Key): string => (k === '↑↓' || k === '←→' ? 'key-dpad' : `key-${k.toLowerCase()}`)

function Btn({ k, children }: { k: Key | Key[]; children: React.ReactNode }): React.JSX.Element {
  const keys = Array.isArray(k) ? k : [k]
  return (
    <span className="bp-prompt">
      {keys.map((x) => (
        <span key={x} className={`bp-key ${keyClass(x)}`}>{x}</span>
      ))}
      {children}
    </span>
  )
}

function useClock(): string {
  const fmt = (): string => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const [now, setNow] = useState(fmt)
  useEffect(() => {
    const t = window.setInterval(() => setNow(fmt()), 15_000)
    return () => window.clearInterval(t)
  }, [])
  return now
}

export function BigPicture({ games, running, launching, launchError, onPlay, onPatch, onExit }: Props): React.JSX.Element {
  const [platform, setPlatform] = useState<PlatformId | 'all'>('all')
  const [rowIdx, setRowIdx] = useState(0)
  const [cols, setCols] = useState<number[]>([])
  const [details, setDetails] = useState(false)
  const [quickEdit, setQuickEdit] = useState(false)
  const detailsBodyRef = useRef<HTMLDivElement>(null)
  const [moreBelow, setMoreBelow] = useState(false)
  const [bump, setBump] = useState<Bump>(null)
  const [hint, setHint] = useState(false)
  const [idle, setIdle] = useState(false)
  const [playPulse, pulsePlay] = usePulse()
  const clock = useClock()
  const rowsRef = useRef<HTMLDivElement>(null)
  const [journey, setJourney] = useState<JourneyData | null>(null)
  const [achOpen, setAchOpen] = useState(false)
  const [unlocks, setUnlocks] = useState<AchievementState[]>([])
  const [levelUp, setLevelUp] = useState<number | null>(null)
  const levelRef = useRef<number | null>(null)

  // Nível e conquistas: carrega ao abrir e a cada conquista nova (que aparece num aviso no alto).
  const loadJourney = useCallback(
    () =>
      window.api.getJourney().then((d) => {
        if (levelRef.current !== null && d.level > levelRef.current) setLevelUp(d.level)
        levelRef.current = d.level
        setJourney(d)
      }),
    []
  )
  useEffect(() => void loadJourney(), [loadJourney])
  useEffect(
    () =>
      window.api.onAchievements((list) => {
        setUnlocks((q) => [...q, ...list])
        void loadJourney()
      }),
    [loadJourney]
  )
  const nextUnlock = useCallback(() => {
    setUnlocks((q) => {
      const rest = q.slice(1)
      if (!rest.length) setLevelUp(null)
      return rest
    })
  }, [])
  const openAch = (): void => {
    if (!journey) return
    void loadJourney()
    setAchOpen(true)
  }

  const rows = useMemo<Row[]>(() => {
    const list = games.filter((g) => !g.hidden && (platform === 'all' || g.platform === platform))
    const byName = [...list].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
    const recent = list
      .filter((g) => g.lastPlayedAt)
      .sort((a, b) => b.lastPlayedAt!.localeCompare(a.lastPlayedAt!))
      .slice(0, 12)
    const favs = byName.filter((g) => g.favorite)
    return [
      { title: 'Continuar jogando', games: recent },
      { title: 'Favoritos', games: favs },
      { title: platform === 'all' ? 'Todos os jogos' : PLATFORM_LABELS[platform], games: byName }
    ].filter((r) => r.games.length > 0)
  }, [games, platform])

  // Troca de plataforma: volta para o começo.
  useEffect(() => {
    setRowIdx(0)
    setCols([])
  }, [platform])

  const row = rows[Math.min(rowIdx, rows.length - 1)]
  const col = Math.min(cols[rowIdx] ?? 0, (row?.games.length ?? 1) - 1)
  const game = row?.games[col] ?? null
  const gameAch = useMemo(
    () => (journey && game ? journey.achievements.filter((a) => a.gameId === game.id && a.unlockedAt) : []),
    [journey, game]
  )
  // Conquistas do RetroAchievements: só busca com os detalhes abertos.
  const [ra] = useRaProgress(details ? game : null, game ? running.has(game.id) : false)
  const raBadges = useMemo(() => {
    if (ra?.state !== 'ok') return []
    // Ganhas primeiro (as mais recentes antes), depois as bloqueadas na ordem do jogo.
    const got = ra.achievements.filter((a) => a.earnedAt).sort((a, b) => b.earnedAt!.localeCompare(a.earnedAt!))
    return [...got, ...ra.achievements.filter((a) => !a.earnedAt)]
  }, [ra])

  // Mantém a linha em foco à vista.
  useEffect(() => {
    rowsRef.current?.querySelector(`[data-row="${rowIdx}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [rowIdx])

  // Esconde o cursor parado (tela de TV).
  useEffect(() => {
    let t = window.setTimeout(() => setIdle(true), 2500)
    const onMove = (): void => {
      setIdle(false)
      window.clearTimeout(t)
      t = window.setTimeout(() => setIdle(true), 2500)
    }
    window.addEventListener('mousemove', onMove)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.clearTimeout(t)
    }
  }, [])

  const edge = (dir: 'left' | 'right' | 'up' | 'down'): void =>
    setBump((b) => ({ key: `${rowIdx}:${col}`, dir, n: (b?.n ?? 0) + 1 }))

  const cyclePlatform = (d: 1 | -1): void => {
    const ids = PLATFORM_TABS.map((t) => t.id)
    setPlatform((p) => ids[(ids.indexOf(p) + d + ids.length) % ids.length]!)
  }

  const play = (id: number): void => {
    pulsePlay()
    onPlay(id)
  }
  const playRef = useRef(play)
  playRef.current = play
  const onRowPlay = useCallback((id: number) => playRef.current(id), [])

  const pick = useCallback((ri: number, ci: number) => {
    setRowIdx(ri)
    setCols((c) => {
      const n = [...c]
      n[ri] = ci
      return n
    })
  }, [])

  /** Abre/fecha os detalhes com a capa em foco crescendo até a janela (e voltando), como na biblioteca. */
  const toggleDetails = (open: boolean): void => {
    if (open === details) return
    const cardCover = rowsRef.current?.querySelector('.bp-card.focused .cover')
    if (open) tagForTransition(cardCover, 'bp-cover')
    withViewTransition(() => {
      if (open && cardCover instanceof HTMLElement) cardCover.style.viewTransitionName = ''
      setDetails(open)
      if (!open) tagForTransition(cardCover, 'bp-cover')
    })
  }

  useNavigation(
    {
      move: (dx, dy) => {
        // Nos detalhes, o direcional rola o texto (a descrição pode ser maior que a janela).
        if (details) {
          if (dy) detailsBodyRef.current?.scrollBy({ top: dy * 160, behavior: 'smooth' })
          return
        }
        if (!row) return
        if (dx) {
          const next = col + dx
          if (next < 0 || next >= row.games.length) return edge(dx < 0 ? 'left' : 'right')
          setCols((c) => {
            const n = [...c]
            n[rowIdx] = next
            return n
          })
        } else if (dy) {
          const next = rowIdx + dy
          if (next < 0 || next >= rows.length) return edge(dy < 0 ? 'up' : 'down')
          setRowIdx(next)
        }
      },
      confirm: () => game && play(game.id),
      details: () => game && toggleDetails(!details),
      back: () => {
        if (details) return toggleDetails(false)
        setHint(true)
        window.setTimeout(() => setHint(false), 2200)
      },
      prevTab: () => !details && cyclePlatform(-1),
      nextTab: () => !details && cyclePlatform(1),
      start: onExit,
      // Select: só lembra como sair (antes saía na hora, e um toque sem querer levava ao desktop).
      select: () => {
        setHint(true)
        window.setTimeout(() => setHint(false), 2200)
      },
      extra: () => (details ? game && setQuickEdit(true) : openAch())
    },
    !achOpen && !quickEdit
  )

  // Indica que há mais texto abaixo nos detalhes.
  useEffect(() => {
    const el = detailsBodyRef.current
    if (!details || !el) return setMoreBelow(false)
    const check = (): void => setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 24)
    check()
    el.addEventListener('scroll', check, { passive: true })
    return () => el.removeEventListener('scroll', check)
  }, [details, game?.id])

  const isRunning = game ? running.has(game.id) : false
  const isLaunching = game ? launching === game.id : false

  return (
    <div className={`bp${idle ? ' bp-idle' : ''}`} role="application" aria-label="Modo tela cheia">
      <div className="bp-bg" aria-hidden="true">
        {game && (game.heroUrl ?? game.coverUrl) && (
          <img key={game.id} className={game.heroUrl ? '' : 'blurred'} src={game.heroUrl ?? game.coverUrl!} alt="" />
        )}
      </div>

      <header className="bp-top">
        <span className="bp-shoulder">LB</span>
        <PillTabs<PlatformId | 'all'>
          label="Plataforma"
          className="bp-tabs"
          value={platform}
          onChange={setPlatform}
          items={PLATFORM_TABS.map((p) => ({ id: p.id, label: p.id === 'all' ? 'Todos' : PLATFORM_SHORT[p.id] }))}
        />
        <span className="bp-shoulder">RB</span>
        {journey && (
          <button className="bp-level" onClick={openAch} title="Conquistas (X)" aria-label={`Nível ${journey.level}. Abrir conquistas`}>
            <Ring value={journey.points - journey.levelFrom} max={journey.levelTo - journey.levelFrom} size={44} stroke={4}>
              <b>{journey.level}</b>
            </Ring>
            <span>
              <b>Nível {journey.level}</b>
              <small>
                {journey.achievements.filter((a) => a.unlockedAt).length} de {journey.achievements.length} conquistas
              </small>
            </span>
            <span className="bp-key key-x">X</span>
          </button>
        )}
        <span className="bp-clock">{clock}</span>
        <button className="bp-exit" onClick={onExit} aria-label="Sair da tela cheia">
          <span className="bp-key key-start">Start</span>
          Sair
        </button>
      </header>

      {game ? (
        <section className="bp-info" key={game.id}>
          <p className="bp-platform">{PLATFORM_LABELS[game.platform]}</p>
          <h1>{game.title}</h1>
          <p className="bp-meta">
            {isRunning ? (
              <span className="bp-live">● Jogando agora</span>
            ) : (
              <>
                {game.playtimeSeconds > 0 ? `${fmtPlaytime(game.playtimeSeconds)} jogadas` : 'Nunca jogado'}
                {game.lastPlayedAt && ` · ${fmtLastPlayed(game.lastPlayedAt)}`}
              </>
            )}
            {game.status && <span className="bp-chip">{STATUS_LABELS[game.status]}</span>}
            {game.favorite && <span className="bp-chip bp-fav">♥ Favorito</span>}
            {game.rating !== null && (
              <span className="bp-chip bp-score">
                <Stars value={game.rating} size={15} /> {fmtRating(game.rating)}
              </span>
            )}
          </p>
          <div className="bp-actions">
            <button className={`bp-play ${playPulse}`} disabled={isRunning || isLaunching} onClick={() => play(game.id)}>
              <span className="bp-key key-a">A</span>
              {isRunning ? 'Jogando' : isLaunching ? 'Abrindo…' : 'Jogar'}
            </button>
            <button className="bp-ghost" onClick={() => toggleDetails(true)}>
              <span className="bp-key key-y">Y</span>
              Detalhes
            </button>
          </div>
          {launchError?.id === game.id && !isLaunching && (
            <p className="bp-error" role="alert">
              <b>Não foi possível abrir o jogo.</b> {launchError.text}
            </p>
          )}
        </section>
      ) : (
        <section className="bp-info">
          <h1>Nada por aqui</h1>
          <p className="bp-meta">Nenhum jogo nesta plataforma. Use LB / RB para trocar.</p>
        </section>
      )}

      {/* key={platform}: ao trocar de plataforma as fileiras entram de novo, uma após a outra. */}
      <div className="bp-rows" ref={rowsRef} key={platform}>
        {rows.map((r, ri) => (
          <BpRow
            key={r.title}
            row={r}
            ri={ri}
            current={ri === rowIdx}
            col={ri === rowIdx ? col : (cols[ri] ?? 0)}
            running={running}
            bump={ri === rowIdx ? bump : null}
            onPick={pick}
            onPlay={onRowPlay}
          />
        ))}
      </div>

      {/* O rodapé mostra só o que funciona na tela atual. */}
      <footer className="bp-bottom">
        {details ? (
          <>
            <Btn k="A">Jogar</Btn>
            <Btn k="X">Avaliar e marcar</Btn>
            <Btn k="↑↓">Rolar</Btn>
            <Btn k="B">Voltar</Btn>
          </>
        ) : (
          <>
            <Btn k="A">Jogar</Btn>
            <Btn k="Y">Detalhes</Btn>
            <Btn k="X">Conquistas</Btn>
            <Btn k={['LB', 'RB']}>Plataforma</Btn>
            <Btn k="Start">Sair</Btn>
          </>
        )}
      </footer>

      {achOpen && journey && (
        <BigPictureAchievements
          data={journey}
          onClose={() => setAchOpen(false)}
          onExit={onExit}
          onShowcase={(ids) => {
            setJourney({ ...journey, showcase: ids })
            void window.api.setShowcase(ids)
          }}
        />
      )}

      <BpUnlockBanner queue={unlocks} level={levelUp} onDone={nextUnlock} />

      {hint && <div className="bp-toast">Pressione Start para sair da tela cheia</div>}

      {details && game && (
        <div className="bp-details-backdrop" onClick={() => toggleDetails(false)}>
          <article className="bp-details" onClick={(e) => e.stopPropagation()}>
            <div className="bp-details-cover">
              <Cover game={game} size="panel" />
            </div>
            <div className="bp-details-body" ref={detailsBodyRef}>
              <p className="bp-platform">{PLATFORM_LABELS[game.platform]}{game.releaseDate && ` · ${fmtRelease(game.releaseDate)}`}</p>
              <h2>{game.title}</h2>
              <dl className="bp-stats">
                <div>
                  <dt>Jogado</dt>
                  <dd>{fmtPlaytime(game.playtimeSeconds, '0 min')}</dd>
                </div>
                <div>
                  <dt>Última vez</dt>
                  <dd>{fmtLastPlayed(game.lastPlayedAt)}</dd>
                </div>
                <div>
                  <dt>Nota</dt>
                  <dd>{game.rating !== null ? <span className="bp-rating">{fmtRating(game.rating)} <Stars value={game.rating} size={16} /></span> : '—'}</dd>
                </div>
                <div>
                  <dt>Progresso</dt>
                  <dd>{game.status ? STATUS_LABELS[game.status] : '—'}</dd>
                </div>
              </dl>
              <section className="bp-criteria" aria-label="Nota por critério">
                {RATING_CRITERIA.map((k) => {
                  const v = game.ratings[k] ?? null
                  return (
                    <div key={k} className={v === null ? 'unrated' : undefined}>
                      <span className="bp-crit-label">{CRITERION_LABELS[k]}</span>
                      <Stars value={v} size={20} label={`${CRITERION_LABELS[k]}: ${v === null ? 'sem nota' : `${fmtRating(v)} de 5`}`} />
                      <b>{fmtRating(v)}</b>
                    </div>
                  )
                })}
              </section>
              {gameAch.length > 0 && (
                <section className="bp-game-ach" aria-label="Conquistas deste jogo">
                  {gameAch.map((a) => (
                    <span key={a.id} className="bp-chip">
                      <Medal a={a} size={22} />
                      {a.title}
                      <small>{TIER_LABELS[a.tier]}</small>
                    </span>
                  ))}
                </section>
              )}
              {ra?.state === 'ok' && ra.total > 0 && (
                <section className="bp-ra" aria-label="RetroAchievements">
                  <div className="bp-ra-head">
                    <b>RetroAchievements</b>
                    <span>
                      {ra.earned} de {ra.total} · {ra.earnedPoints} de {ra.points} pontos
                    </span>
                    {ra.award && <span className="bp-chip">{RA_AWARD[ra.award] ?? ra.award}</span>}
                    <span className="bp-ra-pct">{Math.round((ra.earned / ra.total) * 100)}%</span>
                  </div>
                  <div className="ach-bar thin">
                    <span style={{ width: `${(ra.earned / ra.total) * 100}%` }} />
                  </div>
                  <div className="bp-ra-badges">
                    {raBadges.slice(0, 12).map((a) => (
                      <RaBadge key={a.id} a={a} size={40} />
                    ))}
                    {raBadges.length > 12 && <span className="bp-ra-more">+{raBadges.length - 12}</span>}
                  </div>
                </section>
              )}
              {ra?.state === 'unknown-rom' && (
                <p className="bp-ra-note">
                  {ra.candidate
                    ? `O RetroAchievements tem ${ra.candidate.title}, mas aceita outra versão da ROM. O link para as versões aceitas está no painel do jogo, fora da tela cheia.`
                    : 'Esta versão da ROM não tem conquistas no RetroAchievements.'}
                </p>
              )}
              {game.genres.length > 0 && <p className="bp-genres">{game.genres.join(' · ')}</p>}
              {game.description && (
                <p className="bp-desc">
                  {looksEnglish(game.description) && <span className="lang-note">Descrição em inglês · </span>}
                  {game.description}
                </p>
              )}
              <div className={`bp-actions${moreBelow ? ' more' : ''}`}>
                <button className="bp-play" disabled={isRunning || isLaunching} onClick={() => play(game.id)}>
                  <span className="bp-key key-a">A</span>
                  {isRunning ? 'Jogando' : isLaunching ? 'Abrindo…' : 'Jogar'}
                </button>
                <button className="bp-ghost" onClick={() => setQuickEdit(true)}>
                  <span className="bp-key key-x">X</span>
                  Avaliar
                </button>
                <button className="bp-ghost" onClick={() => toggleDetails(false)}>
                  <span className="bp-key key-b">B</span>
                  Voltar
                </button>
                {moreBelow && <span className="bp-more" aria-hidden="true">↓ mais</span>}
              </div>
              {launchError?.id === game.id && !isLaunching && (
                <p className="bp-error" role="alert">
                  <b>Não foi possível abrir o jogo.</b> {launchError.text}
                </p>
              )}
            </div>
          </article>
        </div>
      )}

      {quickEdit && game && <BpQuickEdit game={game} onPatch={(p) => onPatch(game.id, p)} onClose={() => setQuickEdit(false)} />}
    </div>
  )
}
