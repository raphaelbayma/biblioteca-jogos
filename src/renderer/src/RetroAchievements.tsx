import { useEffect, useRef, useState } from 'react'
import type { GameRecord as Game, RaAchievement, RaGameProgress, RaSummary } from '../../shared/types'
import { fmtDate } from './AchievementsView'

export const RA_AWARD: Record<string, string> = {
  'beaten-softcore': 'Zerado',
  'beaten-hardcore': 'Zerado no hardcore',
  completed: 'Completo',
  mastered: 'Dominado'
}

const PREVIEW = 24

export function isRaPlatform(platform: string): boolean {
  return platform === 'gba' || platform === 'nds'
}

/**
 * Progresso do RetroAchievements de um jogo. Busca ao abrir e, de novo, alguns segundos depois de o
 * jogo fechar (o RetroArch envia as conquistas ao site na hora em que acontecem).
 */
export function useRaProgress(game: Pick<Game, 'id' | 'platform'> | null, running: boolean): [RaGameProgress | null, (force?: boolean) => void] {
  const [data, setData] = useState<RaGameProgress | null>(null)
  const idRef = useRef<number | null>(null)
  const wasRunning = useRef(running)

  const load = (force = false): void => {
    if (!game || !isRaPlatform(game.platform)) return
    const id = game.id
    idRef.current = id
    void window.api.raGame(id, force).then((r) => idRef.current === id && setData(r))
  }

  useEffect(() => {
    setData(null)
    load()
  }, [game?.id])

  useEffect(() => {
    if (wasRunning.current && !running) {
      const t = setTimeout(() => load(true), 4000)
      wasRunning.current = running
      return () => clearTimeout(t)
    }
    wasRunning.current = running
    return undefined
  }, [running])

  return [data, load]
}

export function RaBadge({ a, size = 44, selected, onSelect }: { a: RaAchievement; size?: number; selected?: boolean; onSelect?: () => void }): React.JSX.Element {
  const [broken, setBroken] = useState(false)
  const label = `${a.title}${a.earnedAt ? '' : ' (bloqueada)'}`
  const img = broken || !a.badgeUrl ? <span className="ra-badge-fallback">{a.points}</span> : <img src={a.badgeUrl} alt="" loading="lazy" onError={() => setBroken(true)} />
  const cls = `ra-badge${a.earnedAt ? ' earned' : ''}${a.hardcore ? ' hardcore' : ''}${selected ? ' selected' : ''}`
  return onSelect ? (
    <button className={cls} style={{ width: size, height: size }} onClick={onSelect} title={label} aria-label={label} aria-pressed={selected}>
      {img}
    </button>
  ) : (
    <span className={cls} style={{ width: size, height: size }} title={label}>
      {img}
    </span>
  )
}

function rarity(a: RaAchievement, players: number): string | null {
  if (!players) return null
  const pct = (a.numAwarded / players) * 100
  return pct < 1 ? 'menos de 1% dos jogadores' : `${Math.round(pct)}% dos jogadores`
}

/** Seção do painel lateral. */
export function RetroAchievementsSection({ game, running, bare = false }: { game: Game; running: boolean; bare?: boolean }): React.JSX.Element | null {
  const [data, reload] = useRaProgress(game, running)
  const [selected, setSelected] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    setSelected(null)
    setAll(false)
  }, [game.id])
  useEffect(() => setRefreshing(false), [data])

  if (!isRaPlatform(game.platform) || data?.state === 'unsupported') return null

  const head = (extra?: React.ReactNode): React.JSX.Element => (
    <div className="ra-head">
      {!bare && <h3>RetroAchievements</h3>}
      {extra}
    </div>
  )

  if (!data) {
    return (
      <section className="ra-section">
        {head()}
        <div className="ra-skeleton" aria-label="Carregando conquistas" />
      </section>
    )
  }
  if (data.state === 'unconfigured') {
    return (
      <section className="ra-section">
        {head()}
        <p className="muted small">Conecte sua conta em ⚙ → Emuladores para ver aqui as conquistas deste jogo.</p>
      </section>
    )
  }
  if (data.state === 'unknown-rom') {
    return (
      <section className="ra-section">
        {head()}
        {data.candidate ? (
          <>
            <p className="small">
              O RetroAchievements tem <b>{data.candidate.title}</b>, mas aceita outra versão da ROM. Com esta, o RetroArch não registra conquistas.
            </p>
            <button className="secondary ra-hashes-btn" onClick={() => window.api.openExternal(data.candidate!.hashesUrl)}>
              Ver as versões aceitas no site
            </button>
            <p className="muted small">Compare o nome do arquivo e o hash da lista com o da sua ROM, logo abaixo.</p>
          </>
        ) : (
          <p className="muted small">
            O RetroAchievements não reconhece esta versão da ROM, e não achei um jogo com este nome no site. Se o jogo existir lá com outro nome, as
            versões aceitas ficam na página dele, em "Supported Game Files".
          </p>
        )}
        <p className="muted small ra-hash">Hash desta ROM: {data.hash}</p>
      </section>
    )
  }
  if (data.state === 'error') {
    return (
      <section className="ra-section">
        {head()}
        <p className="small err">{data.message}</p>
        <button className="secondary" onClick={() => reload(true)}>
          Tentar de novo
        </button>
      </section>
    )
  }

  const pct = data.total ? Math.round((data.earned / data.total) * 100) : 0
  // Prévia: as ganhas e as próximas 6 bloqueadas (antes eram 24 medalhas, quase todas cinza).
  const earnedList = data.achievements.filter((a) => a.earnedAt)
  const lockedList = data.achievements.filter((a) => !a.earnedAt)
  const list = all ? data.achievements : [...earnedList.slice(0, PREVIEW - 6), ...lockedList.slice(0, 6)]
  const sel = data.achievements.find((a) => a.id === selected) ?? null
  const refresh = (): void => {
    setRefreshing(true)
    reload(true)
  }

  return (
    <section className="ra-section">
      {head(
        <span className="ra-head-actions">
          <button className="ra-link" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Atualizando…' : 'Atualizar'}
          </button>
          <a href={data.url} onClick={(e) => (e.preventDefault(), window.api.openExternal(data.url))}>
            Ver no site
          </a>
        </span>
      )}
      {data.total === 0 ? (
        <p className="muted small">Este jogo ainda não tem conquistas no RetroAchievements.</p>
      ) : (
        <>
          <div className="ra-progress">
            <b>
              {data.earned} de {data.total}
            </b>
            <span className="muted small">
              · {data.earnedPoints} de {data.points} pontos
            </span>
            {data.award && <span className="ra-award">{RA_AWARD[data.award] ?? data.award}</span>}
            <span className="ra-pct">{pct}%</span>
          </div>
          <div className="ach-bar thin">
            <span style={{ width: `${pct}%` }} />
          </div>
          <div className="ra-grid">
            {list.map((a) => (
              <RaBadge key={a.id} a={a} selected={a.id === selected} onSelect={() => setSelected((s) => (s === a.id ? null : a.id))} />
            ))}
          </div>
          {data.achievements.length > list.length || all ? (
            <button className="ra-link" onClick={() => setAll((v) => !v)}>
              {all ? 'Mostrar menos' : `Ver todas (${data.achievements.length})`}
            </button>
          ) : null}
          {sel ? (
            <div className="ra-detail">
              <b>{sel.title}</b>
              <p className="small">{sel.description}</p>
              <p className="muted small">
                {sel.points} pontos
                {sel.earnedAt ? ` · ganha em ${fmtDate(sel.earnedAt)}${sel.hardcore ? ' (hardcore)' : ''}` : ' · bloqueada'}
                {rarity(sel, data.players) && ` · ${rarity(sel, data.players)}`}
              </p>
            </div>
          ) : (
            <p className="muted small">Clique numa medalha para ver o que ela pede.</p>
          )}
        </>
      )}
    </section>
  )
}

