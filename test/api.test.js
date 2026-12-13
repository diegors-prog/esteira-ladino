import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITE_CORPO, criarServidor, hostPermitido } from '../src/servidor.js';
import { RepositorioArquivo, RepositorioMemoria } from '../src/repositorio.js';

// Ids e relógio previsíveis: cada tarefa nasce um minuto depois da anterior.
function relogioDeTeste() {
  let contador = 0;
  let instante = Date.parse('2026-01-01T09:00:00.000Z');
  return {
    gerarId: () => {
      contador += 1;
      return `id-${contador}`;
    },
    agora: () => {
      instante += 60_000;
      return new Date(instante);
    },
  };
}

async function subir(repositorio) {
  const servidor = criarServidor({ repositorio, ...relogioDeTeste() });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = servidor.address();
  return { servidor, porta: port, base: `http://127.0.0.1:${port}` };
}

async function derrubar(servidor) {
  const fechou = new Promise((resolve, reject) => {
    servidor.close((erro) => (erro ? reject(erro) : resolve()));
  });
  // O fetch mantém conexões abertas (keep-alive); sem isto o close() ficaria esperando.
  servidor.closeAllConnections();
  await fechou;
}

async function pedir(base, caminho, { metodo = 'GET', json, corpo, cabecalhos = {} } = {}) {
  const opcoes = { method: metodo, headers: { ...cabecalhos } };
  if (json !== undefined) {
    opcoes.headers['content-type'] = 'application/json';
    opcoes.body = JSON.stringify(json);
  } else if (corpo !== undefined) {
    opcoes.body = corpo;
  }
  const resposta = await fetch(`${base}${caminho}`, opcoes);
  const texto = await resposta.text();
  return {
    status: resposta.status,
    headers: resposta.headers,
    texto,
    dados: texto && resposta.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(texto) : null,
  };
}

