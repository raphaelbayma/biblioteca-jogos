import { memo, useEffect, useRef, useState } from 'react'
import { PLATFORM_LABELS, type GameRecord } from '../../shared/types'
import { PLATFORM_SHORT, fmtLastPlayed, fmtPlaytime, hueFor } from './format'
import { Icon, SwapIcon } from './motion'

export type BumpDir = 'left' | 'right' | 'up' | 'down'

interface Props {
  game: GameRecord
  focused: boolean
  selected: boolean
  running: boolean
  launching: boolean
  showPlatform: boolean
  /** Muda a cada batida na borda da grade, para repetir a animação de elástico. */
  bump: { dir: BumpDir; n: number } | null
  onSelect: (id: number, el: HTMLElement) => void
  onPlay: (id: number) => void
  onMenu: (id: number, x: number, y: number) => void
  /** O cartão recebeu o foco do teclado (Tab): vira o jogo em foco da grade. */
  onFocusCard?: (id: number) => void
}

/**
 * Imagem que se revela de baixo para cima ao terminar de carregar (máscara animada).
 * Se já estava em cache no momento da montagem, aparece direto, sem animação.
 */
function RevealImg({ src, className }: { src: string; className: string }): React.JSX.Element {
  const [state, setState] = useState<'wait' | 'reveal' | 'done'>('wait')
  return (
    <img
      className={`${className} reveal-${state}`}
      src={src}
      loading="lazy"
      decoding="async"
      alt=""
      draggable={false}
      ref={(el) => {
        if (el && el.complete && el.naturalWidth && state === 'wait') setState('done')
      }}
      onLoad={() => setState((s) => (s === 'wait' ? 'reveal' : s))}
    />
  )
}

export const Cover = memo(function Cover({ game, size = 'grid' }: { game: GameRecord; size?: 'grid' | 'panel' }) {
  if (game.coverUrl) {
    // Caixas de GBA/DS não são 2:3: a capa entra inteira sobre um fundo desfocado dela mesma.
    const boxArt = game.platform !== 'pc' && game.coverSource === 'libretro'
    return (
      <div className={`cover cover-${size}`}>
        {boxArt && <img className="cover-blur" src={game.coverUrl} alt="" aria-hidden draggable={false} loading="lazy" decoding="async" />}
        <RevealImg key={game.coverUrl} className={boxArt ? 'cover-img contain' : 'cover-img'} src={game.coverUrl} />
      </div>
    )
  }
  const hue = hueFor(game.title)
  return (
    <div
      className={`cover cover-${size} placeholder ${game.metaStatus === 'pending' ? 'loading' : ''}`}
      style={{ background: `linear-gradient(160deg, hsl(${hue} 35% 28%), hsl(${(hue + 40) % 360} 30% 14%))` }}
    >
      <span>{game.title}</span>
    </div>
  )
})

export const GameCard = memo(function GameCard({
  game,
  focused,
  selected,
  running,
  launching,
  showPlatform,
  bump,
  onSelect,
  onPlay,
  onMenu,
  onFocusCard
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  // Foco móvel: com o foco do teclado dentro da grade, ele acompanha o jogo em foco (setas e controle),
  // e o leitor de tela anuncia o jogo novo.
  useEffect(() => {
    const el = ref.current
    if (!focused || !el) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== el && active.classList.contains('card')) el.focus({ preventScroll: true })
  }, [focused])
  const meta = running
    ? 'Jogando agora'
    : launching
      ? 'Abrindo…'
      : game.playtimeSeconds > 0
        ? `${fmtPlaytime(game.playtimeSeconds)} · ${fmtLastPlayed(game.lastPlayedAt)}`
        : fmtLastPlayed(game.lastPlayedAt)

  return (
    <div
      ref={ref}
      className={`card${focused ? ' focused' : ''}${selected ? ' selected' : ''}${running ? ' running' : ''}${launching ? ' launching' : ''}`}
      data-game-id={game.id}
      role="option"
      tabIndex={focused ? 0 : -1}
      aria-selected={focused}
      aria-label={`${game.title}, ${PLATFORM_LABELS[game.platform]}, ${meta}${game.favorite ? ', favorito' : ''}`}
      onFocus={() => onFocusCard?.(game.id)}
      onKeyDown={(e) => {
        // Tecla Menu ou Shift+F10: abre o mesmo menu do botão direito, junto do cartão.
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          const r = e.currentTarget.getBoundingClientRect()
          onMenu(game.id, r.left + r.width / 2, r.top + r.height / 3)
        }
      }}
      onClick={(e) => onSelect(game.id, e.currentTarget)}
      onDoubleClick={() => onPlay(game.id)}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(game.id, e.clientX, e.clientY)
      }}
    >
      <div
        key={bump ? `b${bump.n}` : 'b'}
        className={`card-art${bump ? ` bump-${bump.dir}` : ''}`}
      >
        <Cover game={game} />
        {showPlatform && game.platform !== 'pc' && <span className="badge">{PLATFORM_SHORT[game.platform]}</span>}
        {game.favorite && <span className="fav" aria-hidden="true">♥</span>}
        {/* "Jogando" não depende só da cor do anel (que pode ficar parecida com a cor de destaque). */}
        {running && <span className="live-badge">● Jogando</span>}
        <button
          className="card-play"
          tabIndex={-1}
          disabled={running || launching}
          onClick={(e) => {
            e.stopPropagation()
            onPlay(game.id)
          }}
          aria-label={`Jogar ${game.title}`}
        >
          {launching ? <span className="spinner" aria-hidden="true" /> : <SwapIcon on={running} onIcon={Icon.live} offIcon={Icon.play} />}
        </button>
      </div>
      <div className="card-title" title={game.title} aria-hidden="true">
        {game.title}
      </div>
      <div className={`card-meta${running ? ' live' : ''}`} aria-hidden="true">{meta}</div>
    </div>
  )
})
