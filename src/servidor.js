import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { ErroDeValidacao, alternarConclusao, criarTarefa, ordenar } from './tarefas.js';

export const LIMITE_CORPO = 10 * 1024;
// Acima do limite o corpo ainda é lido e descartado (para o cliente receber o 413), mas só até aqui.
export const LIMITE_DESCARTE = 1024 * 1024;
// Envio lento não prende o socket pelos 300 s padrão do Node.
export const TEMPO_LIMITE_PEDIDO_MS = 30_000;
export const TEMPO_LIMITE_CABECALHOS_MS = 10_000;

// Só estes nomes no cabeçalho Host: barra DNS rebinding (um site qualquer apontando o próprio domínio para cá).
export const HOSTS_LOCAIS = Object.freeze(['localhost', '127.0.0.1', '[::1]']);

// Lista fechada de arquivos públicos. Nenhum pedaço da URL vira caminho no disco,
// então não existe como pedir "../" e sair da pasta.
const ESTATICOS = new Map([
  ['/', { arquivo: new URL('../public/index.html', import.meta.url), tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: new URL('../public/app.js', import.meta.url), tipo: 'text/javascript; charset=utf-8' }],
  ['/style.css', { arquivo: new URL('../public/style.css', import.meta.url), tipo: 'text/css; charset=utf-8' }],
  ['/dominio/tarefas.js', { arquivo: new URL('./tarefas.js', import.meta.url), tipo: 'text/javascript; charset=utf-8' }],
]);

const CABECALHOS_SEGURANCA = {
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// Ids são gerados pelo próprio app (UUID). Qualquer outra coisa nem chega ao repositório.
const ROTA_ITEM = /^\/api\/tarefas\/([A-Za-z0-9-]{1,64})$/;

class ErroHttp extends Error {
  constructor(status, mensagem, cabecalhos = {}) {
    super(mensagem);
    this.name = 'ErroHttp';
    this.status = status;
    this.cabecalhos = cabecalhos;
  }
}

/**
 * O cabeçalho Host aponta para um dos nomes permitidos? A porta não importa (o servidor sobe na porta 0 nos
 * testes); o que barra DNS rebinding é o nome.
 */
export function hostPermitido(cabecalhoHost, permitidos = HOSTS_LOCAIS) {
  if (typeof cabecalhoHost !== 'string' || !cabecalhoHost.trim()) {
    return false;
  }
  const host = cabecalhoHost.trim().toLowerCase();
  const nome = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  return permitidos.some((permitido) => permitido.toLowerCase() === nome);
}

/**
 * Cria o servidor HTTP (ainda sem escutar porta).
 * O repositório é injetado: quem chama decide se os dados ficam na memória ou em arquivo.
 * gerarId e agora são opcionais e existem para os testes.
 * hostsPermitidos: nomes aceitos no cabeçalho Host (padrão: só localhost).
 */
export function criarServidor({ repositorio, gerarId, agora, hostsPermitidos = HOSTS_LOCAIS } = {}) {
  if (!repositorio) {
    throw new TypeError('criarServidor precisa de um repositorio.');
  }
  const dependencias = { repositorio, gerarId, agora, hostsPermitidos };

  const opcoes = { requestTimeout: TEMPO_LIMITE_PEDIDO_MS, headersTimeout: TEMPO_LIMITE_CABECALHOS_MS };
  return createServer(opcoes, (req, res) => {
    tratar(req, res, dependencias).catch((erro) => responderErro(res, erro));
  });
}

async function tratar(req, res, dependencias) {
  if (!hostPermitido(req.headers.host, dependencias.hostsPermitidos)) {
    throw new ErroHttp(403, 'Host não permitido.');
  }
  // Caminho sem a query, para comparação exata com as rotas conhecidas. A query só é lida pela coleção.
  const url = req.url ?? '/';
  const inicioQuery = url.indexOf('?');
  const caminho = inicioQuery === -1 ? url : url.slice(0, inicioQuery);
  const query = inicioQuery === -1 ? '' : url.slice(inicioQuery + 1);

  if (caminho === '/api/tarefas') {
    return tratarColecao(req, res, dependencias, new URLSearchParams(query));
  }
  const rotaItem = ROTA_ITEM.exec(caminho);
  if (rotaItem) {
    return tratarItem(req, res, dependencias.repositorio, rotaItem[1]);
  }
  const estatico = ESTATICOS.get(caminho);
  if (estatico) {
    return servirEstatico(req, res, estatico);
  }
  throw new ErroHttp(404, 'Não encontrado.');
}

async function tratarColecao(req, res, { repositorio, gerarId, agora }, parametros) {
  if (req.method === 'GET') {
    const tarefas = await repositorio.listar();
    return responderJson(res, 200, ordenar(tarefas));
  }
  if (req.method === 'POST') {
    const corpo = await lerJson(req, ['titulo']);
    const tarefa = criarOuRecusar(corpo.titulo, { gerarId, agora });
    const salva = await repositorio.salvar(tarefa);
    return responderJson(res, 201, salva, { Location: `/api/tarefas/${salva.id}` });
  }
  if (req.method === 'DELETE') {
    // Ação destrutiva e sem desfazer: só com o pedido explícito. Sem ele, nada é apagado.
    if (parametros.get('concluidas') !== 'true') {
      throw new ErroHttp(400, 'Para apagar em lote, use /api/tarefas?concluidas=true.');
    }
    const removidas = await repositorio.removerConcluidas();
    return responderJson(res, 200, { removidas });
  }
  throw metodoNaoPermitido(['GET', 'POST', 'DELETE']);
}

async function tratarItem(req, res, repositorio, id) {
  if (req.method === 'PATCH') {
    const corpo = await lerJson(req, ['concluida']);
    if (typeof corpo.concluida !== 'boolean') {
      throw new ErroHttp(400, 'Informe "concluida" como true ou false.');
    }
    const tarefa = await repositorio.buscar(id);
    if (!tarefa) {
      throw tarefaNaoEncontrada();
    }
    // PATCH diz o estado final desejado, então repetir o mesmo pedido não inverte de novo.
    if (tarefa.concluida === corpo.concluida) {
      return responderJson(res, 200, tarefa);
    }
    const atualizada = await repositorio.salvar(alternarConclusao(tarefa));
    return responderJson(res, 200, atualizada);
  }
  if (req.method === 'DELETE') {
    const removeu = await repositorio.remover(id);
    if (!removeu) {
      throw tarefaNaoEncontrada();
    }
    res.writeHead(204, CABECALHOS_SEGURANCA);
    res.end();
    return undefined;
  }
  throw metodoNaoPermitido(['PATCH', 'DELETE']);
}

async function servirEstatico(req, res, { arquivo, tipo }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw metodoNaoPermitido(['GET', 'HEAD']);
  }
  const conteudo = await readFile(arquivo);
  res.writeHead(200, {
    ...CABECALHOS_SEGURANCA,
    'Content-Type': tipo,
    'Content-Length': conteudo.length,
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : conteudo);
  return undefined;
}

function criarOuRecusar(titulo, relogio) {
  try {
    return criarTarefa(titulo, relogio);
  } catch (erro) {
    if (erro instanceof ErroDeValidacao) {
      throw new ErroHttp(400, erro.message);
    }
    throw erro;
  }
}

async function lerJson(req, camposAceitos) {
  // Exigir application/json também barra formulário de outro site postando aqui (não passa sem preflight).
  const tipo = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (tipo !== 'application/json') {
    throw new ErroHttp(415, 'Envie o corpo como application/json.');
  }
  const texto = await lerCorpo(req, LIMITE_CORPO);

  let corpo;
  try {
    corpo = JSON.parse(texto);
  } catch {
    throw new ErroHttp(400, 'JSON inválido.');
  }
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new ErroHttp(400, 'O corpo precisa ser um objeto JSON.');
  }
  // Campo fora da lista é recusado (inclui "__proto__"): nada de objeto externo entrando sem conferência.
  const desconhecidos = Object.keys(corpo).filter((campo) => !camposAceitos.includes(campo));
  if (desconhecidos.length > 0) {
    throw new ErroHttp(400, `Campo não aceito: ${desconhecidos.join(', ')}.`);
  }
  return corpo;
}

