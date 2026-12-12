// Confere, pelo git (sem o teto de 300 arquivos da API de compare), se a branch de uma obra mexeu em caminho
// protegido (CAMINHOS_PROTEGIDOS em lib.mjs). Roda em job SEM Claude, a partir da main.
// Vale para as três obras: implementar (antes do PR), ajustar e corrigir-ci (depois do push do Claude).
//
// CLI: node caminhos.mjs <base> <branch>   (env opcional SAIDA: saída estruturada do Claude, no implementar)
//   saídas: proibidos (lista separada por vírgula; vazia = ok), motivo (quando falha)
//   código de saída 1 quando há caminho protegido (fail-closed: o workflow pausa e avisa).
//   Com SAIDA dizendo "nao_consegui", pausa ANTES de tudo, com o resumo do Claude: a resposta dele vem
//   primeiro (em 12/12/2026 a conferência da branch falhou antes e o que o Claude disse se perdeu).

import { execFileSync } from 'node:child_process';
import {
  acharSegredos,
  arquivosProibidos,
  ehExecucaoDireta,
  escreverSaida,
  rodarCli,
  truncar,
  umaLinha,
} from './lib.mjs';

/** Nome de branch aceito aqui: sem espaço, sem "..", sem começar com "-" (não vira opção do git). */
export const REGEX_REF = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/;

/** Saída de `git diff --name-only` → lista de caminhos (sem linhas vazias). */
export function lerListaDeArquivos(texto) {
  return String(texto ?? '')
    .split(/\r?\n/)
    .map((linha) => linha.trim())
    .filter(Boolean);
}

/**
 * Se a saída estruturada do Claude (env SAIDA, só no implementar) diz "nao_consegui", o motivo público é o
 * resumo dele (sem cara de segredo); senão ''. Vai para comentário público: nunca a saída do git.
 */
export function motivoNaoConseguiu(saidaTexto) {
  let saida = null;
  try {
    saida = JSON.parse(String(saidaTexto ?? ''));
  } catch {
    saida = null;
  }
  if (saida?.status !== 'nao_consegui') return '';
  const resumo = typeof saida.resumo === 'string' ? umaLinha(saida.resumo) : '';
  if (!resumo || acharSegredos(resumo).length) return 'o Claude disse que não conseguiu implementar (veja a execução)';
  return truncar(`o Claude não conseguiu implementar: ${resumo}`, 300);
}

/** Motivo público quando a branch da obra não chegou ao GitHub. */
export function motivoBranchAusente(branch, saidaTexto) {
  return motivoNaoConseguiu(saidaTexto)
    || truncar(`a branch ${branch} não chegou ao GitHub, nem pelo envio automático do fim da obra (veja o log da execução)`, 300);
}

function git(args) {
  // execFile com lista de argumentos: nada passa por shell.
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

async function main() {
  const [base, branch] = process.argv.slice(2);
  if (!REGEX_REF.test(base ?? '') || !REGEX_REF.test(branch ?? '')) {
    throw new Error('uso: node caminhos.mjs <base> <branch> (nomes de branch válidos)');
  }
  const naoConseguiu = motivoNaoConseguiu(process.env.SAIDA);
  if (naoConseguiu) {
    escreverSaida('motivo', naoConseguiu);
    throw new Error(naoConseguiu);
  }
  try {
    git(['fetch', '--no-tags', '--quiet', 'origin',
      `+refs/heads/${base}:refs/remotes/origin/${base}`,
      `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
  } catch (erro) {
    // O motivo vai para comentário público: só o nome da branch (ou o resumo do Claude), nunca a saída do git.
    escreverSaida('motivo', motivoBranchAusente(branch, process.env.SAIDA));
    throw erro;
  }
  const arquivos = lerListaDeArquivos(git(['diff', '--name-only', '--no-renames', `origin/${base}...origin/${branch}`, '--']));
  const proibidos = arquivosProibidos(arquivos);
  escreverSaida('proibidos', proibidos.join(','));
  if (proibidos.length) {
    const motivo = `a branch ${branch} mexeu em caminho protegido: ${proibidos.slice(0, 3).join(', ')}${proibidos.length > 3 ? ` (+${proibidos.length - 3})` : ''}`;
    escreverSaida('motivo', truncar(motivo, 300));
    throw new Error(motivo);
  }
  console.log(`${arquivos.length} arquivo(s) alterado(s) em ${branch}; nenhum caminho protegido`);
}

if (ehExecucaoDireta(import.meta.url)) rodarCli(main);
