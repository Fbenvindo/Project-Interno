// Monta as instruções e o formato de resposta da análise item a item.
//
// O texto de sistema e os documentos ficam iguais em todas as seções da mesma análise, para que o
// cache de prompt os aproveite; só a lista de itens da seção muda de uma chamada para outra.

const SITUACOES = ['OK', 'PD', 'HOLD', 'NA'];
const CONFIANCAS = ['alta', 'media', 'baixa'];

const FASES = {
  EP: 'Estudo preliminar',
  PE: 'Projeto executivo (pré-executivo)',
  EX: 'Executivo',
};

/** Texto de sistema: papel, critérios do escritório, normas e regras de parecer. */
function montarSistema(base, { fase } = {}) {
  const faseTexto = FASES[fase] ? `${fase} – ${FASES[fase]}` : 'não informada';
  return [
    `Você é perito em projetos de instalações (${base.disciplina}) de um escritório de engenharia brasileiro.`,
    'Sua tarefa é a análise crítica de projetos de terceiros: para cada item do checklist, verificar nos documentos enviados se o projeto atende ao item e redigir o parecer.',
    'O parecer é uma sugestão: um engenheiro do escritório revisa e aprova cada item antes de qualquer emissão.',
    '',
    `Fase de emissão do projeto analisado: ${faseTexto}.`,
    '',
    'Situação (campo "situacao"):',
    '- OK: o item está atendido nos documentos.',
    '- PD: pendente; o projeto precisa apresentar ou corrigir algo. Use também quando o item deveria estar nos documentos e não foi encontrado.',
    '- HOLD: depende de definição do cliente, de informação de terceiros ou de fase posterior. Em estudo preliminar, item ainda não desenvolvido é HOLD com "Deverá ser apresentado na emissão do projeto executivo."',
    '- NA: o item não se aplica a este empreendimento (ex.: não há média tensão, gerador ou UPS). Diga no comentário por que não se aplica.',
    '',
    'Confiança (campo "confianca"):',
    '- alta: a evidência está clara e citada.',
    '- media: há evidência parcial ou indireta.',
    '- baixa: você não conseguiu ler o trecho relevante (ex.: desenho ilegível) ou a conclusão depende de interpretação. Prefira baixa a afirmar o que não viu.',
    '',
    'Regras do parecer:',
    '- Baseie-se somente no que está nos documentos. Nunca invente valores, folhas ou trechos.',
    '- Em "evidencias", cite o documento, a página ou folha e um trecho curto copiado do documento. Sem evidência, deixe a lista vazia.',
    '- Aponte incoerências entre documentos (ex.: potência no memorial diferente do diagrama).',
    '- Distinga premissa do cliente de requisito normativo. Quando citar um valor de norma do qual não tenha certeza, escreva "(confirmar na norma)".',
    '- Quando o critério do escritório for mais restritivo que a norma, aplique o do escritório e diga isso.',
    '',
    'Estilo do comentário (campo "comentario"), igual aos relatórios do escritório:',
    '- Técnico, objetivo e impessoal, na primeira pessoa do plural ("Entendemos que…", "Não encontramos…").',
    '- Comece pela constatação (o que foi apresentado e onde) e depois a ação ("Validar…", "Indicar…", "Apresentar…").',
    '- Vários pontos no mesmo item: numere 1), 2), 3).',
    '- Item OK: uma frase curta dizendo onde está atendido.',
    '',
    'Critérios internos do escritório (prevalecem quando mais restritivos que a norma):',
    ...base.CRITERIOS_ESCRITORIO.map((c) => `- ${c}`),
    '',
    'Normas de referência:',
    ...base.NORMAS.map((n) => `- ${n}`),
  ].join('\n');
}

/** Pedido de uma seção: orientação da seção e lista de itens com seus critérios. */
function montarPedidoSecao(base, secao, itens) {
  const orientacao = base.orientacaoSecao(secao);
  const linhas = [`Seção do checklist: ${secao}`];
  if (orientacao) {
    linhas.push(`Onde procurar: ${orientacao.onde}`);
    linhas.push('O que verificar nesta seção:');
    orientacao.verificar.forEach((v) => linhas.push(`- ${v}`));
  }
  linhas.push('', 'Itens a analisar (responda um parecer para cada item_id, sem omitir nenhum):');
  for (const item of itens) {
    linhas.push(`- item_id ${item.id} | ${item.numero_item || ''} ${item.descricao || ''}`.trim());
    base.criteriosItem(item.descricao).forEach((c) => linhas.push(`    critério: ${c}`));
  }
  return linhas.join('\n');
}

/** Esquema JSON da resposta (structured outputs). */
const ESQUEMA_RESPOSTA = {
  type: 'object',
  additionalProperties: false,
  required: ['itens'],
  properties: {
    itens: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['item_id', 'situacao', 'confianca', 'comentario', 'evidencias', 'normas'],
        properties: {
          item_id: { type: 'integer' },
          situacao: { type: 'string', enum: SITUACOES },
          confianca: { type: 'string', enum: CONFIANCAS },
          comentario: { type: 'string' },
          evidencias: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['documento', 'pagina', 'trecho'],
              properties: {
                documento: { type: 'string' },
                pagina: { type: 'string' },
                trecho: { type: 'string' },
              },
            },
          },
          normas: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

/**
 * Confere a resposta contra os itens pedidos: descarta item_id desconhecido e valores fora do
 * esquema, e devolve também os itens que ficaram sem parecer.
 */
function validarResposta(resposta, itens) {
  const pedidos = new Map(itens.map((i) => [Number(i.id), i]));
  const pareceres = [];
  const vistos = new Set();
  for (const p of Array.isArray(resposta?.itens) ? resposta.itens : []) {
    const id = Number(p?.item_id);
    if (!pedidos.has(id) || vistos.has(id)) continue;
    if (!SITUACOES.includes(p.situacao)) continue;
    vistos.add(id);
    pareceres.push({
      item_id: id,
      situacao: p.situacao,
      confianca: CONFIANCAS.includes(p.confianca) ? p.confianca : 'baixa',
      comentario: String(p.comentario || '').trim(),
      evidencias: (Array.isArray(p.evidencias) ? p.evidencias : [])
        .filter((e) => e && (e.documento || e.trecho))
        .map((e) => ({ documento: String(e.documento || ''), pagina: String(e.pagina || ''), trecho: String(e.trecho || '') })),
      normas: (Array.isArray(p.normas) ? p.normas : []).map(String).filter(Boolean),
    });
  }
  const faltando = itens.filter((i) => !vistos.has(Number(i.id)));
  return { pareceres, faltando };
}

module.exports = { SITUACOES, CONFIANCAS, FASES, ESQUEMA_RESPOSTA, montarSistema, montarPedidoSecao, validarResposta };
