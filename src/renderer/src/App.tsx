import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GamePatch, GameRecord, PlatformId } from '../../shared/types'
import { DetailPanel } from './DetailPanel'
import { DiscoverView } from './DiscoverView'
import { GameCard } from './GameCard'
import { SettingsModal } from './SettingsModal'
import { PLATFORM_TABS, Sidebar, type Collection, type View } from './Sidebar'
import { StatsView } from './StatsView'
import { fold } from './format'
import { useNavigation } from './useNavigation'

type SortKey = 'recent' | 'name' | 'playtime' | 'rating' | 'added'

const SORT_LABELS: Record<SortKey, string> = {
  recent: 'Último jogado',
  name: 'Nome',
  playtime: 'Horas jogadas',
  rating: 'Minha nota',
  added: 'Adicionado recentemente'
}

function sortGames(list: GameRecord[], key: SortKey): GameRecord[] {
  const byName = (a: GameRecord, b: GameRecord): number => a.title.localeCompare(b.title, 'pt-BR')
  const out = [...list]
  switch (key) {
    case 'recent':
      return out.sort((a, b) => {
        if (a.lastPlayedAt && b.lastPlayedAt) return b.lastPlayedAt.localeCompare(a.lastPlayedAt)
        if (a.lastPlayedAt) return -1
        if (b.lastPlayedAt) return 1
        return byName(a, b)
      })
    case 'name':
      return out.sort(byName)
    case 'playtime':
      return out.sort((a, b) => b.playtimeSeconds - a.playtimeSeconds || byName(a, b))
    case 'rating':
      return out.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || byName(a, b))
    case 'added':
      return out.sort((a, b) => b.addedAt.localeCompare(a.addedAt) || byName(a, b))
  }
}

function matchesCollection(g: GameRecord, c: Collection): boolean {
  if (c.kind === 'hidden') return g.hidden
  if (g.hidden) return false
  switch (c.kind) {
    case 'all':
      return true
    case 'favorites':
      return g.favorite
    case 'status':
      return g.status === c.value
    case 'genre':
      return g.genres.includes(c.value)
    case 'tag':
      return g.tags.includes(c.value)
  }
}

