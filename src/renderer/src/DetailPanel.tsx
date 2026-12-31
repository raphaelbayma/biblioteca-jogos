import { useEffect, useRef, useState } from 'react'
import { CRITERION_LABELS, PLATFORM_LABELS, RATING_CRITERIA, STATUS_LABELS, type GamePatch, type GameRecord, type GameStatus } from '../../shared/types'
import { Cover } from './GameCard'
import { fmtLastPlayed, fmtPlaytime, fmtRelease, fmtSize, looksEnglish } from './format'
import { Icon, PillTabs, SwapIcon, usePulse } from './motion'
import { SavesSection } from './SavesSection'
import { SessionHistory } from './SessionHistory'
import { isRaPlatform, RetroAchievementsSection } from './RetroAchievements'
import { fmtRating, StarRating, Stars } from './StarRating'

interface Props {
  game: GameRecord
  running: boolean
  launching: boolean
  allUserTags: string[]
  onPlay: () => void
  onClose: () => void
  onPatch: (patch: GamePatch) => void
  onHide: () => void
  onGenre: (genre: string) => void
  /** Recebe o jogo atualizado depois de mudar sessões/horas. */
  onReplace: (g: GameRecord | null) => void
}

/** Seção que abre e fecha; lembra o estado entre jogos e entre aberturas do app. */
function Fold({ id, title, meta, children }: { id: string; title: string; meta?: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  const key = `panel.fold.${id}`
  const [open, setOpen] = useState(() => localStorage.getItem(key) === '1')
  return (
    <details
      className="fold"
      open={open}
      onToggle={(e) => {
        const o = (e.currentTarget as HTMLDetailsElement).open
        setOpen(o)
        localStorage.setItem(key, o ? '1' : '0')
      }}
    >
      <summary>
        <h3>{title}</h3>
        {meta !== undefined && <span className="fold-meta">{meta}</span>}
        <span className="fold-chev" aria-hidden="true">{Icon.chevron}</span>
      </summary>
      {open && children}
    </details>
  )
}

/** Descrição em até 4 linhas, com "Ler mais". */
function About({ game }: { game: GameRecord }): React.JSX.Element {
  const [more, setMore] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => setMore(false), [game.id])
  useEffect(() => {
    const el = ref.current
    if (el) setOverflow(el.scrollHeight > el.clientHeight + 2)
  }, [game.id, game.description])
  return (
    <section>
      <h3>Sobre</h3>
      {game.description && (
        <>
          {looksEnglish(game.description) && <p className="lang-note">Descrição em inglês (IGDB)</p>}
          <p ref={ref} className={`desc${more ? '' : ' clamp'}`}>{game.description}</p>
          {(overflow || more) && (
            <button className="link" onClick={() => setMore((v) => !v)}>
              {more ? 'Ler menos' : 'Ler mais'}
            </button>
          )}
        </>
      )}
      {game.developer && <p className="muted small">Desenvolvedora: {game.developer}</p>}
    </section>
  )
}

const SOURCE_LABEL: Record<string, string> = {
  steam: 'Steam',
  libretro: 'libretro-thumbnails',
  steamgriddb: 'SteamGridDB',
  igdb: 'IGDB'
}

