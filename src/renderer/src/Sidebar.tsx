import type { GameRecord, GameStatus, PlatformId } from '../../shared/types'
import { STATUS_LABELS } from '../../shared/types'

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

interface Props {
  games: GameRecord[] // presentes no disco (sem filtro)
  view: View
  platform: PlatformId | 'all'
  collection: Collection
  onView: (v: View) => void
  onPlatform: (p: PlatformId | 'all') => void
  onCollection: (c: Collection) => void
}

export function Sidebar({ games, view, platform, collection, onView, onPlatform, onCollection }: Props): React.JSX.Element {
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
  const sorted = (m: Map<string, number>): [string, number][] =>
    [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))

  const item = (c: Collection, label: string, count: number): React.JSX.Element => (
    <li key={`${c.kind}:${'value' in c ? c.value : ''}`}>
      <button className={inLibrary && sameCollection(c, collection) ? 'active' : ''} onClick={() => onCollection(c)}>
        <span>{label}</span>
        <em>{count}</em>
      </button>
    </li>
  )

  const hiddenCount = games.filter((g) => g.hidden).length
  const favCount = inPlatform.filter((g) => g.favorite).length

  return (
    <aside className="sidebar">
      <nav className="views" aria-label="Seções">
        <button className={inLibrary ? 'active' : ''} onClick={() => onView('library')}>
          Biblioteca
        </button>
        <button className={view === 'stats' ? 'active' : ''} onClick={() => onView('stats')}>
          Estatísticas
        </button>
        <button className={view === 'discover' ? 'active' : ''} onClick={() => onView('discover')}>
          Descobrir
        </button>
      </nav>

      <h3>Plataformas</h3>
      <ul>
        {PLATFORM_TABS.map((p) => (
          <li key={p.id}>
            <button className={inLibrary && platform === p.id ? 'active' : ''} onClick={() => onPlatform(p.id)}>
              <span>{p.label}</span>
              <em>{p.id === 'all' ? visible.length : visible.filter((g) => g.platform === p.id).length}</em>
            </button>
          </li>
        ))}
      </ul>

      <h3>Coleções</h3>
      <ul>
        {item({ kind: 'all' }, 'Todos os jogos', inPlatform.length)}
        {favCount > 0 && item({ kind: 'favorites' }, 'Favoritos', favCount)}
        {(Object.keys(STATUS_LABELS) as GameStatus[])
          .filter((s) => statuses.has(s))
          .map((s) => item({ kind: 'status', value: s }, STATUS_LABELS[s], statuses.get(s)!))}
        {hiddenCount > 0 && item({ kind: 'hidden' }, 'Ocultos', hiddenCount)}
      </ul>

      {tags.size > 0 && (
        <>
          <h3>Minhas tags</h3>
          <ul>{sorted(tags).map(([name, n]) => item({ kind: 'tag', value: name }, name, n))}</ul>
        </>
      )}

      {genres.size > 0 && (
        <>
          <h3>Gêneros</h3>
          <ul>{sorted(genres).map(([name, n]) => item({ kind: 'genre', value: name }, name, n))}</ul>
        </>
      )}
    </aside>
  )
}