export function App(): React.JSX.Element {
  const [games, setGames] = useState<GameRecord[]>([])
  const [platform, setPlatform] = useState<PlatformId | 'all'>('all')
  const [collection, setCollection] = useState<Collection>({ kind: 'all' })
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [focusedId, setFocusedId] = useState<number | null>(null)
  const [running, setRunning] = useState<Set<number>>(new Set())
  const [launching, setLaunching] = useState<number | null>(null)
  const [scanning, setScanning] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null)
  const [view, setView] = useState<View>('library')
  const [statsVersion, setStatsVersion] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const present = useMemo(() => games.filter((g) => !g.missing), [games])

  const visible = useMemo(() => {
    const q = fold(search.trim())
    const list = present.filter(
      (g) =>
        (platform === 'all' || g.platform === platform) &&
        matchesCollection(g, collection) &&
        (!q || fold(g.title).includes(q) || fold(g.rawName).includes(q))
    )
    return sortGames(list, sort)
  }, [present, platform, collection, search, sort])

  const selected = selectedId !== null ? (games.find((g) => g.id === selectedId) ?? null) : null
  const userTags = useMemo(() => [...new Set(games.flatMap((g) => g.tags))].sort(), [games])

  const flash = useCallback((text: string, error = false) => {
    setToast({ text, error })
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), error ? 7000 : 4000)
  }, [])

  const refreshAll = useCallback(async () => setGames(await window.api.listGames()), [])

  const replaceGame = useCallback((g: GameRecord | null) => {
    if (!g) return
    setGames((prev) => prev.map((x) => (x.id === g.id ? g : x)))
  }, [])

  const scan = useCallback(async () => {
    setScanning(true)
    try {
      const { report, sync } = await window.api.scan()
      await refreshAll()
      flash(`${report.games.length} jogos · ${sync.added} novos${sync.markedMissing ? ` · ${sync.markedMissing} removidos` : ''}`)
    } finally {
      setScanning(false)
    }
  }, [refreshAll, flash])

  const play = useCallback(
    async (id: number) => {
      if (running.has(id) || launching !== null) return
      setLaunching(id)
      const r = await window.api.launch(id)
      setLaunching(null)
      if (!r.ok) flash(r.error ?? 'Não foi possível abrir o jogo.', true)
    },
    [running, launching, flash]
  )

  const patch = useCallback(
    async (id: number, p: GamePatch) => replaceGame(await window.api.updateGame(id, p)),
    [replaceGame]
  )

  // Carga inicial e eventos do processo principal
  useEffect(() => {
    void (async () => {
      const list = await window.api.listGames()
      setGames(list)
      setRunning(new Set(await window.api.runningGames()))
      if (list.length === 0) await scan()
    })()
    const offStatus = window.api.onGameStatus((s) => {
      setRunning((prev) => {
        const next = new Set(prev)
        if (s.running) next.add(s.gameId)
        else next.delete(s.gameId)
        return next
      })
      void window.api.getGame(s.gameId).then(replaceGame)
      setStatsVersion((v) => v + 1)
    })
    const offUpdated = window.api.onGameUpdated((id) => void window.api.getGame(id).then(replaceGame))
    return () => {
      offStatus()
      offUpdated()
    }
  }, [])

  // Mantém o foco num jogo visível
  useEffect(() => {
    if (!visible.length) return setFocusedId(null)
    if (focusedId === null || !visible.some((g) => g.id === focusedId)) setFocusedId(visible[0]!.id)
  }, [visible, focusedId])

  // Rola até o jogo focado
  useEffect(() => {
    if (focusedId === null) return
    gridRef.current?.querySelector(`[data-game-id="${focusedId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focusedId])

  const columns = (): number => {
    const el = gridRef.current
    if (!el) return 1
    return getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1
  }

  const cyclePlatform = (dir: 1 | -1): void => {
    const ids = PLATFORM_TABS.map((t) => t.id)
    const i = ids.indexOf(platform)
    setPlatform(ids[(i + dir + ids.length) % ids.length]!)
  }

  // Fora da biblioteca (Estatísticas, Descobrir) a grade não recebe navegação.
  const inStats = view !== 'library'

  useNavigation(
    {
      move: (dx, dy) => {
        if (inStats || !visible.length) return
        const i = Math.max(0, visible.findIndex((g) => g.id === focusedId))
        const next = Math.min(visible.length - 1, Math.max(0, i + dx + dy * columns()))
        setFocusedId(visible[next]!.id)
        if (selectedId !== null) setSelectedId(visible[next]!.id)
      },
      confirm: () => !inStats && focusedId !== null && void play(focusedId),
      details: () => !inStats && setSelectedId((cur) => (cur === null ? focusedId : null)),
      back: () => {
        if (selectedId !== null) setSelectedId(null)
        else if (inStats) setView('library')
        else if (search) setSearch('')
      },
      prevTab: () => (inStats ? setView('library') : cyclePlatform(-1)),
      nextTab: () => (inStats ? setView('library') : cyclePlatform(1))
    },
    !showSettings
  )

  // Ctrl+F foca a busca
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const heading =
    collection.kind === 'all'
      ? (PLATFORM_TABS.find((t) => t.id === platform)?.label ?? 'Todos')
      : collection.kind === 'favorites'
        ? 'Favoritos'
        : collection.kind === 'hidden'
          ? 'Ocultos'
          : collection.kind === 'status'
            ? { backlog: 'Na fila', playing: 'Jogando', beaten: 'Zerados', completed: '100%', abandoned: 'Abandonados' }[collection.value]
            : collection.value

  return (
    <div className={`shell${selected ? ' with-panel' : ''}`}>
      <Sidebar
        games={present}
        view={view}
        platform={platform}
        collection={collection}
        onView={(v) => {
          setView(v)
          if (v !== 'library') setSelectedId(null)
        }}
        onPlatform={(p) => {
          setView('library')
          setPlatform(p)
          setCollection({ kind: 'all' })
        }}
        onCollection={(c) => {
          setView('library')
          setCollection(c)
        }}
      />

      {view === 'discover' ? (
        <main className="main">
          <header className="toolbar">
            <div className="title-block">
              <h1>Descobrir</h1>
            </div>
            <button className="icon-btn" onClick={() => setShowSettings(true)} title="Configurações" aria-label="Configurações">
              ⚙
            </button>
          </header>
          <div className="grid-scroll">
            <DiscoverView onOpenSettings={() => setShowSettings(true)} />
          </div>
        </main>
      ) : inStats ? (
        <main className="main">
          <header className="toolbar">
            <div className="title-block">
              <h1>Estatísticas</h1>
            </div>
            <button className="icon-btn" onClick={() => setShowSettings(true)} title="Configurações" aria-label="Configurações">
              ⚙
            </button>
          </header>
          <div className="grid-scroll">
            <StatsView
              version={statsVersion}
              onOpenGame={(id) => {
                setView('library')
                setPlatform('all')
                setCollection({ kind: 'all' })
                setSearch('')
                setFocusedId(id)
                setSelectedId(id)
              }}
            />
          </div>
        </main>
      ) : (
      <main className="main">
        <header className="toolbar">
          <div className="title-block">
            <h1>{heading}</h1>
            <span className="count">{visible.length} {visible.length === 1 ? 'jogo' : 'jogos'}</span>
          </div>
          <input
            ref={searchRef}
            className="search"
            type="search"
            placeholder="Buscar  (Ctrl+F)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="sort">
            <span>Ordenar</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                <option key={k} value={k}>
                  {SORT_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <button className="secondary" disabled={scanning} onClick={() => void scan()} title="Procurar jogos novos em C:\Games">
            {scanning ? 'Escaneando…' : 'Escanear'}
          </button>
          <button className="icon-btn" onClick={() => setShowSettings(true)} title="Configurações" aria-label="Configurações">
            ⚙
          </button>
        </header>

        <div className="grid-scroll">
          {visible.length > 0 ? (
            <div className="grid" ref={gridRef}>
              {visible.map((g) => (
                <GameCard
                  key={g.id}
                  game={g}
                  focused={g.id === focusedId}
                  selected={g.id === selectedId}
                  running={running.has(g.id) || launching === g.id}
                  showPlatform={platform === 'all'}
                  onSelect={(id) => {
                    setFocusedId(id)
                    setSelectedId(id)
                  }}
                  onPlay={(id) => void play(id)}
                />
              ))}
            </div>
          ) : (
            <div className="empty">
              {platform === 'switch' && collection.kind === 'all' && !search
                ? 'Nenhum jogo de Switch ainda. Coloque os arquivos .nsp ou .xci em C:\\Games\\Switch\\Jogos e clique em Escanear.'
                : search
                  ? `Nada encontrado para "${search}".`
                  : 'Nenhum jogo aqui.'}
            </div>
          )}
        </div>

        <footer className="hints">
          <span><kbd>Enter</kbd>/<kbd>A</kbd> jogar</span>
          <span><kbd>I</kbd>/<kbd>Y</kbd> detalhes</span>
          <span><kbd>Esc</kbd>/<kbd>B</kbd> voltar</span>
          <span><kbd>Q</kbd><kbd>E</kbd>/<kbd>LB</kbd><kbd>RB</kbd> plataforma</span>
        </footer>
      </main>
      )}

      {selected && (
        <DetailPanel
          game={selected}
          running={running.has(selected.id)}
          launching={launching === selected.id}
          allUserTags={userTags}
          onPlay={() => void play(selected.id)}
          onClose={() => setSelectedId(null)}
          onPatch={(p) => void patch(selected.id, p)}
          onGenre={(genre) => setCollection({ kind: 'genre', value: genre })}
          onReplace={replaceGame}
        />
      )}

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      {toast && <div className={`toast${toast.error ? ' error' : ''}`}>{toast.text}</div>}
    </div>
  )
}
