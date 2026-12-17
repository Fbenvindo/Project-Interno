// Limpeza de DWG pedida pelo SmartEasyWEB: pastas, arquivos, recusas, fila (com o script Python
// de verdade, gravando DXF porque aqui não há ODA File Converter) e renomear.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer } = require('../server/start');

const python = process.env.LIMPEZA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
let temEzdxf = true;
try {
  execFileSync(python, ['-c', 'import ezdxf'], { stdio: 'ignore' });
} catch {
  temEzdxf = false;
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cde-limpeza-'));
const raiz = path.join(dataDir, 'Projetos Correntes');
const pasta = '643-hdauf-hbsaude';
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
let srv;
let web;
let base;

function sign(aud, extra) {
  const now = Math.floor(Date.now() / 1000);
  const c = { aud, jti: crypto.randomUUID(), iat: now, exp: now + 600, emissor: 'smarteasyweb', ...extra };
  const p = Buffer.from(JSON.stringify(c)).toString('base64url');
  return `${p}.${crypto.sign(null, Buffer.from(p), privateKey).toString('base64url')}`;
}
const g = (extra) => sign('cde-limpeza', extra);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  fs.mkdirSync(path.join(raiz, pasta, 'Terceiros', 'Arquitetura'), { recursive: true });
  fs.mkdirSync(path.join(raiz, '700-outro'), { recursive: true });
  fs.writeFileSync(path.join(raiz, pasta, 'Terceiros', 'leia-me.txt'), 'x');
  if (temEzdxf) {
    // Desenho de dois pavimentos do teste do Python.
    const dir = path.join(__dirname, '..', 'limpeza-dwg');
    execFileSync(python, ['-c', `import sys; sys.path.insert(0, r'${dir}'); from test_limpeza_dwg import desenho_dois_pavimentos as d; d(r'${path.join(raiz, pasta, 'Terceiros', 'Arquitetura', 'ARQ-100.dxf')}')`]);
  } else {
    fs.writeFileSync(path.join(raiz, pasta, 'Terceiros', 'Arquitetura', 'ARQ-100.dxf'), '0\nEOF\n');
  }
  process.env.LIMPEZA_RAIZ = raiz;
  delete process.env.ODA_FILE_CONVERTER;
  web = http.createServer((req, res) => res.end(JSON.stringify({ emissor: 'smarteasyweb', chave: pem })));
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  srv = await startServer({ dataDir, port: 0, host: '127.0.0.1', webDir: path.join(dataDir, 'sem-web') });
  base = `http://127.0.0.1:${srv.port}`;
  await srv.gestao.link(`http://127.0.0.1:${web.address().port}`);
});
test.after(async () => {
  await srv?.close();
  web?.close();
  delete process.env.LIMPEZA_RAIZ;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('pastas e arquivos do empreendimento', async () => {
  const st = await (await fetch(`${base}/api/v2/limpeza/status`)).json();
  assert.equal(st.raiz, true);
  assert.equal(st.oda, false);

  let r = await fetch(`${base}/api/v2/limpeza/pastas?g=${g({ op: 'pastas', codigo: '643' })}`);
  assert.equal(r.status, 200);
  const p = await r.json();
  assert.deepEqual(p.sugeridas, [pasta]);
  assert.deepEqual(p.todas, [pasta, '700-outro']);

  r = await fetch(`${base}/api/v2/limpeza/arquivos?g=${g({ op: 'arquivos', pasta })}`);
  const a = await r.json();
  assert.deepEqual(a.origem.map((x) => x.caminho), ['Arquitetura/ARQ-100.dxf']);
  assert.deepEqual(a.saida, []);
});

test('recusas', async () => {
  // Vale de outra finalidade ou operação.
  assert.equal((await fetch(`${base}/api/v2/limpeza/pastas?g=${sign('cde-analise', { op: 'pastas' })}`)).status, 403);
  assert.equal((await fetch(`${base}/api/v2/limpeza/arquivos?g=${g({ op: 'pastas', pasta })}`)).status, 403);
  // Fora da pasta dos projetos.
  assert.equal((await fetch(`${base}/api/v2/limpeza/arquivos?g=${g({ op: 'arquivos', pasta: '..' })}`)).status, 400);
  assert.equal((await fetch(`${base}/api/v2/limpeza/arquivos?g=${g({ op: 'arquivos', pasta: '643-hdauf-hbsaude/../700-outro' })}`)).status, 400);
  const criar = (arquivos) => fetch(`${base}/api/v2/limpeza?g=${g({ op: 'criar', pasta, arquivos })}`, { method: 'POST' });
  assert.equal((await criar(['../../segredo.dwg'])).status, 400);
  assert.equal((await criar(['leia-me.txt'])).status, 400);
  assert.equal((await criar([])).status, 400);
  // Leitura com vale de outro pedido.
  assert.equal((await fetch(`${base}/api/v2/limpeza/naoexiste?g=${g({ op: 'ler', id: 'outro' })}`)).status, 403);
});

test('limpeza na fila grava na pasta A- e renomeia', { skip: !temEzdxf && 'Python com ezdxf não disponível' }, async () => {
  let r = await fetch(`${base}/api/v2/limpeza?g=${g({ op: 'criar', pasta, arquivos: ['Arquitetura/ARQ-100.dxf'], projeto: 'proj1' })}`, { method: 'POST' });
  assert.equal(r.status, 201);
  const { id } = await r.json();
  let s;
  for (let i = 0; i < 120; i++) {
    s = await (await fetch(`${base}/api/v2/limpeza/${id}?g=${g({ op: 'ler', id })}`)).json();
    if (s.estado === 'concluida' || s.estado === 'erro') break;
    await sleep(250);
  }
  assert.equal(s.estado, 'concluida', JSON.stringify(s));
  assert.equal(s.projeto, 'proj1');
  assert.deepEqual(s.resultado[0].pavimentos.map((p) => p.arquivo).sort(), ['A-PAV. TIPO.dxf', 'A-PAV. TÉRREO.dxf']);
  const saida = path.join(raiz, pasta, 'A-');
  assert.ok(fs.existsSync(path.join(saida, 'A-PAV. TIPO.dxf')));

  // Renomear: o prefixo A- e a extensão ficam.
  r = await fetch(`${base}/api/v2/limpeza/renomear?g=${g({ op: 'renomear', pasta, de: 'A-PAV. TIPO.dxf', para: 'TIPO' })}`, { method: 'POST' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).nome, 'A-TIPO.dxf');
  assert.ok(fs.existsSync(path.join(saida, 'A-TIPO.dxf')));
  r = await fetch(`${base}/api/v2/limpeza/renomear?g=${g({ op: 'renomear', pasta, de: 'A-TIPO.dxf', para: 'A-PAV. TÉRREO' })}`, { method: 'POST' });
  assert.equal(r.status, 409, 'não sobrescreve');
  r = await fetch(`${base}/api/v2/limpeza/renomear?g=${g({ op: 'renomear', pasta, de: 'A-TIPO.dxf', para: '../fora' })}`, { method: 'POST' });
  assert.equal(r.status, 400);

  const a = await (await fetch(`${base}/api/v2/limpeza/arquivos?g=${g({ op: 'arquivos', pasta })}`)).json();
  assert.deepEqual(a.saida.map((x) => x.caminho), ['A-PAV. TÉRREO.dxf', 'A-TIPO.dxf']);
});
