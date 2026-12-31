/**
 * Peças de movimento reaproveitadas pela interface.
 * Todas respeitam "reduzir animações" do Windows (prefers-reduced-motion).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Expande o mesmo elemento: o que tem `view-transition-name` igual antes e depois
 * da mudança é animado de uma posição para a outra (ex.: capa do cartão -> capa do painel).
 */
export function withViewTransition(update: () => void, htmlClass?: string): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } }
  if (!doc.startViewTransition || reducedMotion()) {
    update()
    return
  }
  // Uma classe no <html> só durante a transição permite estilos próprios para cada tipo de troca.
  const root = document.documentElement
  if (htmlClass) root.classList.add(htmlClass)
  const t = doc.startViewTransition(() => flushSync(update))
  // Uma transição nova interrompe a anterior, que rejeita com "Transition was skipped": é esperado, não um erro.
  t.ready.catch(() => {})
  t.finished.catch(() => {}).finally(() => htmlClass && root.classList.remove(htmlClass))
}

/** Dá um nome de transição a um elemento só durante a próxima troca de tela. */
export function tagForTransition(el: Element | null | undefined, name: string): void {
  if (!(el instanceof HTMLElement)) return
  el.style.viewTransitionName = name
  window.setTimeout(() => (el.style.viewTransitionName = ''), 600)
}

/* ---------- Pílula deslizante (tap pill glide) ---------- */

export interface PillItem<T extends string> {
  id: T
  label: React.ReactNode
  title?: string
}

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  className = '',
  label,
  vertical = false
}: {
  items: PillItem<T>[]
  value: T | null
  onChange: (id: T) => void
  className?: string
  label: string
  vertical?: boolean
}): React.JSX.Element {
  const wrap = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [ready, setReady] = useState(false)

  const measure = useCallback(() => {
    const el = wrap.current?.querySelector<HTMLElement>(`[data-pill="${CSS.escape(String(value))}"]`)
    setBox(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null)
  }, [value])

  useLayoutEffect(measure, [measure, items.length])
  useEffect(() => {
    const ro = new ResizeObserver(measure)
    if (wrap.current) ro.observe(wrap.current)
    // Na primeira medida a pílula aparece no lugar, sem deslizar a partir do canto.
    const t = window.setTimeout(() => setReady(true), 50)
    return () => {
      ro.disconnect()
      window.clearTimeout(t)
    }
  }, [measure])

  return (
    <div ref={wrap} className={`pills${vertical ? ' vertical' : ''}${ready ? ' ready' : ''} ${className}`} role="tablist" aria-label={label}>
      {box && (
        <span
          className="pill-glide"
          aria-hidden="true"
          style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }}
        />
      )}
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          data-pill={it.id}
          className={value === it.id ? 'active' : ''}
          title={it.title}
          onClick={() => onChange(it.id)}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- Troca de ícone com desfoque ---------- */

export function SwapIcon({ on, onIcon, offIcon }: { on: boolean; onIcon: React.ReactNode; offIcon: React.ReactNode }): React.JSX.Element {
  return (
    <span className="swap-icon" aria-hidden="true">
      <span className={on ? 'in' : 'out'}>{onIcon}</span>
      <span className={on ? 'out' : 'in'}>{offIcon}</span>
    </span>
  )
}

/* ---------- Pulso de confirmação ---------- */

/** Devolve [classe, disparar]: a classe "pulse" entra por um instante a cada disparo. */
export function usePulse(): [string, () => void] {
  const [n, setN] = useState(0)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!n) return
    setOn(false)
    const raf = requestAnimationFrame(() => setOn(true))
    const t = window.setTimeout(() => setOn(false), 650)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t)
    }
  }, [n])
  return [on ? 'pulse' : '', () => setN((x) => x + 1)]
}

/* ---------- Menu que nasce do ponto de origem ---------- */

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  checked?: boolean
  hint?: string
}

