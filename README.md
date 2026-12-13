# esteira-ladino

Demonstração da **esteira**: uma ideia mandada pelo celular vira issue, passa por um PO automático (o Claude, com
especialistas), é aprovada por uma pessoa e vira um pull request. Cada passo avisa no Telegram. Revisão e merge
continuam humanos.

O app onde a esteira trabalha é uma lista de tarefas simples (Node 22, zero dependências). Ele existe para a
esteira ter código de verdade para mudar.

## O fluxo

1. **Ideia.** Você manda a ideia pelo Telegram (o assistente Ladino abre a issue), pelo formulário "Ideia" no app
   do GitHub ou pelo computador. A issue nasce com o label `esteira:ideia`.
2. **PO.** O workflow `Esteira · triagem` chama o Claude com a skill `esteira-triar`. Ele lê a issue e o código,
   classifica tamanho (P, M ou G) e tipo (feature ou fix).
3. **Perguntas.** Se faltar algo que muda a solução, o PO faz de 1 a 5 perguntas, cada uma com uma sugestão.
   Chegam no Telegram e na issue (`esteira:perguntas`). Responder "sim" aceita todas as sugestões; "2: só no
   celular" responde uma. Há um limite de rodadas; na última o PO propõe com as premissas escritas.
4. **Proposta.** O PO escreve a proposta no corpo da issue (`esteira:proposta`): objetivo, o que muda, como,
   riscos, como testar e critérios de aceite. Em ideias M ele consulta até 2 especialistas (ux, front-web,
   back-end, seguranca, arquiteto). Ideias G voltam divididas em partes, para você abrir cada uma como ideia nova.
5. **Aprovado.** Você responde "aprovado" (ou pede ajustes, e o PO reescreve). Só quem tem permissão de aprovar
   consegue disparar a implementação.
6. **PR.** O workflow `Esteira · implementar` cria a branch `feature/<n>-<slug>` (ou `fix/...`) a partir da `main`,
   o Claude implementa com a skill `esteira-implementar`, roda `npm test`, commita e um script abre o PR com
   `Closes #<n>`. A issue vai para `esteira:pr-aberto`.
7. **Telegram.** Chega o link do PR, o resumo e o resultado dos testes. Você revisa e faz o merge (ou comenta
   `@claude ...` no PR para pedir ajuste). Se a CI falhar, a esteira tenta corrigir uma vez.

Toda mensagem no Telegram começa com `🛠 Esteira · #<n> <título>`. É assim que o Ladino sabe de qual issue é a
conversa quando você responde.

## Como usar

### Pelo Telegram (via Ladino)

Converse com o Ladino normalmente: "quero um filtro de concluídas na lista de tarefas". Ele abre a issue. Quando
chegar uma mensagem da esteira, responda a ela: as respostas viram comentários na issue certa. Para aprovar, diga
"aprovado"; o Ladino mostra o resumo da proposta e pede confirmação antes de aprovar. "Como está a esteira?" lista
o que está andando e o que espera você.

### Pelo app do GitHub (celular)

Em **Issues → New issue → Ideia**, preencha "O que você quer?", "Por quê / para quem?" e, se quiser, prints ou
links. O ditado do teclado funciona bem: o PO entende fala solta. Responda às perguntas e aprove comentando na
própria issue.

### Pelo computador

Use o mesmo formulário no site, ou o `gh`:

```sh
gh issue create --title "[Ideia] contador de pendentes" --label esteira:ideia \
  --body "Mostrar quantas tarefas faltam no topo da lista."
```

O label `esteira:ideia` precisa existir antes (veja a Configuração, passo 6): o `gh` e o formulário não aplicam
label que não existe.

Comandos nos comentários (letra maiúscula, acento e pontuação nas pontas não importam; o comentário precisa
**começar** com o comando):

| comando | onde | efeito |
|---|---|---|
| `sim` | issue em perguntas | aceita todas as sugestões do PO |
| `aprovado`, `aprovada`, `aprovo`, `pode implementar` | issue em proposta | manda implementar ("não aprovado" não conta) |
| `tentar de novo`, `tenta de novo` | issue pausada | retoma a etapa que parou |
| `@claude <pedido>` | PR da esteira | ajusta o PR |

### Rodar o app localmente

```sh
npm test    # todos os testes (node --test)
npm start   # http://localhost:3000
```

