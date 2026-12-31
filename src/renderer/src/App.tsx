import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { cleanCriteria, overallRating, TIER_LABELS, type GamePatch, type GameRecord, type PlatformId, type PrivacyStatus } from '../../shared/types'
import { BigPicture } from './BigPicture'
import { DetailPanel } from './DetailPanel'
import { DiscoverView } from './DiscoverView'
import { GameCard, type BumpDir } from './GameCard'
import { Icon, Menu, SearchExpand, tagForTransition, withViewTransition, type MenuItem } from './motion'
import { PasswordDialog, UnlockDialog } from './PrivacyDialogs'
import { SettingsModal, type SettingsTab } from './SettingsModal'
import { PLATFORM_TABS, Sidebar, type Collection, type View } from './Sidebar'
import { AchievementsView } from './AchievementsView'
import { fold, PLATFORM_SHORT } from './format'
import { ShortcutsDialog } from './ShortcutsDialog'
import { useGridWindow } from './useGridWindow'
import { useFlip } from './useFlip'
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

/** Aplica um patch localmente, antes da resposta do banco (resposta em < 100 ms na tela). */
function applyPatch(g: GameRecord, p: GamePatch): GameRecord {
  const next = { ...g }
  if (p.favorite !== undefined) next.favorite = p.favorite
  if (p.hidden !== undefined) next.hidden = p.hidden
  if (p.rating !== undefined) next.rating = p.rating
  if (p.ratings !== undefined) {
    next.ratings = cleanCriteria(p.ratings)
    next.rating = overallRating(next.ratings)
  }
  if (p.status !== undefined) next.status = p.status
  if (p.tags !== undefined) next.tags = p.tags
  if (p.title) next.title = p.title
  return next
}

interface Toast {
  text: string
  error?: boolean
  action?: { label: string; run: () => void }
}

