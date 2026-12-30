import { memo } from 'react'
import type { GameRecord } from '../../shared/types'
import { PLATFORM_SHORT, fmtLastPlayed, fmtPlaytime, hueFor } from './format'

interface Props {
  game: GameRecord
  focused: boolean
  selected: boolean
  running: boolean
  showPlatform: boolean
  onSelect: (id: number) => void
  onPlay: (id: number) => void
}

export const Cover = memo(function Cover({ game, size = 'grid' }: { game: GameRecord; size?: 'grid' | 'panel' }) {
  if (game.coverUrl) {
    // Caixas de GBA/DS não são 2:3: a capa entra inteira sobre um fundo desfocado dela mesma.
    const boxArt = game.platform !== 'pc' && game.coverSource === 'libretro'
    return (
      <div className={`cover ${size}`}>
        {boxArt && <img className="cover-blur" src={game.coverUrl} alt="" aria-hidden draggable={false} />}
        <img className={boxArt ? 'cover-img contain' : 'cover-img'} src={game.coverUrl} alt="" draggable={false} />
      </div>
    )
  }
  const hue = hueFor(game.title)
  return (
    <div
      className={`cover ${size} placeholder ${game.metaStatus === 'pending' ? 'loading' : ''}`}
      style={{ background: `linear-gradient(160deg, hsl(${hue} 35% 28%), hsl(${(hue + 40) % 360} 30% 14%))` }}
    >
      <span>{game.title}</span>
    </div>
  )
})

export const GameCard = memo(function GameCard({ game, focused, selected, running, showPlatform, onSelect, onPlay }: Props) {
  const meta = running
    ? 'Jogando agora'
    : game.playtimeSeconds > 0
      ? `${fmtPlaytime(game.playtimeSeconds)} · ${fmtLastPlayed(game.lastPlayedAt)}`
      : fmtLastPlayed(game.lastPlayedAt)

  return (
    <div
      className={`card${focused ? ' focused' : ''}${selected ? ' selected' : ''}${running ? ' running' : ''}`}
      data-game-id={game.id}
      onClick={() => onSelect(game.id)}
      onDoubleClick={() => onPlay(game.id)}
    >
      <div className="card-art">
        <Cover game={game} />
        {showPlatform && game.platform !== 'pc' && <span className="badge">{PLATFORM_SHORT[game.platform]}</span>}
        {game.favorite && <span className="fav" aria-label="Favorito">♥</span>}
        <button
          className="card-play"
          tabIndex={-1}
          disabled={running}
          onClick={(e) => {
            e.stopPropagation()
            onPlay(game.id)
          }}
          aria-label={`Jogar ${game.title}`}
        >
          {running ? '●' : '▶'}
        </button>
      </div>
      <div className="card-title" title={game.title}>
        {game.title}
      </div>
      <div className={`card-meta${running ? ' live' : ''}`}>{meta}</div>
    </div>
  )
})
