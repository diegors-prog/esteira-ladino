// Motivo legível de uma falha do Claude, lido do arquivo de execução do claude-code-action. O arquivo existe
// mesmo quando o action falha; o log de repositório público esconde o texto da resposta. Em 12/12/2026 a
// triagem falhou duas vezes com "did not return structured_output" e ninguém soube se era limite de uso,
// login recusado ou instabilidade.
//
// SÓ para jobs em que o Claude não roda código nem escreve arquivo (a triagem: leitura pura). Num job de obra
// o Claude roda os testes que escreve, então nada nosso roda depois dele no mesmo job (o código poderia ter
// sido trocado, e o job pode pedir token OIDC).
//
// CLI: node diagnostico.mjs   (env EXECUCAO = arquivo; padrão $RUNNER_TEMP/claude-execution-output.json)
//   saída: motivo (frase curta e segura para comentário público; vazia quando não há o que dizer)
//   O texto bruto da API nunca vai para o comentário: só a classificação. No log vai um resumo sem segredos.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { acharSegredos, ehExecucaoDireta, escreverSaida, rodarCli, truncar, umaLinha } from './lib.mjs';

export const FUSO = 'America/Sao_Paulo';

/** A última mensagem "result" do arquivo de execução (lista de mensagens do SDK), ou null. */
export function lerResultado(texto) {
  let mensagens;
  try {
    mensagens = JSON.parse(String(texto ?? ''));
  } catch {
    return null;
  }
  if (!Array.isArray(mensagens)) return null;
  for (let i = mensagens.length - 1; i >= 0; i--) {
    if (mensagens[i] && typeof mensagens[i] === 'object' && mensagens[i].type === 'result') return mensagens[i];
  }
  return null;
}

/** "Claude AI usage limit reached|1797120000" → "18:40" (horário de Brasília), ou ''. */
export function horaDoReset(texto, fuso = FUSO) {
  const m = /\|(\d{10})(?!\d)/.exec(String(texto ?? ''));
  if (!m) return '';
  const quando = new Date(Number(m[1]) * 1000);
  if (Number.isNaN(quando.getTime())) return '';
  return quando.toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' });
}

/** Frase segura sobre o resultado (vazia quando deu certo e veio a saída estruturada). */
export function motivoDoResultado(res) {
  if (!res || typeof res !== 'object') return 'o Claude não chegou a responder (sem resultado no arquivo de execução)';
  const texto = typeof res.result === 'string' ? res.result : '';
  const negadas = Array.isArray(res.permission_denials) ? res.permission_denials.length : 0;
  const sufixo = negadas ? ` (${negadas} comando(s) recusado(s) pelas permissões)` : '';
  if (res.subtype === 'error_max_turns') return `o Claude esgotou o limite de rodadas${sufixo}`;
  if (res.is_error || String(res.subtype ?? '').startsWith('error')) {
    if (/usage limit|limit reached|rate.?limit|\b429\b|quota/i.test(texto)) {
      const hora = horaDoReset(texto);
      return `o Claude atingiu o limite de uso da assinatura${hora ? ` (libera às ${hora}, horário de Brasília)` : ''}`;
    }
    if (/invalid.{0,12}(api.?key|bearer|token)|\b401\b|authentication|oauth|token.{0,20}(expired|revoked)|\/login|not logged in|unauthorized/i.test(texto)) {
      return 'o login do Claude foi recusado: gere um token novo (claude setup-token) e troque o segredo CLAUDE_CODE_OAUTH_TOKEN';
    }
    if (/overloaded|\b5\d\d\b|api error|internal server error|econnreset|timed? ?out/i.test(texto)) {
      return 'a API do Claude falhou por instabilidade; tente de novo daqui a pouco';
    }
    return `o Claude respondeu com erro${sufixo}`;
  }
  if (res.structured_output === undefined || res.structured_output === null) {
    return `o Claude terminou sem a resposta no formato pedido${sufixo}`;
  }
  return '';
}

/** Resumo para o log: só campos sem conteúdo livre, e o texto de erro apenas se não tiver cara de segredo. */
export function resumoParaLog(res) {
  if (!res) return 'sem mensagem de resultado no arquivo de execução';
  const negadas = (Array.isArray(res.permission_denials) ? res.permission_denials : [])
    .map((d) => d?.tool_name ?? '?');
  const partes = [`subtype=${res.subtype}`, `is_error=${Boolean(res.is_error)}`, `turnos=${res.num_turns ?? '?'}`];
  if (negadas.length) partes.push(`negadas=${negadas.join(',')}`);
  if (res.is_error && typeof res.result === 'string' && acharSegredos(res.result).length === 0) {
    partes.push(`erro="${truncar(umaLinha(res.result), 160)}"`);
  }
  return partes.join(' ');
}

async function main() {
  const arquivo = process.env.EXECUCAO || join(process.env.RUNNER_TEMP || '/tmp', 'claude-execution-output.json');
  const res = existsSync(arquivo) ? lerResultado(readFileSync(arquivo, 'utf8')) : null;
  console.log(`[esteira] diagnóstico do Claude: ${resumoParaLog(res)}`);
  escreverSaida('motivo', truncar(motivoDoResultado(res), 300));
}

if (ehExecucaoDireta(import.meta.url)) rodarCli(main);