/** Resumo na aba Conquistas: conta, pontos e progresso de cada jogo da biblioteca. */
export function RaSummarySection({ version, onOpenGame }: { version: number; onOpenGame: (id: number) => void }): React.JSX.Element | null {
  const [data, setData] = useState<RaSummary | null>(null)
  const [avatarBroken, setAvatarBroken] = useState(false)
  useEffect(() => {
    void window.api.raSummary().then(setData)
  }, [version])

  // Reserva o espaço enquanto carrega, para a página não pular quando o resumo chega.
  if (!data) {
    return (
      <section className="ach-section ra-summary">
        <h2>RetroAchievements</h2>
        <div className="ra-skeleton" aria-label="Carregando RetroAchievements" />
      </section>
    )
  }
  if (!data.configured) {
    return (
      <section className="ach-section ra-summary">
        <h2>RetroAchievements</h2>
        <p className="muted small">
          Os jogos de GBA e DS abertos pelo RetroArch ganham conquistas oficiais do RetroAchievements. Conecte sua conta em ⚙ → Emuladores para ver o
          progresso aqui.
        </p>
      </section>
    )
  }
  const p = data.profile
  const played = data.games.filter((g) => g.total > 0 && g.earned > 0)
  const idle = data.games.filter((g) => !(g.total > 0 && g.earned > 0))
  return (
    <section className="ach-section ra-summary">
      <div className="ach-box-head">
        <h2>RetroAchievements</h2>
        {p && (
          <span className="ra-profile">
            {p.avatarUrl && !avatarBroken && <img src={p.avatarUrl} alt="" onError={() => setAvatarBroken(true)} />}
            <b>{p.user}</b>
            <span className="muted">· {(p.points + p.softcorePoints).toLocaleString('pt-BR')} pontos</span>
          </span>
        )}
      </div>
      {data.error && <p className="small err">{data.error}</p>}
      {!data.error && data.games.length === 0 && (
        <p className="muted small">Nenhum jogo de GBA ou DS da biblioteca foi reconhecido pelo RetroAchievements ainda.</p>
      )}
      <ul className="ach-list ra-games">
        {played.map((g) => {
          const pct = g.total ? Math.round((g.earned / g.total) * 100) : 0
          return (
            <li key={g.gameId}>
              <div>
                <span className="ra-game-line">
                  <button className="ach-game" onClick={() => onOpenGame(g.gameId)}>
                    {g.title}
                  </button>
                  {g.award && <span className="ra-award">{RA_AWARD[g.award] ?? g.award}</span>}
                </span>
                <div className="ach-bar thin">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <small className="muted">
                  {g.earned} de {g.total} · {pct}%
                  {g.lastEarnedAt && ` · última em ${fmtDate(g.lastEarnedAt)}`}
                </small>
              </div>
            </li>
          )
        })}
      </ul>
      {/* Os jogos ainda sem progresso ficam numa linha só, em vez de uma lista de barras vazias. */}
      {idle.length > 0 && (
        <p className="muted small ra-idle">
          Ainda sem conquistas no RetroArch:{' '}
          {idle.map((g, i) => (
            <span key={g.gameId}>
              {i > 0 && ', '}
              <button className="ach-game" onClick={() => onOpenGame(g.gameId)}>
                {g.title}
              </button>
            </span>
          ))}
        </p>
      )}
    </section>
  )
}