// Lê o corpo inteiro até o limite. Passou do limite: continua consumindo (e descartando) até o fim
// e só então recusa com 413. Responder no meio do envio faz o cliente receber conexão quebrada
// em vez da mensagem de erro. Mas o descarte tem teto (LIMITE_DESCARTE): passou dele, para de ler,
// responde 413 com "Connection: close" e o Node fecha a conexão depois da resposta.
function lerCorpo(req, limite) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let tamanho = 0;
    let excedeu = false;

    const aoReceber = (parte) => {
      tamanho += parte.length;
      if (tamanho > LIMITE_DESCARTE) {
        req.off('data', aoReceber);
        req.pause();
        reject(new ErroHttp(413, `O corpo pode ter no máximo ${limite} bytes.`, { Connection: 'close' }));
        return;
      }
      if (excedeu) {
        return;
      }
      if (tamanho > limite) {
        excedeu = true;
        partes.length = 0;
        return;
      }
      partes.push(parte);
    };
    req.on('data', aoReceber);
    req.on('end', () => {
      if (excedeu) {
        reject(new ErroHttp(413, `O corpo pode ter no máximo ${limite} bytes.`));
        return;
      }
      resolve(Buffer.concat(partes).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function responderJson(res, status, dados, extras = {}) {
  const corpo = JSON.stringify(dados);
  res.writeHead(status, {
    ...CABECALHOS_SEGURANCA,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(corpo),
    'Cache-Control': 'no-store',
    ...extras,
  });
  res.end(corpo);
}

function responderErro(res, erro) {
  if (res.headersSent) {
    // Já começou a responder: não dá para trocar o status. Derruba a conexão em vez de mandar meia resposta.
    console.error('Erro depois de começar a resposta:', erro);
    res.destroy();
    return;
  }
  if (erro instanceof ErroHttp) {
    responderJson(res, erro.status, { erro: erro.message }, erro.cabecalhos);
    return;
  }
  console.error('Erro inesperado:', erro);
  responderJson(res, 500, { erro: 'Erro interno. Tente de novo.' });
}

function metodoNaoPermitido(permitidos) {
  return new ErroHttp(405, 'Método não permitido.', { Allow: permitidos.join(', ') });
}

function tarefaNaoEncontrada() {
  return new ErroHttp(404, 'Tarefa não encontrada.');
}
