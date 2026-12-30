import { memo, useState } from 'react'
import type { GameRecord } from '../../shared/types'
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
  onMenu
}: Props) {
  const meta = running
    ? 'Jogando agora'
    : launching
      ? 'Abrindo…'
      : game.playtimeSeconds > 0
        ? `${fmtPlaytime(game.playtimeSeconds)} · ${fmtLastPlayed(game.lastPlayedAt)}`
        : fmtLastPlayed(game.lastPlayedAt)

  return (
    <div
      className={`card${focused ? ' focused' : ''}${selected ? ' selected' : ''}${running ? ' running' : ''}${launching ? ' launching' : ''}`}
      data-game-id={game.id}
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
        {game.favorite && <span className="fav" aria-label="Favorito">♥</span>}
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
      <div className="card-title" title={game.title}>
        {game.title}
      </div>
      <div className={`card-meta${running ? ' live' : ''}`}>{meta}</div>
    </div>
  )
})
