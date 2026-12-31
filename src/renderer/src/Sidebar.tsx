import { useState } from 'react'
import type { GameRecord, GameStatus, PlatformId, PrivacyStatus } from '../../shared/types'
import { STATUS_LABELS } from '../../shared/types'
import { Icon, PillTabs } from './motion'

export type Collection =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'hidden' }
  | { kind: 'status'; value: GameStatus }
  | { kind: 'genre'; value: string }
  | { kind: 'tag'; value: string }

export const PLATFORM_TABS: { id: PlatformId | 'all'; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'pc', label: 'PC' },
  { id: 'gba', label: 'Game Boy Advance' },
  { id: 'nds', label: 'Nintendo DS' },
  { id: 'switch', label: 'Nintendo Switch' }
]

export function sameCollection(a: Collection, b: Collection): boolean {
  return a.kind === b.kind && ('value' in a ? a.value : null) === ('value' in b ? b.value : null)
}

export type View = 'library' | 'stats' | 'discover'

/** Quantos itens de cada lista longa aparecem antes do "ver todos" (menos escolhas na tela de uma vez). */
const SHORT_LIST = 6

interface Props {
  games: GameRecord[] // presentes no disco (sem filtro)
  view: View
  platform: PlatformId | 'all'
  collection: Collection
  privacy: PrivacyStatus
  onView: (v: View) => void
  onPlatform: (p: PlatformId | 'all') => void
  onCollection: (c: Collection) => void
  onBigPicture: () => void
}

const svg = (d: React.ReactNode): React.JSX.Element => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {d}
  </svg>
)

const NavIcon = {
  library: svg(
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </>
  ),
  stats: svg(<path d="M8 4h8v5a4 4 0 0 1-8 0Zm0 1.5H5.5a2.5 2.5 0 0 0 2.6 3M16 5.5h2.5a2.5 2.5 0 0 1-2.6 3M12 13v3.5M8.5 20h7M9.5 16.5h5" />),
  discover: svg(
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
    </>
  ),
  tv: svg(
    <>
      <path d="M7 9.5h10a4 4 0 0 1 3.9 4.8l-.7 3.2a2.4 2.4 0 0 1-4.2 1L14.6 17H9.4L8 18.5a2.4 2.4 0 0 1-4.2-1l-.7-3.2A4 4 0 0 1 7 9.5Z" />
      <path d="M8.5 12.5v2M7.5 13.5h2M15.5 13h.01M17 14.5h.01" />
    </>
  )
}

export function Sidebar({ games, view, platform, collection, privacy, onView, onPlatform, onCollection, onBigPicture }: Props): React.JSX.Element {
  const [expanded, setExpanded] = useState<{ tags: boolean; genres: boolean }>({ tags: false, genres: false })
  const inLibrary = view === 'library'
  const visible = games.filter((g) => !g.hidden)
  const inPlatform = visible.filter((g) => platform === 'all' || g.platform === platform)

  const genres = new Map<string, number>()
  const tags = new Map<string, number>()
  const statuses = new Map<GameStatus, number>()
  for (const g of inPlatform) {
    for (const x of g.genres) genres.set(x, (genres.get(x) ?? 0) + 1)
    for (const x of g.tags) tags.set(x, (tags.get(x) ?? 0) + 1)
    if (g.status) statuses.set(g.status, (statuses.get(g.status) ?? 0) + 1)
  }

  const item = (c: Collection, label: React.ReactNode, count: number | null): React.JSX.Element => (
    <li key={`${c.kind}:${'value' in c ? c.value : ''}`}>
      <button className={inLibrary && sameCollection(c, collection) ? 'active' : ''} onClick={() => onCollection(c)}>
        <span>{label}</span>
        {count !== null && <em>{count}</em>}
      </button>
    </li>
  )

  /** Lista longa: os mais usados primeiro, o resto atrás de "ver todos". O item ativo nunca some. */
  const longList = (key: 'tags' | 'genres', m: Map<string, number>, kind: 'tag' | 'genre'): React.JSX.Element => {
    const byCount = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    const open = expanded[key] || byCount.length <= SHORT_LIST + 1
    const shown = open
      ? [...byCount].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
      : byCount.filter(([name], i) => i < SHORT_LIST || ('value' in collection && collection.value === name))
    return (
      <>
        <ul>{shown.map(([name, n]) => item({ kind, value: name }, name, n))}</ul>
        {byCount.length > SHORT_LIST + 1 && (
          <button className="more-btn" onClick={() => setExpanded((e) => ({ ...e, [key]: !e[key] }))}>
            {expanded[key] ? 'Mostrar menos' : `Ver todos (${byCount.length})`}
          </button>
        )}
      </>
    )
  }

  const hiddenCount = games.filter((g) => g.hidden).length
  const favCount = inPlatform.filter((g) => g.favorite).length
  const showHidden = privacy.hasPassword || hiddenCount > 0

  return (
    <aside className="sidebar">
      <PillTabs<View>
        label="Seções"
        vertical
        className="nav-pills"
        value={view}
        onChange={onView}
        items={[
          { id: 'library', label: <>{NavIcon.library}<span>Biblioteca</span></> },
          { id: 'stats', label: <>{NavIcon.stats}<span>Conquistas</span></> },
          { id: 'discover', label: <>{NavIcon.discover}<span>Descobrir</span></> }
        ]}
      />
      <button className="nav-big" onClick={onBigPicture} title="Tela cheia para jogar com controle (Start ou F11)">
        {NavIcon.tv}
        <span>Tela cheia</span>
        <kbd>F11</kbd>
      </button>

      <h3>Plataformas</h3>
      <PillTabs<PlatformId | 'all'>
        label="Plataformas"
        vertical
        className="side-pills"
        value={inLibrary && collection.kind === 'all' ? platform : null}
        onChange={onPlatform}
        items={PLATFORM_TABS.map((p) => ({
          id: p.id,
          label: (
            <>
              <span>{p.label}</span>
              <em>{p.id === 'all' ? visible.length : visible.filter((g) => g.platform === p.id).length}</em>
            </>
          )
        }))}
      />

      {(favCount > 0 || statuses.size > 0 || showHidden) && <h3>Coleções</h3>}
      <ul>
        {favCount > 0 && item({ kind: 'favorites' }, 'Favoritos', favCount)}
        {(Object.keys(STATUS_LABELS) as GameStatus[])
          .filter((s) => statuses.has(s))
          .map((s) => item({ kind: 'status', value: s }, STATUS_LABELS[s], statuses.get(s)!))}
        {showHidden &&
          item(
            { kind: 'hidden' },
            <span className="hidden-label">
              Ocultos {privacy.hasPassword && (privacy.locked ? Icon.lock : Icon.unlock)}
            </span>,
            privacy.locked ? null : hiddenCount
          )}
      </ul>

      {tags.size > 0 && (
        <>
          <h3>Minhas tags</h3>
          {longList('tags', tags, 'tag')}
        </>
      )}

      {genres.size > 0 && (
        <>
          <h3>Gêneros</h3>
          {longList('genres', genres, 'genre')}
        </>
      )}
    </aside>
  )
}
