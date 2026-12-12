// Invariantes dos workflows: o que quebrou ou expôs a esteira em 12/12/2026 não pode voltar sem a CI acusar.
// Leitura de texto (zero dependências, sem parser de YAML): procura passos pela linha "- name:" / "uses:".
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PASTA = '.github/workflows';
const ARQUIVOS = readdirSync(PASTA).filter((n) => n.endsWith('.yml')).sort();
const ler = (nome) => readFileSync(join(PASTA, nome), 'utf8');
const OBRAS = ['esteira-implementar.yml', 'esteira-ajustar.yml', 'esteira-corrigir-ci.yml'];
const PASSO_ISOLAMENTO = 'Prepara o isolamento dos subprocessos (bubblewrap)';

const recuo = (linha) => linha.match(/^ */)[0].length;
const ehInicioDePasso = (linha) => /^\s*- (name|uses|id|run|if):/.test(linha);

/** Linhas do passo que contém a linha `i` (do "- " de abertura até o próximo passo ou a próxima chave do job). */
function passoEm(linhas, i) {
  let ini = i;
  while (ini > 0 && !ehInicioDePasso(linhas[ini])) ini--;
  const nivel = recuo(linhas[ini]);
  let fim = ini + 1;
  while (fim < linhas.length) {
    const l = linhas[fim];
    if (l.trim() && recuo(l) <= nivel) break;
    fim++;
  }
  return linhas.slice(ini, fim);
}

/** Passos (listas de linhas) cujo texto casa com o teste. */
function passos(texto, casa) {
  const linhas = texto.split('\n');
  const vistos = new Set();
  const achados = [];
  linhas.forEach((l, i) => {
    if (!casa(l)) return;
    const passo = passoEm(linhas, i);
    const chave = passo.join('\n');
    if (!vistos.has(chave)) {
      vistos.add(chave);
      achados.push(passo);
    }
  });
  return achados;
}

/** Corpo do "run: |" de um passo, sem a indentação (para comparar cópias). */
function corpoDoRun(passo) {
  const i = passo.findIndex((l) => /^\s*run: \|\s*$/.test(l));
  if (i < 0) return '';
  return passo.slice(i + 1).map((l) => l.trim()).join('\n').trim();
}

