import { useCallback, useEffect, useState } from 'react'
import { PLATFORM_LABELS, type PlatformId, type Suggestion, type SuggestionsResult } from '../../shared/types'
import { PLATFORM_SHORT } from './format'

interface Props {
  onOpenSettings: () => void
}

type Filter = PlatformId | 'all'

export function DiscoverView({ onOpenSettings }: Props): React.JSX.Element {
  const [data, setData] = useState<SuggestionsResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('all')
  const [leaving, setLeaving] = useState<Set<number>>(new Set())

  const load = useCallback(async (force: boolean) => {
    setLoading(true)
    setData(await window.api.getSuggestions(force))
    setLoading(false)
  }, [])

  useEffect(() => {
    void load(false)
  }, [load])

  function dismiss(s: Suggestion): void {
    // Some na hora (sem esperar o banco) e sai com uma animação curta.
    setLeaving((prev) => new Set(prev).add(s.igdbId))
    void window.api.dismissSuggestion(s.igdbId, s.title)
    window.setTimeout(() => {
      setData((d) => (d ? { ...d, items: d.items.filter((x) => x.igdbId !== s.igdbId) } : d))
    }, 220)
  }

  const items = (data?.items ?? []).filter((s) => filter === 'all' || s.platforms.includes(filter))
  const platformsInResults = new Set((data?.items ?? []).flatMap((s) => s.platforms))

  if (data?.status === 'no_keys') {
    return (
      <div className="empty">
        As sugestões usam o catálogo do IGDB. Configure o Client ID e o Client Secret da Twitch nas configurações para ver jogos
        parecidos com os que você mais joga.
        <p>
          <button className="primary" onClick={onOpenSettings}>
            Abrir configurações
          </button>
        </p>
      </div>
    )
  }

  return (
    <div className="discover">
      <div className="discover-head">
        <p className="muted">
          {data?.topGenres.length
            ? <>Com base no que você mais joga: <strong>{data.topGenres.join(', ')}</strong>.</>
            : 'Com base nos jogos da sua biblioteca.'}{' '}
          Só jogos para PC, GBA, DS e Switch que você ainda não tem.
        </p>
        <div className="row">
          <div className="segmented">
            {(['all', 'pc', 'gba', 'nds', 'switch'] as Filter[])
              .filter((p) => p === 'all' || platformsInResults.has(p))
              .map((p) => (
                <button key={p} className={filter === p ? 'active' : ''} onClick={() => setFilter(p)}>
                  {p === 'all' ? 'Todas' : PLATFORM_SHORT[p]}
                </button>
              ))}
          </div>
          <button className="secondary" disabled={loading} onClick={() => void load(true)}>
            {loading && data ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>
      </div>

      {data?.status === 'error' && (
        <p className="err small">Não foi possível buscar sugestões agora: {data.error}</p>
      )}

      <div className="suggest-grid">
        {loading && !data
          ? Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="suggest-card skeleton" aria-hidden="true">
                <div className="suggest-cover" />
                <div className="suggest-body">
                  <span className="sk-line" />
                  <span className="sk-line short" />
                </div>
              </div>
            ))
          : items.map((s) => (
              <article key={s.igdbId} className={`suggest-card${leaving.has(s.igdbId) ? ' leaving' : ''}`}>
                <div className="suggest-cover">
                  {s.coverUrl ? <img src={s.coverUrl} alt="" loading="lazy" /> : <span>{s.title}</span>}
                </div>
                <div className="suggest-body">
                  <h3 title={s.title}>{s.title}</h3>
                  <p className="suggest-meta">
                    {[s.year, s.platforms.map((p) => PLATFORM_SHORT[p]).join(' · '), s.rating ? `nota ${s.rating}` : null]
                      .filter(Boolean)
                      .join('  ·  ')}
                  </p>
                  <p className="suggest-reason">{s.reason}</p>
                  {s.summary && <p className="suggest-summary">{s.summary}</p>}
                  <div className="suggest-actions">
                    {s.platforms.includes('pc') && (
                      <button
                        className="secondary"
                        onClick={() =>
                          void window.api.openExternal(`https://store.steampowered.com/search/?term=${encodeURIComponent(s.title)}`)
                        }
                      >
                        Ver na Steam
                      </button>
                    )}
                    {s.url && (
                      <button className="secondary" onClick={() => void window.api.openExternal(s.url!)}>
                        IGDB
                      </button>
                    )}
                    <button
                      className="link dismiss"
                      onClick={() => dismiss(s)}
                      title={`Não sugerir mais ${s.title}`}
                    >
                      Não tenho interesse
                    </button>
                  </div>
                </div>
              </article>
            ))}
      </div>

      {!loading && data?.status === 'ok' && items.length === 0 && (
        <div className="empty">
          {filter !== 'all'
            ? `Nenhuma sugestão de ${PLATFORM_LABELS[filter]} agora.`
            : 'Nenhuma sugestão por enquanto. Jogue, dê notas ou favorite jogos para o app entender melhor o seu gosto.'}
        </div>
      )}
      {data?.generatedAt && (
        <p className="muted small">
          Atualizado {new Date(data.generatedAt).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}.
          As sugestões mudam conforme você joga.
        </p>
      )}
    </div>
  )
}
