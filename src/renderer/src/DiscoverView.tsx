import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PLATFORM_LABELS, type PlatformId, type Suggestion, type SuggestionsResult } from '../../shared/types'
import { PLATFORM_SHORT } from './format'
import { Icon, PillTabs, tagForTransition, withViewTransition } from './motion'

interface Props {
  onOpenSettings: () => void
  /** Aviso com "Desfazer" (o mesmo da biblioteca). */
  onToast: (t: { text: string; action?: { label: string; run: () => void } }) => void
}

/** Tempo para desfazer: o aviso fica 6 s na tela; só depois a dispensa vai para o banco. */
const UNDO_MS = 6500

type Filter = PlatformId | 'all'

/** Agrupa por motivo ("Parecido com X"); motivos com um jogo só vão para "Outras sugestões". */
function group(items: Suggestion[]): { title: string; items: Suggestion[] }[] {
  const map = new Map<string, Suggestion[]>()
  for (const s of items) map.set(s.reason, [...(map.get(s.reason) ?? []), s])
  const out: { title: string; items: Suggestion[] }[] = []
  const rest: Suggestion[] = []
  for (const [title, list] of map) {
    if (list.length > 1) out.push({ title, items: list })
    else rest.push(...list)
  }
  if (rest.length) out.push({ title: 'Outras sugestões', items: rest })
  return out
}

function SuggestCover({ s }: { s: Suggestion }): React.JSX.Element {
  return s.coverUrl ? (
    <img src={s.coverUrl} alt="" loading="lazy" draggable={false} />
  ) : (
    <span className="suggest-noimg">{s.title}</span>
  )
}

