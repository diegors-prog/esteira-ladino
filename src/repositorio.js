import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

// Padrão Repository: o servidor só conhece listar / buscar / salvar / remover / removerConcluidas e não sabe onde os dados moram.
// Qual implementação usar é escolhido por quem cria o servidor (Strategy por injeção):
// memória nos testes, arquivo JSON quando o app roda de verdade.
// Todas as operações são async, mesmo na memória, para as duas serem trocáveis sem mudar quem chama.

export class RepositorioMemoria {
  #tarefas = new Map();

  constructor(iniciais = []) {
    for (const tarefa of iniciais) {
      this.#tarefas.set(tarefa.id, structuredClone(tarefa));
    }
  }

  // Cópias na entrada e na saída: quem chama não consegue alterar o estado guardado por fora.
  async listar() {
    return [...this.#tarefas.values()].map((tarefa) => structuredClone(tarefa));
  }

  async buscar(id) {
    const tarefa = this.#tarefas.get(id);
    return tarefa ? structuredClone(tarefa) : null;
  }

  async salvar(tarefa) {
    this.#tarefas.set(tarefa.id, structuredClone(tarefa));
    return structuredClone(tarefa);
  }

  async remover(id) {
    return this.#tarefas.delete(id);
  }

  // Apaga todas as concluídas de uma vez e devolve quantas saíram.
  async removerConcluidas() {
    let removidas = 0;
    for (const [id, tarefa] of this.#tarefas) {
      if (tarefa.concluida) {
        this.#tarefas.delete(id);
        removidas += 1;
      }
    }
    return removidas;
  }
}

export class RepositorioArquivo {
  #caminho;
  #fila = Promise.resolve();

  constructor(caminho) {
    if (typeof caminho !== 'string' || caminho.length === 0) {
      throw new TypeError('Informe o caminho do arquivo de tarefas.');
    }
    this.#caminho = caminho;
  }

  async listar() {
    return this.#ler();
  }

  async buscar(id) {
    const tarefas = await this.#ler();
    return tarefas.find((tarefa) => tarefa.id === id) ?? null;
  }

  salvar(tarefa) {
    return this.#exclusivo(async () => {
      const tarefas = await this.#ler();
      const posicao = tarefas.findIndex((existente) => existente.id === tarefa.id);
      if (posicao === -1) {
        tarefas.push(tarefa);
      } else {
        tarefas[posicao] = tarefa;
      }
      await this.#gravar(tarefas);
      return structuredClone(tarefa);
    });
  }

  remover(id) {
    return this.#exclusivo(async () => {
      const tarefas = await this.#ler();
      const restantes = tarefas.filter((tarefa) => tarefa.id !== id);
      if (restantes.length === tarefas.length) {
        return false;
      }
      await this.#gravar(restantes);
      return true;
    });
  }

  // Uma leitura e uma gravação atômica só, dentro da fila: nada se perde se outra mudança chegar junto.
  removerConcluidas() {
    return this.#exclusivo(async () => {
      const tarefas = await this.#ler();
      const restantes = tarefas.filter((tarefa) => !tarefa.concluida);
      const removidas = tarefas.length - restantes.length;
      if (removidas > 0) {
        await this.#gravar(restantes);
      }
      return removidas;
    });
  }

  async #ler() {
    let texto;
    try {
      texto = await readFile(this.#caminho, 'utf8');
    } catch (erro) {
      if (erro.code === 'ENOENT') {
        return [];
      }
      throw erro;
    }
    // JSON quebrado sobe como erro: melhor falhar do que sobrescrever os dados com uma lista vazia.
    const dados = JSON.parse(texto);
    if (!Array.isArray(dados)) {
      throw new Error(`O arquivo ${this.#caminho} não contém uma lista de tarefas.`);
    }
    return dados;
  }

  // Escrita atômica: grava num temporário na mesma pasta e troca com rename.
  // Se o processo cair no meio, o arquivo antigo continua inteiro.
  async #gravar(tarefas) {
    await mkdir(dirname(this.#caminho), { recursive: true });
    const temporario = `${this.#caminho}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporario, `${JSON.stringify(tarefas, null, 2)}\n`, 'utf8');
      await rename(temporario, this.#caminho);
    } catch (erro) {
      await rm(temporario, { force: true });
      throw erro;
    }
  }

  // Ler-alterar-gravar em fila: duas requisições ao mesmo tempo não apagam a mudança uma da outra.
  #exclusivo(operacao) {
    const resultado = this.#fila.then(operacao);
    // O erro chega a quem chamou por `resultado`; a fila só não pode travar por causa dele.
    this.#fila = resultado.catch(() => {});
    return resultado;
  }
}
