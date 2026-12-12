import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FUSO, diagnosticar, horaDe, lerMensagens, lerResultado, resumoParaLog } from '../diagnostico.mjs';

const INIT = { type: 'system', subtype: 'init', model: 'claude-sonnet' };
const falhou = (extra = {}) => ({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, result: '', permission_denials: [], ...extra });
const assistente = (erro) => ({ type: 'assistant', message: { content: [{ type: 'text', text: 'API Error' }] }, ...(erro ? { error: erro } : {}) });
const limiteRejeitado = (info) => ({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', ...info } });

describe('diagnostico: lê o arquivo de execução do action', () => {
  it('lista de mensagens e a última "result"', () => {
    const lista = lerMensagens(JSON.stringify([INIT, falhou({ result: 'x' })]));
    assert.equal(lista.length, 2);
    assert.equal(lerResultado(lista).result, 'x');
  });
  it('arquivo estragado, vazio ou que não é lista = null', () => {
    assert.equal(lerMensagens('{isto não é json'), null);
    assert.equal(lerMensagens(''), null);
    assert.equal(lerMensagens('{"type":"result"}'), null);
    assert.equal(lerResultado([INIT]), null);
  });
});

describe('diagnostico: limite de uso', () => {
  it('evento de limite rejeitado traz o horário em Brasília (época em segundos)', () => {
    const m = diagnosticar([INIT, limiteRejeitado({ resetsAt: 1797120000 }), falhou()]);
    const hora = new Date(1797120000 * 1000).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
    assert.equal(m, `o Claude atingiu o limite de uso da assinatura (libera às ${hora}, horário de Brasília)`);
  });
  it('época em milissegundos também', () => {
    assert.match(diagnosticar([limiteRejeitado({ resetsAt: 1797120000000 }), falhou()]), /libera às \d{2}:\d{2}/);
  });
  it('franquia esgotada (credits_required)', () => {
    assert.match(diagnosticar([limiteRejeitado({ errorCode: 'credits_required' }), falhou()]), /franquia da assinatura do Claude acabou/);
  });
  it('aviso de limite ("allowed_warning") não é falha', () => {
    const ok = { type: 'result', subtype: 'success', is_error: false, structured_output: { acao: 'propor' } };
    assert.equal(diagnosticar([{ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning' } }, ok]), '');
  });
  it('mensagem atual de limite, só no texto ("You\'ve hit your session limit · resets 3:45pm")', () => {
    for (const texto of ["You've hit your session limit · resets 3:45pm", "You've hit your weekly limit", 'You hit your 5-hour limit']) {
      assert.equal(diagnosticar([falhou({ result: texto })]), 'o Claude atingiu o limite de uso da assinatura', texto);
    }
  });
  it('"not your usage limit" é instabilidade, não limite', () => {
    const m = diagnosticar([falhou({ result: 'API Error: Server is temporarily limiting requests (not your usage limit)' })]);
    assert.match(m, /instabilidade/);
  });
  it('erro tipado rate_limit e HTTP 429', () => {
    assert.equal(diagnosticar([assistente('rate_limit'), falhou()]), 'o Claude atingiu o limite de uso da assinatura');
    assert.equal(diagnosticar([falhou({ api_error_status: 429 })]), 'o Claude atingiu o limite de uso da assinatura');
  });
});

describe('diagnostico: login, cobrança e instabilidade', () => {
  it('erro tipado da última resposta', () => {
    assert.match(diagnosticar([assistente('authentication_failed'), falhou()]), /login do Claude foi recusado.*CLAUDE_CODE_OAUTH_TOKEN/);
    assert.match(diagnosticar([assistente('billing_error'), falhou()]), /cobrança/);
    assert.match(diagnosticar([assistente('server_error'), falhou()]), /instabilidade/);
    assert.match(diagnosticar([assistente('model_not_found'), falhou()]), /modelo pedido não está disponível/);
    assert.match(diagnosticar([assistente('tipo-novo'), falhou()]), /erro desconhecido/);
  });
  it('status HTTP', () => {
    assert.match(diagnosticar([falhou({ api_error_status: 401 })]), /login do Claude foi recusado/);
    assert.match(diagnosticar([falhou({ api_error_status: 529 })]), /instabilidade/);
  });
  it('só o texto', () => {
    assert.match(diagnosticar([falhou({ result: 'Invalid API key · Please run /login' })]), /login do Claude foi recusado/);
    assert.match(diagnosticar([falhou({ result: 'OAuth token has expired' })]), /login do Claude foi recusado/);
    assert.match(diagnosticar([falhou({ result: 'API Error: 529 Overloaded' })]), /instabilidade/);
  });
});

describe('diagnostico: o resto', () => {
  it('rodadas esgotadas e saída estruturada que não veio', () => {
    assert.match(diagnosticar([{ type: 'result', subtype: 'error_max_turns', is_error: true, errors: [] }]), /esgotou o limite de rodadas/);
    assert.match(diagnosticar([{ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true, errors: [] }]),
      /sem a resposta no formato pedido/);
    assert.equal(diagnosticar([{ type: 'result', subtype: 'success', is_error: false, result: 'pronto', permission_denials: [{ tool_name: 'Bash' }] }]),
      'o Claude terminou sem a resposta no formato pedido (1 comando(s) recusado(s) pelas permissões)');
  });
  it('deu certo = sem motivo', () => {
    assert.equal(diagnosticar([INIT, { type: 'result', subtype: 'success', is_error: false, structured_output: { acao: 'propor' } }]), '');
  });
  it('erro que não dá para classificar e arquivo vazio: sem motivo (fica o texto genérico do workflow)', () => {
    assert.equal(diagnosticar([falhou({ result: 'texto interno qualquer com dado' })]), '');
    assert.equal(diagnosticar([]), '');
  });
  it('o horário só sai de época válida', () => {
    assert.equal(horaDe(undefined), '');
    assert.equal(horaDe('abc'), '');
    assert.match(horaDe(1797120000), /^\d{2}:\d{2}$/);
  });
});

describe('diagnostico: log', () => {
  it('o resumo do log nunca leva segredo', () => {
    assert.doesNotMatch(resumoParaLog([falhou({ result: 'erro com sk-ant-api03-abcdefghijklmnop no meio' })]), /sk-ant/);
  });
  it('mostra os campos que ajudam a entender a falha', () => {
    const r = resumoParaLog([assistente('authentication_failed'), limiteRejeitado({}), falhou({ api_error_status: 401, result: 'API Error: 401',
      permission_denials: [{ tool_name: 'Bash' }] })]);
    assert.match(r, /http=401/);
    assert.match(r, /erro_tipado=authentication_failed/);
    assert.match(r, /limite=rejeitado/);
    assert.match(r, /negadas=Bash/);
    assert.match(r, /erro="API Error: 401"/);
  });
  it('sem resultado', () => {
    assert.match(resumoParaLog([]), /sem mensagem de resultado/);
  });
});
