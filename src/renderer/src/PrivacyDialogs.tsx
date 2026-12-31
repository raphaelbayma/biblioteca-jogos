import { useEffect, useRef, useState } from 'react'
import type { PrivacyStatus } from '../../shared/types'
import { Icon } from './motion'

export function Dialog({
  title,
  onClose,
  children,
  shake
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  shake: number
}): React.JSX.Element {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div key={shake} className={`modal small-modal${shake ? ' shake' : ''}`} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="panel-close static" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function UnlockDialog({ onClose, onUnlocked }: { onClose: () => void; onUnlocked: (s: PrivacyStatus) => void }): React.JSX.Element {
  const [pw, setPw] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(0)

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (!pw) return
    setBusy(true)
    const r = await window.api.unlockHidden(pw)
    setBusy(false)
    if (r.ok) return onUnlocked(r.value)
    setError(r.error)
    setPw('')
    setShake((n) => n + 1)
  }

  return (
    <Dialog title="Pasta protegida" onClose={onClose} shake={shake}>
      <form onSubmit={(e) => void submit(e)} className="pw-form">
        <p className="muted small">{Icon.lock} Digite a senha para ver os jogos ocultos.</p>
        <input type="password" autoFocus placeholder="Senha" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Senha" />
        {error && <p className="err small">{error}</p>}
        <footer>
          <button type="button" className="secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={!pw || busy}>
            {busy ? 'Verificando…' : 'Destrancar'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

export function PasswordDialog({
  mode,
  onClose,
  onDone
}: {
  mode: 'create' | 'change' | 'remove'
  onClose: () => void
  onDone: (s: PrivacyStatus) => void
}): React.JSX.Element {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(0)

  const needsCurrent = mode !== 'create'
  const needsNew = mode !== 'remove'
  const mismatch = needsNew && confirm.length > 0 && next !== confirm
  const canSubmit = (!needsCurrent || current) && (!needsNew || (next.length >= 4 && next === confirm)) && !busy

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    const r =
      mode === 'remove'
        ? await window.api.removeHiddenPassword(current)
        : await window.api.setHiddenPassword(needsCurrent ? current : null, next)
    setBusy(false)
    if (r.ok) return onDone(r.value)
    setError(r.error)
    setShake((n) => n + 1)
  }

  const title = mode === 'create' ? 'Proteger ocultos com senha' : mode === 'change' ? 'Trocar senha' : 'Remover senha'

  return (
    <Dialog title={title} onClose={onClose} shake={shake}>
      <form onSubmit={(e) => void submit(e)} className="pw-form">
        {mode === 'create' && (
          <p className="muted small">
            Com senha, os jogos ocultos somem da biblioteca, da busca, das estatísticas e do Discord até você destrancar. Os
            arquivos em C:\Games continuam visíveis no Explorer. Se esquecer a senha, não há como recuperá-la pelo app.
          </p>
        )}
        {mode === 'remove' && <p className="muted small">Os jogos continuam ocultos, mas a pasta fica aberta para qualquer um.</p>}
        {needsCurrent && (
          <input type="password" autoFocus placeholder="Senha atual" value={current} onChange={(e) => setCurrent(e.target.value)} aria-label="Senha atual" />
        )}
        {needsNew && (
          <>
            <input
              type="password"
              autoFocus={!needsCurrent}
              placeholder="Nova senha (mínimo 4 caracteres)"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              aria-label="Nova senha"
            />
            <input type="password" placeholder="Repita a nova senha" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Repita a nova senha" />
          </>
        )}
        {mismatch && <p className="err small">As senhas não são iguais.</p>}
        {error && <p className="err small">{error}</p>}
        <footer>
          <button type="button" className="secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className={mode === 'remove' ? 'secondary danger-btn' : 'primary'} disabled={!canSubmit}>
            {busy ? 'Salvando…' : mode === 'remove' ? 'Remover senha' : 'Salvar senha'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
