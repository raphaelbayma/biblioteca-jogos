import { useEffect, useRef, useState } from 'react'
import type { KeysStatus, KeysTestResult } from '../../shared/types'
import { BackupSettings, DiscordSettings, SuggestionSettings } from './MoreSettings'
import { ThemePicker } from './ThemePicker'

interface Props {
  onClose: () => void
}

function ResultLine({ label, value }: { label: string; value: string | undefined }): React.JSX.Element | null {
  if (!value || value === 'missing') return null
  return <p className={value === 'ok' ? 'ok small' : 'err small'}>{value === 'ok' ? `${label}: chave válida` : `${label}: ${value}`}</p>
}

export function SettingsModal({ onClose }: Props): React.JSX.Element {
  const [status, setStatus] = useState<KeysStatus | null>(null)
  const [sgdb, setSgdb] = useState('')
  const [igdbId, setIgdbId] = useState('')
  const [igdbSecret, setIgdbSecret] = useState('')
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<KeysTestResult | null>(null)

  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    void window.api.keysStatus().then(setStatus)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function save(): Promise<void> {
    setSaving(true)
    setResult(null)
    // Só envia os campos preenchidos: em branco = manter a chave já salva.
    const r = await window.api.saveKeys({
      steamGridDb: sgdb || undefined,
      igdbClientId: igdbId || undefined,
      igdbClientSecret: igdbSecret || undefined
    })
    setResult(r)
    setStatus(await window.api.keysStatus())
    setSaving(false)
    setSgdb('')
    setIgdbId('')
    setIgdbSecret('')
  }

  const link = (url: string, text: string): React.JSX.Element => (
    <button className="link" onClick={() => void window.api.openExternal(url)}>
      {text}
    </button>
  )

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Configurações">
        <header>
          <h2>Configurações</h2>
          <button className="panel-close static" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </header>

        <ThemePicker />

        <h3 className="modal-section">Capas e informações</h3>
        <p className="muted">
          As capas de PC (Steam) e de GBA/DS (libretro) já funcionam sem chave. As chaves abaixo completam o que falta:
          jogos fora da Steam, jogos de Switch e gêneros das ROMs. Ficam guardadas criptografadas neste computador.
        </p>

        <fieldset>
          <legend>
            SteamGridDB <span className={status?.steamGridDb ? 'pill ok' : 'pill'}>{status?.steamGridDb ? 'configurada' : 'sem chave'}</span>
          </legend>
          <p className="small muted">
            Capas e artes de fundo para qualquer jogo. {link('https://www.steamgriddb.com/profile/preferences/api', 'Pegar a chave')}
          </p>
          <input
            type="password"
            placeholder={status?.steamGridDb ? '•••••••• (deixe em branco para manter)' : 'API key'}
            value={sgdb}
            onChange={(e) => setSgdb(e.target.value)}
          />
          <ResultLine label="SteamGridDB" value={result?.steamGridDb} />
        </fieldset>

        <fieldset>
          <legend>
            IGDB (Twitch) <span className={status?.igdb ? 'pill ok' : 'pill'}>{status?.igdb ? 'configurada' : 'sem chave'}</span>
          </legend>
          <p className="small muted">
            Gêneros, descrição e capas de consoles. {link('https://dev.twitch.tv/console/apps', 'Criar o app na Twitch')}
          </p>
          <input
            placeholder={status?.igdb ? 'Client ID salvo (deixe em branco para manter)' : 'Client ID'}
            value={igdbId}
            onChange={(e) => setIgdbId(e.target.value)}
          />
          <input
            type="password"
            placeholder={status?.igdb ? '•••••••• (deixe em branco para manter)' : 'Client Secret'}
            value={igdbSecret}
            onChange={(e) => setIgdbSecret(e.target.value)}
          />
          <ResultLine label="IGDB" value={result?.igdb} />
        </fieldset>

        {result && result.queued > 0 && <p className="small ok">Buscando de novo {result.queued} jogo(s)…</p>}
        <div className="row end">
          <button className="primary" disabled={saving || (!sgdb && !igdbId && !igdbSecret)} onClick={() => void save()}>
            {saving ? 'Testando…' : 'Salvar e testar chaves'}
          </button>
        </div>

        <BackupSettings />
        <DiscordSettings />
        <SuggestionSettings />

        <footer>
          <button className="secondary" onClick={onClose}>
            Fechar
          </button>
        </footer>
      </div>
    </div>
  )
}