const cardId = (el: HTMLElement): string => el.dataset.gameId ?? ''
const childIndex = (el: HTMLElement): string => String([...(el.parentElement?.children ?? [])].indexOf(el))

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
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [view, setView] = useState<View>('library')
  const [statsVersion, setStatsVersion] = useState(0)
  const [bump, setBump] = useState<{ id: number; dir: BumpDir; n: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | 'sep')[]; label: string } | null>(null)
  const [privacy, setPrivacy] = useState<PrivacyStatus>({ hasPassword: false, locked: false })
  const [dialog, setDialog] = useState<'unlock' | 'password' | null>(null)
  const [bigPicture, setBigPicture] = useState(false)
  const [launchError, setLaunchError] = useState<{ id: number; text: string } | null>(null)
  const [shortcuts, setShortcuts] = useState(false)
  const bigPictureRef = useRef(false)
  bigPictureRef.current = bigPicture

  const enterBigPicture = useCallback(() => {
    setSelectedId(null)
    setMenu(null)
    setBigPicture(true)
    void window.api.setFullscreen(true)
  }, [])
  const exitBigPicture = useCallback(() => {
    setBigPicture(false)
    void window.api.setFullscreen(false)
  }, [])
  const gridRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const toastTimer = useRef<number | null>(null)

  const present = useMemo(() => games.filter((g) => !g.missing), [games])
  // O campo de busca responde na hora; o filtro da grade acompanha logo em seguida, sem travar a digitação.
  const deferredSearch = useDeferredValue(search)

  const visible = useMemo(() => {
    const q = fold(deferredSearch.trim())
    const list = present.filter(
      (g) =>
        (platform === 'all' || g.platform === platform) &&
        matchesCollection(g, collection) &&
        (!q || fold(g.title).includes(q) || fold(g.rawName).includes(q))
    )
    return sortGames(list, sort)
  }, [present, platform, collection, deferredSearch, sort])
  const win = useGridWindow(scrollRef, gridRef, visible.length)

  const selected = selectedId !== null ? (games.find((g) => g.id === selectedId) ?? null) : null

  // Reordenação fluida: cartões deslizam quando a ordem muda ou quando o painel abre/fecha (a grade muda de colunas).
  const panelOpen = selectedId !== null
  const orderKey = useMemo(() => visible.map((g) => g.id).join(','), [visible])
  useFlip(gridRef, '.card', cardId, `${orderKey}|${panelOpen}`)
  useFlip(toolbarRef, ':scope > :not(.title-block)', childIndex, String(panelOpen))
  const userTags = useMemo(() => [...new Set(games.flatMap((g) => g.tags))].sort(), [games])

  const flash = useCallback((t: Toast) => {
    setToast(t)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), t.error ? 7000 : t.action ? 6000 : 4000)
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
      flash({ text: `${report.games.length} jogos · ${sync.added} novos${sync.markedMissing ? ` · ${sync.markedMissing} removidos` : ''}` })
    } finally {
      setScanning(false)
    }
  }, [refreshAll, flash])

  const play = useCallback(
    async (id: number) => {
      if (running.has(id) || launching !== null) return
      setLaunching(id)
      setLaunchError(null)
      const r = await window.api.launch(id)
      setLaunching(null)
      if (!r.ok) {
        const text = r.error ?? 'Não foi possível abrir o jogo.'
        // No modo tela cheia o erro aparece dentro dela, junto do Jogar.
        setLaunchError({ id, text })
        if (!bigPictureRef.current) flash({ text, error: true })
      }
    },
    [running, launching, flash]
  )

  const patch = useCallback(
    async (id: number, p: GamePatch) => {
      setGames((prev) => prev.map((x) => (x.id === id ? applyPatch(x, p) : x)))
      replaceGame(await window.api.updateGame(id, p))
    },
    [replaceGame]
  )

  /** Abre/fecha o painel com a capa do cartão "crescendo" até o painel (e voltando). */
  const openPanel = useCallback(
    (id: number | null, from?: HTMLElement | null) => {
      const opening = id !== null && selectedId === null
      const closing = id === null && selectedId !== null
      if (!opening && !closing) return setSelectedId(id)
      const cardCover = (from ?? gridRef.current?.querySelector(`[data-game-id="${id ?? selectedId}"]`))?.querySelector('.cover')
      if (opening) tagForTransition(cardCover, 'game-cover')
      withViewTransition(() => {
        // A foto "antes" já foi tirada aqui: o nome passa do cartão para o painel (ou volta para o cartão).
        if (opening && cardCover instanceof HTMLElement) cardCover.style.viewTransitionName = ''
        setSelectedId(id)
        if (closing) tagForTransition(cardCover, 'game-cover')
      }, 'vt-panel')
    },
    [selectedId]
  )

  const hideGame = useCallback(
    (g: GameRecord) => {
      const hide = !g.hidden
      void patch(g.id, { hidden: hide })
      if (hide) {
        if (selectedId === g.id) setSelectedId(null)
        flash({
          text: privacy.hasPassword ? `"${g.title}" foi para a pasta protegida.` : `"${g.title}" foi para Ocultos.`,
          action: { label: 'Desfazer', run: () => void patch(g.id, { hidden: false }) }
        })
      } else {
        flash({ text: `"${g.title}" voltou para a biblioteca.` })
      }
    },
    [patch, selectedId, flash, privacy.hasPassword]
  )

  // Carga inicial e eventos do processo principal
  useEffect(() => {
    void (async () => {
      const list = await window.api.listGames()
      setGames(list)
      setRunning(new Set(await window.api.runningGames()))
      setPrivacy(await window.api.privacyStatus())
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
      // Voltou do jogo: a janela é restaurada; garante que continua em tela cheia.
      if (!s.running && bigPictureRef.current) void window.api.setFullscreen(true)
      setStatsVersion((v) => v + 1)
    })
    const offUpdated = window.api.onGameUpdated((id) => void window.api.getGame(id).then(replaceGame))
    const offPrivacy = window.api.onPrivacyChanged((s) => setPrivacy(s))
    // Conquista nova: aviso com atalho para a aba.
    const offAch = window.api.onAchievements((list) => {
      // No modo tela cheia o aviso é dele (no alto, com a medalha).
      if (bigPictureRef.current) return
      const names = list.map((x) => `${x.title} (${TIER_LABELS[x.tier]})`)
      flash({
        text:
          list.length === 1
            ? `Conquista desbloqueada: ${names[0]}`
            : list.length === 2
              ? `2 conquistas desbloqueadas: ${names.join(' e ')}`
              : `${list.length} conquistas desbloqueadas`,
        action: { label: 'Ver', run: () => setView('stats') }
      })
    })
    // Saiu da tela cheia por fora (atalho do Windows): fecha o modo tela cheia junto.
    const offFull = window.api.onFullscreen((on) => !on && setBigPicture(false))
    // Abre em tela cheia se a preferência pedir, ou se a janela já estiver em tela cheia (página recarregada).
    void Promise.all([window.api.getPref('bigpicture.startup'), window.api.isFullscreen()]).then(
      ([pref, full]) => (pref === '1' || full) && enterBigPicture()
    )
    return () => {
      offStatus()
      offUpdated()
      offPrivacy()
      offFull()
      offAch()
    }
  }, [])

  // Trancou: some com os ocultos da tela e sai da pasta, se estava nela.
  useEffect(() => {
    void refreshAll()
    setStatsVersion((v) => v + 1)
    if (privacy.locked) {
      setCollection((c) => (c.kind === 'hidden' ? { kind: 'all' } : c))
      setSelectedId((id) => (id !== null && games.find((g) => g.id === id)?.hidden ? null : id))
    }
  }, [privacy.locked, privacy.hasPassword])

  // Mantém o foco num jogo visível
  useEffect(() => {
    if (!visible.length) return setFocusedId(null)
    if (focusedId === null || !visible.some((g) => g.id === focusedId)) setFocusedId(visible[0]!.id)
  }, [visible, focusedId])

  // Rola até o jogo focado (pela posição calculada: o cartão pode ainda não estar desenhado)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const { scrollToIndex } = win
  useEffect(() => {
    if (focusedId === null) return
    const i = visibleRef.current.findIndex((g) => g.id === focusedId)
    if (i >= 0) scrollToIndex(i)
  }, [focusedId, scrollToIndex])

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

  const inLibrary = view === 'library'
  const modalOpen = settingsTab !== null || dialog !== null || menu !== null || shortcuts

  // "?" abre a lista de atalhos.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (e.key !== '?' || bigPicture || (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)))) return
      e.preventDefault()
      setShortcuts((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bigPicture])

  /** Busca: seta para baixo ou Enter levam ao primeiro resultado; com um resultado só, o Enter já abre o jogo. */
  const searchSubmit = (enter: boolean): void => {
    if (!visible.length) return
    setFocusedId(visible[0]!.id)
    if (enter && visible.length === 1) return void play(visible[0]!.id)
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>('.card[tabindex="0"]')?.focus({ preventScroll: true }))
  }

  useNavigation(
    {
      move: (dx, dy) => {
        if (!inLibrary || !visible.length) return
        const cols = columns()
        const i = Math.max(0, visible.findIndex((g) => g.id === focusedId))
        const col = i % cols
        // Bateu na borda: o cartão "estica" e volta, em vez de parecer travado.
        const atEdge =
          (dx < 0 && col === 0) ||
          (dx > 0 && (col === cols - 1 || i === visible.length - 1)) ||
          (dy < 0 && i - cols < 0) ||
          (dy > 0 && i + cols > visible.length - 1 && Math.floor(i / cols) === Math.floor((visible.length - 1) / cols))
        if (atEdge) {
          const dir: BumpDir = dx < 0 ? 'left' : dx > 0 ? 'right' : dy < 0 ? 'up' : 'down'
          setBump((b) => ({ id: visible[i]!.id, dir, n: (b?.n ?? 0) + 1 }))
          return
        }
        const next = Math.min(visible.length - 1, Math.max(0, i + dx + dy * cols))
        setFocusedId(visible[next]!.id)
        if (selectedId !== null) setSelectedId(visible[next]!.id)
      },
      confirm: () => inLibrary && focusedId !== null && void play(focusedId),
      details: () => inLibrary && openPanel(selectedId === null ? focusedId : null),
      back: () => {
        if (selectedId !== null) openPanel(null)
        else if (!inLibrary) setView('library')
        else if (search) setSearch('')
      },
      prevTab: () => (!inLibrary ? setView('library') : cyclePlatform(-1)),
      nextTab: () => (!inLibrary ? setView('library') : cyclePlatform(1)),
      start: enterBigPicture
    },
    !modalOpen && !bigPicture
  )

  const openCardMenu = useCallback(
    (id: number, x: number, y: number) => {
      const g = games.find((x) => x.id === id)
      if (!g) return
      setFocusedId(id)
      setMenu({
        x,
        y,
        label: `Ações de ${g.title}`,
        items: [
          { label: running.has(id) ? 'Jogando agora' : 'Jogar', hint: 'Enter', onSelect: () => void play(id) },
          { label: 'Ver detalhes', hint: 'I', onSelect: () => openPanel(id) },
          'sep',
          { label: g.favorite ? 'Tirar dos favoritos' : 'Favoritar', onSelect: () => void patch(id, { favorite: !g.favorite }) },
          { label: g.hidden ? 'Mostrar na biblioteca' : 'Ocultar', onSelect: () => hideGame(g) },
          'sep',
          { label: 'Abrir pasta', onSelect: () => void window.api.openFolder(id) }
        ]
      })
    },
    [games, running, play, openPanel, patch, hideGame]
  )

  // Os cartões recebem funções que nunca mudam (e chamam sempre a versão mais recente): assim o memo
  // do cartão funciona, e mover a seleção redesenha só os dois cartões envolvidos.
  const cardActions = useRef({ select: (_id: number, _el: HTMLElement) => {}, play: (_id: number) => {}, menu: openCardMenu })
  cardActions.current = {
    select: (id, el) => {
      setFocusedId(id)
      openPanel(id, el)
    },
    play: (id) => void play(id),
    menu: openCardMenu
  }
  const onCardSelect = useCallback((id: number, el: HTMLElement) => cardActions.current.select(id, el), [])
  const onCardPlay = useCallback((id: number) => cardActions.current.play(id), [])
  const onCardMenu = useCallback((id: number, x: number, y: number) => cardActions.current.menu(id, x, y), [])

  const openSortMenu = (e: React.MouseEvent<HTMLButtonElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({
      x: r.left,
      y: r.bottom + 6,
      label: 'Ordenar por',
      items: (Object.keys(SORT_LABELS) as SortKey[]).map((k) => ({ label: SORT_LABELS[k], checked: sort === k, onSelect: () => setSort(k) }))
    })
  }

  const openCollection = (c: Collection): void => {
    setView('library')
    if (c.kind === 'hidden' && privacy.locked) return setDialog('unlock')
    setCollection(c)
  }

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

  const gear = (
    <button className="icon-btn" onClick={() => setSettingsTab('aparencia')} title="Configurações" aria-label="Configurações">
      {Icon.gear}
    </button>
  )
  // O recorte de plataforma continua valendo dentro de um gênero ou coleção: fica à vista, com como tirar.
  const platformCrumb =
    collection.kind !== 'all' && platform !== 'all' ? (
      <span className="crumb">
        {PLATFORM_SHORT[platform]}
        <button onClick={() => setPlatform('all')} aria-label="Mostrar todas as plataformas" title="Mostrar todas as plataformas">
          ✕
        </button>
      </span>
    ) : null

  return (
    <div className={`shell${selected ? ' with-panel' : ''}`}>
      <Sidebar
        games={present}
        view={view}
        platform={platform}
        collection={collection}
        privacy={privacy}
        onView={(v) => {
          setView(v)
          if (v !== 'library') setSelectedId(null)
        }}
        onPlatform={(p) => {
          setView('library')
          setPlatform(p)
          setCollection({ kind: 'all' })
        }}
        onCollection={openCollection}
        onBigPicture={enterBigPicture}
      />

      {view === 'discover' ? (
        <main className="main">
          <header className="toolbar">
            <div className="title-block">
              <h1>Descobrir</h1>
            </div>
            {gear}
          </header>
          <div className="grid-scroll">
            <DiscoverView onOpenSettings={() => setSettingsTab('capas')} onToast={flash} />
          </div>
        </main>
      ) : view === 'stats' ? (
        <main className="main">
          <header className="toolbar">
            <div className="title-block">
              <h1>Conquistas</h1>
            </div>
            {gear}
          </header>
          <div className="grid-scroll">
            <AchievementsView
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
          <header className="toolbar" ref={toolbarRef}>
            <div className="title-block">
              <h1>{heading}</h1>
              {platformCrumb}
              <span className="count">
                {visible.length} {visible.length === 1 ? 'jogo' : 'jogos'}
              </span>
            </div>
            <SearchExpand value={search} onChange={setSearch} inputRef={searchRef} onSubmit={searchSubmit} />
            <button className="sort-btn" onClick={openSortMenu} aria-haspopup="menu" title="Ordenar">
              <span className="sort-label">Ordenar:</span> {SORT_LABELS[sort]} {Icon.chevron}
            </button>
            <button className="secondary" disabled={scanning} onClick={() => void scan()} title="Procurar jogos novos em C:\Games">
              {scanning ? 'Escaneando…' : 'Escanear'}
            </button>
            {gear}
          </header>

          {collection.kind === 'hidden' && (
            <div className="hidden-bar">
              {privacy.hasPassword ? (
                <>
                  <span>{Icon.unlock} Pasta protegida destrancada. Ela tranca sozinha ao fechar o app ou após 10 min fora dele.</span>
                  <button
                    className="secondary"
                    onClick={() => void window.api.lockHidden().then(setPrivacy)}
                  >
                    {Icon.lock} Trancar agora
                  </button>
                </>
              ) : (
                <>
                  <span>Estes jogos não aparecem na biblioteca, mas qualquer pessoa pode abrir esta pasta.</span>
                  <button className="primary" onClick={() => setDialog('password')}>
                    Proteger com senha
                  </button>
                </>
              )}
            </div>
          )}

          <div className="grid-scroll" ref={scrollRef}>
            {visible.length > 0 ? (
              <div
                className="grid"
                ref={gridRef}
                role="listbox"
                aria-label={`Jogos: ${heading}`}
                style={{ paddingTop: win.padTop, paddingBottom: win.padBottom }}
              >
                {visible.slice(win.first, win.last).map((g) => (
                  <GameCard
                    key={g.id}
                    game={g}
                    focused={g.id === focusedId}
                    selected={g.id === selectedId}
                    running={running.has(g.id)}
                    launching={launching === g.id}
                    showPlatform={platform === 'all'}
                    bump={bump?.id === g.id ? bump : null}
                    onSelect={onCardSelect}
                    onPlay={onCardPlay}
                    onMenu={onCardMenu}
                    onFocusCard={setFocusedId}
                  />
                ))}
              </div>
            ) : (
              <div className="empty">
                {platform === 'switch' && collection.kind === 'all' && !search
                  ? 'Nenhum jogo de Switch ainda. Coloque os arquivos .nsp ou .xci em C:\\Games\\Switch\\Jogos e clique em Escanear.'
                  : search
                    ? `Nada encontrado para "${search}".`
                    : collection.kind === 'hidden'
                      ? 'Nenhum jogo oculto. Para ocultar, clique com o botão direito num jogo ou use o ícone de olho no painel.'
                      : 'Nenhum jogo aqui.'}
              </div>
            )}
          </div>

          <footer className="hints">
            <span><kbd>Enter</kbd>/<kbd>A</kbd> jogar</span>
            <span><kbd>I</kbd>/<kbd>Y</kbd> detalhes</span>
            <span><kbd>Esc</kbd>/<kbd>B</kbd> voltar</span>
            <span><kbd>Q</kbd><kbd>E</kbd>/<kbd>LB</kbd><kbd>RB</kbd> plataforma</span>
            <span>Botão direito ou <kbd>Shift</kbd>+<kbd>F10</kbd>: mais opções</span>
            <button className="hints-more" onClick={() => setShortcuts(true)}>
              <kbd>?</kbd> todos os atalhos
            </button>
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
          onClose={() => openPanel(null)}
          onPatch={(p) => void patch(selected.id, p)}
          onHide={() => hideGame(selected)}
          onGenre={(genre) => setCollection({ kind: 'genre', value: genre })}
          onReplace={replaceGame}
        />
      )}

      {bigPicture && (
        <BigPicture
          games={present}
          running={running}
          launching={launching}
          launchError={launchError}
          onPlay={(id) => void play(id)}
          onPatch={(id, p) => void patch(id, p)}
          onExit={exitBigPicture}
        />
      )}

      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} label={menu.label} onClose={() => setMenu(null)} />}

      {settingsTab && (
        <SettingsModal
          initialTab={settingsTab}
          privacy={privacy}
          onPrivacy={setPrivacy}
          onClose={() => setSettingsTab(null)}
        />
      )}

      {dialog === 'unlock' && (
        <UnlockDialog
          onClose={() => setDialog(null)}
          onUnlocked={(s) => {
            setPrivacy(s)
            setDialog(null)
            setView('library')
            setCollection({ kind: 'hidden' })
          }}
        />
      )}
      {dialog === 'password' && (
        <PasswordDialog
          mode="create"
          onClose={() => setDialog(null)}
          onDone={(s) => {
            setPrivacy(s)
            setDialog(null)
            flash({ text: 'Pasta de ocultos protegida. Ela tranca sozinha ao fechar o app.' })
          }}
        />
      )}

      {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}

      {toast && (
        <div className={`toast${toast.error ? ' error' : ''}`} role="status">
          <span>{toast.text}</span>
          {toast.action && (
            <button
              onClick={() => {
                toast.action!.run()
                setToast(null)
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
