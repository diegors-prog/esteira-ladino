import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { REGEX_REF, lerListaDeArquivos } from '../caminhos.mjs';
import { topoMudou } from '../ajuste.mjs';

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
