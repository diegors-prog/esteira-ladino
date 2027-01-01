# esteira-ladino

Demonstração da [esteira](https://github.com/diegors-prog/esteira): uma ideia mandada pelo celular vira issue, passa
por uma triagem automática (o Claude, com especialistas), é aprovada por uma pessoa e vira um pull request. Cada passo
avisa no Telegram. Revisão e merge continuam humanos.

O app onde a esteira trabalha é uma lista de tarefas simples (Node 22, zero dependências). Ele existe para a esteira
ter código de verdade para mudar.

A lógica e a segurança da esteira moram no núcleo, `diegors-prog/esteira`, fixado na versão
[v0.1.0](https://github.com/diegors-prog/esteira/releases/tag/v0.1.0). Aqui ficam só os chamadores
(`.github/workflows/esteira-*.yml`), a configuração (`.esteira/config.json`) e o contexto do produto
(`.esteira/contexto.md`).

## O fluxo

1. **Ideia.** Pelo Telegram (o assistente Ladino abre a issue), pelo formulário "Ideia" no app do GitHub ou pelo
   computador. A issue nasce com o label `esteira:ideia`.
2. **Triagem.** O Claude lê a issue e o código e classifica tamanho (P, M ou G) e tipo (feature ou fix). Se faltar
   algo que muda a solução, ele pergunta (`esteira:perguntas`); senão, escreve a proposta no corpo da issue
   (`esteira:proposta`). Ideias G voltam divididas em partes.
3. **Aprovado.** Você responde "aprovado" (ou pede ajustes, e a proposta é reescrita).
4. **PR.** A obra cria a branch `esteira/<n>-<assunto>` a partir da `main`, o Claude implementa, roda `npm test` e
   commita, e a esteira abre o PR com `Closes #<n>`. A issue vai para `esteira:pr-aberto`.
5. **Revisão.** Você revisa e faz o merge. Para pedir um ajuste, comente `@claude <pedido>` no PR ou na issue. Se a CI
   falhar numa branch da esteira, ela tenta corrigir uma vez.

Toda mensagem no Telegram começa com `🛠 Esteira · diegors-prog/esteira-ladino #<n> <título>` (ou `PR #<m>` num PR
sem issue). É assim que o Ladino sabe de qual issue é a conversa quando você responde citando a mensagem.

## Como usar

### Pelo Telegram (via Ladino)

Converse com o Ladino normalmente: "quero um filtro de concluídas na lista de tarefas". Ele abre a issue. Quando
chegar uma mensagem da esteira, responda citando ela: a resposta vira comentário na issue certa. Para aprovar, diga
"aprovado"; o Ladino mostra o resumo da proposta e pede confirmação antes. "Como está a esteira?" lista o que está
andando e o que espera você.

### Pelo app do GitHub (celular)

Em **Issues → New issue → Ideia**, preencha "O que você quer?" e, se quiser, "Por quê / para quem?". O ditado do
teclado funciona bem. Responda às perguntas e aprove comentando na própria issue.

### Pelo computador

Use o mesmo formulário no site, ou o `gh`:

```sh
gh issue create --title "[Ideia] contador de pendentes" --label esteira:ideia \
  --body "Mostrar quantas tarefas faltam no topo da lista."
```

Comandos nos comentários (o comentário precisa **começar** com o comando; maiúsculas, acento e pontuação nas pontas
não importam):

| comando | onde | efeito |
|---|---|---|
| `sim` | issue em perguntas | aceita todas as sugestões da triagem |
| `aprovado`, `aprovada`, `aprovo`, `pode implementar` | issue em proposta | manda implementar ("não aprovado" não conta) |
| `tentar de novo`, `tenta de novo` | issue pausada | retoma a etapa que parou |
| `@claude <pedido>` | PR da esteira, ou a issue em `esteira:pr-aberto` | ajusta o PR (pela issue, os testes também rodam) |

Só quem está em `.esteira/config.json` aciona a esteira. Comentário de outra pessoa é ignorado.

### Rodar o app localmente

```sh
npm test    # todos os testes (node --test)
npm start   # http://localhost:3000
```

## Configuração e segurança

Estão no núcleo: [INSTALAR.md](https://github.com/diegors-prog/esteira/blob/v0.1.0/INSTALAR.md) (o passo a passo,
com a App de envio, os segredos e o ruleset), [SEGURANCA.md](https://github.com/diegors-prog/esteira/blob/v0.1.0/SEGURANCA.md)
(o que protege o quê, e o que ainda depende de você) e
[CONTRATO.md](https://github.com/diegors-prog/esteira/blob/v0.1.0/CONTRATO.md) (os campos do config, os labels e os
avisos).

As correções do núcleo chegam como PR do Dependabot, que troca o commit nos 5 chamadores; o check `esteira-pin`
confere que é o commit de uma versão oficial. Para pausar tudo, crie a variável `ESTEIRA_DESLIGADA` com o valor
`true` em **Settings → Secrets and variables → Actions → Variables**.

## Ideias para testar

Estas ficaram de fora do app de propósito, para virarem pedidos:

- **Modo escuro** seguindo a preferência do sistema (P).
- **Filtro de concluídas**: mostrar todas, só pendentes ou só concluídas (M).
- **Editar o título** de uma tarefa (M).
- **Prazo com data**, com as atrasadas destacadas (M).

Para ver os outros caminhos: peça algo grande (ex.: "histórico de alterações com desfazer") e veja a divisão em
partes; peça algo fora do escopo (ex.: "login com conta e senha") e veja a recusa; aprove uma ideia que depende de
outra issue ainda aberta e veja o bloqueio.

## Onde fica cada coisa

```
src/, public/, test/         o app da lista de tarefas
.github/workflows/ci.yml     CI: testes e actionlint, no push
.github/workflows/esteira-*  os 5 chamadores do núcleo e o esteira-pin
.github/CODEOWNERS           você dono de todo arquivo (vale com o ruleset da main)
.github/dependabot.yml       PR de atualização do núcleo e das actions
.github/actionlint.yaml      ignora só o erro do `queue: max` no actionlint
.esteira/                    config.json (quem pode o quê) e contexto.md (o produto, para a triagem e as obras)
CLAUDE.md                    regras do repositório para o Claude
```
