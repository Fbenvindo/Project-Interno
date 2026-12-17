// Executa uma análise: lê os documentos do CDE, envia ao modelo seção por seção e grava um parecer
// por item do checklist. Roda em segundo plano dentro do servidor; o andamento fica em
// ia_analises.progresso.

const prompt = require('./prompt');
const { ErroAnalise } = require('./provedores');
const criteriosEletrica = require('./criteriosEletrica');

/** Bases de conhecimento por tipo de checklist. As outras disciplinas entram aqui depois. */
const BASES = {
  'Elétrica': criteriosEletrica,
  SPDA: criteriosEletrica,
};

// Limite de uma requisição na API: 32 MB. O PDF vai em base64 (~4/3 do tamanho), então o total de
// arquivos fica abaixo de ~22 MB para sobrar espaço para o texto.
const LIMITE_BYTES = 22 * 1024 * 1024;
const ITENS_POR_LOTE = 30;
const EXTENSOES_TEXTO = new Set(['txt', 'csv', 'md']);

function baseDoChecklist(tipo) {
  return BASES[String(tipo || '').trim()] || null;
}

const extensao = (nome) => (String(nome || '').includes('.') ? String(nome).split('.').pop().toLowerCase() : '');

/**
 * Carrega os arquivos dos documentos escolhidos. Devolve os documentos prontos para o modelo, a
 * lista registrada na análise e avisos (ex.: formato ainda não lido).
 */
