import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ErroDeValidacao,
  TITULO_MAX,
  alternarConclusao,
  contarConcluidas,
  contarPendentes,
  criarTarefa,
  ordenar,
  textoPendentes,
  tituloDaAba,
  validarTitulo,
} from '../src/tarefas.js';

const relogioFixo = () => new Date('2026-01-10T12:00:00.000Z');

describe('validarTitulo', () => {
  it('aceita título normal e tira os espaços das pontas', () => {
    assert.deepEqual(validarTitulo('  Comprar pão  '), { ok: true, titulo: 'Comprar pão' });
  });

  it('recusa título vazio ou só com espaços', () => {
    assert.equal(validarTitulo('').ok, false);
    assert.equal(validarTitulo('   \n\t ').ok, false);
  });

  it('recusa o que não é texto', () => {
    for (const valor of [undefined, null, 42, {}, ['a']]) {
      const resultado = validarTitulo(valor);
      assert.equal(resultado.ok, false, `deveria recusar ${JSON.stringify(valor)}`);
      assert.equal(typeof resultado.erro, 'string');
    }
  });

  it('aceita exatamente 120 caracteres e recusa 121', () => {
    assert.equal(TITULO_MAX, 120);
    assert.equal(validarTitulo('a'.repeat(120)).ok, true);
    const longo = validarTitulo('a'.repeat(121));
    assert.equal(longo.ok, false);
    assert.match(longo.erro, /120/);
  });

  it('conta emoji como um caractere', () => {
    assert.equal(validarTitulo('🎉'.repeat(120)).ok, true);
    assert.equal(validarTitulo('🎉'.repeat(121)).ok, false);
  });

  it('o limite vale depois do trim', () => {
    assert.equal(validarTitulo(`   ${'a'.repeat(120)}   `).ok, true);
  });
});

describe('criarTarefa', () => {
  it('usa o gerador de id e o relógio injetados', () => {
    const tarefa = criarTarefa('  Ler um livro ', { gerarId: () => 'id-1', agora: relogioFixo });
    assert.deepEqual(tarefa, {
      id: 'id-1',
      titulo: 'Ler um livro',
      concluida: false,
      criadaEm: '2026-01-10T12:00:00.000Z',
    });
  });

  it('sem injeção, gera um id texto e a data atual', () => {
    const tarefa = criarTarefa('Padrões');
    assert.equal(typeof tarefa.id, 'string');
    assert.ok(tarefa.id.length > 0);
    assert.ok(!Number.isNaN(Date.parse(tarefa.criadaEm)));
  });

  it('lança ErroDeValidacao com título inválido', () => {
    assert.throws(() => criarTarefa('   '), ErroDeValidacao);
    assert.throws(() => criarTarefa('a'.repeat(121)), ErroDeValidacao);
  });

  it('não chama o gerador de id quando o título é inválido', () => {
    let chamadas = 0;
    assert.throws(() => criarTarefa('', { gerarId: () => { chamadas += 1; return 'x'; } }), ErroDeValidacao);
    assert.equal(chamadas, 0);
  });
});

describe('alternarConclusao', () => {
  const original = { id: 'a', titulo: 'Tarefa', concluida: false, criadaEm: '2026-01-01T00:00:00.000Z' };

  it('inverte a conclusão', () => {
    assert.equal(alternarConclusao(original).concluida, true);
  });

  it('não altera a tarefa recebida', () => {
    const copia = structuredClone(original);
    alternarConclusao(original);
    assert.deepEqual(original, copia);
  });

  it('duas vezes volta ao estado inicial', () => {
    assert.deepEqual(alternarConclusao(alternarConclusao(original)), original);
  });
});

describe('ordenar', () => {
  const tarefa = (id, concluida, criadaEm) => ({ id, titulo: id, concluida, criadaEm });
  const velhaPendente = tarefa('velha-pendente', false, '2026-01-01T10:00:00.000Z');
  const novaPendente = tarefa('nova-pendente', false, '2026-01-03T10:00:00.000Z');
  const velhaConcluida = tarefa('velha-concluida', true, '2026-01-02T10:00:00.000Z');
  const novaConcluida = tarefa('nova-concluida', true, '2026-01-04T10:00:00.000Z');

  it('pendentes primeiro, depois as mais novas', () => {
    const ordenadas = ordenar([velhaConcluida, velhaPendente, novaConcluida, novaPendente]);
    assert.deepEqual(
      ordenadas.map((t) => t.id),
      ['nova-pendente', 'velha-pendente', 'nova-concluida', 'velha-concluida'],
    );
  });

  it('não altera a lista recebida', () => {
    const entrada = [velhaPendente, novaPendente];
    ordenar(entrada);
    assert.deepEqual(entrada.map((t) => t.id), ['velha-pendente', 'nova-pendente']);
  });

  it('lista vazia continua vazia', () => {
    assert.deepEqual(ordenar([]), []);
  });
});

const tresComUmaConcluida = [
  { id: 'a', concluida: false },
  { id: 'b', concluida: true },
  { id: 'c', concluida: false },
];

describe('contarPendentes', () => {
  it('conta só as não concluídas', () => {
    assert.equal(contarPendentes(tresComUmaConcluida), 2);
  });

  it('dá zero com lista vazia ou todas concluídas', () => {
    assert.equal(contarPendentes([]), 0);
    assert.equal(contarPendentes([{ id: 'a', concluida: true }]), 0);
  });
});

describe('contarConcluidas', () => {
  it('conta só as concluídas', () => {
    assert.equal(contarConcluidas(tresComUmaConcluida), 1);
  });

  it('dá zero com lista vazia ou nenhuma concluída', () => {
    assert.equal(contarConcluidas([]), 0);
    assert.equal(contarConcluidas([{ id: 'a', concluida: false }]), 0);
  });
});

describe('textoPendentes', () => {
  it('usa plural para mais de uma', () => {
    assert.equal(textoPendentes(2), '2 tarefas pendentes');
    assert.equal(textoPendentes(15), '15 tarefas pendentes');
  });

  it('usa singular para exatamente uma', () => {
    assert.equal(textoPendentes(1), '1 tarefa pendente');
  });

  it('avisa quando não há pendentes', () => {
    assert.equal(textoPendentes(0), 'Tudo em dia!');
  });

  it('com 3 tarefas e 1 concluída mostra 2 pendentes', () => {
    assert.equal(textoPendentes(contarPendentes(tresComUmaConcluida)), '2 tarefas pendentes');
  });
});

describe('tituloDaAba', () => {
  it('mostra a quantidade de pendentes depois do nome', () => {
    assert.equal(tituloDaAba(3), 'Tarefas - 3 pendentes');
    assert.equal(tituloDaAba(12), 'Tarefas - 12 pendentes');
  });

  it('usa o singular com uma só', () => {
    assert.equal(tituloDaAba(1), 'Tarefas - 1 pendente');
  });

  it('fica só "Tarefas" sem pendentes', () => {
    assert.equal(tituloDaAba(0), 'Tarefas');
  });

  it('fica só "Tarefas" com a lista vazia', () => {
    assert.equal(tituloDaAba(contarPendentes([])), 'Tarefas');
  });

  it('não conta as concluídas', () => {
    assert.equal(tituloDaAba(contarPendentes(tresComUmaConcluida)), 'Tarefas - 2 pendentes');
    assert.equal(tituloDaAba(contarPendentes([{ id: 'a', concluida: true }])), 'Tarefas');
  });
});
