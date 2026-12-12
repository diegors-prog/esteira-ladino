import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classificarErroPush, enviarObra } from '../enviar-obra.mjs';

const IDENTIDADE = ['-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false'];

function gitEm(dir) {
  return (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Repositório com remoto falso (bare) em pasta temporária, main enviada e a branch da obra criada. */
function montar(raiz, nome, branch = 'feature/2-contador') {
  const remoto = join(raiz, `${nome}-remoto.git`);
  const repo = join(raiz, nome);
  execFileSync('git', ['init', '--quiet', '--bare', remoto]);
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', repo]);
  const git = gitEm(repo);
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  git(['add', 'a.txt']);
  git([...IDENTIDADE, 'commit', '--quiet', '-m', 'inicio']);
  git(['remote', 'add', 'origin', remoto]);
  git(['push', '--quiet', 'origin', 'main']);
  git(['checkout', '--quiet', '-b', branch]);
  return { repo, remoto, git, gitRemoto: gitEm(remoto), branch };
}

function commitar(git, repo, arquivo, conteudo) {
  writeFileSync(join(repo, arquivo), conteudo);
  git(['add', arquivo]);
  git([...IDENTIDADE, 'commit', '--quiet', '-m', `muda ${arquivo}`]);
}

function topoRemoto(gitRemoto, branch) {
  try {
    return gitRemoto(['rev-parse', `refs/heads/${branch}`]);
  } catch {
    return '';
  }
}

describe('enviar-obra: o gancho envia a branch da obra', () => {
  let raiz;
  before(() => { raiz = mkdtempSync(join(tmpdir(), 'esteira-envio-')); });
  after(() => { rmSync(raiz, { recursive: true, force: true }); });

  it('sem ESTEIRA_OBRA_BRANCH não faz nada (sessão local, triagem)', () => {
    const chamadas = [];
    const r = enviarObra({ branch: '', gitFn: (a) => { chamadas.push(a); return ''; } });
    assert.equal(r.status, 'nao_se_aplica');
    assert.deepEqual(chamadas, []);
  });

  it('recusa branch inválida ou a própria base, sem tocar no git', () => {
    const chamadas = [];
    const gitFn = (a) => { chamadas.push(a); return ''; };
    for (const branch of ['main', 'master', 'producao', '--force', 'a..b', 'com espaço']) {
      assert.equal(enviarObra({ branch, base: 'producao', gitFn }).status, 'recusado', branch);
    }
    assert.deepEqual(chamadas, []);
  });

  it('envia os commits da obra', () => {
    const { repo, git, gitRemoto, branch } = montar(raiz, 'com-commits');
    commitar(git, repo, 'b.txt', 'b\n');
    const r = enviarObra({ branch, gitFn: git });
    assert.equal(r.status, 'enviado');
    assert.equal(topoRemoto(gitRemoto, branch), git(['rev-parse', 'HEAD']));
  });

  it('envia mesmo sem commit novo: a branch existir separa "não mudou nada" de "o envio falhou"', () => {
    const { git, gitRemoto, branch } = montar(raiz, 'sem-commits');
    assert.equal(enviarObra({ branch, gitFn: git }).status, 'enviado');
    assert.equal(topoRemoto(gitRemoto, branch), topoRemoto(gitRemoto, 'main'));
  });

  it('é idempotente: enviar de novo o mesmo topo dá certo', () => {
    const { repo, git, branch } = montar(raiz, 'duas-vezes');
    commitar(git, repo, 'c.txt', 'c\n');
    assert.equal(enviarObra({ branch, gitFn: git }).status, 'enviado');
    assert.equal(enviarObra({ branch, gitFn: git }).status, 'enviado');
  });

  it('não envia se o Claude saiu da branch da obra', () => {
    const { git, gitRemoto, branch } = montar(raiz, 'outra-branch');
    git(['checkout', '--quiet', 'main']);
    const r = enviarObra({ branch, gitFn: git });
    assert.equal(r.status, 'recusado');
    assert.equal(topoRemoto(gitRemoto, branch), '');
  });

  it('branch que mudou no GitHub: recusa sem force push e diz por quê, sem a saída do git', () => {
    const { repo, git, gitRemoto, branch } = montar(raiz, 'divergente');
    commitar(git, repo, 'd.txt', 'd\n');
    assert.equal(enviarObra({ branch, gitFn: git }).status, 'enviado');
    const topoAntes = topoRemoto(gitRemoto, branch);
    git(['reset', '--quiet', '--hard', 'HEAD~1']);
    commitar(git, repo, 'e.txt', 'e\n');
    const r = enviarObra({ branch, gitFn: git });
    assert.equal(r.status, 'falhou');
    assert.match(r.motivo, /mudou no GitHub/);
    assert.doesNotMatch(r.motivo, /remoto|\.git|To /);
    assert.equal(topoRemoto(gitRemoto, branch), topoAntes);
  });

  it('nenhum hook do repositório roda no envio', () => {
    const { repo, git, gitRemoto, branch } = montar(raiz, 'com-hook');
    const marca = join(raiz, 'hook-rodou');
    const hook = join(repo, '.git', 'hooks', 'pre-push');
    writeFileSync(hook, `#!/bin/sh\ntouch "${marca}"\nexit 1\n`);
    chmodSync(hook, 0o755);
    commitar(git, repo, 'f.txt', 'f\n');
    assert.equal(enviarObra({ branch, gitFn: git }).status, 'enviado');
    assert.equal(existsSync(marca), false);
    assert.equal(topoRemoto(gitRemoto, branch), git(['rev-parse', 'HEAD']));
  });
});

describe('enviar-obra: falha do git vira frase segura', () => {
  it('classifica os casos comuns', () => {
    assert.match(classificarErroPush('remote: error: GH013: Repository rule violations found'), /regras do repositório/);
    assert.match(classificarErroPush(' ! [rejected] HEAD -> feature/x (non-fast-forward)'), /mudou no GitHub/);
    assert.match(classificarErroPush('fatal: Authentication failed for https://github.com/o/r.git/'), /credencial/);
    assert.match(classificarErroPush("fatal: could not read Username for 'https://github.com'"), /credencial/);
    assert.match(classificarErroPush('remote: Permission to o/r.git denied to x. error: 403'), /credencial/);
    assert.match(classificarErroPush('fatal: unable to access: Could not resolve host: github.com'), /sem conexão/);
    assert.equal(classificarErroPush('algo estranho'), 'o envio da branch falhou');
    assert.equal(classificarErroPush(undefined), 'o envio da branch falhou');
  });
});
