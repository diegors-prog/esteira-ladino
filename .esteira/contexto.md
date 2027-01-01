# Contexto do produto (para o PO e os especialistas)

## O que é

Uma **lista de tarefas** web, simples, feita para demonstrar a esteira (ideia → issue → proposta → PR). O app
existe para a esteira ter onde trabalhar: cada ideia pequena vira um PR revisável.

## Para quem

Uma pessoa usando no computador ou no celular, sem login. Ela cria tarefas, marca como concluída, desmarca e apaga.
A lista mostra as pendentes primeiro e, dentro de cada grupo, as mais novas primeiro.

## Como é feito

- Node 22, ESM, **zero dependências npm** (só a biblioteca padrão). Sem framework, sem bundler, sem banco.
- Camadas: domínio puro em `src/tarefas.js` (também carregado pelo navegador em `/dominio/tarefas.js`); repositório
  em `src/repositorio.js` (padrão Repository, com duas implementações trocáveis: memória e arquivo); servidor HTTP em
  `src/servidor.js`; tela em `public/`. Regra de negócio (validar título, ordenar) fica no domínio: a tela importa
  de `/dominio/tarefas.js`, sem duplicar a regra no `app.js`.
- Dados num arquivo JSON (`data/tarefas.json`), com escrita atômica. Nos testes, repositório em memória.
- API JSON em `/api/tarefas` (listar, criar, alterar, apagar) e tela em `public/`.
- Testes: domínio em `test/tarefas.test.js`; API em `test/api.test.js` (servidor na porta 0 com `RepositorioMemoria`,
  via `fetch`); arquivo novo de teste em `test/<nome>.test.js`. Cada mudança cobre o caminho feliz e pelo menos um
  caso de erro.
- Segurança: CSP `default-src 'self'` e os cabeçalhos de segurança do `src/servidor.js` (nada de `<script>` ou
  `<style>` inline, nem atributo `onclick`); corpo até 10 KB, e JSON inválido vira 400; estáticos por lista fechada,
  nunca um caminho vindo da URL; dado do usuário na tela só por `textContent` ou `createElement`; no disco, só
  `data/tarefas.json`, com escrita atômica e nenhum nome de arquivo vindo do usuário.
- Tela: todo controle com rótulo (`<label>` ou `aria-label`), foco visível, tudo operável pelo teclado, contraste
  mínimo de 4.5:1, alvo de toque de pelo menos 44 px e `aria-live` quando a lista muda. No celular, tela estreita
  sem rolagem horizontal. Sem biblioteca de UI.

## Restrições

- Nenhuma dependência nova, nem de desenvolvimento. Se a ideia só funciona com uma biblioteca, ela é recusada ou
  redesenhada sem a biblioteca.
- A CSP não é afrouxada (nada de script ou estilo inline, nada de CDN, fonte ou imagem externa).
- Dados antigos em `data/tarefas.json` continuam abrindo depois de qualquer mudança.
- Título de tarefa: de 1 a 120 caracteres, depois de tirar os espaços das pontas.
- Tudo em português do Brasil, inclusive mensagens de erro da API.
- A esteira não mexe no `package.json`, além dos caminhos que o núcleo protege sempre (`.github/`, `.esteira/`,
  `CLAUDE.md`, as pastas `.claude/` e os outros do `CONTRATO.md` do núcleo).

## Fora do escopo

- Login, contas, várias listas por pessoa, compartilhamento ou colaboração em tempo real.
- Banco de dados externo, nuvem, deploy, aplicativo nativo de celular.
- Notificações (e-mail, push, Telegram) a partir do app.
- Integração com serviços de terceiros ou qualquer chamada de rede para fora do próprio servidor.
- Mudanças na própria esteira (chamadores, configuração): são feitas à mão, por PR humano.

## Ideias que cabem (de propósito ficaram de fora do app)

Filtro de concluídas, editar o título, modo escuro, contador de pendentes, prazo com data. São bons exemplos de P e
M para testar a esteira.