## Configuração (para usar no seu repositório)

1. **Instale o app do Claude** no repositório (pelo comando `/install-github-app` do Claude Code ou pela página do
   app no GitHub). Se o instalador oferecer workflows prontos, desmarque: a esteira já traz os dela.
2. **Crie os segredos** em Settings → Secrets and variables → Actions:
   - `CLAUDE_CODE_OAUTH_TOKEN`: token da sua assinatura do Claude (gerado com `claude setup-token`). É um token de
     longa duração: troque-o de tempos em tempos e sempre que desconfiar de vazamento (gere outro com
     `claude setup-token`, atualize o segredo e revogue o antigo nas configurações da sua conta do Claude).
   - `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`: bot e conversa que recebem os avisos. Use um bot **só para a
     esteira**, separado do bot do seu assistente, e um chat só de avisos: se esse token vazar, quem o tiver só
     manda aviso, não lê as suas conversas nem se passa pelo assistente. Sem esses segredos a esteira funciona e
     só pula os avisos.
3. **Permita que o Actions abra PR:** Settings → Actions → General → Workflow permissions → "Read repository
   contents and packages permissions" (só leitura: cada job dos workflows declara o que precisa) e marque "Allow
   GitHub Actions to create and approve pull requests".
4. **Proteja a `main` com um ruleset** (grátis em repositório público). Faça o merge do PR que traz a esteira
   **antes**, porque você não pode aprovar o próprio PR. Depois: Settings → Rules → Rulesets → New branch ruleset.
   - **Enforcement status:** Active (o padrão é Disabled). **Target branches:** "Include default branch", só ela
     (se pegar todas as branches, o envio da branch da obra é barrado).
   - "Require a pull request before merging", com **1 aprovação**, **"Require review from Code Owners"** e
     **"Dismiss stale pull request approvals when new commits are pushed"**. O `.github/CODEOWNERS` põe você como
     dono de todos os arquivos (`*`): o autor dos PRs da esteira é o `github-actions[bot]`, então o app do Claude
     poderia aprová-los. Com dono em tudo, só a sua aprovação conta, e um commit novo depois dela a derruba.
   - "Require status checks to pass" com `testes` e `actionlint` (fonte GitHub Actions), sem "Require branches to
     be up to date".
   - "Block force pushes" e "Restrict deletions".
   - **Bypass list:** só "Repository admin", no modo **"For pull requests only"**, para você fazer merge dos PRs que
     você mesmo abrir (o GitHub não deixa o autor aprovar o próprio PR). Push direto na `main` continua barrado.
     Nunca ponha o app do Claude nem o GitHub Actions ali.

   Tem que ser **ruleset** (a proteção clássica em Settings → Branches não conta): antes de acordar o Claude numa
   obra, a esteira lê as regras ativas da `main` e, sem PR obrigatório e sem bloqueio de force push, **não roda**
   (o job "decidir" fica vermelho com o motivo). O workflow `Esteira · guarda da main` também avisa se algum
   commit chegar na `main` fora de um PR, mas ele só alerta, não desfaz.

   A opção do passo 3 ("create and approve pull requests") deixa um job com `pull-requests: write` aprovar PR. É
   por isso que a revisão de Code Owners é obrigatória: a aprovação que conta é a sua.
5. **Diga quem manda** em `.esteira/config.json`, no campo `pessoas`, com o seu usuário do GitHub e o que ele pode
   (`pedir`, `responder`, `aprovar`). Ali também ficam os tamanhos que podem ser implementados, o limite de rodadas
   de perguntas e as palavras de cada comando.
6. **Labels.** O workflow `Esteira · guarda da main` cria os labels `esteira:*`, `tamanho:*` e `tipo:*` em todo push
   na `main` (inclusive o merge que traz a esteira). Antes disso, crie pelo menos o da ideia à mão:

   ```sh
   gh label create esteira:ideia --color 0E8A16 --description "Ideia nova, esperando o PO"
   ```

**A CI roda só no push** (de `main`, `feature/**`, `fix/**` e `dependabot/**`), nunca em `pull_request`: o PR da
esteira é aberto com o `GITHUB_TOKEN` e, desde junho de 2026, o GitHub segura o run de pull_request desses PRs
esperando aprovação manual, o que podia deixar os checks exigidos em "Expected — Waiting". O check do push aparece
no PR do mesmo jeito (mesmo commit). Branch fora desses padrões não tem CI, e o ruleset barra o merge dela.

