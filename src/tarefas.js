// Domínio da lista de tarefas: só regras, nenhum efeito colateral.
// Sem imports do Node de propósito: o navegador carrega este mesmo arquivo em /dominio/tarefas.js,
// então a validação do formulário e a da API são exatamente a mesma.

export const TITULO_MAX = 120;

export class ErroDeValidacao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeValidacao';
  }
}

/**
 * Confere o título (1 a 120 caracteres depois de tirar os espaços das pontas).
 * Devolve { ok: true, titulo } com o título limpo, ou { ok: false, erro } com a mensagem para a pessoa.
 */
export function validarTitulo(titulo) {
  if (typeof titulo !== 'string') {
    return { ok: false, erro: 'O título precisa ser um texto.' };
  }
  const limpo = titulo.trim();
  // Array.from conta caracteres de verdade: um emoji conta 1, não 2.
  const tamanho = Array.from(limpo).length;
  if (tamanho === 0) {
    return { ok: false, erro: 'Escreva o título da tarefa.' };
  }
  if (tamanho > TITULO_MAX) {
    return { ok: false, erro: `O título pode ter no máximo ${TITULO_MAX} caracteres.` };
  }
  return { ok: true, titulo: limpo };
}

const gerarIdPadrao = () => globalThis.crypto.randomUUID();
const agoraPadrao = () => new Date();

/**
 * Cria uma tarefa nova, pendente. Gerador de id e relógio são injetados para o teste ser determinístico.
 * Lança ErroDeValidacao se o título não passar em validarTitulo.
 */
export function criarTarefa(titulo, { gerarId = gerarIdPadrao, agora = agoraPadrao } = {}) {
  const validacao = validarTitulo(titulo);
  if (!validacao.ok) {
    throw new ErroDeValidacao(validacao.erro);
  }
  return {
    id: gerarId(),
    titulo: validacao.titulo,
    concluida: false,
    // Instante em UTC: serve para ordenar, não é data de negócio.
    criadaEm: agora().toISOString(),
  };
}

/** Devolve uma cópia com a conclusão invertida. Não altera a tarefa recebida. */
export function alternarConclusao(tarefa) {
  return { ...tarefa, concluida: !tarefa.concluida };
}

/** Pendentes primeiro; dentro de cada grupo, as mais novas primeiro. Não altera a lista recebida. */
export function ordenar(tarefas) {
  return [...tarefas].sort((a, b) => {
    if (a.concluida !== b.concluida) {
      return a.concluida ? 1 : -1;
    }
    // Datas ISO 8601 no mesmo formato ordenam certo como texto.
    if (a.criadaEm !== b.criadaEm) {
      return a.criadaEm < b.criadaEm ? 1 : -1;
    }
    return 0;
  });
}

/** Quantas tarefas ainda não foram concluídas. */
export function contarPendentes(tarefas) {
  return tarefas.filter((tarefa) => !tarefa.concluida).length;
}

/** Quantas tarefas já foram concluídas. */
export function contarConcluidas(tarefas) {
  return tarefas.filter((tarefa) => tarefa.concluida).length;
}

/** Texto do contador de pendentes, com singular e plural. */
export function textoPendentes(quantidade) {
  if (quantidade === 0) {
    return 'Tudo em dia!';
  }
  if (quantidade === 1) {
    return '1 tarefa pendente';
  }
  return `${quantidade} tarefas pendentes`;
}

/** Título da aba do navegador: "Tarefas - N pendentes" com pendentes, só "Tarefas" sem nenhuma. */
export function tituloDaAba(pendentes) {
  if (pendentes === 1) {
    return 'Tarefas - 1 pendente';
  }
  if (pendentes > 1) {
    return `Tarefas - ${pendentes} pendentes`;
  }
  return 'Tarefas';
}
