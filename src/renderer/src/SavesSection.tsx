import { useCallback, useEffect, useState } from 'react'
import type { BackupInfo, GameRecord, SavesInfo } from '../../shared/types'
import { HoldButton } from './controls'
import { fmtSize } from './format'

const REASON: Record<BackupInfo['reason'], string> = {
  auto: 'automático',
  manual: 'manual',
  'antes-de-restaurar': 'antes de restaurar'
}

const SOURCE: Record<string, string> = { emulador: 'ao lado da ROM', catalogo: 'catálogo Ludusavi', manual: 'adicionado por você' }

function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Os dois últimos trechos do caminho ("…\\Saves\\slot1.sav"). */
function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length <= 2 ? p : `…\\${parts.slice(-2).join('\\')}`
}

export function SavesSection({ game, running, bare = false }: { game: GameRecord; running: boolean; bare?: boolean }): React.JSX.Element {
  const [info, setInfo] = useState<SavesInfo | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const [showAll, setShowAll] = useState(false)

  const load = useCallback(async () => {
    const r = await window.api.savesInfo(game.id)
    if (r.ok) setInfo(r.value)
    else setMsg({ text: r.error, error: true })
  }, [game.id])

  useEffect(() => {
    setInfo(null)
    setMsg(null)
    setShowAll(false)
    void load()
    return window.api.onSavesChanged((id) => id === game.id && void load())
  }, [game.id, load])

  // Depois de jogar, o backup automático pode ter criado um novo.
  useEffect(() => {
    if (!running) void load()
  }, [running, load])

  async function act<T>(key: string, job: () => Promise<{ ok: true; value: T } | { ok: false; error: string }>, ok: (v: T) => string): Promise<void> {
    setBusy(key)
    setMsg(null)
    const r = await job()
    setBusy(null)
    if (r.ok) setMsg({ text: ok(r.value) })
    else setMsg({ text: r.error, error: true })
    await load()
  }

  const locations = info?.locations ?? []
  const present = locations.filter((l) => l.modifiedAt)
  const backups = info?.backups ?? []
  const shown = showAll ? backups : backups.slice(0, 4)

  return (
    <section className="saves">
      {!bare && <h3>Saves</h3>}

      {!info ? (
        <p className="muted small">Procurando saves…</p>
      ) : locations.length === 0 ? (
        <p className="muted small">
          {game.platform === 'switch'
            ? 'Os saves de Switch ficam dentro do emulador. Adicione a pasta de saves do emulador para incluir no backup.'
            : 'Nenhum save encontrado ainda. Se o jogo já foi jogado, adicione a pasta onde ele salva.'}
        </p>
      ) : (
        <ul className="save-locs">
          {locations.map((l) => (
            <li key={l.path}>
              {/* Só o fim do caminho; o caminho completo fica na dica. */}
              <button className="save-path" onClick={() => void window.api.showInFolder(l.path)} title={`${l.path}\nClique para mostrar no Explorer`}>
                {shortPath(l.path)}
              </button>
              <span className="muted small">
                {l.modifiedAt ? `${fmtSize(l.sizeBytes)} · salvo ${fmtWhen(l.modifiedAt)}` : 'não encontrado'} · {SOURCE[l.source]}
              </span>
              {l.source === 'manual' && (
                <button
                  className="session-act"
                  title="Remover este local"
                  aria-label="Remover este local"
                  onClick={() => void window.api.removeSaveLocation(game.id, l.path).then((r) => r.ok && setInfo(r.value))}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="row wrap">
        <button
          className="secondary"
          disabled={!present.length || busy !== null}
          onClick={() =>
            void act('backup', () => window.api.backupSaves(game.id), (v) =>
              v.status === 'created' ? 'Backup feito.' : v.status === 'nothing' ? 'Nenhum save para copiar.' : 'Nada mudou desde o último backup.'
            )
          }
        >
          {busy === 'backup' ? 'Copiando…' : 'Fazer backup agora'}
        </button>
        <button
          className="secondary"
          disabled={busy !== null}
          onClick={() => void window.api.addSaveLocation(game.id, 'dir').then((r) => r.ok && setInfo(r.value))}
        >
          Adicionar pasta…
        </button>
        <button
          className="secondary"
          disabled={busy !== null}
          onClick={() => void window.api.addSaveLocation(game.id, 'file').then((r) => r.ok && setInfo(r.value))}
        >
          Adicionar arquivo…
        </button>
      </div>

      {msg && <p className={`small ${msg.error ? 'err' : 'ok'}`}>{msg.text}</p>}

      {backups.length > 0 && (
        <>
          <p className="muted small saves-sub">
            Backups ({backups.length}). Restaurar substitui o save atual pelo do backup; antes disso o app guarda uma cópia do
            save atual.
          </p>
          <ul className="sessions backups">
            {shown.map((b) => (
              <li key={b.id} className="session">
                <span>
                  {fmtWhen(b.createdAt)} <em className="muted small">· {REASON[b.reason]}</em>
                </span>
                <span className="session-dur">{fmtSize(b.totalBytes)}</span>
                <HoldButton
                  className="restore"
                  disabled={busy !== null || running}
                  title={running ? 'Feche o jogo para restaurar' : 'Segure o botão para restaurar este backup'}
                  onConfirm={() =>
                    void act('restore', () => window.api.restoreSaves(game.id, b.id), () => `Save de ${fmtWhen(b.createdAt)} restaurado.`)
                  }
                >
                  Segurar para restaurar
                </HoldButton>
                <button className="session-act" title="Abrir no Explorer" aria-label="Abrir no Explorer" onClick={() => void window.api.showInFolder(b.path)}>
                  ↗
                </button>
              </li>
            ))}
          </ul>
          {backups.length > 4 && (
            <button className="link" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Mostrar menos' : `Ver todos os ${backups.length}`}
            </button>
          )}
        </>
      )}
    </section>
  )
}