// node:http manda o caminho exatamente como escrito (o fetch normaliza "../" antes de enviar).
// cabecalhos: o node:http deixa trocar o Host (o fetch não), para testar a defesa contra DNS rebinding.
function pedirCru(porta, caminho, cabecalhos = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: porta, path: caminho, method: 'GET', agent: false, headers: cabecalhos }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('API de tarefas (repositório em memória)', () => {
  let servidor;
  let porta;
  let base;

  before(async () => {
    ({ servidor, porta, base } = await subir(new RepositorioMemoria()));
  });

  after(async () => {
    await derrubar(servidor);
  });

  const criar = async (titulo) => {
    const resposta = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo } });
    assert.equal(resposta.status, 201, resposta.texto);
    return resposta.dados;
  };

  describe('caminho feliz', () => {
    it('POST cria a tarefa, com título limpo e Location', async () => {
      const resposta = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo: '  Regar as plantas ' } });
      assert.equal(resposta.status, 201);
      assert.equal(resposta.dados.titulo, 'Regar as plantas');
      assert.equal(resposta.dados.concluida, false);
      assert.match(resposta.dados.id, /^id-\d+$/);
      assert.equal(resposta.headers.get('location'), `/api/tarefas/${resposta.dados.id}`);
    });

    it('GET lista pendentes primeiro e as mais novas antes', async () => {
      const primeira = await criar('Primeira');
      const segunda = await criar('Segunda');
      const terceira = await criar('Terceira');
      const marcada = await pedir(base, `/api/tarefas/${primeira.id}`, { metodo: 'PATCH', json: { concluida: true } });
      assert.equal(marcada.status, 200);

      const resposta = await pedir(base, '/api/tarefas');
      assert.equal(resposta.status, 200);
      const minhas = resposta.dados
        .map((t) => t.id)
        .filter((id) => [primeira.id, segunda.id, terceira.id].includes(id));
      assert.deepEqual(minhas, [terceira.id, segunda.id, primeira.id]);
    });

    it('PATCH marca e desmarca; repetir o mesmo pedido não inverte de novo', async () => {
      const tarefa = await criar('Alternar');
      const caminho = `/api/tarefas/${tarefa.id}`;

      const marcada = await pedir(base, caminho, { metodo: 'PATCH', json: { concluida: true } });
      assert.equal(marcada.status, 200);
      assert.equal(marcada.dados.concluida, true);

      const deNovo = await pedir(base, caminho, { metodo: 'PATCH', json: { concluida: true } });
      assert.equal(deNovo.dados.concluida, true);

      const desmarcada = await pedir(base, caminho, { metodo: 'PATCH', json: { concluida: false } });
      assert.equal(desmarcada.dados.concluida, false);
    });

    it('DELETE remove (204) e a tarefa some da lista', async () => {
      const tarefa = await criar('Apagar');
      const resposta = await pedir(base, `/api/tarefas/${tarefa.id}`, { metodo: 'DELETE' });
      assert.equal(resposta.status, 204);
      assert.equal(resposta.texto, '');

      const lista = await pedir(base, '/api/tarefas');
      assert.ok(!lista.dados.some((t) => t.id === tarefa.id));
    });

    it('serve a página com cabeçalhos de segurança', async () => {
      const resposta = await pedir(base, '/');
      assert.equal(resposta.status, 200);
      assert.match(resposta.headers.get('content-type'), /^text\/html/);
      assert.match(resposta.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal(resposta.headers.get('x-content-type-options'), 'nosniff');
      assert.match(resposta.texto, /<html lang="pt-BR">/);
    });

    it('serve o domínio para o navegador como JavaScript', async () => {
      const resposta = await pedir(base, '/dominio/tarefas.js');
      assert.equal(resposta.status, 200);
      assert.match(resposta.headers.get('content-type'), /^text\/javascript/);
      assert.match(resposta.texto, /export function validarTitulo/);
    });

    it('a API também manda os cabeçalhos de segurança e não deixa guardar em cache', async () => {
      const resposta = await pedir(base, '/api/tarefas');
      assert.match(resposta.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal(resposta.headers.get('cache-control'), 'no-store');
    });
  });

  describe('erros', () => {
    it('400 com JSON inválido', async () => {
      const resposta = await pedir(base, '/api/tarefas', {
        metodo: 'POST',
        corpo: '{"titulo": ',
        cabecalhos: { 'content-type': 'application/json' },
      });
      assert.equal(resposta.status, 400);
      assert.equal(typeof resposta.dados.erro, 'string');
    });

    it('400 com corpo que não é objeto', async () => {
      const resposta = await pedir(base, '/api/tarefas', { metodo: 'POST', json: ['titulo'] });
      assert.equal(resposta.status, 400);
    });

    it('400 com título vazio, sem criar nada', async () => {
      const antes = await pedir(base, '/api/tarefas');
      const resposta = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo: '   ' } });
      assert.equal(resposta.status, 400);
      assert.match(resposta.dados.erro, /título/);
      const depois = await pedir(base, '/api/tarefas');
      assert.equal(depois.dados.length, antes.dados.length);
    });

    it('400 com título longo demais', async () => {
      const resposta = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo: 'a'.repeat(121) } });
      assert.equal(resposta.status, 400);
    });

    it('400 com campo não aceito (inclusive __proto__)', async () => {
      const extra = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo: 'Ok', concluida: true } });
      assert.equal(extra.status, 400);
      const proto = await pedir(base, '/api/tarefas', {
        metodo: 'POST',
        corpo: '{"titulo":"Ok","__proto__":{"admin":true}}',
        cabecalhos: { 'content-type': 'application/json' },
      });
      assert.equal(proto.status, 400);
    });

    it('400 quando PATCH não manda concluida booleano', async () => {
      const tarefa = await criar('Patch ruim');
      const resposta = await pedir(base, `/api/tarefas/${tarefa.id}`, { metodo: 'PATCH', json: { concluida: 'sim' } });
      assert.equal(resposta.status, 400);
    });

    it('415 quando o corpo não é application/json', async () => {
      const resposta = await pedir(base, '/api/tarefas', {
        metodo: 'POST',
        corpo: 'titulo=Oi',
        cabecalhos: { 'content-type': 'application/x-www-form-urlencoded' },
      });
      assert.equal(resposta.status, 415);
    });

    it('404 em PATCH e DELETE de id inexistente', async () => {
      const patch = await pedir(base, '/api/tarefas/nao-existe', { metodo: 'PATCH', json: { concluida: true } });
      assert.equal(patch.status, 404);
      assert.equal(typeof patch.dados.erro, 'string');
      const remocao = await pedir(base, '/api/tarefas/nao-existe', { metodo: 'DELETE' });
      assert.equal(remocao.status, 404);
    });

    it('404 em caminho desconhecido e em arquivo fora da lista', async () => {
      for (const caminho of ['/nada', '/package.json', '/src/servidor.js', '/public/app.js', '/index.html']) {
        const resposta = await pedir(base, caminho);
        assert.equal(resposta.status, 404, caminho);
      }
    });

    it('404 em tentativa de path traversal', async () => {
      for (const caminho of ['/../package.json', '/dominio/../../package.json', '/%2e%2e/package.json']) {
        assert.equal(await pedirCru(porta, caminho), 404, caminho);
      }
    });

    it('405 com método errado, informando o Allow', async () => {
      const colecao = await pedir(base, '/api/tarefas', { metodo: 'PUT', json: { titulo: 'x' } });
      assert.equal(colecao.status, 405);
      assert.equal(colecao.headers.get('allow'), 'GET, POST, DELETE');

      const tarefa = await criar('Método');
      const item = await pedir(base, `/api/tarefas/${tarefa.id}`);
      assert.equal(item.status, 405);
      assert.equal(item.headers.get('allow'), 'PATCH, DELETE');

      const estatico = await pedir(base, '/', { metodo: 'POST', corpo: 'x' });
      assert.equal(estatico.status, 405);
    });

    it('413 com corpo acima de 10 KB', async () => {
      assert.equal(LIMITE_CORPO, 10 * 1024);
      const resposta = await pedir(base, '/api/tarefas', {
        metodo: 'POST',
        json: { titulo: 'a'.repeat(LIMITE_CORPO) },
      });
      assert.equal(resposta.status, 413);
      assert.equal(typeof resposta.dados.erro, 'string');
    });

    it('403 quando o cabeçalho Host não é local (DNS rebinding)', async () => {
      assert.equal(await pedirCru(porta, '/api/tarefas', { Host: 'site-qualquer.example' }), 403);
      assert.equal(await pedirCru(porta, '/', { Host: `site-qualquer.example:${porta}` }), 403);
      assert.equal(await pedirCru(porta, '/api/tarefas', { Host: `localhost:${porta}` }), 200);
    });
  });
});