export function Menu({
  x,
  y,
  items,
  onClose,
  label
}: {
  x: number
  y: number
  items: (MenuItem | 'sep')[]
  onClose: () => void
  label: string
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null)

  // Cabe na janela; a animação parte do ponto do clique, mesmo quando o menu precisa abrir para cima/esquerda.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.max(8, Math.min(x, window.innerWidth - w - 8))
    const top = y + h + 8 > window.innerHeight ? Math.max(8, y - h) : y
    setPos({ left, top, origin: `${x - left}px ${y - top}px` })
    el.querySelector<HTMLButtonElement>('button')?.focus()
  }, [x, y])

  useEffect(() => {
    const close = (e: Event): void => {
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
        const i = btns.indexOf(document.activeElement as HTMLButtonElement)
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus()
      }
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className={`menu${pos ? ' open' : ''}`}
      role="menu"
      aria-label={label}
      style={pos ? { left: pos.left, top: pos.top, transformOrigin: pos.origin } : { left: x, top: y, visibility: 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) =>
        it === 'sep' ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            role={it.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={it.checked}
            className={it.danger ? 'danger' : ''}
            onClick={() => {
              onClose()
              it.onSelect()
            }}
          >
            <span className="menu-check">{it.checked ? '✓' : ''}</span>
            <span>{it.label}</span>
            {it.hint && <kbd>{it.hint}</kbd>}
          </button>
        )
      )}
    </div>
  )
}

/* ---------- Busca que expande ---------- */

export function SearchExpand({
  value,
  onChange,
  inputRef,
  onSubmit
}: {
  value: string
  onChange: (v: string) => void
  inputRef: React.RefObject<HTMLInputElement | null>
  /** Seta para baixo ou Enter no campo: vai para os resultados (enter = true quando foi o Enter). */
  onSubmit?: (enter: boolean) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const expanded = open || value.length > 0
  // A busca foi apagada fora do campo (Esc na grade): a lupa volta a se recolher.
  useEffect(() => {
    if (!value && document.activeElement !== inputRef.current) setOpen(false)
  }, [value, inputRef])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setOpen(true)
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inputRef])

  return (
    <div className={`search-expand${expanded ? ' open' : ''}`}>
      <button
        type="button"
        className="search-icon"
        aria-label="Buscar (Ctrl+F)"
        title="Buscar (Ctrl+F)"
        tabIndex={expanded ? -1 : 0}
        onClick={() => {
          setOpen(true)
          requestAnimationFrame(() => inputRef.current?.focus())
        }}
      >
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M15.5 15.5 21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <input
        ref={inputRef}
        type="search"
        placeholder="Buscar jogo"
        value={value}
        tabIndex={expanded ? 0 : -1}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => !value && setOpen(false)}
        onKeyDown={(e) => {
          // O primeiro Esc só sai do campo e mantém a busca; o segundo (já fora do campo) apaga.
          if (e.key === 'Escape') {
            if (!value) setOpen(false)
            e.currentTarget.blur()
          } else if ((e.key === 'ArrowDown' || e.key === 'Enter') && value && onSubmit) {
            e.preventDefault()
            e.currentTarget.blur()
            onSubmit(e.key === 'Enter')
          }
        }}
      />
      {value && (
        <button type="button" className="search-clear" aria-label="Limpar busca" onClick={() => onChange('')}>
          ✕
        </button>
      )}
    </div>
  )
}

/* ---------- Ícones ---------- */

export const Icon = {
  /*
   * Triângulo de "jogar" com cantos arredondados. O caractere ▶ fica torto conforme a fonte; aqui o
   * centro de massa do triângulo (e não a caixa dele) cai no centro do botão, que é o que o olho lê como centrado.
   */
  play: (
    <svg className="play-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.5 5.2 19 12 8.5 18.8Z" fill="currentColor" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
    </svg>
  ),
  live: (
    <svg className="play-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="5" fill="currentColor" />
    </svg>
  ),
  eye: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  ),
  eyeOff: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M4 4l16 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  lock: (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  ),
  unlock: (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor" />
      <path d="M8 10.5V8a4 4 0 0 1 7.6-1.7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  refresh: (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  chevron: (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  gear: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm7.4-2.2.1-1-.1-1 2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1l-.4-2.6h-3.8l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6-.1 1 .1 1-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.4 2.6h3.8l.4-2.6c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.6Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  ),
  heart: <span className="glyph">♥</span>,
  heartOutline: <span className="glyph">♡</span>
}
