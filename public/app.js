// Tela da lista de tarefas. A validação do título vem do mesmo arquivo de domínio que o servidor usa.
// Dado do usuário só entra na página por textContent / atributos: nunca por innerHTML.
import { contarConcluidas, contarPendentes, textoPendentes, tituloDaAba, validarTitulo } from '/dominio/tarefas.js';

const formulario = document.querySelector('#form-tarefa');
const campo = document.querySelector('#titulo');
const botaoAdicionar = formulario.querySelector('button[type="submit"]');
const mensagem = document.querySelector('#mensagem');
const lista = document.querySelector('#lista');
const carregando = document.querySelector('#carregando');
const vazio = document.querySelector('#vazio');
const contador = document.querySelector('#contador');
const erroLista = document.querySelector('#erro-lista');
const botaoRecarregar = document.querySelector('#recarregar');
const botaoLimpar = document.querySelector('#limpar-concluidas');

async function chamarApi(caminho, { metodo = 'GET', dados } = {}) {
  const opcoes = { method: metodo, headers: {} };
  if (dados !== undefined) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(dados);
  }
  const resposta = await fetch(caminho, opcoes);
  if (resposta.status === 204) {
    return null;
  }
  // Se a resposta não for JSON, segue com null e a mensagem genérica abaixo explica o status.
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new Error(corpo?.erro ?? `Falha ao falar com o servidor (HTTP ${resposta.status}).`);
  }
  return corpo;
}

function avisar(texto, tipo = 'info') {
  mensagem.textContent = texto;
  mensagem.classList.toggle('erro', tipo === 'erro');
}

async function carregar() {
  carregando.hidden = false;
  lista.setAttribute('aria-busy', 'true');
  try {
    const tarefas = await chamarApi('/api/tarefas');
    erroLista.hidden = true;
    desenhar(tarefas);
  } catch (erro) {
    lista.replaceChildren();
    vazio.hidden = true;
    contador.hidden = true;
    botaoLimpar.hidden = true;
    erroLista.hidden = false;
    avisar(`Não foi possível carregar as tarefas. ${erro.message}`, 'erro');
  } finally {
    carregando.hidden = true;
    lista.removeAttribute('aria-busy');
  }
}

function desenhar(tarefas) {
  // O servidor já devolve na ordem certa (pendentes primeiro, mais novas primeiro).
  lista.replaceChildren(...tarefas.map(criarItem));
  vazio.hidden = tarefas.length > 0;
  // Com a lista vazia, o aviso de "nenhuma tarefa ainda" já basta.
  contador.textContent = textoPendentes(contarPendentes(tarefas));
  contador.hidden = tarefas.length === 0;
  // A aba mostra quantas faltam; todas as ações passam por aqui depois de recarregar a lista.
  document.title = tituloDaAba(contarPendentes(tarefas));
  // O botão de limpar só aparece quando há o que limpar.
  const concluidas = contarConcluidas(tarefas);
  botaoLimpar.textContent = `Limpar concluídas (${concluidas})`;
  botaoLimpar.hidden = concluidas === 0;
  botaoLimpar.disabled = false;
}

function textoRemovidas(quantidade) {
  if (quantidade === 0) {
    return 'Nenhuma tarefa concluída para apagar.';
  }
  if (quantidade === 1) {
    return '1 tarefa concluída apagada.';
  }
  return `${quantidade} tarefas concluídas apagadas.`;
}

async function limparConcluidas() {
  if (!window.confirm('Apagar todas as tarefas concluídas? Não dá para desfazer.')) {
    return;
  }
  botaoLimpar.disabled = true;
  try {
    const { removidas } = await chamarApi('/api/tarefas?concluidas=true', { metodo: 'DELETE' });
    avisar(textoRemovidas(removidas));
    await carregar();
    campo.focus();
  } catch (erro) {
    botaoLimpar.disabled = false;
    avisar(erro.message, 'erro');
  }
}

function idDoCampo(tarefa) {
  return `tarefa-${tarefa.id}`;
}

function criarItem(tarefa) {
  const item = document.createElement('li');
  item.className = tarefa.concluida ? 'tarefa concluida' : 'tarefa';

  const caixa = document.createElement('input');
  caixa.type = 'checkbox';
  caixa.id = idDoCampo(tarefa);
  caixa.checked = tarefa.concluida;
  caixa.addEventListener('change', () => marcar(tarefa, caixa));

  const rotulo = document.createElement('label');
  rotulo.htmlFor = caixa.id;
  rotulo.textContent = tarefa.titulo;

  const excluir = document.createElement('button');
  excluir.type = 'button';
  excluir.className = 'excluir';
  excluir.textContent = 'Excluir';
  excluir.setAttribute('aria-label', `Excluir a tarefa ${tarefa.titulo}`);
  excluir.addEventListener('click', () => remover(tarefa, excluir));

  item.append(caixa, rotulo, excluir);
  return item;
}

async function marcar(tarefa, caixa) {
  const concluida = caixa.checked;
  caixa.disabled = true;
  try {
    await chamarApi(`/api/tarefas/${encodeURIComponent(tarefa.id)}`, {
      metodo: 'PATCH',
      dados: { concluida },
    });
    avisar(concluida ? `Tarefa "${tarefa.titulo}" concluída.` : `Tarefa "${tarefa.titulo}" reaberta.`);
    await carregar();
    // A lista foi redesenhada: devolve o foco para a mesma tarefa.
    document.getElementById(idDoCampo(tarefa))?.focus();
  } catch (erro) {
    caixa.checked = !concluida;
    caixa.disabled = false;
    avisar(erro.message, 'erro');
  }
}

async function remover(tarefa, botao) {
  botao.disabled = true;
  try {
    await chamarApi(`/api/tarefas/${encodeURIComponent(tarefa.id)}`, { metodo: 'DELETE' });
    avisar(`Tarefa "${tarefa.titulo}" excluída.`);
    await carregar();
    campo.focus();
  } catch (erro) {
    botao.disabled = false;
    avisar(erro.message, 'erro');
  }
}

formulario.addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const validacao = validarTitulo(campo.value);
  if (!validacao.ok) {
    campo.setAttribute('aria-invalid', 'true');
    avisar(validacao.erro, 'erro');
    campo.focus();
    return;
  }
  campo.removeAttribute('aria-invalid');

  botaoAdicionar.disabled = true;
  try {
    await chamarApi('/api/tarefas', { metodo: 'POST', dados: { titulo: validacao.titulo } });
    formulario.reset();
    avisar('Tarefa adicionada.');
    await carregar();
  } catch (erro) {
    avisar(erro.message, 'erro');
  } finally {
    botaoAdicionar.disabled = false;
    campo.focus();
  }
});

botaoRecarregar.addEventListener('click', () => {
  avisar('');
  carregar();
});

botaoLimpar.addEventListener('click', limparConcluidas);

carregar();
