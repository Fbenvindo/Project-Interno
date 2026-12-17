// API da análise de projetos por IA. Todas as rotas exigem login.
//
//   GET   /api/ia/status                       disciplinas disponíveis e se a IA está configurada
//   POST  /api/ia/checklists/:id/analises      inicia uma análise { documento_ids, fase }
//   GET   /api/ia/checklists/:id/analises      análises do checklist (mais recentes primeiro)
//   GET   /api/ia/analises/:id                 análise com os pareceres
//   PATCH /api/ia/pareceres/:id                revisão do perito { revisao, situacao_final, comentario_final }

const analisador = require('../services/analiseIA/analisador');
const { SITUACOES, FASES } = require('../services/analiseIA/prompt');
const { criarProvedor } = require('../services/analiseIA/provedores');

const EM_ANDAMENTO = ['na_fila', 'lendo_documentos', 'analisando'];
const REVISOES = ['pendente', 'aceito', 'editado', 'rejeitado'];

function registerAnaliseIA(app, { pool, resolveUser, storage, provedorFactory = criarProvedor }) {
  const auth = async (req, res, next) => {
    try {
      const user = await resolveUser(req);
      if (!user) return res.status(401).json({ error: 'Faça login para usar a análise por IA.' });
      req.iaUser = user;
      next();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  };
  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!err.status) console.error(`IA ${req.method} ${req.path}`, err);
      res.status(err.status || 500).json({ error: err.message });
    }
  };
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const idOf = (raw) => {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) throw fail(400, 'Identificador inválido.');
    return id;
  };

  // Análises que estavam rodando quando o servidor parou não vão terminar: marca como erro.
  pool.query(
    `UPDATE ia_analises SET status = 'erro', erro = 'Análise interrompida (o servidor reiniciou). Inicie de novo.', finished_at = now()
     WHERE status = ANY($1::text[])`,
    [EM_ANDAMENTO],
  ).catch(() => {});

  app.get('/api/ia/status', auth, wrap(async (req, res) => {
    const provedor = process.env.IA_PROVEDOR || 'claude';
    res.json({
      disciplinas: Object.keys(analisador.BASES),
      fases: FASES,
      provedor,
      configurada: provedor !== 'claude' || !!process.env.ANTHROPIC_API_KEY,
    });
  }));

  app.post('/api/ia/checklists/:id/analises', auth, wrap(async (req, res) => {
    const checklistId = idOf(req.params.id);
    const checklist = (await pool.query('SELECT id, tipo, empreendimento_id FROM checklists WHERE id = $1', [checklistId])).rows[0];
    if (!checklist) throw fail(404, 'Checklist não encontrado.');
    if (!analisador.baseDoChecklist(checklist.tipo)) throw fail(400, `Análise por IA ainda não disponível para checklists de ${checklist.tipo}.`);
    if (!checklist.empreendimento_id) throw fail(400, 'O checklist não está ligado a um empreendimento.');
    const documentoIds = (req.body?.documento_ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!documentoIds.length) throw fail(400, 'Escolha ao menos um documento do CDE.');
    const fase = FASES[req.body?.fase] ? req.body.fase : null;

    if ((process.env.IA_PROVEDOR || 'claude') === 'claude' && !process.env.ANTHROPIC_API_KEY) {
      throw fail(503, 'A análise por IA não está configurada no servidor (falta ANTHROPIC_API_KEY).');
    }
    const provedor = provedorFactory();
    const emCurso = await pool.query('SELECT id FROM ia_analises WHERE checklist_id = $1 AND status = ANY($2::text[]) LIMIT 1', [checklistId, EM_ANDAMENTO]);
    if (emCurso.rows[0]) throw fail(409, 'Já há uma análise em andamento neste checklist.');

    const r = await pool.query(
      `INSERT INTO ia_analises (checklist_id, empreendimento_id, disciplina, fase, documentos, provedor, modelo, criado_por, criado_por_nome)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        checklistId, checklist.empreendimento_id, String(checklist.tipo).trim(), fase,
        JSON.stringify(documentoIds.map((id) => ({ id }))), provedor.nome, provedor.modelo,
        String(req.iaUser.id), req.iaUser.name || null,
      ],
    );
    const analise = r.rows[0];
    setImmediate(() => analisador.executarAnalise(analise.id, { pool, storage, provedor }));
    res.status(202).json(analise);
  }));

  app.get('/api/ia/checklists/:id/analises', auth, wrap(async (req, res) => {
    const r = await pool.query(
      `SELECT a.*,
              (SELECT COUNT(*)::int FROM ia_pareceres p WHERE p.analise_id = a.id) AS total_pareceres,
              (SELECT COUNT(*)::int FROM ia_pareceres p WHERE p.analise_id = a.id AND p.revisao <> 'pendente') AS revisados
       FROM ia_analises a WHERE a.checklist_id = $1 ORDER BY a.id DESC LIMIT 50`,
      [idOf(req.params.id)],
    );
    res.json(r.rows);
  }));

  app.get('/api/ia/analises/:id', auth, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    const a = (await pool.query('SELECT * FROM ia_analises WHERE id = $1', [id])).rows[0];
    if (!a) throw fail(404, 'Análise não encontrada.');
    const p = await pool.query(
      `SELECT p.* FROM ia_pareceres p
       LEFT JOIN checklist_items i ON i.id = p.checklist_item_id
       WHERE p.analise_id = $1 ORDER BY i.ordem NULLS LAST, p.checklist_item_id, p.id`,
      [id],
    );
    res.json({ ...a, pareceres: p.rows });
  }));

  app.patch('/api/ia/pareceres/:id', auth, wrap(async (req, res) => {
    const id = idOf(req.params.id);
    const b = req.body || {};
    if (!REVISOES.includes(b.revisao)) throw fail(400, 'Revisão inválida.');
    const atual = (await pool.query('SELECT * FROM ia_pareceres WHERE id = $1', [id])).rows[0];
    if (!atual) throw fail(404, 'Parecer não encontrado.');

    let situacaoFinal = null;
    let comentarioFinal = null;
    if (b.revisao === 'aceito') {
      if (!atual.situacao) throw fail(400, 'Este item ficou sem parecer da IA; use "editar" para registrar o seu.');
      situacaoFinal = atual.situacao;
      comentarioFinal = atual.comentario;
    } else if (b.revisao === 'editado') {
      if (!SITUACOES.includes(b.situacao_final)) throw fail(400, 'Situação inválida.');
      situacaoFinal = b.situacao_final;
      comentarioFinal = String(b.comentario_final || '').trim();
    }
    const pendente = b.revisao === 'pendente';
    const r = await pool.query(
      `UPDATE ia_pareceres SET revisao = $2, situacao_final = $3, comentario_final = $4,
              revisado_por = $5, revisado_por_nome = $6, revisado_em = $7
       WHERE id = $1 RETURNING *`,
      [
        id, b.revisao, situacaoFinal, comentarioFinal,
        pendente ? null : String(req.iaUser.id), pendente ? null : req.iaUser.name || null, pendente ? null : new Date(),
      ],
    );
    res.json(r.rows[0]);
  }));
}

module.exports = { registerAnaliseIA, EM_ANDAMENTO, REVISOES };
