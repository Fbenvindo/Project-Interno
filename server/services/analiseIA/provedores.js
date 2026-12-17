// Provedores de modelo de linguagem para a análise. O resto do código só conhece a interface
// `analisarSecao({ sistema, documentos, pedido, esquema })`, que devolve
// `{ resposta, uso, modelo }`. Trocar o Claude por outro modelo (inclusive um modelo local) é
// escrever outro provedor com essa mesma interface e escolhê-lo em IA_PROVEDOR.
//
// Variáveis:
//   IA_PROVEDOR   "claude" (padrão) ou "simulado" (desenvolvimento e testes, sem custo)
//   IA_MODELO     modelo do Claude (padrão claude-opus-5-5)
//   IA_ESFORCO    low | medium | high | xhigh | max (padrão high)
//   ANTHROPIC_API_KEY  chave da API (somente no servidor)

const MODELO_PADRAO = 'claude-opus-5-5';

class ErroAnalise extends Error {
  constructor(message, { temporario = false } = {}) {
    super(message);
    this.temporario = temporario;
  }
}

/** Bloco de documento para a API: PDF em base64 ou texto puro. */
function blocoDocumento(doc) {
  if (doc.tipo === 'pdf') {
    return {
      type: 'document',
      title: doc.nome,
      source: { type: 'base64', media_type: 'application/pdf', data: doc.base64 },
    };
  }
  return {
    type: 'document',
    title: doc.nome,
    source: { type: 'text', media_type: 'text/plain', data: doc.texto },
  };
}

function criarProvedorClaude({ cliente, modelo, esforco } = {}) {
  let client = cliente;
  const getClient = () => {
    if (!client) {
      const sdk = require('@anthropic-ai/sdk');
      const Anthropic = sdk.default || sdk;
      client = new Anthropic();
    }
    return client;
  };
  const model = modelo || process.env.IA_MODELO || MODELO_PADRAO;
  const effort = esforco || process.env.IA_ESFORCO || 'high';

  return {
    nome: 'claude',
    modelo: model,
    async analisarSecao({ sistema, documentos, pedido, esquema }) {
      const sdk = require('@anthropic-ai/sdk');
      const Anthropic = sdk.default || sdk;
      const blocos = documentos.map(blocoDocumento);
      // Cache: o texto de sistema e os documentos se repetem em todas as seções da análise.
      if (blocos.length) blocos[blocos.length - 1].cache_control = { type: 'ephemeral' };

      let mensagem;
      try {
        const stream = getClient().beta.messages.stream({
          model,
          max_tokens: 64000,
          // Se o modelo recusar o pedido, a API refaz no modelo de reserva indicado por ela.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort, format: { type: 'json_schema', schema: esquema } },
          system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: [...blocos, { type: 'text', text: pedido }] }],
        });
        mensagem = await stream.finalMessage();
      } catch (err) {
        if (err instanceof sdk.CredentialsError || err instanceof Anthropic.AuthenticationError) {
          throw new ErroAnalise('Chave da API da Anthropic inválida ou ausente (ANTHROPIC_API_KEY no servidor).');
        }
        if (err instanceof Anthropic.RateLimitError) {
          throw new ErroAnalise('Limite de uso da API atingido. Tente de novo em alguns minutos.', { temporario: true });
        }
        if (err instanceof Anthropic.ContentTooLargeError) {
          throw new ErroAnalise('Os documentos passam do tamanho aceito pela API. Escolha menos documentos ou divida a análise.');
        }
        if (err instanceof Anthropic.BadRequestError) {
          throw new ErroAnalise(`A API recusou o pedido: ${err.message}`);
        }
        if (err instanceof Anthropic.APIError) {
          throw new ErroAnalise(`Erro da API (${err.status ?? 'sem status'}): ${err.message}`, { temporario: true });
        }
        throw err;
      }

      if (mensagem.stop_reason === 'refusal') {
        throw new ErroAnalise('O modelo recusou analisar esta seção.');
      }
      if (mensagem.stop_reason === 'max_tokens') {
        throw new ErroAnalise('A resposta da seção ficou longa demais e foi cortada.');
      }
      const texto = mensagem.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      let resposta;
      try {
        resposta = JSON.parse(texto);
      } catch {
        throw new ErroAnalise('A resposta do modelo não veio no formato esperado.');
      }
      return {
        resposta,
        modelo: mensagem.model || model,
        uso: {
          entrada: mensagem.usage?.input_tokens || 0,
          saida: mensagem.usage?.output_tokens || 0,
          cache_leitura: mensagem.usage?.cache_read_input_tokens || 0,
          cache_escrita: mensagem.usage?.cache_creation_input_tokens || 0,
        },
      };
    },
  };
}

/**
 * Provedor simulado: não chama nenhuma API. Marca todos os itens como HOLD com confiança baixa,
 * para testar o fluxo (telas, banco, revisão) sem custo.
 */
function criarProvedorSimulado() {
  return {
    nome: 'simulado',
    modelo: 'simulado',
    async analisarSecao({ pedido }) {
      const ids = [...pedido.matchAll(/item_id (\d+)/g)].map((m) => Number(m[1]));
      return {
        modelo: 'simulado',
        uso: { entrada: 0, saida: 0, cache_leitura: 0, cache_escrita: 0 },
        resposta: {
          itens: ids.map((id) => ({
            item_id: id,
            situacao: 'HOLD',
            confianca: 'baixa',
            comentario: 'Parecer simulado (IA_PROVEDOR=simulado). Nenhum documento foi analisado.',
            evidencias: [],
            normas: [],
          })),
        },
      };
    },
  };
}

function criarProvedor(nome = process.env.IA_PROVEDOR || 'claude') {
  if (nome === 'simulado') return criarProvedorSimulado();
  if (nome === 'claude') return criarProvedorClaude();
  throw new ErroAnalise(`Provedor de IA desconhecido: ${nome}.`);
}

module.exports = { MODELO_PADRAO, ErroAnalise, criarProvedor, criarProvedorClaude, criarProvedorSimulado, blocoDocumento };