export function DetailPanel({ game, running, launching, allUserTags, onPlay, onClose, onPatch, onHide, onGenre, onReplace }: Props): React.JSX.Element {
  const [tagInput, setTagInput] = useState('')
  const [titleInput, setTitleInput] = useState(game.title)
  const [termInput, setTermInput] = useState(game.metaTerm ?? '')
  const [refetching, setRefetching] = useState(false)

  useEffect(() => {
    setTitleInput(game.title)
    setTermInput(game.metaTerm ?? '')
    setTagInput('')
  }, [game.id])

  useEffect(() => {
    if (game.metaStatus !== 'pending') setRefetching(false)
  }, [game.metaStatus, game.coverUrl])

  function addTag(): void {
    const t = tagInput.replace(/,/g, '').trim()
    if (!t || game.tags.includes(t)) return setTagInput('')
    onPatch({ tags: [...game.tags, t] })
    setTagInput('')
  }

  async function refetch(): Promise<void> {
    setRefetching(true)
    await window.api.refetchMetadata(game.id, termInput.trim() || null)
  }

  const heroBg = game.heroUrl ?? game.coverUrl
  const [playPulse, pulsePlay] = usePulse()
  const [favPulse, pulseFav] = usePulse()

  return (
    <aside className="panel" aria-label={`Detalhes de ${game.title}`}>
      <div className="panel-hero">
        {heroBg && <img className={game.heroUrl ? 'hero-img' : 'hero-img blurred'} src={heroBg} alt="" />}
        <button className="panel-close" onClick={onClose} aria-label="Fechar detalhes" title="Fechar (Esc)">
          ✕
        </button>
        <div className="panel-head">
          <div className="panel-cover">
            <Cover game={game} size="panel" />
          </div>
          <div>
            <h2>{game.title}</h2>
            <p className="panel-sub">
              {PLATFORM_LABELS[game.platform]}
              {game.releaseDate && ` · ${fmtRelease(game.releaseDate)}`}
            </p>
          </div>
        </div>
      </div>

      <div className="panel-body">
        <div className="panel-actions">
          <button
            className={`play-big ${playPulse}`}
            disabled={running || launching}
            onClick={() => {
              pulsePlay()
              onPlay()
            }}
          >
            {running ? 'Jogando agora' : launching ? <><span className="spinner" aria-hidden="true" /> Abrindo…</> : <>{Icon.play} Jogar</>}
          </button>
          <button
            className={`icon-btn fav-btn${game.favorite ? ' on' : ''} ${favPulse}`}
            onClick={() => {
              if (!game.favorite) pulseFav()
              onPatch({ favorite: !game.favorite })
            }}
            title={game.favorite ? 'Tirar dos favoritos' : 'Favoritar'}
            aria-label={game.favorite ? 'Tirar dos favoritos' : 'Favoritar'}
            aria-pressed={game.favorite}
          >
            <SwapIcon on={game.favorite} onIcon={Icon.heart} offIcon={Icon.heartOutline} />
          </button>
          <button
            className="icon-btn"
            onClick={onHide}
            title={game.hidden ? 'Mostrar na biblioteca' : 'Ocultar da biblioteca'}
            aria-label={game.hidden ? 'Mostrar na biblioteca' : 'Ocultar da biblioteca'}
          >
            <SwapIcon on={game.hidden} onIcon={Icon.eyeOff} offIcon={Icon.eye} />
          </button>
        </div>

        <dl className="stats">
          <div>
            <dt>Jogado</dt>
            <dd>{fmtPlaytime(game.playtimeSeconds, '0 min')}</dd>
          </div>
          <div>
            <dt>Última vez</dt>
            <dd>{running ? 'agora' : fmtLastPlayed(game.lastPlayedAt)}</dd>
          </div>
          <div>
            <dt>Nota</dt>
            <dd>{game.rating !== null ? fmtRating(game.rating) : '—'}</dd>
          </div>
        </dl>

        <section>
          <div className="section-head">
            <h3>Progresso</h3>
            {game.status && (
              <button className="clear-btn" onClick={() => onPatch({ status: null })}>
                ✕ Limpar
              </button>
            )}
          </div>
          <PillTabs<GameStatus>
            label="Progresso"
            className="status-pills"
            value={game.status}
            onChange={(s) => onPatch({ status: game.status === s ? null : s })}
            items={(Object.keys(STATUS_LABELS) as GameStatus[]).map((s) => ({ id: s, label: STATUS_LABELS[s] }))}
          />
        </section>

        <RatingSection game={game} onPatch={onPatch} />

        {(game.description || game.developer) && <About game={game} />}

        {game.genres.length > 0 && (
          <section>
            <h3>Gêneros</h3>
            <div className="chips">
              {game.genres.map((g) => (
                <button key={g} className="chip" onClick={() => onGenre(g)} title={`Ver todos os jogos de ${g}`}>
                  {g}
                </button>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3>Minhas tags</h3>
          <div className="chips">
            {game.tags.map((t) => (
              <span key={t} className="chip user">
                {t}
                <button onClick={() => onPatch({ tags: game.tags.filter((x) => x !== t) })} aria-label={`Remover ${t}`}>
                  ✕
                </button>
              </span>
            ))}
            <input
              className="tag-input"
              list="user-tags"
              placeholder="+ adicionar tag"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                // Cria a tag só com Enter ou vírgula (clicar fora no meio da digitação não cria mais).
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault()
                  addTag()
                }
              }}
              aria-label="Adicionar tag (Enter ou vírgula para criar)"
            />
            <datalist id="user-tags">
              {allUserTags.filter((t) => !game.tags.includes(t)).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
        </section>

        {isRaPlatform(game.platform) && (
          <Fold id="ra" title="RetroAchievements">
            <RetroAchievementsSection game={game} running={running} bare />
          </Fold>
        )}

        <Fold id="history" title="Histórico" meta={fmtPlaytime(game.playtimeSeconds, 'nenhuma sessão')}>
          <SessionHistory game={game} onChanged={onReplace} bare />
        </Fold>

        <Fold id="saves" title="Saves">
          <SavesSection game={game} running={running} bare />
        </Fold>

        <details className="adjust">
          <summary>Ajustes</summary>

          <label>
            Nome exibido
            <div className="row">
              <input value={titleInput} onChange={(e) => setTitleInput(e.target.value)} />
              <button onClick={() => onPatch({ title: titleInput })} disabled={!titleInput.trim() || titleInput === game.title}>
                Salvar
              </button>
            </div>
            {game.titleLocked && (
              <button className="link" onClick={() => onPatch({ title: null })}>
                Voltar ao nome do arquivo no próximo scan
              </button>
            )}
          </label>

          {game.platform === 'pc' && game.exeCandidates.length > 0 && (
            <label>
              Executável
              <select
                value={game.exePath ?? ''}
                onChange={(e) => onPatch({ exePath: e.target.value || null })}
              >
                {game.exeCandidates.map((c) => (
                  <option key={c.path} value={c.path}>
                    {c.relPath}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label>
            Capa e informações
            <div className="row">
              <input
                placeholder={game.title}
                value={termInput}
                onChange={(e) => setTermInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void refetch()}
              />
              <button onClick={() => void refetch()} disabled={refetching}>
                {refetching ? 'Buscando…' : 'Buscar de novo'}
              </button>
            </div>
            <span className="muted small">
              {game.metaStatus === 'pending'
                ? 'Buscando…'
                : game.metaStatus === 'not_found'
                  ? 'Nenhuma capa encontrada. Tente outro nome, ou adicione as chaves nas configurações.'
                  : game.metaStatus === 'error'
                    ? 'A última busca falhou. Confira a internet e tente de novo; se continuar, confira as chaves nas configurações.'
                    : `Capa: ${SOURCE_LABEL[game.coverSource ?? ''] ?? '—'}`}
            </span>
            {game.metaStatus === 'error' && game.metaError && <span className="muted small" title={game.metaError}>Detalhe técnico: {game.metaError}</span>}
          </label>

          <div className="row wrap">
            <button onClick={() => void window.api.openFolder(game.id)}>Abrir pasta</button>
            <button onClick={onHide}>
              {game.hidden ? 'Mostrar na biblioteca' : 'Ocultar da biblioteca'}
            </button>
          </div>
          <p className="muted small">Tamanho em disco: {fmtSize(game.sizeBytes)}</p>
          <p className="muted small path">{game.sourcePath}</p>
        </details>
      </div>
    </aside>
  )
}

/** Nota por critério. A nota geral é a média dos critérios avaliados. */
function RatingSection({ game, onPatch }: { game: GameRecord; onPatch: (p: GamePatch) => void }): React.JSX.Element {
  const rated = RATING_CRITERIA.filter((k) => game.ratings[k] !== undefined).length
  const legacy = rated === 0 && game.rating !== null
  const latest = useRef(game.ratings) // critérios mais recentes, mesmo antes de a tela atualizar
  latest.current = game.ratings
  return (
    <section className="rating-section">
      <div className="rating-head">
        <h3>Minha nota</h3>
        {game.rating !== null ? (
          <span className="rating-overall" title={legacy ? 'Nota dada antes dos critérios' : `Média de ${rated} de 5 critérios`}>
            <b>{fmtRating(game.rating)}</b>
            <Stars value={game.rating} size={16} />
          </span>
        ) : (
          <span className="rating-overall unrated">Sem nota</span>
        )}
      </div>
      <ul className="criteria">
        {RATING_CRITERIA.map((k) => {
          const v = game.ratings[k] ?? null
          return (
            <li key={k}>
              <span className="crit-label">{CRITERION_LABELS[k]}</span>
              <StarRating
                value={v}
                label={CRITERION_LABELS[k]}
                onChange={(next) => {
                  const ratings = { ...latest.current }
                  if (next === null) delete ratings[k]
                  else ratings[k] = next
                  latest.current = ratings
                  onPatch({ ratings })
                }}
              />
              <span className={`crit-value${v === null ? ' unrated' : ''}`}>{fmtRating(v)}</span>
              {v !== null ? (
                <button
                  className="crit-clear"
                  aria-label={`Limpar a nota de ${CRITERION_LABELS[k]}`}
                  title="Limpar"
                  onClick={() => {
                    const ratings = { ...latest.current }
                    delete ratings[k]
                    latest.current = ratings
                    onPatch({ ratings })
                  }}
                >
                  ✕
                </button>
              ) : (
                <span className="crit-clear-space" />
              )}
            </li>
          )
        })}
      </ul>
      {legacy && <p className="rating-hint">Nota antiga. Avalie os critérios para recalcular a média.</p>}
    </section>
  )
}