describe('workflows: actions de terceiros fixadas', () => {
  it('toda action externa usa o SHA do commit (e a versão em comentário); imagem Docker usa o digest', () => {
    for (const nome of ARQUIVOS) {
      for (const linha of ler(nome).split('\n')) {
        const m = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/.exec(linha);
        if (!m || m[1].startsWith('./')) continue;
        if (m[1].startsWith('docker://')) {
          assert.match(m[1], /@sha256:[0-9a-f]{64}$/, `${nome}: ${m[1]}`);
        } else {
          assert.match(m[1], /@[0-9a-f]{40}$/, `${nome}: ${m[1]}`);
          assert.match(m[2], /#\s*v\d/, `${nome}: ${m[1]} sem a versão em comentário`);
        }
      }
    }
  });
});

describe('workflows: CI', () => {
  const ci = ler('ci.yml');
  const gatilhos = ci.split(/^jobs:/m)[0];
  it('não roda em pull_request (o run do PR aberto pelo GITHUB_TOKEN fica retido e pode travar os checks)', () => {
    assert.doesNotMatch(gatilhos, /^\s+pull_request(_target)?:/m);
  });
  it('roda no push das branches da esteira, das suas e do Dependabot', () => {
    for (const padrao of ['main', '"feature/**"', '"fix/**"', '"dependabot/**"']) {
      assert.match(gatilhos, new RegExp(`^\\s+- ${padrao.replace(/[*/]/g, (c) => `\\${c}`)}\\s*$`, 'm'), padrao);
    }
  });
  it('os checks exigidos no ruleset existem com o mesmo nome', () => {
    assert.match(ci, /^ {2}testes:$/m);
    assert.match(ci, /^ {2}actionlint:$/m);
  });
});

describe('workflows: token do app do Claude', () => {
  it('todo passo do claude-code-action pede o token com escopo (additional_permissions)', () => {
    let total = 0;
    for (const nome of ARQUIVOS) {
      for (const passo of passos(ler(nome), (l) => /uses:\s*anthropics\/claude-code-action@/.test(l))) {
        total++;
        assert.ok(passo.some((l) => /^\s+additional_permissions:/.test(l)),
          `${nome}: passo do Claude sem additional_permissions (o token sairia com todas as permissões)`);
      }
    }
    assert.equal(total, 4, 'esperava 4 passos do Claude (triagem, implementar, ajustar, corrigir-ci)');
  });
});

describe('workflows: nas obras, quem envia a branch é o gancho', () => {
  for (const nome of OBRAS) {
    it(nome, () => {
      const [passo] = passos(ler(nome), (l) => /uses:\s*anthropics\/claude-code-action@/.test(l));
      assert.ok(passo, 'passo do Claude não encontrado');
      const texto = passo.join('\n');
      for (const variavel of ['ESTEIRA_OBRA_BRANCH:', 'ESTEIRA_OBRA_BASE:', "CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1'"]) {
        assert.ok(texto.includes(variavel), `falta ${variavel} no env do passo do Claude`);
      }
      // Caminho ABSOLUTO para a cópia feita antes do Claude: o diretório da sessão segue os "cd" dele.
      const gancho = '"command":"node ${{ runner.temp }}/esteira-gancho/enviar-obra.mjs"';
      for (const evento of ['Stop', 'StopFailure']) {
        assert.ok(texto.includes(`"${evento}":[{"hooks":[{"type":"command",${gancho}`), `falta o gancho ${evento} por caminho absoluto`);
      }
      assert.doesNotMatch(texto, /"command":"node \.github/, 'o gancho não pode usar caminho relativo ao workspace');
      const linhas = ler(nome).split('\n');
      const iCopia = linhas.findIndex((l) => l.includes('- name: Copia o gancho de envio para fora do workspace'));
      const iClaude = linhas.findIndex((l) => /uses:\s*anthropics\/claude-code-action@/.test(l));
      assert.ok(iCopia >= 0 && iCopia < iClaude, 'a cópia do gancho tem de vir antes do passo do Claude');
      const permitidos = passo.find((l) => l.includes('--allowedTools')) ?? '';
      const negados = passo.find((l) => l.includes('--disallowedTools')) ?? '';
      assert.doesNotMatch(permitidos, /git push/, 'o Claude não pode ter permissão de push');
      assert.match(negados, /Bash\(git push \*\)/, 'push precisa estar negado ao Claude');
      assert.doesNotMatch(texto, /termine com `?git push/i, 'o prompt não pode mandar o Claude fazer push');
    });
  }
});

describe('workflows: isolamento obrigatório e igual em todo lugar', () => {
  const copias = [...OBRAS, 'ci.yml'].map((nome) => {
    const [passo] = passos(ler(nome), (l) => l.trim() === `- name: ${PASSO_ISOLAMENTO}`);
    return { nome, passo };
  });
  it('o passo existe nas três obras e na CI, sem continue-on-error', () => {
    for (const { nome, passo } of copias) {
      assert.ok(passo, `${nome}: passo de isolamento não encontrado`);
      assert.ok(!passo.some((l) => /continue-on-error/.test(l)), `${nome}: isolamento não pode ser opcional`);
      assert.match(corpoDoRun(passo), /bwrap --ro-bind \/ \/ --unshare-pid true/, `${nome}: falta a prova do bwrap`);
    }
  });
  it('os quatro blocos são iguais (a CI prova exatamente o que as obras rodam)', () => {
    const [primeiro, ...resto] = copias.map(({ passo }) => corpoDoRun(passo ?? []));
    for (const [i, corpo] of resto.entries()) assert.equal(corpo, primeiro, `${copias[i + 1].nome} difere de ${copias[0].nome}`);
  });
});

describe('workflows: triagem diz o motivo da falha', () => {
  it('lê o arquivo de execução e usa o motivo na pausa', () => {
    const tri = ler('esteira-triagem.yml');
    assert.match(tri, /node \.github\/esteira\/scripts\/diagnostico\.mjs/);
    assert.match(tri, /steps\.diagnostico\.outputs\.motivo/);
  });
});
