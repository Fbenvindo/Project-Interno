const test = require('node:test');
const assert = require('node:assert');
const base = require('../services/analiseIA/criteriosEletrica');
const prompt = require('../services/analiseIA/prompt');
const analisador = require('../services/analiseIA/analisador');
const { criarProvedorClaude, criarProvedorSimulado } = require('../services/analiseIA/provedores');

test('seções do checklist ELE são reconhecidas pelo título, em qualquer tipologia', () => {
  assert.match(base.orientacaoSecao('1. MEMORIAL DESCRITIVO').onde, /Memorial/);
  assert.match(base.orientacaoSecao('6. DIAGRAMAS GERAIS DE MÉDIA TENSÃO').verificar.join(' '), /14039/);
  assert.match(base.orientacaoSecao('7. DIAGRAMAS GERAIS DE BAIXA TENSÃO').verificar.join(' '), /Ib ≤ In ≤ Iz/);
  assert.match(base.orientacaoSecao('12. SISTEMA DE PROTEÇÃO CONTRA DESCARGA ATMOSFÉRICA E ATERRAMENTO').verificar.join(' '), /5419-2/);
  assert.match(base.orientacaoSecao('12. DISTRIBUIÇÃO DE TOMADAS E ILUMINAÇÕES - UNIDADES PRIVATIVAS').onde, /unidades/);
  assert.match(base.orientacaoSecao('11. DISTRIBUIÇÃO DE TOMADAS, ILUMINAÇÕES NORMAIS E EMERGÊNCIA - ÁREAS COMUNS').verificar.join(' '), /10898/);
  assert.strictEqual(base.orientacaoSecao('Seção qualquer'), null);
});

test('critérios por item: palavras curtas só casam como palavra inteira', () => {
  assert.ok(base.criteriosItem('Indicação dos DRs para tomadas as áreas molhadas').some((c) => /30 mA/.test(c)));
  assert.ok(base.criteriosItem('Indicação de DPS e especificação técnica').some((c) => /NBR 5419-4/.test(c)));
  assert.ok(!base.criteriosItem('Validação das correntes de curto-circuito').some((c) => /30 mA/.test(c)), '"dr" não pode casar dentro de outra palavra');
  assert.ok(base.criteriosItem('Validação das partidas dos motores, abaixo de 7,5CV partida direta').some((c) => /7,5 CV/.test(c)));
  assert.ok(base.criteriosItem('Verificação da existência de linhas elétricas em rotas de fuga').some((c) => /2 h/.test(c)));
});

test('texto de sistema traz fase, critérios do escritório e normas', () => {
  const s = prompt.montarSistema(base, { fase: 'EP' });
  assert.match(s, /EP – Estudo preliminar/);
  assert.match(s, /Reserva nos quadros: 25%/);
  assert.match(s, /NBR 5410/);
  assert.match(prompt.montarSistema(base, {}), /não informada/);
});

test('pedido da seção lista cada item_id e seus critérios', () => {
  const itens = [
    { id: 11, numero_item: '8.4', descricao: 'Validação das partidas dos motores, abaixo de 7,5CV partida direta, acima partida indireta' },
    { id: 12, numero_item: '8.7', descricao: 'Indicação das proteções térmicas para as bombas, exceto bomba principal de incêndio' },
  ];
  const p = prompt.montarPedidoSecao(base, '8. DIAGRAMAS DE BOMBAS E MOTORES', itens);
  assert.match(p, /item_id 11 \| 8\.4/);
  assert.match(p, /item_id 12 \| 8\.7/);
  assert.match(p, /critério: Abaixo de 7,5 CV/);
  assert.match(p, /Onde procurar: Diagramas unifilares e funcionais/);
});

test('validação da resposta descarta itens estranhos e aponta os que faltaram', () => {
  const itens = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const { pareceres, faltando } = prompt.validarResposta({
    itens: [
      { item_id: 1, situacao: 'OK', confianca: 'alta', comentario: ' Atendido. ', evidencias: [{ documento: 'Memorial', pagina: '3', trecho: 'x' }], normas: ['NBR 5410'] },
      { item_id: 1, situacao: 'PD', confianca: 'alta', comentario: 'duplicado', evidencias: [], normas: [] },
      { item_id: 2, situacao: 'TALVEZ', confianca: 'alta', comentario: '', evidencias: [], normas: [] },
      { item_id: 99, situacao: 'OK', confianca: 'alta', comentario: '', evidencias: [], normas: [] },
      { item_id: 3, situacao: 'NA', confianca: 'qualquer', comentario: 'Sem MT.', evidencias: [{}], normas: [] },
    ],
  }, itens);
  assert.deepStrictEqual(pareceres.map((p) => [p.item_id, p.situacao]), [[1, 'OK'], [3, 'NA']]);
  assert.strictEqual(pareceres[0].comentario, 'Atendido.');
  assert.strictEqual(pareceres[1].confianca, 'baixa');
  assert.deepStrictEqual(pareceres[1].evidencias, []);
  assert.deepStrictEqual(faltando.map((i) => i.id), [2]);
  assert.deepStrictEqual(prompt.validarResposta(null, itens).faltando.length, 3);
});