export function DiscoverView({ onOpenSettings, onToast }: Props): React.JSX.Element {
  const [data, setData] = useState<SuggestionsResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<Suggestion | null>(null)
  const [leaving, setLeaving] = useState<Set<number>>(new Set())
  const gridRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async (force: boolean) => {
    setLoading(true)
    setData(await window.api.getSuggestions(force))
    setLoading(false)
  }, [])

  useEffect(() => {
    void load(false)
  }, [load])

  const coverOf = (id: number): Element | null | undefined => gridRef.current?.querySelector(`[data-sid="${id}"] .s-cover`)

  const show = (s: Suggestion | null): void => {
    const target = s ?? open
    if (!target) return
    if (s) tagForTransition(coverOf(s.igdbId), 'suggest-cover')
    withViewTransition(() => {
      const el = coverOf(target.igdbId)
      if (s && el instanceof HTMLElement) el.style.viewTransitionName = ''
      setOpen(s)
      if (!s) tagForTransition(el, 'suggest-cover')
    })
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        show(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  function dismiss(s: Suggestion): void {
    // Some na hora, com uma saída curta. A dispensa só é gravada depois do prazo para desfazer.
    if (open) setOpen(null)
    setLeaving((prev) => new Set(prev).add(s.igdbId))
    const index = data?.items.findIndex((x) => x.igdbId === s.igdbId) ?? -1
    window.setTimeout(() => setData((d) => (d ? { ...d, items: d.items.filter((x) => x.igdbId !== s.igdbId) } : d)), 220)
    let undone = false
    const commit = window.setTimeout(() => !undone && void window.api.dismissSuggestion(s.igdbId, s.title), UNDO_MS)
    onToast({
      text: `"${s.title}" saiu das sugestões.`,
      action: {
        label: 'Desfazer',
        run: () => {
          undone = true
          window.clearTimeout(commit)
          setLeaving((prev) => {
            const n = new Set(prev)
            n.delete(s.igdbId)
            return n
          })
          setData((d) => {
            if (!d || d.items.some((x) => x.igdbId === s.igdbId)) return d
            const items = [...d.items]
            items.splice(Math.max(0, Math.min(index, items.length)), 0, s)
            return { ...d, items }
          })
        }
      }
    })
  }

  const items = useMemo(() => (data?.items ?? []).filter((s) => filter === 'all' || s.platforms.includes(filter)), [data, filter])
  const sections = useMemo(() => group(items), [items])
  const available = new Set((data?.items ?? []).flatMap((s) => s.platforms))

  if (data?.status === 'no_keys') {
    return (
      <div className="empty">
        As sugestões usam o catálogo do IGDB. Configure o Client ID e o Client Secret da Twitch para ver jogos parecidos com os
        que você mais joga.
        <p>
          <button className="primary" onClick={onOpenSettings}>
            Configurar chaves
          </button>
        </p>
      </div>
    )
  }

  return (
    <div className="discover" ref={gridRef}>
      <div className="discover-head">
        <PillTabs<Filter>
          label="Plataforma"
          value={filter}
          onChange={setFilter}
          items={(['all', 'pc', 'gba', 'nds', 'switch'] as Filter[])
            .filter((p) => p === 'all' || available.has(p))
            .map((p) => ({ id: p, label: p === 'all' ? 'Todos' : PLATFORM_SHORT[p] }))}
        />
        {data?.topGenres.length ? <span className="muted small">Baseado em {data.topGenres.join(', ')}</span> : null}
        <button
          className={`icon-btn refresh${loading && data ? ' spinning' : ''}`}
          disabled={loading}
          onClick={() => void load(true)}
          title="Buscar sugestões novas"
          aria-label="Buscar sugestões novas"
        >
          {Icon.refresh}
        </button>
      </div>

      {data?.status === 'error' && (
        <div className="inline-error" role="alert">
          <p className="small">
            <b>Não consegui buscar sugestões agora.</b> Confira a internet; se ela estiver normal, o IGDB pode estar fora do ar ou as chaves
            podem ter vencido.
          </p>
          <div className="row">
            <button className="secondary" disabled={loading} onClick={() => void load(true)}>
              Tentar de novo
            </button>
            <button className="secondary" onClick={onOpenSettings}>
              Conferir as chaves
            </button>
          </div>
          {data.error && <p className="muted small">Detalhe técnico: {data.error}</p>}
        </div>
      )}

      {loading && !data ? (
        <section className="s-section">
          <h3 className="s-title sk-line short" aria-hidden="true" />
          <div className="s-grid">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="s-card skeleton" aria-hidden="true">
                <div className="s-cover" />
                <span className="sk-line" />
              </div>
            ))}
          </div>
        </section>
      ) : (
        sections.map((sec) => (
          <section key={sec.title} className="s-section">
            <h3 className="s-title">{sec.title}</h3>
            <div className="s-grid">
              {sec.items.map((s) => (
                <div key={s.igdbId} data-sid={s.igdbId} className={`s-card${leaving.has(s.igdbId) ? ' leaving' : ''}`}>
                  <button className="s-open" onClick={() => show(s)} title={s.title}>
                    <div className="s-cover">
                      <SuggestCover s={s} />
                      <span className="s-plats">{s.platforms.map((p) => PLATFORM_SHORT[p]).join(' · ')}</span>
                    </div>
                    <span className="s-name">{s.title}</span>
                    <span className="s-year">{s.year ?? ''}</span>
                  </button>
                  <button className="s-dismiss" onClick={() => dismiss(s)} title="Não tenho interesse" aria-label={`Não sugerir ${s.title}`}>
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))
      )}

      {!loading && data?.status === 'ok' && items.length === 0 && (
        <div className="empty">
          {filter !== 'all'
            ? `Nenhuma sugestão de ${PLATFORM_LABELS[filter]} agora.`
            : 'Nenhuma sugestão por enquanto. Jogue, dê notas ou favorite jogos para o app entender o seu gosto.'}
        </div>
      )}

      {open && (
        <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && show(null)}>
          <article className="sheet" role="dialog" aria-label={open.title}>
            <div className="sheet-cover" style={{ viewTransitionName: 'suggest-cover' }}>
              <SuggestCover s={open} />
            </div>
            <div className="sheet-body">
              <button className="panel-close" onClick={() => show(null)} aria-label="Fechar">
                ✕
              </button>
              <span className="sheet-reason">{open.reason}</span>
              <h2>{open.title}</h2>
              <p className="muted small">
                {[open.year, open.platforms.map((p) => PLATFORM_LABELS[p]).join(', '), open.rating ? `nota ${open.rating}/100 no IGDB` : null]
                  .filter(Boolean)
                  .join('  ·  ')}
              </p>
              {open.genres.length > 0 && (
                <div className="chips">
                  {open.genres.map((g) => (
                    <span key={g} className="chip">
                      {g}
                    </span>
                  ))}
                </div>
              )}
              {open.summary && <p className="sheet-summary">{open.summary}</p>}
              <div className="sheet-actions">
                {open.platforms.includes('pc') && (
                  <button
                    className="primary"
                    onClick={() => void window.api.openExternal(`https://store.steampowered.com/search/?term=${encodeURIComponent(open.title)}`)}
                  >
                    Ver na Steam
                  </button>
                )}
                {open.platforms
                  .filter((p) => p !== 'pc')
                  .map((p) => (
                    <button
                      key={p}
                      className="secondary"
                      onClick={() => void window.api.openPlatformFolder(p)}
                      title={`Coloque a ROM nesta pasta e clique em Escanear na biblioteca`}
                    >
                      Abrir pasta de {PLATFORM_SHORT[p]}
                    </button>
                  ))}
                {open.url && (
                  <button className="secondary" onClick={() => void window.api.openExternal(open.url!)}>
                    IGDB
                  </button>
                )}
                <button className="link dismiss" onClick={() => dismiss(open)}>
                  Não tenho interesse
                </button>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  )
}
