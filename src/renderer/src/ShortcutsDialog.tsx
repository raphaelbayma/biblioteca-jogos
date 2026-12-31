import { Dialog } from './PrivacyDialogs'

const GROUPS: { title: string; rows: [keys: string[], what: string][] }[] = [
  {
    title: 'Biblioteca',
    rows: [
      [['Setas'], 'Mover entre os jogos'],
      [['Enter'], 'Jogar o jogo em foco'],
      [['I'], 'Abrir ou fechar os detalhes'],
      [['Esc'], 'Voltar (fecha os detalhes, sai do campo, limpa a busca)'],
      [['Q', 'E'], 'Plataforma anterior / próxima'],
      [['Ctrl', 'F'], 'Buscar'],
      [['↓'], 'Na busca: ir para os resultados'],
      [['Shift', 'F10'], 'Menu do jogo (como o botão direito)'],
      [['F11'], 'Modo tela cheia'],
      [['?'], 'Esta lista']
    ]
  },
  {
    title: 'Controle',
    rows: [
      [['D-pad'], 'Mover'],
      [['A'], 'Jogar'],
      [['Y'], 'Detalhes'],
      [['B'], 'Voltar'],
      [['LB', 'RB'], 'Plataforma'],
      [['X'], 'Tela cheia: conquistas; nos detalhes: avaliar e marcar'],
      [['Start'], 'Entrar ou sair da tela cheia']
    ]
  }
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <Dialog title="Atalhos" onClose={onClose} shake={0}>
      <div className="shortcuts">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            <dl>
              {g.rows.map(([keys, what]) => (
                <div key={what}>
                  <dt>
                    {keys.map((k, i) => (
                      <span key={k}>
                        {i > 0 && (keys.length === 2 && ['Q', 'LB'].includes(keys[0]!) ? ' / ' : ' + ')}
                        <kbd>{k}</kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