describe('API: limpar concluídas (DELETE /api/tarefas?concluidas=true)', () => {
  let servidor;
  let base;

  before(async () => {
    ({ servidor, base } = await subir(new RepositorioMemoria()));
  });

  after(async () => {
    await derrubar(servidor);
  });

  const criar = async (titulo, concluida = false) => {
    const resposta = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo } });
    assert.equal(resposta.status, 201, resposta.texto);
    if (concluida) {
      const marcada = await pedir(base, `/api/tarefas/${resposta.dados.id}`, { metodo: 'PATCH', json: { concluida: true } });
      assert.equal(marcada.status, 200);
    }
    return resposta.dados;
  };

  const titulos = async () => (await pedir(base, '/api/tarefas')).dados.map((t) => t.titulo).sort();

  it('sem o parâmetro responde 400 com { erro } e não apaga nada', async () => {
    await criar('Pendente');
    await criar('Feita', true);
    for (const caminho of ['/api/tarefas', '/api/tarefas?concluidas=false', '/api/tarefas?concluidas=1', '/api/tarefas?outra=true', '/api/tarefas?x=1?concluidas=true']) {
      const resposta = await pedir(base, caminho, { metodo: 'DELETE' });
      assert.equal(resposta.status, 400, caminho);
      assert.equal(typeof resposta.dados.erro, 'string', caminho);
      assert.deepEqual(Object.keys(resposta.dados), ['erro'], caminho);
    }
    assert.deepEqual(await titulos(), ['Feita', 'Pendente']);
  });

  it('com concluidas=true remove só as concluídas e devolve a contagem', async () => {
    await criar('Outra feita', true);
    // Um "?" a mais dentro da query não corta o parâmetro.
    const resposta = await pedir(base, '/api/tarefas?nota=a?b&concluidas=true', { metodo: 'DELETE' });
    assert.equal(resposta.status, 200);
    assert.deepEqual(resposta.dados, { removidas: 2 });
    assert.equal(resposta.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await titulos(), ['Pendente']);
  });

  it('a página traz o botão "Limpar concluídas" começando oculto', async () => {
    const pagina = await pedir(base, '/');
    assert.match(pagina.texto, /<button id="limpar-concluidas"[^>]*\bhidden\b[^>]*>Limpar concluídas<\/button>/);
    const script = await pedir(base, '/app.js');
    assert.match(script.texto, /window\.confirm\(/);
    assert.match(script.texto, /\/api\/tarefas\?concluidas=true/);
  });

  it('repetir sem concluídas devolve 0 e mantém as pendentes', async () => {
    const resposta = await pedir(base, '/api/tarefas?concluidas=true', { metodo: 'DELETE' });
    assert.equal(resposta.status, 200);
    assert.deepEqual(resposta.dados, { removidas: 0 });
    assert.deepEqual(await titulos(), ['Pendente']);
  });
});

