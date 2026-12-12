// Confere, pelo git (sem o teto de 300 arquivos da API de compare), se a branch de uma obra mexeu em caminho
// protegido (CAMINHOS_PROTEGIDOS em lib.mjs). Roda em job SEM Claude, a partir da main.
// Vale para as três obras: implementar (antes do PR), ajustar e corrigir-ci (depois do push do Claude).
//
// CLI: node caminhos.mjs <base> <branch>
//   saídas: proibidos (lista separada por vírgula; vazia = ok), motivo (quando falha)
//   código de saída 1 quando há caminho protegido (fail-closed: o workflow pausa e avisa).

import { execFileSync } from 'node:child_process';
import {
  arquivosProibidos,
  ehExecucaoDireta,
  escreverSaida,
  rodarCli,
  truncar,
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

function git(args) {
  // execFile com lista de argumentos: nada passa por shell.
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

async function main() {
  const [base, branch] = process.argv.slice(2);
  if (!REGEX_REF.test(base ?? '') || !REGEX_REF.test(branch ?? '')) {
    throw new Error('uso: node caminhos.mjs <base> <branch> (nomes de branch válidos)');
  }
  try {
    git(['fetch', '--no-tags', '--quiet', 'origin',
      `+refs/heads/${base}:refs/remotes/origin/${base}`,
      `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
  } catch (erro) {
    // O motivo vai para comentário público: só o nome da branch, nunca a saída do git.
    escreverSaida('motivo', truncar(`não consegui baixar a branch ${branch} (o push não aconteceu?)`, 300));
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
