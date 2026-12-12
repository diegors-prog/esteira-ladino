// Motivo legível de uma falha do Claude, lido do arquivo de execução do claude-code-action. O arquivo guarda
// TODAS as mensagens do SDK e é gravado mesmo quando o action falha; o log de repositório público esconde esse
// texto. Em 12/12/2026 a triagem falhou duas vezes com "did not return structured_output" e ninguém soube se era
// limite de uso, login recusado ou instabilidade.
//
// SÓ para jobs em que o Claude não roda código nem escreve arquivo (a triagem: leitura pura). Num job de obra o
// Claude roda os testes que escreve, então nada nosso roda depois dele no mesmo job; lá o gancho de envio
// (StopFailure) registra o tipo do erro no resumo da execução.
//
// Classificação, da fonte mais confiável para a menos: evento de limite rejeitado (traz o horário em que libera),
// erro tipado da última resposta do Claude, status HTTP do erro e, só no fim, o texto. O que não der para
// classificar devolve '': a pausa fica com o texto genérico do workflow.
//
// CLI: node diagnostico.mjs   (env EXECUCAO = arquivo; padrão $RUNNER_TEMP/claude-execution-output.json)
//   saída: motivo (frase curta e segura para comentário público; vazia quando não há o que dizer)
//   O texto bruto da API nunca vai para o comentário: só a classificação. No log vai um resumo sem segredos.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERROS_DA_API } from './enviar-obra.mjs';
import { acharSegredos, ehExecucaoDireta, escreverSaida, rodarCli, truncar, umaLinha } from './lib.mjs';

export const FUSO = 'America/Sao_Paulo';

/** Lista de mensagens do arquivo de execução, ou null se não for uma lista. */
export function lerMensagens(texto) {
  let dados;
  try {
    dados = JSON.parse(String(texto ?? ''));
  } catch {
    return null;
  }
  return Array.isArray(dados) ? dados.filter((m) => m && typeof m === 'object') : null;
}

/** A última mensagem "result", ou null. */
export function lerResultado(mensagens) {
  const lista = Array.isArray(mensagens) ? mensagens : lerMensagens(mensagens);
  if (!lista) return null;
  for (let i = lista.length - 1; i >= 0; i--) if (lista[i].type === 'result') return lista[i];
  return null;
}

/** Época (segundos ou milissegundos) → "18:40" no horário de Brasília, ou ''. */
export function horaDe(epoca, fuso = FUSO) {
  const n = Number(epoca);
  if (!Number.isFinite(n) || n <= 0) return '';
  const quando = new Date(n > 1e12 ? n : n * 1000);
  if (Number.isNaN(quando.getTime())) return '';
  return quando.toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' });
}

function limite(hora, creditos = false) {
  const base = creditos ? 'a franquia da assinatura do Claude acabou' : ERROS_DA_API.rate_limit;
  return hora ? `${base} (libera às ${hora}, horário de Brasília)` : base;
}

