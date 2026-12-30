import { useEffect, useState } from 'react'
import type { GameRecord, SessionRecord } from '../../shared/types'
import { fmtPlaytime } from './format'

interface Props {
  game: GameRecord
  onChanged: (g: GameRecord | null) => void
}

const VISIBLE = 6

/** Horas e minutos sem arredondar (o valor que o usuário digitou). */
function fmtExact(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h > 0 ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`
}

function fmtSessionDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '') +
    ', ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export function SessionHistory({ game, onChanged }: Props): React.JSX.Element {
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [showAll, setShowAll] = useState(false)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const [editingManual, setEditingManual] = useState(false)

  // Recarrega quando o jogo muda ou quando o tempo total muda (sessão terminou, horas editadas).
  useEffect(() => {
    void window.api.listSessions(game.id).then(setSessions)
  }, [game.id, game.playtimeSeconds, game.lastPlayedAt])

  useEffect(() => {
    setShowAll(false)
    setConfirmId(null)
    setEditingManual(false)
  }, [game.id])

  const manual = sessions.find((s) => s.manual)
  const real = sessions.filter((s) => !s.manual)
  const shown = showAll ? real : real.slice(0, VISIBLE)

  function startEditManual(): void {
    const s = manual?.seconds ?? 0
    setHours(s ? String(Math.floor(s / 3600)) : '')
    setMinutes(s ? String(Math.floor((s % 3600) / 60)) : '')
    setEditingManual(true)
  }

  async function saveManual(): Promise<void> {
    const h = Math.max(0, parseInt(hours || '0', 10) || 0)
    const m = Math.max(0, parseInt(minutes || '0', 10) || 0)
    onChanged(await window.api.setManualSeconds(game.id, h * 3600 + m * 60))
    setEditingManual(false)
  }

  async function remove(id: number): Promise<void> {
    if (confirmId !== id) return setConfirmId(id)
    setConfirmId(null)
    onChanged(await window.api.deleteSession(id, game.id))
  }

  return (
    <section>
      <h4>Histórico</h4>

      <div className="manual-row">
        {editingManual ? (
          <div className="row manual-edit">
            <span className="muted small">Antes do app:</span>
            <input
              type="number"
              min={0}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              aria-label="Horas"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && void saveManual()}
            />
            <span className="muted small">h</span>
            <input
              type="number"
              min={0}
              max={59}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              aria-label="Minutos"
              onKeyDown={(e) => e.key === 'Enter' && void saveManual()}
            />
            <span className="muted small">min</span>
            <button className="mini primary" onClick={() => void saveManual()}>
              Salvar
            </button>
            <button className="mini" onClick={() => setEditingManual(false)}>
              Cancelar
            </button>
          </div>
        ) : manual ? (
          <div className="session manual">
            <span>Jogado antes do app</span>
            <span className="session-dur">{fmtExact(manual.seconds)}</span>
            <button className="session-act" onClick={startEditManual} title="Editar">
              ✎
            </button>
          </div>
        ) : (
          <button className="link" onClick={startEditManual}>
            + Lançar horas jogadas antes do app
          </button>
        )}
      </div>

      {real.length === 0 ? (
        <p className="muted small">Nenhuma sessão pelo app ainda.</p>
      ) : (
        <ul className="sessions">
          {shown.map((s) => (
            <li key={s.id} className="session">
              <span>{fmtSessionDate(s.startedAt)}</span>
              <span className="session-dur">{s.endedAt ? fmtPlaytime(s.seconds, '< 1 min') : 'agora'}</span>
              {s.endedAt && (
                <button
                  className={`session-act${confirmId === s.id ? ' danger' : ''}`}
                  onClick={() => void remove(s.id)}
                  onBlur={() => setConfirmId(null)}
                  title={confirmId === s.id ? 'Clique de novo para apagar' : 'Apagar sessão'}
                >
                  {confirmId === s.id ? 'Apagar?' : '✕'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {real.length > VISIBLE && (
        <button className="link" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Mostrar menos' : `Ver todas as ${real.length} sessões`}
        </button>
      )}
    </section>
  )
}
