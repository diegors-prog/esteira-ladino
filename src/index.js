import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { RepositorioArquivo } from './repositorio.js';
import { HOSTS_LOCAIS, criarServidor } from './servidor.js';

// `||` e não `??`: PORT vazia ("") também cai no padrão, em vez de virar 0 (porta aleatória).
const porta = Number(process.env.PORT || 3000);
if (!Number.isInteger(porta) || porta < 0 || porta > 65535) {
  console.error(`PORT inválida: "${process.env.PORT}". Use um número de 0 a 65535.`);
  process.exit(1);
}

// Os dados ficam em data/tarefas.json, na raiz do projeto (a pasta está no .gitignore).
const arquivo = fileURLToPath(new URL('../data/tarefas.json', import.meta.url));
// Sem login: por padrão só esta máquina acessa (127.0.0.1). Para abrir na rede, defina HOST (ex.: 0.0.0.0)
// e HOSTS_PERMITIDOS com os nomes que vão aparecer no cabeçalho Host (ex.: "192.168.0.10,meu-pc.local").
const host = process.env.HOST || '127.0.0.1';
const hostsExtras = (process.env.HOSTS_PERMITIDOS || '')
  .split(',')
  .map((nome) => nome.trim())
  .filter(Boolean);
const servidor = criarServidor({
  repositorio: new RepositorioArquivo(arquivo),
  hostsPermitidos: [...HOSTS_LOCAIS, ...hostsExtras],
});

servidor.listen(porta, host);
await once(servidor, 'listening');

const { port } = servidor.address();
console.log(`Lista de tarefas no ar: http://localhost:${port}`);

function desligar(sinal) {
  console.log(`Recebi ${sinal}, desligando...`);
  servidor.close(() => process.exit(0));
  servidor.closeIdleConnections();
}

process.once('SIGINT', desligar);
process.once('SIGTERM', desligar);