/** Frase segura sobre a execução (vazia quando deu certo ou quando não dá para dizer nada com segurança). */
export function diagnosticar(mensagens) {
  const lista = Array.isArray(mensagens) ? mensagens : [];
  const res = lerResultado(lista);
  if (res && res.subtype === 'success' && !res.is_error && res.structured_output !== undefined && res.structured_output !== null) {
    return '';
  }
  const negadas = Array.isArray(res?.permission_denials) ? res.permission_denials.length : 0;
  const sufixo = negadas ? ` (${negadas} comando(s) recusado(s) pelas permissões)` : '';

  // 1. Evento de limite rejeitado: a fonte mais exata, e a única com o horário em que libera.
  const rejeitado = [...lista].reverse().find((m) => m.type === 'rate_limit_event' && m.rate_limit_info?.status === 'rejected');
  if (rejeitado) {
    const info = rejeitado.rate_limit_info;
    return limite(horaDe(info.resetsAt), info.errorCode === 'credits_required');
  }

  // 2. Erro tipado da última resposta do Claude.
  const comErro = [...lista].reverse().find((m) => m.type === 'assistant' && typeof m.error === 'string');
  if (comErro) {
    if (comErro.error === 'rate_limit') return limite('');
    return ERROS_DA_API[comErro.error] ?? ERROS_DA_API.unknown;
  }

  // 3. Status HTTP do erro que encerrou a conversa.
  const status = Number(res?.api_error_status);
  if (status === 429) return limite('');
  if (status === 401 || status === 403) return ERROS_DA_API.authentication_failed;
  if (status >= 500) return ERROS_DA_API.server_error;

  // 4. Subtipos de erro do resultado.
  if (res?.subtype === 'error_max_turns') return `o Claude esgotou o limite de rodadas${sufixo}`;
  if (res?.subtype === 'error_max_structured_output_retries') return `o Claude terminou sem a resposta no formato pedido${sufixo}`;
  if (res?.subtype === 'error_max_budget_usd') return 'a execução passou do orçamento definido';

  // 5. Só então o texto (resultado e erros juntos).
  const texto = [typeof res?.result === 'string' ? res.result : '', ...(Array.isArray(res?.errors) ? res.errors : [])].join(' ');
  if (res && (res.is_error || String(res.subtype ?? '').startsWith('error'))) {
    if (/not your usage limit/i.test(texto)) return ERROS_DA_API.server_error;
    if (/hit your .{0,40}limit|usage limit|limit reached|5-hour limit|weekly limit/i.test(texto)) return limite('');
    if (/invalid.{0,12}(api.?key|bearer|token)|authentication|oauth|token.{0,20}(expired|revoked)|\/login|not logged in|unauthorized/i.test(texto)) {
      return ERROS_DA_API.authentication_failed;
    }
    if (/overloaded|internal server error|api error: 5\d\d|econnreset|timed? ?out/i.test(texto)) return ERROS_DA_API.server_error;
    return '';
  }

  // 6. Terminou "bem", mas sem a saída estruturada que o workflow exige.
  if (res && res.subtype === 'success') return `o Claude terminou sem a resposta no formato pedido${sufixo}`;
  return '';
}

/** Resumo para o log: só campos sem conteúdo livre, e o texto de erro apenas se não tiver cara de segredo. */
export function resumoParaLog(mensagens) {
  const lista = Array.isArray(mensagens) ? mensagens : [];
  const res = lerResultado(lista);
  if (!res) return 'sem mensagem de resultado no arquivo de execução';
  const negadas = (Array.isArray(res.permission_denials) ? res.permission_denials : []).map((d) => d?.tool_name ?? '?');
  const partes = [`subtype=${res.subtype}`, `is_error=${Boolean(res.is_error)}`, `turnos=${res.num_turns ?? '?'}`];
  if (res.api_error_status) partes.push(`http=${res.api_error_status}`);
  const erroAssistente = [...lista].reverse().find((m) => m.type === 'assistant' && typeof m.error === 'string');
  if (erroAssistente) partes.push(`erro_tipado=${erroAssistente.error}`);
  if (lista.some((m) => m.type === 'rate_limit_event' && m.rate_limit_info?.status === 'rejected')) partes.push('limite=rejeitado');
  if (negadas.length) partes.push(`negadas=${negadas.join(',')}`);
  const texto = [typeof res.result === 'string' ? res.result : '', ...(Array.isArray(res.errors) ? res.errors : [])].join(' ').trim();
  if ((res.is_error || String(res.subtype).startsWith('error')) && texto && acharSegredos(texto).length === 0) {
    partes.push(`erro="${truncar(umaLinha(texto), 160)}"`);
  }
  return partes.join(' ');
}

async function main() {
  const arquivo = process.env.EXECUCAO || join(process.env.RUNNER_TEMP || '/tmp', 'claude-execution-output.json');
  const mensagens = existsSync(arquivo) ? (lerMensagens(readFileSync(arquivo, 'utf8')) ?? []) : [];
  console.log(`[esteira] diagnóstico do Claude: ${resumoParaLog(mensagens)}`);
  escreverSaida('motivo', truncar(diagnosticar(mensagens), 300));
}

if (ehExecucaoDireta(import.meta.url)) rodarCli(main);
