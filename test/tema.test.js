import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

// Lê as variáveis --cor-* de um bloco de regras.
function variaveis(bloco) {
  const mapa = {};
  for (const [, nome, valor] of bloco.matchAll(/(--cor-[\w-]+)\s*:\s*([^;]+);/g)) {
    mapa[nome] = valor.trim();
  }
  return mapa;
}

function blocoRaiz(texto) {
  const m = texto.match(/:root\s*\{([^}]*)\}/);
  assert.ok(m, 'falta o bloco :root');
  return m[1];
}

function blocoEscuro() {
  const inicio = css.search(/@media\s*\(\s*prefers-color-scheme:\s*dark\s*\)/);
  assert.ok(inicio >= 0, 'falta o bloco @media (prefers-color-scheme: dark)');
  return blocoRaiz(css.slice(inicio));
}

const claro = variaveis(blocoRaiz(css));
const escuro = variaveis(blocoEscuro());

function luminancia(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `cor fora do formato #rrggbb: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('tema escuro', () => {
  it('declara color-scheme: light dark no :root', () => {
    assert.match(blocoRaiz(css), /color-scheme\s*:\s*light\s+dark\s*;/);
  });

  it('redefine no escuro toda variável de cor do :root', () => {
    assert.ok(Object.keys(claro).length > 0, 'o :root não tem variáveis de cor');
    for (const nome of Object.keys(claro)) {
      assert.ok(nome in escuro, `${nome} não é redefinida no tema escuro`);
    }
  });

  it('não deixa cor fixa fora das variáveis', () => {
    const semVariaveis = css.replace(/--cor-[\w-]+\s*:[^;]+;/g, '');
    assert.doesNotMatch(semVariaveis, /#[0-9a-f]{3,8}\b/i);
    assert.doesNotMatch(semVariaveis, /\b(white|black)\b/i);
  });

  it('campo de texto e tarefas usam a cor de superfície', () => {
    for (const seletor of ['input\\[type="text"\\]', '\\.tarefa']) {
      const m = css.match(new RegExp(`(?:^|\\n)${seletor}\\s*\\{([^}]*)\\}`));
      assert.ok(m, `regra ${seletor} não encontrada`);
      assert.match(m[1], /background:\s*var\(--cor-superficie\)/);
    }
  });

  it('no escuro, a borda dos cartões é mais clara e se destaca do fundo', () => {
    const m = css.match(/(?:^|\n)\.tarefa\s*\{([^}]*)\}/);
    assert.ok(m, 'regra .tarefa não encontrada');
    assert.match(m[1], /border:\s*1px solid var\(--cor-borda-tarefa\)/);
    assert.equal(claro['--cor-borda-tarefa'], claro['--cor-borda'], 'no claro a borda dos cartões não muda');
    assert.ok(
      luminancia(escuro['--cor-borda-tarefa']) > luminancia(escuro['--cor-borda']),
      'no escuro a borda dos cartões precisa ser mais clara que a borda comum',
    );
    for (const fundo of ['--cor-fundo', '--cor-superficie']) {
      const razao = contraste(escuro['--cor-borda-tarefa'], escuro[fundo]);
      assert.ok(razao >= 3, `--cor-borda-tarefa sobre ${fundo}: ${razao.toFixed(2)}:1`);
    }
  });

  for (const [tema, cores] of [['claro', claro], ['escuro', escuro]]) {
    it(`tem contraste mínimo de 4.5:1 no tema ${tema}`, () => {
      const pares = [
        ['--cor-texto', '--cor-fundo'],
        ['--cor-texto', '--cor-superficie'],
        ['--cor-suave', '--cor-fundo'],
        ['--cor-suave', '--cor-superficie'],
        ['--cor-erro', '--cor-fundo'],
        ['--cor-erro', '--cor-superficie'],
        ['--cor-texto-botao', '--cor-destaque'],
      ];
      for (const [frente, fundo] of pares) {
        const razao = contraste(cores[frente], cores[fundo]);
        assert.ok(razao >= 4.5, `${frente} sobre ${fundo}: ${razao.toFixed(2)}:1`);
      }
    });

    it(`mantém o foco visível (3:1) no tema ${tema}`, () => {
      for (const fundo of ['--cor-fundo', '--cor-superficie']) {
        const razao = contraste(cores['--cor-destaque'], cores[fundo]);
        assert.ok(razao >= 3, `--cor-destaque sobre ${fundo}: ${razao.toFixed(2)}:1`);
      }
    });
  }
});