describe('hostPermitido', () => {
  it('aceita só os nomes locais, com ou sem porta, sem diferenciar maiúsculas', () => {
    assert.equal(hostPermitido('127.0.0.1:3000'), true);
    assert.equal(hostPermitido('LOCALHOST'), true);
    assert.equal(hostPermitido('[::1]:3000'), true);
    assert.equal(hostPermitido('evil.example'), false);
    assert.equal(hostPermitido('localhost.evil.example'), false);
    assert.equal(hostPermitido(''), false);
    assert.equal(hostPermitido(undefined), false);
  });
  it('lista extra vale (ex.: rede local)', () => {
    assert.equal(hostPermitido('meu-pc.local:3000', ['localhost', 'meu-pc.local']), true);
  });
});

describe('API de tarefas (repositório em arquivo)', () => {
  let pasta;
  let arquivo;
  let servidor;
  let base;

  before(async () => {
    pasta = await mkdtemp(join(tmpdir(), 'tarefas-'));
    // Subpasta que ainda não existe: o repositório precisa criá-la.
    arquivo = join(pasta, 'data', 'tarefas.json');
    ({ servidor, base } = await subir(new RepositorioArquivo(arquivo)));
  });

  after(async () => {
    await derrubar(servidor);
    await rm(pasta, { recursive: true, force: true });
  });

  it('o que a API grava sobrevive a um repositório novo (reinício) e não sobra temporário', async () => {
    const criada = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo: 'Persistir' } });
    assert.equal(criada.status, 201);

    const depoisDoReinicio = await new RepositorioArquivo(arquivo).listar();
    assert.deepEqual(depoisDoReinicio.map((t) => t.titulo), ['Persistir']);
    assert.deepEqual(await readdir(join(pasta, 'data')), ['tarefas.json']);
  });

  it('limpar concluídas pela API grava no arquivo e não sobra temporário', async () => {
    const feita = await pedir(base, '/api/tarefas', { metodo: 'POST', json: { titulo: 'Feita no arquivo' } });
    await pedir(base, `/api/tarefas/${feita.dados.id}`, { metodo: 'PATCH', json: { concluida: true } });

    const resposta = await pedir(base, '/api/tarefas?concluidas=true', { metodo: 'DELETE' });
    assert.equal(resposta.status, 200);
    assert.deepEqual(resposta.dados, { removidas: 1 });

    const depoisDoReinicio = await new RepositorioArquivo(arquivo).listar();
    assert.deepEqual(depoisDoReinicio.map((t) => t.titulo), ['Persistir']);
    assert.deepEqual(await readdir(join(pasta, 'data')), ['tarefas.json']);
  });

  it('salvamentos ao mesmo tempo não se perdem', async () => {
    const repositorio = new RepositorioArquivo(join(pasta, 'concorrencia', 'tarefas.json'));
    const tarefas = Array.from({ length: 5 }, (_, i) => ({
      id: `c-${i}`,
      titulo: `Tarefa ${i}`,
      concluida: false,
      criadaEm: new Date(Date.UTC(2026, 0, 1, 9, i)).toISOString(),
    }));
    await Promise.all(tarefas.map((tarefa) => repositorio.salvar(tarefa)));
    assert.equal((await repositorio.listar()).length, 5);

    assert.equal(await repositorio.remover('c-0'), true);
    assert.equal(await repositorio.remover('c-0'), false);
    assert.equal(await repositorio.buscar('c-0'), null);
    assert.equal((await repositorio.buscar('c-1')).titulo, 'Tarefa 1');
  });
});