async function carregarDocumentos({ pool, storage }, empreendimentoId, documentoIds) {
  const ids = [...new Set((documentoIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw new ErroAnalise('Escolha ao menos um documento do CDE.');
  const r = await pool.query(
    'SELECT id, titulo, revisao, arquivo_key, arquivo_nome, tamanho FROM cde_documentos WHERE empreendimento_id = $1 AND id = ANY($2::int[]) ORDER BY id',
    [empreendimentoId, ids],
  );
  const documentos = [];
  const registro = [];
  const avisos = [];
  let total = 0;
  for (const d of r.rows) {
    const nome = `${d.titulo} (rev. ${d.revisao}) – ${d.arquivo_nome || 'sem arquivo'}`;
    if (!d.arquivo_key) {
      avisos.push(`"${d.titulo}" não tem arquivo no CDE e foi ignorado.`);
      continue;
    }
    const ext = extensao(d.arquivo_nome);
    if (ext !== 'pdf' && !EXTENSOES_TEXTO.has(ext)) {
      avisos.push(`"${d.arquivo_nome}" (.${ext || '?'}) ainda não é lido pela análise; envie em PDF.`);
      continue;
    }
    const conteudo = await storage.readFile(d.arquivo_key);
    total += conteudo.length;
    if (total > LIMITE_BYTES) {
      throw new ErroAnalise('Os documentos escolhidos passam de 22 MB juntos. Escolha menos documentos ou divida a análise.');
    }
    documentos.push(ext === 'pdf'
      ? { nome, tipo: 'pdf', base64: conteudo.toString('base64') }
      : { nome, tipo: 'texto', texto: conteudo.toString('utf8') });
    registro.push({ id: d.id, titulo: d.titulo, revisao: d.revisao, arquivo: d.arquivo_nome });
  }
  if (r.rows.length < ids.length) avisos.push('Algum documento escolhido não pertence a este empreendimento e foi ignorado.');
  if (!documentos.length) throw new ErroAnalise(['Nenhum dos documentos escolhidos pode ser lido.', ...avisos].join(' '));
  return { documentos, registro, avisos };
}

/** Agrupa os itens por seção, na ordem do checklist, em lotes de no máximo ITENS_POR_LOTE. */
function lotesPorSecao(itens) {
  const secoes = new Map();
  for (const item of itens) {
    if (!String(item.descricao || '').trim()) continue;
    const s = item.secao || 'Sem seção';
    if (!secoes.has(s)) secoes.set(s, []);
    secoes.get(s).push(item);
  }
  const lotes = [];
  for (const [secao, lista] of secoes) {
    for (let i = 0; i < lista.length; i += ITENS_POR_LOTE) lotes.push({ secao, itens: lista.slice(i, i + ITENS_POR_LOTE) });
  }
  return lotes;
}

const somarUso = (a, b) => ({
  entrada: (a.entrada || 0) + (b.entrada || 0),
  saida: (a.saida || 0) + (b.saida || 0),
  cache_leitura: (a.cache_leitura || 0) + (b.cache_leitura || 0),
  cache_escrita: (a.cache_escrita || 0) + (b.cache_escrita || 0),
});

async function gravarParecer(pool, analiseId, item, p, erro = null) {
  await pool.query(
    `INSERT INTO ia_pareceres (analise_id, checklist_item_id, secao, numero_item, descricao, situacao, confianca, comentario, evidencias, normas, erro)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      analiseId, item.id, item.secao || null, item.numero_item || null, item.descricao || null,
      p?.situacao || null, p?.confianca || null, p?.comentario || null,
      JSON.stringify(p?.evidencias || []), JSON.stringify(p?.normas || []), erro,
    ],
  );
}

/**
 * Executa a análise `analiseId` (já criada com status "na_fila"). Não lança: erros ficam gravados
 * na própria análise.
 */
async function executarAnalise(analiseId, { pool, storage, provedor }) {
  const atualizar = (campos) => {
    const keys = Object.keys(campos);
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    return pool.query(`UPDATE ia_analises SET ${sets} WHERE id = $1`, [analiseId, ...keys.map((k) => campos[k])]);
  };
  try {
    const a = (await pool.query('SELECT * FROM ia_analises WHERE id = $1', [analiseId])).rows[0];
    if (!a) return;
    const base = BASES[a.disciplina];
    if (!base) throw new ErroAnalise(`Análise por IA ainda não disponível para ${a.disciplina}.`);

    await atualizar({ status: 'lendo_documentos', provedor: provedor.nome, modelo: provedor.modelo });
    const ids = (a.documentos || []).map((d) => d.id ?? d);
    const { documentos, registro, avisos } = await carregarDocumentos({ pool, storage }, a.empreendimento_id, ids);

    const itens = (await pool.query(
      'SELECT id, secao, numero_item, descricao, ordem FROM checklist_items WHERE checklist_id = $1 ORDER BY ordem NULLS LAST, id',
      [a.checklist_id],
    )).rows;
    const lotes = lotesPorSecao(itens);
    if (!lotes.length) throw new ErroAnalise('O checklist não tem itens para analisar.');

    const sistema = prompt.montarSistema(base, { fase: a.fase });
    let uso = {};
    let modelo = provedor.modelo;
    let falhas = 0;
    await atualizar({
      status: 'analisando',
      documentos: JSON.stringify(registro),
      avisos: JSON.stringify(avisos),
      progresso: JSON.stringify({ lotes: lotes.length, concluidos: 0, secao: lotes[0].secao }),
    });

    for (let i = 0; i < lotes.length; i += 1) {
      const { secao, itens: doLote } = lotes[i];
      await atualizar({ progresso: JSON.stringify({ lotes: lotes.length, concluidos: i, secao }) });
      try {
        const r = await provedor.analisarSecao({
          sistema,
          documentos,
          pedido: prompt.montarPedidoSecao(base, secao, doLote),
          esquema: prompt.ESQUEMA_RESPOSTA,
        });
        uso = somarUso(uso, r.uso || {});
        modelo = r.modelo || modelo;
        const { pareceres, faltando } = prompt.validarResposta(r.resposta, doLote);
        const porId = new Map(doLote.map((it) => [Number(it.id), it]));
        for (const p of pareceres) await gravarParecer(pool, analiseId, porId.get(p.item_id), p);
        for (const it of faltando) await gravarParecer(pool, analiseId, it, null, 'O modelo não devolveu parecer para este item.');
        falhas += faltando.length;
      } catch (err) {
        if (!(err instanceof ErroAnalise)) console.error(`Análise IA ${analiseId}, seção ${secao}:`, err);
        const msg = err instanceof ErroAnalise ? err.message : 'Erro inesperado ao analisar a seção.';
        for (const it of doLote) await gravarParecer(pool, analiseId, it, null, msg);
        falhas += doLote.length;
      }
      await atualizar({ uso: JSON.stringify(uso), modelo });
    }

    await atualizar({
      status: falhas ? 'concluida_com_erros' : 'concluida',
      progresso: JSON.stringify({ lotes: lotes.length, concluidos: lotes.length, falhas }),
      finished_at: new Date(),
    });
  } catch (err) {
    if (!(err instanceof ErroAnalise)) console.error(`Análise IA ${analiseId}:`, err);
    await atualizar({
      status: 'erro',
      erro: err instanceof ErroAnalise ? err.message : `Erro inesperado: ${err.message}`,
      finished_at: new Date(),
    }).catch(() => {});
  }
}

module.exports = { BASES, LIMITE_BYTES, ITENS_POR_LOTE, baseDoChecklist, carregarDocumentos, lotesPorSecao, executarAnalise };
