import { useEffect, useState } from 'react'
import { PLATFORM_LABELS, type EmulatorChoice, type EmulatorInfo, type RaAccount, type RaProfile } from '../../shared/types'
import { Toggle } from './controls'
import { PillTabs } from './motion'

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
  const [showRa, setShowRa] = useState(true)
  const [clientId, setClientId] = useState('')
  const [testing, setTesting] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    void window.api.getPref('discord.enabled').then((v) => setEnabled(v === '1'))
    void window.api.getPref('discord.clientId').then((v) => setClientId(v ?? ''))
    void window.api.getPref('discord.ra').then((v) => setShowRa(v !== '0'))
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
      {enabled && (
        <div className="setting-row">
          <div>
            <strong>Mostrar conquistas do RetroAchievements</strong>
            <p className="small muted">
              Nos jogos de GBA e DS reconhecidos, o status mostra quantas conquistas você tem, a medalha da última e um botão para a página do jogo
              no site. Atualiza a cada 3 minutos enquanto você joga.
            </p>
          </div>
          <Toggle
            label="Mostrar conquistas do RetroAchievements no Discord"
            checked={showRa}
            onChange={(v) => {
              setShowRa(v)
              void window.api.setPref('discord.ra', v ? '1' : '0').then(() => window.api.refreshDiscord())
            }}
          />
        </div>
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

const EMU_PLATFORM: Record<EmulatorInfo['platform'], string> = { gba: PLATFORM_LABELS.gba, nds: PLATFORM_LABELS.nds }

export function EmulatorSettings(): React.JSX.Element {
  const [list, setList] = useState<EmulatorInfo[] | null>(null)
  useEffect(() => {
    void window.api.getEmulators().then(setList)
  }, [])
  const anyRetroArch = list?.some((e) => e.retroarchFound) ?? false

  const choose = (e: EmulatorInfo, choice: EmulatorChoice): void => {
    setList((l) => l?.map((x) => (x.platform === e.platform ? { ...x, choice } : x)) ?? null)
    void window.api.setEmulator(e.platform, choice)
  }

  return (
    <>
      <h3 className="modal-section">Emulador de cada plataforma</h3>
      {list?.map((e) => (
        <div className="setting-row" key={e.platform}>
          <div>
            <strong>{EMU_PLATFORM[e.platform]}</strong>
            <p className="small muted">
              {!e.retroarchFound
                ? `RetroArch não encontrado em C:\\Games\\RetroArch. Os jogos abrem no ${e.nativeName}.`
                : e.choice === 'retroarch'
                  ? 'Abre no RetroArch, com RetroAchievements. Os saves ficam em C:\\Games\\RetroArch\\saves.'
                  : `Abre no ${e.nativeName}${e.nativeFound ? '' : ' (não encontrado)'}. Os saves ficam ao lado da ROM.`}
            </p>
          </div>
          {e.retroarchFound && (
            <PillTabs<EmulatorChoice>
              label={`Emulador de ${EMU_PLATFORM[e.platform]}`}
              className="emu-choice"
              value={e.choice}
              onChange={(c) => choose(e, c)}
              items={[
                { id: 'native', label: e.nativeName },
                { id: 'retroarch', label: 'RetroArch' }
              ]}
            />
          )}
        </div>
      ))}
      <p className="small muted">
        Os dois emuladores guardam saves separados: trocar de um para o outro não apaga nada, mas o progresso feito num não aparece no outro.
      </p>

      {anyRetroArch && <RetroAchievementsSettings />}
    </>
  )
}

const RA_SITE = 'https://retroachievements.org'

function RetroAchievementsSettings(): React.JSX.Element {
  const [account, setAccount] = useState<RaAccount | null>(null)
  const [user, setUser] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const [openErr, setOpenErr] = useState<string | null>(null)

  useEffect(() => {
    void window.api.raAccount().then((a) => {
      setAccount(a)
      setUser(a.user ?? '')
    })
  }, [])

  const link = (url: string, text: string): React.JSX.Element => (
    <a href={url} onClick={(e) => (e.preventDefault(), window.api.openExternal(url))}>
      {text}
    </a>
  )

  async function connect(disconnect = false): Promise<void> {
    setBusy(true)
    setMsg(null)
    const r = await window.api.raConnect(user, disconnect ? '' : key)
    setBusy(false)
    if (!r.ok) return setMsg({ text: r.error, error: true })
    setKey('')
    const p: RaProfile | null = r.value
    setAccount({ configured: !!p, user: p?.user ?? user })
    setMsg(p ? { text: `Conectado como ${p.user} · ${(p.softcorePoints + p.points).toLocaleString('pt-BR')} pontos.` } : { text: 'Desconectado. As conquistas deixam de aparecer no app.' })
  }

  return (
    <>
      <h3 className="modal-section">
        RetroAchievements <span className={account?.configured ? 'pill ok' : 'pill'}>{account?.configured ? 'conectado' : 'não conectado'}</span>
      </h3>
      <p className="small muted">
        São duas ligações com a mesma conta: o <b>RetroArch</b> desbloqueia as conquistas enquanto você joga, e o <b>app</b> lê o seu progresso
        para mostrar no painel de cada jogo, no modo tela cheia e na aba Conquistas.
      </p>
      <ol className="small emu-steps">
        <li>Crie uma conta gratuita em {link(RA_SITE, 'retroachievements.org')}.</li>
        <li>
          <b>No RetroArch:</b> abra pelo botão abaixo e vá em <b>Configurações → Usuário → Contas → RetroAchievements</b>. Entre com seu usuário e
          senha. O RetroArch guarda só um código de acesso, não a senha.
        </li>
        <li>
          <b>No app:</b> em {link(RA_SITE + '/controlpanel.php', 'Configurações do site')}, na seção <b>Keys</b>, copie a <b>Web API Key</b> e cole
          aqui com o seu usuário. Ela só permite ler dados, não entra na sua conta.
        </li>
      </ol>
      <div className="ra-form">
        <input placeholder="Seu usuário" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" spellCheck={false} />
        <input
          type="password"
          placeholder={account?.configured ? '•••••••• (chave salva; cole outra para trocar)' : 'Web API Key'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
        />
      </div>
      {msg && <p className={msg.error ? 'small err' : 'small ok'}>{msg.text}</p>}
      <div className="row end">
        <button className="secondary" onClick={() => window.api.openRetroArch().catch((e: Error) => setOpenErr(e.message))}>
          Abrir o RetroArch
        </button>
        {account?.configured && (
          <button className="secondary" disabled={busy} onClick={() => void connect(true)}>
            Desconectar
          </button>
        )}
        <button className="primary" disabled={busy || !user.trim() || !key.trim()} onClick={() => void connect()}>
          {busy ? 'Testando…' : 'Salvar e testar'}
        </button>
      </div>
      {openErr && <p className="small err">{openErr}</p>}
      <p className="small muted">
        No RetroArch, Start + Select no controle (ou F1 no teclado) abre o menu; em <b>Menu rápido → Conquistas</b> fica a lista do jogo aberto.
        O modo hardcore está desligado, então save states continuam liberados.
      </p>
    </>
  )
}
