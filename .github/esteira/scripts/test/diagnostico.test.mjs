import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FUSO, horaDoReset, lerResultado, motivoDoResultado, resumoParaLog } from '../diagnostico.mjs';

const execucao = (resultado) => JSON.stringify([
  { type: 'system', subtype: 'init', model: 'claude-sonnet' },
  { type: 'assistant', message: { content: [{ type: 'text', text: 'oi' }] } },
  ...(resultado ? [{ type: 'result', ...resultado }] : []),
]);

describe('diagnostico: lê o arquivo de execução do action', () => {
  it('acha a última mensagem result', () => {
    const r = lerResultado(execucao({ subtype: 'success', is_error: true, result: 'x' }));
    assert.equal(r.type, 'result');
    assert.equal(r.result, 'x');
  });
  it('arquivo estragado, vazio ou sem result = null', () => {
    assert.equal(lerResultado('{isto não é json'), null);
    assert.equal(lerResultado(''), null);
    assert.equal(lerResultado('{"type":"result"}'), null);
    assert.equal(lerResultado(execucao(null)), null);
  });
});

describe('diagnostico: motivo seguro para o comentário público', () => {
  it('limite de uso, com o horário de liberação em Brasília', () => {
    const m = motivoDoResultado({ subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|1797120000' });
    assert.match(m, /limite de uso da assinatura/);
    assert.match(m, /libera às \d{2}:\d{2}, horário de Brasília/);
    assert.doesNotMatch(m, /1797120000/);
  });
  it('limite sem horário conhecido', () => {
    assert.equal(motivoDoResultado({ subtype: 'success', is_error: true, result: 'API Error: 429 rate_limit_error' }),
      'o Claude atingiu o limite de uso da assinatura');
  });
  it('login recusado: diz o que fazer', () => {
    for (const texto of ['Invalid API key · Please run /login', 'Failed to authenticate. API Error: 401 {"type":"authentication_error"}',
      'OAuth token has expired']) {
      assert.match(motivoDoResultado({ subtype: 'success', is_error: true, result: texto }), /login do Claude foi recusado.*CLAUDE_CODE_OAUTH_TOKEN/, texto);
    }
  });
  it('instabilidade da API', () => {
    assert.match(motivoDoResultado({ subtype: 'success', is_error: true, result: 'API Error: 529 Overloaded' }), /instabilidade/);
    assert.match(motivoDoResultado({ subtype: 'success', is_error: true, result: 'API Error: 500 Internal server error' }), /instabilidade/);
  });
  it('erro sem classificação não copia o texto da API', () => {
    const m = motivoDoResultado({ subtype: 'success', is_error: true, result: 'texto interno qualquer com dado' });
    assert.equal(m, 'o Claude respondeu com erro');
  });
  it('terminou sem a saída estruturada (e conta comandos recusados)', () => {
    assert.equal(motivoDoResultado({ subtype: 'success', is_error: false, result: 'pronto' }),
      'o Claude terminou sem a resposta no formato pedido');
    assert.equal(motivoDoResultado({ subtype: 'success', is_error: false, permission_denials: [{ tool_name: 'Bash' }, { tool_name: 'Bash' }] }),
      'o Claude terminou sem a resposta no formato pedido (2 comando(s) recusado(s) pelas permissões)');
  });
  it('rodadas esgotadas', () => {
    assert.match(motivoDoResultado({ subtype: 'error_max_turns', is_error: true, num_turns: 41 }), /esgotou o limite de rodadas/);
  });
  it('deu certo = sem motivo', () => {
    assert.equal(motivoDoResultado({ subtype: 'success', is_error: false, structured_output: { acao: 'propor' } }), '');
  });
  it('sem resultado nenhum', () => {
    assert.match(motivoDoResultado(null), /não chegou a responder/);
  });
});

describe('diagnostico: horário e log', () => {
  it('horário de liberação no fuso de Brasília', () => {
    const esperado = new Date(1797120000 * 1000).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
    assert.equal(horaDoReset('limit reached|1797120000'), esperado);
    assert.match(horaDoReset('limit reached|1797120000'), /^\d{2}:\d{2}$/);
    assert.equal(horaDoReset('sem horário'), '');
  });
  it('o resumo do log nunca leva segredo', () => {
    const r = { subtype: 'success', is_error: true, num_turns: 1, result: 'erro com sk-ant-api03-abcdefghijklmnop no meio' };
    assert.doesNotMatch(resumoParaLog(r), /sk-ant/);
    assert.match(resumoParaLog({ subtype: 'success', is_error: true, num_turns: 1, result: 'API Error: 529' }), /erro="API Error: 529"/);
    assert.match(resumoParaLog({ subtype: 'success', permission_denials: [{ tool_name: 'Bash' }] }), /negadas=Bash/);
  });
});
