import { useEffect, useRef, useState } from 'react'
import type { KeysStatus, KeysTestResult, PrivacyStatus } from '../../shared/types'
import { BackupSettings, BigPictureSettings, DiscordSettings, EmulatorSettings, SuggestionSettings } from './MoreSettings'
import { Icon, PillTabs } from './motion'
import { PasswordDialog } from './PrivacyDialogs'
import { ThemePicker } from './ThemePicker'

export type SettingsTab = 'aparencia' | 'capas' | 'emuladores' | 'saves' | 'privacidade' | 'integracoes'

interface Props {
  initialTab: SettingsTab
  privacy: PrivacyStatus
  onPrivacy: (s: PrivacyStatus) => void
  onClose: () => void
}

function ResultLine({ label, value }: { label: string; value: string | undefined }): React.JSX.Element | null {
  if (!value || value === 'missing') return null
  return <p className={value === 'ok' ? 'ok small' : 'err small'}>{value === 'ok' ? `${label}: chave válida` : `${label}: ${value}`}</p>
}

function KeysSettings(): React.JSX.Element {
  const [status, setStatus] = useState<KeysStatus | null>(null)
  const [sgdb, setSgdb] = useState('')
  const [igdbId, setIgdbId] = useState('')
  const [igdbSecret, setIgdbSecret] = useState('')
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<KeysTestResult | null>(null)

  useEffect(() => {
    void window.api.keysStatus().then(setStatus)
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
    <>
      <p className="muted small">
        As capas de PC (Steam) e de GBA/DS (libretro) funcionam sem chave. As chaves completam o resto e alimentam o Descobrir.
        Ficam guardadas criptografadas neste computador.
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
          Gêneros, descrições, capas de consoles e sugestões. {link('https://dev.twitch.tv/console/apps', 'Criar o app na Twitch')}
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
    </>
  )
}

function PrivacySettings({ privacy, onPrivacy }: { privacy: PrivacyStatus; onPrivacy: (s: PrivacyStatus) => void }): React.JSX.Element {
  const [dialog, setDialog] = useState<'create' | 'change' | 'remove' | null>(null)
  return (
    <>
      <div className="setting-row">
        <div>
          <strong>
            Pasta de ocultos {privacy.hasPassword && <span className="pill ok">{privacy.locked ? 'trancada' : 'destrancada'}</span>}
          </strong>
          <p className="small muted">
            {privacy.hasPassword
              ? 'Jogos ocultos só aparecem depois de digitar a senha. A pasta tranca sozinha ao fechar o app ou após 10 minutos fora dele.'
              : 'Hoje os jogos ocultos só saem da grade principal; qualquer pessoa pode abrir a pasta Ocultos. Defina uma senha para protegê-la.'}
          </p>
        </div>
      </div>
      <div className="row wrap">
        {privacy.hasPassword ? (
          <>
            {!privacy.locked && (
              <button className="secondary" onClick={() => void window.api.lockHidden().then(onPrivacy)}>
                {Icon.lock} Trancar agora
              </button>
            )}
            <button className="secondary" onClick={() => setDialog('change')}>
              Trocar senha
            </button>
            <button className="secondary" onClick={() => setDialog('remove')}>
              Remover senha
            </button>
          </>
        ) : (
          <button className="primary" onClick={() => setDialog('create')}>
            Proteger com senha
          </button>
        )}
      </div>
      <p className="small muted">
        Para ocultar um jogo: botão direito no jogo → Ocultar, ou o ícone de olho no painel de detalhes. Jogos ocultos nunca
        aparecem no status do Discord.
      </p>
      {dialog && (
        <PasswordDialog
          mode={dialog}
          onClose={() => setDialog(null)}
          onDone={(s) => {
            onPrivacy(s)
            setDialog(null)
          }}
        />
      )}
    </>
  )
}

export function SettingsModal({ initialTab, privacy, onPrivacy, onClose }: Props): React.JSX.Element {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Diálogo de senha aberto por cima trata o próprio Esc.
      if (e.key === 'Escape' && document.querySelectorAll('.modal').length === 1) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal settings-modal" role="dialog" aria-label="Configurações">
        <header>
          <h2>Configurações</h2>
          <button className="panel-close static" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </header>

        <PillTabs<SettingsTab>
          label="Seções das configurações"
          className="settings-tabs"
          value={tab}
          onChange={setTab}
          items={[
            { id: 'aparencia', label: 'Aparência' },
            { id: 'capas', label: 'Contas' },
            { id: 'emuladores', label: 'Emuladores' },
            { id: 'saves', label: 'Saves' },
            { id: 'privacidade', label: 'Privacidade' },
            { id: 'integracoes', label: 'Discord' }
          ]}
        />

        <div className="settings-body" key={tab}>
          {tab === 'aparencia' && (
            <>
              <ThemePicker />
              <BigPictureSettings />
            </>
          )}
          {tab === 'capas' && (
            <>
              <KeysSettings />
              <SuggestionSettings />
            </>
          )}
          {tab === 'emuladores' && <EmulatorSettings />}
          {tab === 'saves' && <BackupSettings />}
          {tab === 'privacidade' && <PrivacySettings privacy={privacy} onPrivacy={onPrivacy} />}
          {tab === 'integracoes' && <DiscordSettings />}
        </div>
      </div>
    </div>
  )
}
