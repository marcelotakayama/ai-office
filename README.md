# AI Office

Escritório virtual para encontrar conversas, skills, memórias e planos do Claude Code, ler o Obsidian e fazer pedidos às suas skills. Roda só nesta máquina.

## Rodar

Precisa do Node 22.18 ou mais novo.

```
npm install
npm start
```

Abra http://127.0.0.1:4317. Para incluir o vault do Obsidian, copie `config.exemplo.json` para `config.local.json` e ajuste o caminho do vault.

- **Andar:** WASD, setas ou clique. `E` abre o móvel próximo, `Esc` fecha o painel e a roda do mouse dá zoom.
- **Buscar:** `Ctrl+K`.

## Equipe

Cada skill sua é um funcionário na sala Equipe. Um pedido abre uma sessão do Claude Code instalado na máquina, chama a skill e usa o limite do seu plano.

- Ele lê a pasta de trabalho e o vault sem perguntar. Para gravar ou rodar comandos, pergunta antes, salvo o que suas configurações do Claude Code já liberam.
- "Sempre nesta conversa" vale só para aquela conversa.
- Sem projeto escolhido, trabalha em `~/AI Office`.

## Obsidian

A sala mostra o vault inteiro, só para leitura. Pastas ocultas, como `.obsidian`, ficam de fora.

## Desenvolver

- `npm run dev:api` e `npm run dev:web`, em dois terminais; abra http://127.0.0.1:5273
- `npm test` e `npm run tipos`

## Como funciona

- `server/`: lê `~/.claude`, mantém o índice e serve a API. Toda leitura passa por `server/acesso.ts`, que limita as pastas e recusa credenciais.
- `web/`: painéis em React e mapa em Phaser. `web/src/mapa/planta.ts` decide onde cada móvel fica.
- `server/equipe.ts`: sessões dos funcionários, pelo Claude Agent SDK. A lista de pedidos fica em `%LOCALAPPDATA%\ai-office\equipe.json`.
- `compartilhado/`: tipos da API e regra de quem é funcionário.
- O índice fica em `%LOCALAPPDATA%\ai-office\indice.db`. Contém o texto das conversas, com tokens reconhecíveis mascarados. Pode ser apagado com o app fechado: ele é refeito ao abrir.

Os chats do claude.ai ainda não aparecem: eles não ficam em `~/.claude`.

Arte: Kenney (www.kenney.nl), CC0. Detalhes em `web/public/arte/LICENCA.md`.