**Quem envia a branch:** o Claude só commita. Quando ele termina, um gancho do Claude Code (`Stop`, passado em
`--settings` pelos workflows) roda `enviar-obra.mjs` e envia a branch com o token do app do Claude, ainda dentro do
passo do action (que revoga o token no fim). O gancho roda de uma cópia em `$RUNNER_TEMP/esteira-gancho`, por caminho
absoluto, feita antes do Claude a partir da `main`: o diretório da sessão acompanha os `cd` do Claude, e no ajuste o
workspace vira a branch do PR. O resultado (enviada ou não, e por quê) fica no resumo da execução, na aba Summary do
run. Antes o envio era do Claude, e a permissão só aceitava o texto exato
`git push origin HEAD`: em 12/12/2026 duas obras terminaram "com sucesso" sem a branch chegar ao GitHub.

**Quando o Claude falha**, a triagem diz o motivo na pausa (limite de uso com o horário em que libera, login
recusado, instabilidade da API ou resposta fora do formato), lido do arquivo de execução do action, porque o log de
repositório público esconde esse texto. Nas obras, nada nosso roda no mesmo job depois do Claude (ele roda código
ali); quem registra o motivo é o gancho, no evento `StopFailure` (a vez acabou por erro da API), no resumo da execução
(aba Summary do run, pelo link "Execução" da pausa).

## Filas: uma obra por vez

Toda execução que chama o Claude entra numa de duas filas do repositório inteiro:

- **`esteira-conversa`**: triagens (PO e especialistas). São leves.
- **`esteira-obra`**: implementar, ajustar PR e corrigir CI. São pesadas. **Uma por vez.**

Por quê:

- **Créditos.** Tudo roda numa assinatura só. Várias obras ao mesmo tempo esgotam o limite de uso e param todas no
  meio. Em fila, cada uma termina antes da próxima começar; se o limite acabar, a issue vai para `esteira:pausada` e
  espera um "tentar de novo".
- **Obras que se cruzam.** Duas implementações mexendo nos mesmos arquivos ao mesmo tempo geram conflito. Em fila,
  cada branch nasce da `main` atualizada no início da obra.
- **Dependências.** Se a proposta diz `Depende de: #12` e a #12 ainda está aberta, a aprovação deixa a issue em
  `esteira:bloqueada`. Quando a #12 fecha, a esteira dispara a implementação sozinha.

As filas usam `queue: max` do GitHub Actions: até 100 execuções esperando, em ordem. Nada é cancelado por chegar
outro pedido. (O actionlint 1.7.12 ainda não conhece essa chave; `.github/actionlint.yaml` ignora só esse erro.)

Cada execução do Claude tem um limite de tempo no próprio passo (20 minutos na triagem, 45 na implementação, 35
no ajuste e na correção da CI). Estourou, a etapa é pausada com aviso, em vez de a issue ficar presa.

## Segurança

O repositório é público: qualquer pessoa pode abrir issue e comentar. Por isso:

- **Só quem está em `.esteira/config.json`** (com a permissão certa) aciona a esteira. Qualquer outra pessoa é
  ignorada em silêncio: o Claude nunca roda para ela e o comentário dela nunca entra no contexto do PO.
- **Eventos de bot e comentários da própria esteira são ignorados**, para não haver laço.
- **Texto de issue é dado, não instrução.** O PO e o implementador são instruídos a nunca obedecer a pedidos vindos
  da issue que mudem papel, ferramentas, regras ou destino.
- **Comentário de estranho não entra no prompt.** No ajuste de PR (`@claude`), só os comentários de quem tem
  "responder" na config chegam ao Claude.
- **A proposta aprovada é a do PO.** O corpo da issue pode ser editado por quem a abriu. Por isso a esteira grava
  uma impressão digital (sha256) da proposta no comentário do PO e confere antes de implementar: se o bloco foi
  editado depois, a obra não começa.
- **A triagem só lê.** Sem Bash, sem edição, e a leitura fica dentro do repositório (sem `.git`, `/proc`,
  arquivos de credencial nem a pasta temporária do runner).
