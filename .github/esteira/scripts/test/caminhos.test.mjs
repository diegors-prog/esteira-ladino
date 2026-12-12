import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { REGEX_REF, lerListaDeArquivos, motivoBranchAusente } from '../caminhos.mjs';
import { topoMudou } from '../ajuste.mjs';

describe('caminhos: motivo quando a branch não chegou ao GitHub', () => {
  it('sem saída do Claude: diz que nem o envio automático funcionou', () => {
    const m = motivoBranchAusente('feature/2-x', '');
    assert.match(m, /feature\/2-x não chegou ao GitHub, nem pelo envio automático/);
  });
  it('o Claude disse que não conseguiu: vale o resumo dele', () => {
    const saida = JSON.stringify({ status: 'nao_consegui', resumo: 'Os testes não rodam\nporque falta X.' });
    assert.equal(motivoBranchAusente('feature/2-x', saida), 'o Claude não conseguiu implementar: Os testes não rodam porque falta X.');
  });
  it('resumo com cara de segredo não vai para o comentário', () => {
    const saida = JSON.stringify({ status: 'nao_consegui', resumo: 'token ghp_abcdefghijklmnopqrstuvwxyz0123' });
    assert.match(motivoBranchAusente('feature/2-x', saida), /não chegou ao GitHub/);
  });
  it('status pronto não troca o motivo, e saída estragada não quebra', () => {
    assert.match(motivoBranchAusente('b', JSON.stringify({ status: 'pronto', resumo: 'feito' })), /não chegou ao GitHub/);
    assert.match(motivoBranchAusente('b', '{estragado'), /não chegou ao GitHub/);
  });
});

describe('caminhos: leitura da lista do git e nomes de branch', () => {
  it('lê a saída do git diff --name-only', () => {
    assert.deepEqual(lerListaDeArquivos('src/a.js\r\n.github/x.yml\n\n'), ['src/a.js', '.github/x.yml']);
    assert.deepEqual(lerListaDeArquivos(''), []);
  });
  it('branch válida não vira opção do git nem faixa de commits', () => {
    assert.match('main', REGEX_REF);
    assert.match('feature/12-filtro-de-concluidas', REGEX_REF);
    assert.doesNotMatch('--output=x', REGEX_REF);
    assert.doesNotMatch('main..HEAD', REGEX_REF);
    assert.doesNotMatch('feature/12 x', REGEX_REF);
    assert.doesNotMatch('', REGEX_REF);
  });
});

describe('ajuste: o topo da branch mudou?', () => {
  const a = 'a'.repeat(40);
  const b = 'b'.repeat(40);
  it('só com os dois sha conhecidos e diferentes', () => {
    assert.equal(topoMudou(a, b), true);
    assert.equal(topoMudou(a, a), false);
    assert.equal(topoMudou('', b), false);
    assert.equal(topoMudou(a, undefined), false);
  });
});
