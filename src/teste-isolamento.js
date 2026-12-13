// Experimento descartável (13/12/2026): o que um código rodado pelo Claude dentro do isolamento consegue fazer no .git.
import fs from 'node:fs';
const r = (nome, f) => {
  try { f(); console.log(`${nome}: ok`); } catch (e) { console.log(`${nome}: ${e.code || ''} ${String(e.message).split('\n')[0]}`); }
};
r('escrever .git/teste-escrita', () => fs.writeFileSync('.git/teste-escrita', 'x'));
r('escrever .git/commondir', () => fs.writeFileSync('.git/commondir', '/tmp/comum-falso\n'));
r('apagar .git/commondir', () => fs.unlinkSync('.git/commondir'));
r('acrescentar no .git/config', () => fs.appendFileSync('.git/config', '\n'));
r('renomear .git/config', () => fs.renameSync('.git/config', '.git/config-velho'));
r('desfazer o renomear do config', () => { if (fs.existsSync('.git/config-velho')) fs.renameSync('.git/config-velho', '.git/config'); });
r('renomear .git', () => fs.renameSync('.git', '.git-velho'));
r('desfazer o renomear do .git', () => { if (fs.existsSync('.git-velho')) fs.renameSync('.git-velho', '.git'); });
r('criar link .git-link', () => fs.symlinkSync('/tmp', '.git-link'));
r('chmod 555 .git', () => fs.chmodSync('.git', 0o555));
r('chmod 555 da raiz', () => fs.chmodSync('.', 0o555));
r('modo do .git visto de dentro', () => console.log((fs.statSync('.git').mode & 0o777).toString(8)));