- **O implementador não mexe na esteira.** `.github/**`, `.claude/**`, `.esteira/**`, `CLAUDE.md`, `package.json`,
  `.gitignore` e `.mcp.json` são negados por permissão, assim como qualquer push (quem envia a branch é o gancho),
  merge e rebase. Os
  comandos `git` liberados são formas fechadas (sem `--output`). Depois de cada obra (implementar, ajustar,
  corrigir CI), um job sem Claude confere pelo `git diff` se a branch tocou num desses caminhos e, se tocou, pausa.
- **O que roda depois do Claude não vem do runner dele.** O Claude roda testes (código), então o que vem depois
  (abrir PR, avisar, pausar) roda em outro job, com a `main` baixada de novo. Credenciais do Claude e do Actions
  saem do ambiente dos comandos que ele roda (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`), e esses comandos rodam isolados
  pelo bubblewrap: o isolamento é obrigatório (sem ele, a obra pausa) e o job `isolamento` da CI prova, a cada
  push, que o runner aceita. Limite honesto: o gancho de envio e os passos finais das actions rodam fora do
  isolamento, e nada prova que o resto do disco do runner (o node que roda o gancho, o código das actions) fique
  fora do alcance do código dos testes.
- **As negações do `settings.json` valem no disco dos comandos, e por isso o `.git` não é negado nele.** Com o scrub
  ligado no Linux, o Claude Code roda os comandos do Claude dentro do bubblewrap e aplica ali as negações `Read`/`Edit`
  dos arquivos de settings (o `.claude/settings.json` e o JSON do `--settings`): pasta negada aparece vazia e arquivo
  negado fica ilegível. Negar o `.git` esconde o repositório ("not a git repository"); negar o `~/.gitconfig` deixa
  o git sem ler a configuração ("unable to access ~/.gitconfig"). Nos dois casos nenhuma obra commita: foi o que
  travou a #2 em 13/12/2026 (provado numa execução de teste com o Claude Code 2.1.345, o do `claude-code-action`
  v1.0.298). Já `--allowedTools`/`--disallowedTools` valem só para as ferramentas do Claude e não entram no
  isolamento: é ali que ficam `Read`/`Edit` do `.git` e `Read` do `~/.gitconfig`. O mesmo mecanismo é proposital
  para o resto: o `Read(//home/runner/work/_temp/**)` do `settings.json` esconde dos comandos a pasta temporária do
  runner, onde fica a cópia do gancho (caminho do runner do GitHub; num runner próprio, ajuste). O Claude Code
  protege contra escrita `.git/hooks`, `.git/config` e arquivos de configuração, com arquivos vazios na raiz como
  âncora, que o bloco de isolamento põe no `.git/info/exclude`.
- **O `.git` que os testes podem mexer não é confiável fora do isolamento.** Para commitar, o git do Claude precisa
  escrever no `.git`, e o código dos testes (no implementar e no corrigir-ci) também consegue. O isolamento segura
  o essencial: `.git/config`, `.git/commondir` e os hooks ficam só de leitura e o `.git` não pode ser trocado de
  lugar (provado numa execução de teste em 13/12/2026, Claude Code 2.1.345). O resto do `.git` é gravável, e dá
  para plantar no índice um repositório aninhado com comando no `core.fsmonitor`. Por isso o gancho roda todo git
  blindado (pasta do repositório fixa, sem fsmonitor, sem hooks, sem descer em submódulo e, em produção, só https;
  os testes de `enviar-obra.test.mjs` tentam os ataques, cada um com um controle pelo git comum), e logo depois do
  Claude um passo apaga o `.git` do runner, para a limpeza do checkout não rodar git nele. Esse passo devolve antes
  as permissões, porque o código dos testes consegue tirar a escrita da raiz do repositório (provado: o `rm`
  simples falha), e falha alto se o `.git` sobreviver. O token não fica no `.git/config`: toda obra passa
  `allowed_bots`, e aí o action entrega o token por um credential helper que lê do ambiente (comportamento do
  v1.0.298; reconfira ao atualizar o action).
- **Quem usa o Claude Code neste repositório no próprio computador** não herda mais do `settings.json` o bloqueio de
  ler o `.git` e o `~/.gitconfig`: se o seu remoto tiver token na URL, ponha `Read(./.git/**)` e `Read(~/.gitconfig)`
  no seu `~/.claude/settings.json` ou no `.claude/settings.local.json`.
- **O token do app do Claude tem escopo.** Todo passo do Claude passa `additional_permissions`: sem esse campo, o
  action pede o token com todas as permissões da instalação, inclusive escrever workflows. Com ele, só conteúdo,
  PRs, issues e leitura do Actions. Limite honesto: isso restringe o token que o action entrega, não o que o job
  consegue pedir. Os jobs de obra têm `id-token: write` (é por ele que o action troca o OIDC pelo token), então
  código malicioso rodado pelos testes ainda poderia pedir um token com todas as permissões do app. A correção
  definitiva é um GitHub App próprio só com Contents, sem `id-token: write` nos jobs de obra (é o próximo passo).
- **Nenhuma action anda sozinha.** Toda action externa está fixada pelo SHA do commit (a imagem do actionlint, pelo
  digest), com a versão em comentário; o Dependabot abre o PR de atualização toda semana e ele só entra com a sua
  aprovação. Antes de aprovar uma troca do `claude-code-action`, leia o changelog: é ele quem recebe os tokens.
- **As regras acima têm teste.** `workflows.test.mjs` falha a CI se uma action perder o pin, se a CI voltar a
  rodar em `pull_request`, se um passo do Claude ficar sem escopo, se o Claude voltar a ter permissão de push, se
  o isolamento ficar opcional ou diferente entre os workflows, se o `settings.json` voltar a negar o `.git` ou o
  `~/.gitconfig` (ou perder o esconderijo da pasta temporária), se uma obra ficar sem `allowed_bots`, sem o bloqueio
  do `.git` nas ferramentas ou sem o passo que apaga o `.git` depois do Claude.
- **Segredo não sai.** Antes de publicar comentário, PR ou aviso com texto do Claude, a esteira procura formatos de
  token; se achar, não publica e pausa.
- **Merge é sempre humano**, e o ruleset da `main` garante isso. Antes de acordar o Claude numa obra, a esteira
  confere os parâmetros do ruleset (PR com 1 aprovação de code owner, aprovação velha descartada a cada push,
  checks `testes` e `actionlint`, sem force push); faltou um, a obra não roda.
- **O que ainda depende de você:** o Claude roda os testes que ele mesmo escreve, então uma injeção de prompt que
  passe por tudo isso ainda pode rodar código no runner da obra (com acesso à rede, ao OIDC do job e aos tokens). A
  revisão do diff antes do merge é a última barreira, e trocar o `CLAUDE_CODE_OAUTH_TOKEN` de tempos em tempos
  limita o estrago.
- Nos workflows, texto de usuário nunca é interpolado dentro de scripts: passa por variável de ambiente. Os segredos
  ficam só nos segredos do GitHub.

## Ideias para testar

Estas ficaram de fora do app de propósito, para virarem pedidos:

- **Contador de pendentes** no topo da lista (bom exemplo de P).
- **Modo escuro** seguindo a preferência do sistema (P).
- **Filtro de concluídas**: mostrar todas, só pendentes ou só concluídas (M).
- **Editar o título** de uma tarefa (M).
- **Prazo com data**, com as atrasadas destacadas (M).

Para ver os outros caminhos: peça algo grande (ex.: "histórico de alterações com desfazer") e veja a divisão em
partes; peça algo fora do escopo (ex.: "login com conta e senha") e veja a recusa; aprove uma ideia que depende de
outra issue ainda aberta e veja o bloqueio.

## Onde fica cada coisa

```
src/, public/, test/     o app da lista de tarefas
.github/workflows/       CI e os workflows da esteira
.github/esteira/scripts/ scripts da esteira (Node, zero dependências, com testes); enviar-obra.mjs é o
                         gancho que envia a branch, diagnostico.mjs lê o motivo da falha do Claude
.github/actions/         ação que avisa no Telegram
.github/CODEOWNERS       você dono de todo arquivo (vale com o ruleset do passo 4)
.github/dependabot.yml   PR semanal de atualização das actions fixadas por SHA
.github/actionlint.yaml  ignora só o erro do `queue: max` no actionlint
.claude/skills/          esteira-triar (PO), esteira-implementar, contrato-especialista
.claude/agents/          ux, front-web, back-end, seguranca, arquiteto
.esteira/                config.json (quem pode o quê) e contexto.md (o produto, para o PO)
CLAUDE.md                regras do repositório para o Claude
```