test('lotes por seção mantêm a ordem, ignoram itens sem descrição e quebram seções grandes', () => {
  const itens = [
    { id: 1, secao: 'A', descricao: 'a1' },
    { id: 2, secao: 'B', descricao: 'b1' },
    { id: 3, secao: 'A', descricao: '' },
    ...Array.from({ length: 35 }, (_, i) => ({ id: 100 + i, secao: 'C', descricao: `c${i}` })),
  ];
  const lotes = analisador.lotesPorSecao(itens);
  assert.deepStrictEqual(lotes.map((l) => [l.secao, l.itens.length]), [['A', 1], ['B', 1], ['C', 30], ['C', 5]]);
});

test('checklists com análise disponível', () => {
  assert.ok(analisador.baseDoChecklist('Elétrica'));
  assert.ok(analisador.baseDoChecklist('SPDA'));
  assert.strictEqual(analisador.baseDoChecklist('Hidráulica'), null);
});

test('provedor Claude: pedido com PDF, cache, formato JSON e modelo de reserva', async () => {
  let enviado;
  const cliente = {
    beta: {
      messages: {
        stream(params) {
          enviado = params;
          return {
            finalMessage: async () => ({
              model: 'claude-opus-5-5',
              stop_reason: 'end_turn',
              usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 },
              content: [{ type: 'text', text: JSON.stringify({ itens: [{ item_id: 7 }] }) }],
            }),
          };
        },
      },
    },
  };
  const provedor = criarProvedorClaude({ cliente, modelo: 'claude-opus-5-5', esforco: 'high' });
  const r = await provedor.analisarSecao({
    sistema: 'SISTEMA',
    documentos: [{ nome: 'Memorial', tipo: 'pdf', base64: 'JVBERi0=' }, { nome: 'Notas', tipo: 'texto', texto: 'abc' }],
    pedido: 'PEDIDO',
    esquema: prompt.ESQUEMA_RESPOSTA,
  });
  assert.deepStrictEqual(r.resposta, { itens: [{ item_id: 7 }] });
  assert.strictEqual(r.uso.cache_leitura, 100);
  assert.strictEqual(enviado.model, 'claude-opus-5-5');
  assert.strictEqual(enviado.fallbacks, 'default');
  assert.deepStrictEqual(enviado.thinking, { type: 'adaptive' });
  assert.strictEqual(enviado.output_config.format.type, 'json_schema');
  assert.deepStrictEqual(enviado.system[0].cache_control, { type: 'ephemeral' });
  const [pdf, txt, pedido] = enviado.messages[0].content;
  assert.strictEqual(pdf.source.media_type, 'application/pdf');
  assert.strictEqual(pdf.cache_control, undefined);
  assert.deepStrictEqual(txt.cache_control, { type: 'ephemeral' }, 'o cache fecha no último documento');
  assert.deepStrictEqual(pedido, { type: 'text', text: 'PEDIDO' });
});

test('provedor Claude: recusa e resposta cortada viram erro de análise', async () => {
  for (const stop of ['refusal', 'max_tokens']) {
    const cliente = { beta: { messages: { stream: () => ({ finalMessage: async () => ({ stop_reason: stop, content: [], usage: {} }) }) } } };
    await assert.rejects(criarProvedorClaude({ cliente }).analisarSecao({ sistema: '', documentos: [], pedido: '', esquema: {} }), /recusou|cortada/);
  }
});

test('provedor simulado responde todos os itens do pedido', async () => {
  const r = await criarProvedorSimulado().analisarSecao({ pedido: '- item_id 4 | 1.1 x\n- item_id 9 | 1.2 y' });
  assert.deepStrictEqual(r.resposta.itens.map((i) => i.item_id), [4, 9]);
});
