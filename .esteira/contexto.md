# Contexto do produto (para o PO e os especialistas)

## O que é

Uma **lista de tarefas** web, simples, feita para demonstrar a esteira (ideia → issue → proposta → PR). O app
existe para a esteira ter onde trabalhar: cada ideia pequena vira um PR revisável.

## Para quem

Uma pessoa usando no computador ou no celular, sem login. Ela cria tarefas, marca como concluída, desmarca e apaga.
A lista mostra as pendentes primeiro e, dentro de cada grupo, as mais novas primeiro.

## Como é feito

- Node 22, ESM, **zero dependências npm** (só a biblioteca padrão). Sem framework, sem bundler, sem banco.
- Domínio puro em `src/tarefas.js` (também carregado pelo navegador em `/dominio/tarefas.js`).
- Dados num arquivo JSON (`data/tarefas.json`), com escrita atômica. Nos testes, repositório em memória.
- API JSON em `/api/tarefas` (listar, criar, alterar, apagar) e tela em `public/`.
- Segurança: CSP `default-src 'self'`, corpo até 10 KB, estáticos por lista fechada, dado do usuário na tela só por
  `textContent`.

## Restrições

- Nenhuma dependência nova, nem de desenvolvimento. Se a ideia só funciona com uma biblioteca, ela é recusada ou
  redesenhada sem a biblioteca.
- A CSP não é afrouxada (nada de script ou estilo inline, nada de CDN, fonte ou imagem externa).
- Dados antigos em `data/tarefas.json` continuam abrindo depois de qualquer mudança.
- Título de tarefa: de 1 a 120 caracteres, depois de tirar os espaços das pontas.
- Tudo em português do Brasil, inclusive mensagens de erro da API.
- A esteira não mexe em `.github/**`, `.claude/**`, `.esteira/**`, `CLAUDE.md`, `package.json`, `.gitignore` nem `.mcp.json`.

## Fora do escopo

- Login, contas, várias listas por pessoa, compartilhamento ou colaboração em tempo real.
- Banco de dados externo, nuvem, deploy, aplicativo nativo de celular.
- Notificações (e-mail, push, Telegram) a partir do app.
- Integração com serviços de terceiros ou qualquer chamada de rede para fora do próprio servidor.
- Mudanças na própria esteira (workflows, scripts, configuração): são feitas à mão, por PR humano.

## Ideias que cabem (de propósito ficaram de fora do app)

Filtro de concluídas, editar o título, modo escuro, contador de pendentes, prazo com data. São bons exemplos de P e
M para testar a esteira.
