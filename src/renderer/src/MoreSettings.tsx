import { useEffect, useState } from 'react'
import { Toggle } from './controls'

export function BackupSettings(): React.JSX.Element {
  const [auto, setAuto] = useState(true)
  const [root, setRoot] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    void window.api.getPref('backup.auto').then((v) => setAuto(v !== '0'))
    void window.api.backupRoot().then(setRoot)
  }, [])

  async function all(): Promise<void> {
    setBusy(true)
    setMsg(null)
    const r = await window.api.backupAll()
    setBusy(false)
    if (!r.ok) return setMsg({ text: r.error, error: true })
    const { created, unchanged, failed } = r.value
    setMsg({
      text:
        `${created} backup(s) novo(s)` +
        (unchanged ? `, ${unchanged} sem mudança` : '') +
        (failed.length ? `. Falharam: ${failed.join('; ')}` : '.'),
      error: failed.length > 0
    })
  }

  return (
    <>
      <h3 className="modal-section">Backup de saves</h3>
      <div className="setting-row">
        <div>
          <strong>Backup automático</strong>
          <p className="small muted">Copia o save sempre que você fecha um jogo. Guarda os 10 mais recentes de cada jogo.</p>
        </div>
        <Toggle
          label="Backup automático"
          checked={auto}
          onChange={(v) => {
            setAuto(v)
            void window.api.setPref('backup.auto', v ? '1' : '0')
          }}
        />
      </div>
      <div className="setting-row">
        <div className="grow">
          <strong>Pasta dos backups</strong>
          <p className="small muted path">{root}</p>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => void window.api.openBackupRoot()}>
            Abrir
          </button>
          <button className="secondary" onClick={() => void window.api.chooseBackupRoot().then(setRoot)}>
            Trocar…
          </button>
        </div>
      </div>
      <div className="row">
        <button className="secondary" disabled={busy} onClick={() => void all()}>
          {busy ? 'Copiando…' : 'Fazer backup de todos os jogos'}
        </button>
      </div>
      {msg && <p className={`small ${msg.error ? 'err' : 'ok'}`}>{msg.text}</p>}
    </>
  )
}

export function DiscordSettings(): React.JSX.Element {
  const [enabled, setEnabled] = useState(false)
  const [clientId, setClientId] = useState('')
  const [testing, setTesting] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    void window.api.getPref('discord.enabled').then((v) => setEnabled(v === '1'))
    void window.api.getPref('discord.clientId').then((v) => setClientId(v ?? ''))
  }, [])

  const validId = /^\d{15,25}$/.test(clientId.trim())

  async function saveId(): Promise<void> {
    await window.api.setPref('discord.clientId', clientId.trim())
    await window.api.refreshDiscord()
  }

  async function test(): Promise<void> {
    setTesting(true)
    setMsg(null)
    await saveId()
    const r = await window.api.testDiscord(clientId.trim())
    setTesting(false)
    setMsg(
      r.ok
        ? { text: 'Pronto: confira seu perfil no Discord. O status de teste some em 15 segundos.' }
        : { text: r.error ?? 'Falhou.', error: true }
    )
  }

  return (
    <>
      <h3 className="modal-section">Discord</h3>
      <div className="setting-row">
        <div>
          <strong>Mostrar "Jogando…" no Discord</strong>
          <p className="small muted">Enquanto um jogo aberto pelo app estiver rodando, seu perfil mostra o nome, a capa e há quanto tempo.</p>
        </div>
        <Toggle
          label="Mostrar no Discord"
          checked={enabled}
          onChange={(v) => {
            setEnabled(v)
            void window.api.setPref('discord.enabled', v ? '1' : '0').then(() => window.api.refreshDiscord())
          }}
        />
      </div>
      {enabled && (
        <fieldset>
          <legend>Application ID</legend>
          <p className="small muted">
            O Discord exige um "aplicativo" para mostrar o status. O nome dele é o que aparece em "Jogando", por exemplo
            "Biblioteca de Jogos".{' '}
            <button className="link" onClick={() => void window.api.openExternal('https://discord.com/developers/applications')}>
              Criar no portal do Discord
            </button>
          </p>
          <div className="row">
            <input
              placeholder="ex.: 1234567890123456789"
              inputMode="numeric"
              value={clientId}
              onChange={(e) => setClientId(e.target.value.replace(/\D/g, ''))}
              onBlur={() => validId && void saveId()}
            />
            <button className="secondary" disabled={!validId || testing} onClick={() => void test()}>
              {testing ? 'Testando…' : 'Testar'}
            </button>
          </div>
          {msg && <p className={`small ${msg.error ? 'err' : 'ok'}`}>{msg.text}</p>}
        </fieldset>
      )}
    </>
  )
}

export function SuggestionSettings(): React.JSX.Element {
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <>
      <h3 className="modal-section">Sugestões</h3>
      <div className="setting-row">
        <p className="small muted">Jogos marcados como "Não tenho interesse" deixam de aparecer no Descobrir.</p>
        <button
          className="secondary"
          onClick={() => void window.api.clearDismissed().then((n) => setMsg(n ? `${n} jogo(s) voltaram às sugestões.` : 'Nenhum jogo dispensado.'))}
        >
          Mostrar dispensados de novo
        </button>
      </div>
      {msg && <p className="small ok">{msg}</p>}
    </>
  )
}

export function BigPictureSettings(): React.JSX.Element {
  const [startup, setStartup] = useState(false)
  useEffect(() => {
    void window.api.getPref('bigpicture.startup').then((v) => setStartup(v === '1'))
  }, [])
  return (
    <>
      <h3 className="modal-section">Tela cheia</h3>
      <div className="setting-row">
        <div>
          <strong>Abrir em tela cheia</strong>
          <p className="small muted">O app já começa no modo para controle. Para entrar a qualquer momento: F11 ou Start no controle.</p>
        </div>
        <Toggle
          label="Abrir em tela cheia"
          checked={startup}
          onChange={(v) => {
            setStartup(v)
            void window.api.setPref('bigpicture.startup', v ? '1' : '0')
          }}
        />
      </div>
    </>
  )
}
