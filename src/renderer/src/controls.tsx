import { useEffect, useRef, useState } from 'react'

/**
 * Interruptor liga/desliga. A bolinha "achata" (squash) enquanto é pressionada e
 * estica ao deslizar, o que dá peso ao toque.
 */
export function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`toggle${checked ? ' on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-thumb" />
    </button>
  )
}

/**
 * Botão de segurar para confirmar, para ações que sobrescrevem dados.
 * Segure o clique (ou Enter/Espaço) até a barra encher. Soltar antes cancela.
 */
export function HoldButton({
  onConfirm,
  children,
  duration = 1200,
  className = '',
  disabled,
  title
}: {
  onConfirm: () => void
  children: React.ReactNode
  duration?: number
  className?: string
  disabled?: boolean
  title?: string
}): React.JSX.Element {
  const [holding, setHolding] = useState(false)
  const [done, setDone] = useState(false)
  const timer = useRef<number | null>(null)
  const confirmRef = useRef(onConfirm)
  confirmRef.current = onConfirm

  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const ms = reduced ? Math.min(duration, 600) : duration

  const start = (): void => {
    if (disabled || timer.current !== null) return
    setHolding(true)
    timer.current = window.setTimeout(() => {
      timer.current = null
      setHolding(false)
      setDone(true)
      window.setTimeout(() => setDone(false), 700)
      confirmRef.current()
    }, ms)
  }
  const cancel = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
  }
  useEffect(() => cancel, [])

  return (
    <button
      type="button"
      className={`hold-btn${holding ? ' holding' : ''}${done ? ' done' : ''} ${className}`}
      style={{ '--hold-ms': `${ms}ms` } as React.CSSProperties}
      disabled={disabled}
      title={title}
      onPointerDown={(e) => {
        if (e.button === 0) start()
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) start()
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') cancel()
      }}
      onBlur={cancel}
      onClick={(e) => e.preventDefault()}
    >
      <span className="hold-fill" aria-hidden="true" />
      <span className="hold-label">{holding ? 'Segure…' : children}</span>
    </button>
  )
}
