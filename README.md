# Biblioteca de Jogos

Uma biblioteca de jogos para Windows, no estilo da Steam, montada a partir de uma pasta local (`C:\Games`). Ela encontra os jogos de PC, GBA, Nintendo DS e Switch, abre cada um (direto ou no emulador certo), conta as horas jogadas e busca as capas na internet sozinha.

Feita em Electron + React + TypeScript. Os dados ficam todos no próprio computador.

## O que ela faz

- **Biblioteca:** grade de capas, separada por plataforma, ordenada pelo último jogado. Também ordena por nome, horas, nota ou data em que o jogo entrou.
- **Jogar:** um clique abre o jogo. Os de PC abrem pelo executável e as ROMs abrem no emulador. A biblioteca minimiza e volta quando o jogo fecha.
- **Horas e histórico:** cada sessão é registrada e dá para lançar à mão as horas jogadas antes do app.
- **Capas e informações:** vêm da Steam, do SteamGridDB, do libretro e do IGDB, sem precisar subir imagem.
- **Organização:**
  - filtros por gênero, tags próprias, favoritos e progresso (jogando, zerado, 100%);
  - nota de meia em meia estrela em cinco critérios: Jogabilidade, Diversão, Gráficos, Som e História;
  - pasta de ocultos protegida por senha.
- **Conquistas:**
  - conquistas da própria biblioteca, como horas, jogos zerados e sequência de semanas, com nível e metas anuais;
  - conquistas oficiais do **RetroAchievements** nos jogos de GBA e DS abertos pelo RetroArch.
- **Descobrir:** sugere jogos que você não tem, com base nos gêneros que você mais joga.
- **Backup de saves:** copia os saves de ROMs e de jogos de PC para `C:\Games\Backups de Saves` e restaura quando precisar. A localização dos saves de PC vem do manifesto do Ludusavi.
- **Modo tela cheia para controle:** interface no estilo Big Picture (F11 ou Start no controle).
- **Extras:** temas de cores, estatísticas e Discord Rich Presence ("Jogando X", com as conquistas do RetroAchievements nos jogos de GBA e DS).

## Como a pasta de jogos deve estar

```
C:\Games
├── <Jogo de PC>\           uma pasta por jogo; o app escolhe o executável (dá para trocar)
├── GBA\Jogos\*.gba
├── NDS\Jogos\*.nds         melonDS em NDS\Emulador\melonDS.exe
├── Switch\Jogos\*.nsp|xci  emulador em Emulador SW2\eglantine.exe
├── RetroArch\              RetroArch portátil (padrão para GBA e DS)
└── Backups de Saves\       criada pelo app
```

O mGBA é procurado em `GBA\mGBA\` e em `Program Files`. Os caminhos ficam em [src/main/config.ts](src/main/config.ts).

## Como rodar

Você vai precisar de Windows 10 ou 11 e do [Node.js](https://nodejs.org) 22 ou superior.

```bash
npm install
npm run dev      # abre o app em modo de desenvolvimento
npm run build    # gera a versão compilada em out/
npm start        # abre a versão compilada
npm run scan     # escaneia C:\Games e imprime um relatório (use -- --dry para não gravar)
```

## Chaves e contas (opcionais)

O app funciona sem nenhuma chave. Cada uma libera mais recursos, e todas são configuradas na engrenagem ⚙.

| Serviço | Para quê | Onde pegar |
|---|---|---|
| SteamGridDB | Capas de qualquer jogo | steamgriddb.com → Preferences → API |
| IGDB (Twitch) | Gêneros, descrições e sugestões do Descobrir | dev.twitch.tv/console/apps (Client ID + Secret) |
| RetroAchievements | Mostrar as conquistas no app | retroachievements.org → Settings → Keys (Web API Key) |
| Discord | "Jogando X" no perfil | discord.com/developers/applications (Application ID) |

As chaves são guardadas criptografadas pelo Windows (DPAPI). Para **ganhar** conquistas do RetroAchievements, entre com a mesma conta também dentro do RetroArch, em Configurações → Usuário → Contas.

## Controles

| Ação | Teclado | Controle |
|---|---|---|
| Navegar | Setas | D-pad ou analógico |
| Jogar | Enter | A |
| Detalhes | I | Y |
| Voltar | Esc | B |
| Trocar de plataforma | Q / E | LB / RB |
| Conquistas (tela cheia) | X | X |
| Avaliar e marcar (detalhes da tela cheia) | X | X |
| Modo tela cheia | F11 | Start |
| Buscar (↓ ou Enter vai para os resultados) | Ctrl+F | — |
| Menu do jogo | Shift+F10 ou botão direito | — |
| Lista de atalhos | ? | — |

## Onde ficam os dados

- **Banco de dados:** SQLite em `%APPDATA%\biblioteca-jogos\library.db`, com jogos, sessões, notas, tags e configurações.
- **Capas e cache:** em `%APPDATA%\biblioteca-jogos\media` e `app-cache`.
- **A pasta de jogos:** o app nunca altera `C:\Games`. A exceção é a pasta de backups de saves.
- **Jogos removidos:** um jogo que some do disco é marcado como ausente, não apagado, para não perder as horas e as notas.
- **Cópia de teste:** a variável `BIBLIOTECA_DATA_DIR` aponta o app para outra pasta de dados, sem mexer nos dados reais.

## Estrutura do código

```
src/
├── main/              processo principal (Node/Electron)
│   ├── scanner/       encontra jogos e executáveis em C:\Games
│   ├── db/            banco SQLite (node:sqlite), migrações e estatísticas
│   ├── metadata/      capas e informações (Steam, SteamGridDB, IGDB, libretro)
│   ├── saves/         localização e backup de saves (manifesto do Ludusavi)
│   ├── launcher.ts    abre jogos e conta o tempo de sessão
│   ├── achievements.ts       conquistas da biblioteca, nível e metas
│   ├── retroachievements.ts  leitura do RetroAchievements (hash da ROM igual ao do RetroArch)
│   ├── suggestions.ts        sugestões do Descobrir
│   ├── privacy.ts            senha da pasta de ocultos (hash scrypt)
│   └── discord.ts            Rich Presence
├── preload/           ponte segura entre a interface e o processo principal
├── renderer/          interface em React (biblioteca, painel, tela cheia, conquistas)
└── shared/types.ts    tipos usados pelos dois lados
```

## Limitações conhecidas

- **Só Windows:** os caminhos, a detecção de processos e a criptografia das chaves dependem dele.
- **Uma pasta raiz por vez:** a pasta é `C:\Games`, definida em `config.ts`.
- **Saves separados por emulador:** o que você joga no RetroArch não aparece no mGBA ou no melonDS, e o contrário também.
- **Não baixa jogos:** o app só organiza o que já está na pasta.

## Licença

[MIT](LICENSE): pode usar, copiar, modificar e distribuir, inclusive em projetos comerciais, desde que o aviso de copyright e a licença acompanhem as cópias. O software é oferecido sem garantia.