describe('removerConcluidas nos dois repositórios', () => {
  let pasta;
  let arquivosCriados = 0;

  before(async () => {
    pasta = await mkdtemp(join(tmpdir(), 'tarefas-limpar-'));
  });

  after(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  const iniciais = () => [
    { id: 'p-1', titulo: 'Pendente 1', concluida: false, criadaEm: '2026-01-01T09:01:00.000Z' },
    { id: 'c-1', titulo: 'Concluída 1', concluida: true, criadaEm: '2026-01-01T09:02:00.000Z' },
    { id: 'p-2', titulo: 'Pendente 2', concluida: false, criadaEm: '2026-01-01T09:03:00.000Z' },
    { id: 'c-2', titulo: 'Concluída 2', concluida: true, criadaEm: '2026-01-01T09:04:00.000Z' },
  ];

  const fabricas = {
    memoria: async () => new RepositorioMemoria(iniciais()),
    arquivo: async () => {
      // Arquivo gravado à mão, como os dados que já existiam antes desta mudança.
      arquivosCriados += 1;
      const arquivo = join(pasta, `tarefas-${arquivosCriados}.json`);
      await writeFile(arquivo, JSON.stringify(iniciais()), 'utf8');
      return new RepositorioArquivo(arquivo);
    },
  };

  for (const [nome, fabricar] of Object.entries(fabricas)) {
    it(`${nome}: remove só as concluídas, devolve a contagem e depois 0`, async () => {
      const repositorio = await fabricar();
      assert.equal(await repositorio.removerConcluidas(), 2);
      const restantes = (await repositorio.listar()).map((t) => t.id).sort();
      assert.deepEqual(restantes, ['p-1', 'p-2']);
      assert.equal(await repositorio.removerConcluidas(), 0);
      assert.equal((await repositorio.listar()).length, 2);
    });
  }

  it('arquivo: lista vazia (arquivo inexistente) devolve 0 e não cria o arquivo', async () => {
    const arquivo = join(pasta, 'nao-existe', 'tarefas.json');
    const repositorio = new RepositorioArquivo(arquivo);
    assert.equal(await repositorio.removerConcluidas(), 0);
    await assert.rejects(readdir(join(pasta, 'nao-existe')), { code: 'ENOENT' });
  });

  it('arquivo: limpar junto com um salvamento não perde nenhum dos dois', async () => {
    const repositorio = await fabricas.arquivo();
    const nova = { id: 'p-3', titulo: 'Nova', concluida: false, criadaEm: '2026-01-01T09:05:00.000Z' };
    const [removidas] = await Promise.all([repositorio.removerConcluidas(), repositorio.salvar(nova)]);
    assert.equal(removidas, 2);
    const restantes = (await repositorio.listar()).map((t) => t.id).sort();
    assert.deepEqual(restantes, ['p-1', 'p-2', 'p-3']);
  });
});
