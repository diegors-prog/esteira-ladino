# esteira-ladino

Repositório de demonstração da **esteira** (núcleo em `diegors-prog/esteira`): uma ideia vira issue, passa pela
triagem, é aprovada por uma pessoa e vira um pull request. O app onde a esteira trabalha é uma lista de tarefas
simples. Contexto de produto em `.esteira/contexto.md`.

Escreva em português do Brasil, com frases curtas. Identificadores em português quando for natural.

## Stack

- Node 22, ESM (`"type": "module"` no `package.json`).
- **Zero dependências npm.** Só a biblioteca padrão: `node:test`, `node:assert`, `node:http`, `node:fs`, `fetch`
  nativo. Não crie `package-lock.json`, não rode `npm install <pacote>`, não adicione `dependencies` nem
  `devDependencies`. Sem bundler, sem transpilador, sem framework.
- Front-end em HTML, CSS e JavaScript puros (módulos ES carregados direto pelo navegador).

## Estrutura

```
src/tarefas.js        domínio puro (sem imports de node: o navegador reaproveita via /dominio/tarefas.js)
src/repositorio.js    RepositorioMemoria e RepositorioArquivo (data/tarefas.json, escrita atômica) — mesma interface
src/servidor.js       criarServidor({ repositorio }): estáticos por lista fechada + API JSON /api/tarefas
src/index.js          sobe na PORT (padrão 3000) com RepositorioArquivo
public/               index.html, app.js, style.css
test/                 tarefas.test.js, api.test.js (servidor na porta 0 com RepositorioMemoria)
.esteira/             config.json e contexto.md da esteira
.github/              CI e os chamadores da esteira
```

Regras do código:

- `src/tarefas.js` não importa nada de `node:`. Relógio e gerador de id são injetados (testável).
- Toda mudança na interface do repositório vale para as **duas** implementações (memória e arquivo).
- Dados antigos em `data/tarefas.json` precisam continuar abrindo depois da mudança (campo novo → valor padrão).
- Erros da API sempre no formato `{ "erro": "..." }`. Corpo de requisição até 10 KB.
- Arquivo estático novo só é servido se entrar na lista fechada do `src/servidor.js`.
- A CSP é `default-src 'self'`: nada de script ou estilo inline, nada de CDN. Não afrouxe a CSP.
- No navegador, dado do usuário entra na página por `textContent`, nunca por `innerHTML`.

## Comandos

- `npm test` — roda todos os testes (`node --test`). Precisa passar antes de qualquer commit.
- `npm start` — sobe o app em http://localhost:3000.

## Commits

- **Nunca** trabalhe, commite ou faça push na `main`.
- Commits pequenos, em Conventional Commits em português, citando a issue:
  `feat: adiciona filtro de concluídas (#12)`, `fix: corrige ordenação por data (#15)`, `test: cobre título vazio (#12)`.
- Proibido: `git push --force` (e variações), `git merge`, `git rebase`, `git reset --hard`, `--no-verify`,
  `--amend` em commit já enviado.

<!-- esteira:inicio -->
## Esteira

Este repositório usa a esteira (diegors-prog/esteira): uma ideia vira issue, a issue vira proposta, e a proposta
aprovada vira um PR feito pelo Claude no GitHub Actions. Revisar e aprovar o PR é sempre de uma pessoa.

- O que a esteira não deixa uma obra tocar: `.github/`, `.esteira/`, `CLAUDE.md`, `AGENTS.md`, as pastas `.claude/`
  e os caminhos.protegidos do `.esteira/config.json`. Mudanças nesses caminhos são feitas à mão, num PR seu.
- As branches da esteira são `esteira/<número da issue>-<assunto>`. Não use esse prefixo nas suas branches.
- O contexto do produto está em `.esteira/contexto.md`.
<!-- esteira:fim -->
