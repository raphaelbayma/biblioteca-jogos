import { useEffect, useRef, useState } from 'react'

/** Estrela de pontas arredondadas: o contorno grosso com junção redonda arredonda as pontas. */
function StarShape(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3.6l2.45 4.97 5.48.8-3.96 3.86.93 5.46L12 16.12l-4.9 2.57.93-5.46L4.07 9.37l5.48-.8z"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function fmtRating(v: number | null): string {
  if (v === null) return '—'
  return v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 1 : 0, maximumFractionDigits: 1 })
}

/** Uma estrela com preenchimento de 0, 0,5 ou 1. */
function Star({ fill, index }: { fill: number; index: number }): React.JSX.Element {
  return (
    <span className="star" style={{ '--i': index } as React.CSSProperties}>
      <span className="star-empty">
        <StarShape />
      </span>
      {fill > 0 && (
        <span className="star-fill" style={fill < 1 ? { clipPath: `inset(-60% ${100 - fill * 100}% -60% -60%)` } : undefined}>
          <StarShape />
        </span>
      )}
    </span>
  )
}

const fillAt = (value: number | null, i: number): number => (value === null ? 0 : Math.max(0, Math.min(1, value - i)))

/** Estrelas só para exibir (nota geral, Big Picture). */
export function Stars({ value, size = 18, label }: { value: number | null; size?: number; label?: string }): React.JSX.Element {
  return (
    <span
      className="stars-view"
      style={{ '--star': `${size}px` } as React.CSSProperties}
      role="img"
      aria-label={label ?? (value === null ? 'Sem nota' : `${fmtRating(value)} de 5 estrelas`)}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} index={i} fill={fillAt(value, i)} />
      ))}
    </span>
  )
}

interface Props {
  value: number | null
  onChange: (v: number | null) => void
  label: string
  size?: number
}

/**
 * Nota de 0,5 a 5 em meias estrelas.
 * Mouse: a metade esquerda de cada estrela vale meia. Clicar na nota atual limpa.
 * Teclado: setas de meia em meia, 1 a 5 para nota cheia, Home/End, Delete ou 0 para limpar.
 */
export function StarRating({ value, onChange, label, size = 22 }: Props): React.JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const [glow, setGlow] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  const last = useRef(value) // valor mais recente, mesmo antes de a tela atualizar (teclas repetidas)
  last.current = value
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const commit = (v: number | null): void => {
    if (v === last.current) return
    last.current = v
    onChange(v)
    if (v !== null) {
      setGlow((n) => n + 1)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setGlow(0), 900)
    }
  }

  const valueFromPointer = (e: React.MouseEvent<HTMLSpanElement>, i: number): number => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientX - r.left < r.width / 2 ? i + 0.5 : i + 1
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const cur = last.current ?? 0
    let next: number | null | undefined
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(5, cur + 0.5)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur <= 0.5 ? null : cur - 0.5
    else if (e.key === 'Home') next = 0.5
    else if (e.key === 'End') next = 5
    else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '0') next = null
    else if (/^[1-5]$/.test(e.key)) next = Number(e.key)
    if (next === undefined) return
    e.preventDefault()
    e.stopPropagation() // as setas não devem mover a seleção da grade
    commit(next)
  }

  const shown = hover ?? value
  return (
    <span
      className={`star-rating${hover !== null ? ' previewing' : ''}${glow ? (glow % 2 ? ' glow-a' : ' glow-b') : ''}`}
      style={{ '--star': `${size}px` } as React.CSSProperties}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={value ?? 0}
      aria-valuetext={value === null ? 'Sem nota' : `${fmtRating(value)} de 5`}
      onKeyDown={onKeyDown}
      onPointerLeave={() => setHover(null)}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className="star-hit"
          onPointerMove={(e) => setHover(valueFromPointer(e, i))}
          onClick={(e) => {
            const v = valueFromPointer(e, i)
            commit(v === value ? null : v)
          }}
          title={value === null ? undefined : 'Clique na nota atual para limpar'}
        >
          <Star index={i} fill={fillAt(shown, i)} />
        </span>
      ))}
    </span>
  )
}
