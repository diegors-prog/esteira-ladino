// Gancho Stop do Claude nas obras (implementar, ajustar, corrigir-ci): quando o Claude termina, envia a
// branch da obra para o GitHub. Roda ainda dentro do passo do claude-code-action, porque o action revoga o
// token do app do Claude no fim do passo: nenhum passo depois dele consegue mais enviar.
//
// Por que um gancho e não o próprio Claude: em 12/12/2026 duas implementações terminaram "com sucesso" e a
// branch nunca chegou ao GitHub. O envio dependia de o Claude rodar exatamente `git push origin HEAD` (a
// permissão casa o texto exato) e o log de repositório público esconde o porquê. Agora o Claude só commita e
// o envio é sempre o mesmo comando, escrito aqui.
//
// Roda como subprocesso do Claude Code, com o mesmo ambiente limpo dos comandos dele (sem OIDC e sem o OAuth
// do Claude; com o token do GitHub, que o git usa pelo credential helper do action). Não ganha nada que o
// Claude já não tenha. Por isso nada mais roda no job da obra depois do Claude (ver esteira-implementar.yml).
//
// Ambiente: ESTEIRA_OBRA_BRANCH = branch da obra. Sem ela, não faz nada (sessão local, triagem).
// Envia mesmo sem commit novo: a branch existir no GitHub separa "o Claude não mudou nada" (o job concluir
// lê a saída dele) de "o envio falhou". Sai sempre com 0: quem decide é o job concluir, pelo GitHub.

import { execFileSync } from 'node:child_process';
import { REGEX_REF } from './caminhos.mjs';
import { ehExecucaoDireta, lerConfig } from './lib.mjs';

function git(args) {
  // execFile com lista de argumentos: nada passa por shell.
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 150_000 }).trim();
}

/** Frase curta e segura sobre uma falha de `git push` (nunca devolve a saída do git, que pode ter URL). */
export function classificarErroPush(saida) {
  const t = String(saida ?? '');
  if (/GH013|rule violation|protected branch|pre-receive hook declined/i.test(t)) {
    return 'o GitHub recusou o envio pelas regras do repositório';
  }
  if (/non-fast-forward|fetch first|\[rejected\]/i.test(t)) {
    return 'a branch mudou no GitHub durante a obra e o envio foi recusado (sem force push)';
  }
  if (/authentication failed|could not read username|permission to .* denied|\b40[13]\b|invalid credentials/i.test(t)) {
    return 'o GitHub recusou a credencial do app do Claude';
  }
  if (/could not resolve host|failed to connect|timed out|connection reset|unable to access/i.test(t)) {
    return 'o runner ficou sem conexão com o GitHub';
  }
  return 'o envio da branch falhou';
}

/**
 * Envia HEAD para refs/heads/<branch>, só se ainda estiver na branch da obra e ela não for a base.
 * gitFn é trocável nos testes. Devolve { status: nao_se_aplica | recusado | enviado | falhou, motivo? }.
 */
export function enviarObra({ branch, base = 'main', gitFn = git } = {}) {
  const alvo = String(branch ?? '').trim();
  if (!alvo) return { status: 'nao_se_aplica' };
  if (!REGEX_REF.test(alvo) || alvo === base || alvo === 'main' || alvo === 'master') {
    return { status: 'recusado', motivo: 'a branch da obra não é válida (nem pode ser a base)' };
  }
  let atual;
  try {
    atual = gitFn(['rev-parse', '--abbrev-ref', 'HEAD']);
  } catch {
    return { status: 'falhou', motivo: 'não consegui ler a branch atual' };
  }
  if (atual !== alvo) return { status: 'recusado', motivo: 'o Claude saiu da branch da obra' };
  try {
    // core.hooksPath=/dev/null: nenhum hook do repositório roda no envio.
    gitFn(['-c', 'core.hooksPath=/dev/null', 'push', '--quiet', 'origin', `HEAD:refs/heads/${alvo}`]);
    return { status: 'enviado' };
  } catch (erro) {
    return { status: 'falhou', motivo: classificarErroPush(`${erro?.stderr ?? ''} ${erro?.message ?? ''}`) };
  }
}

function main() {
  const branch = process.env.ESTEIRA_OBRA_BRANCH ?? '';
  if (!branch.trim()) return;
  let base = 'main';
  try {
    base = lerConfig().branch_base || 'main';
  } catch {
    // sem config legível: a base fica main
  }
  const r = enviarObra({ branch, base });
  console.log(`[esteira] envio da obra: ${r.status}${r.motivo ? ` (${r.motivo})` : ''}`);
}

if (ehExecucaoDireta(import.meta.url)) {
  try {
    main();
  } catch (erro) {
    console.log(`[esteira] envio da obra: erro inesperado (${erro?.message ?? erro})`);
  }
  process.exitCode = 0;
}
