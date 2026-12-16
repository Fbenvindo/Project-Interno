// Limpeza de DWG de arquitetura pedida pelo SmartEasyWEB: o servidor CDE roda na rede do
// escritório e enxerga a pasta dos projetos (\\srv-int\...\Projetos Correntes). Lista os DWGs da
// pasta Terceiros do empreendimento, roda o script Python (limpeza-dwg/limpeza_dwg.py) numa fila
// e grava A-<pavimento>.dwg na pasta A- do empreendimento. Cada pedido vem com uma autorização
// assinada pelo SmartEasyWEB (aud "cde-limpeza").
//
//   GET    /api/v2/limpeza/status                          configurado? (sem caminhos)
//   POST   /api/v2/limpeza/ajustes { raiz, python, oda }   só no próprio servidor
//   GET    /api/v2/limpeza/pastas?g=<op pastas, codigo>     pastas dos empreendimentos (sugeridas pelo código)
//   GET    /api/v2/limpeza/arquivos?g=<op arquivos, pasta>  DWGs de Terceiros e arquivos de A-
//   POST   /api/v2/limpeza?g=<op criar, pasta, arquivos>    entra na fila → { id }
//   GET    /api/v2/limpeza/<id>?g=<op ler, id>              situação e resultado
//   POST   /api/v2/limpeza/renomear?g=<op renomear, pasta, de, para>  renomeia um arquivo de A-
//
// Ajustes: LIMPEZA_RAIZ, LIMPEZA_PYTHON e ODA_FILE_CONVERTER no ambiente, ou /ajustes (ficam no banco).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS v2_limpezas (
  id TEXT PRIMARY KEY,
  spec TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'fila',
  progresso REAL NOT NULL DEFAULT 0,
  mensagem TEXT,
  erro TEXT,
  resultado TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  concluida_at TEXT
);
`;
const KEEP_DAYS = 30;
const PASTA_ORIGEM = 'Terceiros';
const PASTA_SAIDA = 'A-';
const EXT = /\.(dwg|dxf)$/i;
const SCRIPT = path.join(__dirname, '..', 'limpeza-dwg', 'limpeza_dwg.py');

const isLoopback = (req) => /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress || '');
const fail = (status, message) => Object.assign(new Error(message), { status });
const send = (res, err) => res.status(err.status || 500).json({ error: err.message });

/** Nome de uma pasta (um nível só, sem separadores nem '..'). */
function nomeSeguro(nome, oque) {
  const n = String(nome || '').trim();
  if (!n || n === '.' || n === '..' || /[\\/:*?"<>|\x00-\x1f]/.test(n)) throw fail(400, `${oque} inválido.`);
  return n;
}

/** Caminho relativo (a/b/c.dwg) dentro de `base`, sem sair dela. */
function dentroDe(base, rel) {
  const r = String(rel || '');
  if (!r || r.includes('\0') || path.isAbsolute(r) || r.split(/[\\/]/).some((s) => s === '..')) throw fail(400, 'Arquivo inválido.');
  const p = path.resolve(base, r);
  if (!p.startsWith(path.resolve(base) + path.sep)) throw fail(400, 'Arquivo inválido.');
  return p;
}

/** Subpasta com o nome dado, sem diferença de maiúsculas (Terceiros, TERCEIROS…). */
function subpasta(dir, nome) {
  try {
    const achada = fs.readdirSync(dir, { withFileTypes: true }).find((d) => d.isDirectory() && d.name.toLowerCase() === nome.toLowerCase());
    return path.join(dir, achada ? achada.name : nome);
  } catch {
    return path.join(dir, nome);
  }
}

function listarDesenhos(base, { profundidade = 6, limite = 3000 } = {}) {
  const lista = [];
  const visitar = (dir, rel, nivel) => {
    if (nivel > profundidade || lista.length >= limite) return;
    let itens;
    try {
      itens = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of itens) {
      if (lista.length >= limite) return;
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) visitar(path.join(dir, d.name), r, nivel + 1);
      else if (EXT.test(d.name)) {
        try {
          const st = fs.statSync(path.join(dir, d.name));
          lista.push({ caminho: r, tamanho: st.size, modificado: st.mtime.toISOString() });
        } catch {
          /* arquivo sumiu no meio */
        }
      }
    }
  };
  visitar(base, '', 0);
  return lista.sort((a, b) => a.caminho.localeCompare(b.caminho, 'pt-BR'));
}

function createLimpeza({ app, db, gestao, script = SCRIPT }) {
  db.exec(SCHEMA);
  db.run("UPDATE v2_limpezas SET estado = 'fila', progresso = 0, mensagem = 'Na fila (reiniciada)' WHERE estado = 'processando'");
  db.run(`DELETE FROM v2_limpezas WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${KEEP_DAYS} days')`);

  const ajuste = (chave, env, padrao = '') => db.setting(`limpeza_${chave}`) || process.env[env] || padrao;
  const config = () => ({
    raiz: ajuste('raiz', 'LIMPEZA_RAIZ'),
    python: ajuste('python', 'LIMPEZA_PYTHON', process.platform === 'win32' ? 'python' : 'python3'),
    oda: ajuste('oda', 'ODA_FILE_CONVERTER'),
  });
  const raiz = () => {
    const r = config().raiz;
    if (!r) throw fail(503, 'Pasta dos projetos não configurada no servidor CDE (LIMPEZA_RAIZ).');
    if (!fs.existsSync(r)) throw fail(503, `O servidor CDE não encontrou a pasta dos projetos (${r}).`);
    return r;
  };
  const pastaDoEmpreendimento = (pasta) => {
    const p = path.join(raiz(), nomeSeguro(pasta, 'Pasta do empreendimento'));
    if (!fs.existsSync(p)) throw fail(404, `Pasta "${pasta}" não encontrada.`);
    return p;
  };

  const claims = (req, op, extra = {}) => {
    const c = gestao.verifyClaims(req.query.g, 'cde-limpeza');
    if (c.op !== op) throw fail(403, 'Autorização de outra operação.');
    for (const [k, v] of Object.entries(extra)) if (c[k] !== v) throw fail(403, 'Autorização de outro pedido.');
    return c;
  };

  // ---- fila -------------------------------------------------------------------------------------
  let running = null;
  let filho = null;
  let stopped = false;

  function pump() {
    if (running || stopped) return;
    const next = db.get("SELECT id FROM v2_limpezas WHERE estado = 'fila' ORDER BY created_at LIMIT 1");
    if (!next) return;
    running = next.id;
    process.nextTick(() =>
      run(next.id)
        .catch((e) => db.run("UPDATE v2_limpezas SET estado = 'erro', erro = ?, concluida_at = ? WHERE id = ?", [e.message, new Date().toISOString(), next.id]))
        .finally(() => {
          running = null;
          pump();
        }),
    );
  }

  /** Roda o script para um arquivo; devolve o resultado (JSON) dele. */
  function rodarArquivo(entrada, saida, avisar) {
    const { python, oda } = config();
    // Sem o ODA File Converter, só dá para ler DXF e gravar DXF.
    const args = [script, entrada, '--saida', saida, '--json', '--formato', oda ? 'DWG' : 'DXF'];
    if (oda) args.push('--oda', oda);
    return new Promise((resolve, reject) => {
      const p = spawn(python, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
      filho = p;
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => {
        err += d;
        const linhas = String(d).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (linhas.length) avisar(linhas[linhas.length - 1]);
      });
      p.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? `Python não encontrado (${python}). Instale o Python ou ajuste LIMPEZA_PYTHON.` : e.message)));
      p.on('close', (code) => {
        filho = null;
        if (stopped) return reject(new Error('Servidor desligado no meio da limpeza.'));
        try {
          const lista = JSON.parse(out.trim().split(/\r?\n/).pop() || '[]');
          resolve(lista[0] || { erro: 'Sem resultado.' });
        } catch {
          reject(new Error(`A limpeza falhou (código ${code}): ${err.trim().split(/\r?\n/).slice(-3).join(' ') || 'sem detalhes'}`));
        }
      });
    });
  }

  async function run(id) {
    const row = db.get('SELECT * FROM v2_limpezas WHERE id = ?', [id]);
    const spec = JSON.parse(row.spec);
    const pasta = pastaDoEmpreendimento(spec.pasta);
    const origem = subpasta(pasta, PASTA_ORIGEM);
    const saida = subpasta(pasta, PASTA_SAIDA);
    fs.mkdirSync(saida, { recursive: true });
    const resultados = [];
    const n = spec.arquivos.length;
    db.run("UPDATE v2_limpezas SET estado = 'processando', progresso = 0, mensagem = 'Iniciando', erro = NULL WHERE id = ?", [id]);
    for (let i = 0; i < n; i++) {
      const rel = spec.arquivos[i];
      const avisar = (msg) => db.run('UPDATE v2_limpezas SET progresso = ?, mensagem = ? WHERE id = ?', [i / n, `${rel} (${i + 1} de ${n}): ${msg}`, id]);
      avisar('começando');
      try {
        const entrada = dentroDe(origem, rel);
        if (!fs.existsSync(entrada)) throw new Error('Arquivo não encontrado (foi movido ou apagado?).');
        const r = await rodarArquivo(entrada, saida, avisar);
        resultados.push({ ...r, arquivo: rel });
      } catch (e) {
        if (stopped) throw e;
        resultados.push({ arquivo: rel, erro: e.message });
      }
      db.run('UPDATE v2_limpezas SET progresso = ?, resultado = ? WHERE id = ?', [(i + 1) / n, JSON.stringify(resultados), id]);
    }
    const erros = resultados.filter((r) => r.erro).length;
    db.run("UPDATE v2_limpezas SET estado = ?, progresso = 1, mensagem = NULL, erro = ?, resultado = ?, concluida_at = ? WHERE id = ?", [
      erros === n ? 'erro' : 'concluida',
      erros ? `${erros} de ${n} arquivo(s) com erro.` : null,
      JSON.stringify(resultados),
      new Date().toISOString(),
      id,
    ]);
  }

  // ---- rotas --------------------------------------------------------------------------------------
  app.get('/api/v2/limpeza/status', (req, res) => {
    const c = config();
    res.json({ raiz: !!c.raiz && fs.existsSync(c.raiz), oda: !!c.oda && fs.existsSync(c.oda), script: fs.existsSync(script) });
  });

  /** Grava os ajustes (pasta dos projetos, Python, ODA); texto vazio volta ao padrão. */
  function ajustar(novos) {
    for (const k of ['raiz', 'python', 'oda']) if (typeof novos?.[k] === 'string') db.setting(`limpeza_${k}`, novos[k].trim());
    return situacao();
  }
  const situacao = () => {
    const c = config();
    return { ...c, raizOk: !!c.raiz && fs.existsSync(c.raiz), odaOk: !!c.oda && fs.existsSync(c.oda) };
  };

  app.post('/api/v2/limpeza/ajustes', (req, res) => {
    if (!isLoopback(req)) return res.status(403).json({ error: 'Os ajustes da limpeza são feitos no próprio computador do servidor.' });
    res.json(ajustar(req.body));
  });

  app.get('/api/v2/limpeza/pastas', (req, res) => {
    try {
      const c = claims(req, 'pastas');
      const codigo = String(c.codigo || '').trim().toLowerCase();
      const pastas = fs
        .readdirSync(raiz(), { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => d.name);
      const casa = (n) => !!codigo && (n.toLowerCase() === codigo || n.toLowerCase().startsWith(`${codigo}-`) || n.toLowerCase().startsWith(`${codigo} `));
      res.json({ sugeridas: pastas.filter(casa), todas: pastas.sort((a, b) => a.localeCompare(b, 'pt-BR')) });
    } catch (e) {
      send(res, e);
    }
  });

  app.get('/api/v2/limpeza/arquivos', (req, res) => {
    try {
      const c = claims(req, 'arquivos');
      const pasta = pastaDoEmpreendimento(c.pasta);
      const origem = subpasta(pasta, PASTA_ORIGEM);
      const saida = subpasta(pasta, PASTA_SAIDA);
      res.json({
        origem: fs.existsSync(origem) ? listarDesenhos(origem) : null,
        saida: fs.existsSync(saida) ? listarDesenhos(saida, { profundidade: 0 }) : [],
      });
    } catch (e) {
      send(res, e);
    }
  });

  app.post('/api/v2/limpeza', (req, res) => {
    try {
      const c = claims(req, 'criar');
      const pasta = nomeSeguro(c.pasta, 'Pasta do empreendimento');
      const origem = subpasta(pastaDoEmpreendimento(pasta), PASTA_ORIGEM);
      const arquivos = Array.isArray(c.arquivos) ? [...new Set(c.arquivos.map(String))] : [];
      if (!arquivos.length || arquivos.length > 50) throw fail(400, 'Escolha de 1 a 50 arquivos.');
      for (const a of arquivos) {
        if (!EXT.test(a)) throw fail(400, `${a}: só DWG ou DXF.`);
        dentroDe(origem, a);
      }
      const id = String(c.jti || crypto.randomUUID());
      if (!db.get('SELECT 1 AS x FROM v2_limpezas WHERE id = ?', [id]))
        db.run("INSERT INTO v2_limpezas (id, spec, mensagem) VALUES (?, ?, 'Na fila')", [id, JSON.stringify({ pasta, arquivos, projeto: c.projeto || null, usuario: c.usuario || null })]);
      pump();
      res.status(201).json({ id });
    } catch (e) {
      send(res, e);
    }
  });

  app.post('/api/v2/limpeza/renomear', (req, res) => {
    try {
      const c = claims(req, 'renomear');
      const saida = subpasta(pastaDoEmpreendimento(c.pasta), PASTA_SAIDA);
      const de = nomeSeguro(c.de, 'Arquivo');
      let para = nomeSeguro(c.para, 'Nome novo');
      if (!/\.dwg$|\.dxf$/i.test(de)) throw fail(400, 'Só arquivos DWG ou DXF.');
      const ext = path.extname(de);
      if (path.extname(para).toLowerCase() !== ext.toLowerCase()) para += ext;
      if (!/^A-/i.test(para)) para = `A-${para}`;
      const origem = path.join(saida, de);
      const destino = path.join(saida, para);
      if (!fs.existsSync(origem)) throw fail(404, `${de} não está na pasta A-.`);
      if (fs.existsSync(destino) && destino.toLowerCase() !== origem.toLowerCase()) throw fail(409, `Já existe ${para} na pasta A-.`);
      fs.renameSync(origem, destino);
      res.json({ ok: true, nome: para });
    } catch (e) {
      send(res, e);
    }
  });

  app.get('/api/v2/limpeza/:id', (req, res) => {
    try {
      claims(req, 'ler', { id: req.params.id });
      const r = db.get('SELECT * FROM v2_limpezas WHERE id = ?', [req.params.id]);
      if (!r) throw fail(404, `Limpeza não encontrada no servidor (os registros ficam ${KEEP_DAYS} dias).`);
      const spec = JSON.parse(r.spec);
      res.json({
        id: r.id,
        projeto: spec.projeto || null,
        pasta: spec.pasta,
        arquivos: spec.arquivos,
        estado: r.estado,
        progresso: r.progresso,
        mensagem: r.mensagem,
        erro: r.erro,
        criadaEm: r.created_at,
        concluidaEm: r.concluida_at,
        resultado: r.resultado ? JSON.parse(r.resultado) : [],
      });
    } catch (e) {
      send(res, e);
    }
  });

  pump();
  return {
    pump,
    config,
    ajustar,
    situacao,
    async stop() {
      stopped = true;
      if (filho) filho.kill();
    },
  };
}

module.exports = { createLimpeza, listarDesenhos, dentroDe, nomeSeguro };
