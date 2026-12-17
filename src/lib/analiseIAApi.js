// Cliente da API de análise de projetos por IA. Usa o token da sessão do sistema.
import { getApiOrigin } from '@/api/base44Client';

const token = () => {
  try {
    return localStorage.getItem('project_auth_token');
  } catch {
    return null;
  }
};

async function call(method, path, body) {
  const r = await fetch(`${getApiOrigin()}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) throw new Error(data?.error || `Erro ${r.status}`);
  return data;
}

export const EM_ANDAMENTO = ['na_fila', 'lendo_documentos', 'analisando'];

export const analiseIAApi = {
  status: () => call('GET', '/api/ia/status'),
  iniciar: (checklistId, documentoIds, fase) => call('POST', `/api/ia/checklists/${checklistId}/analises`, { documento_ids: documentoIds, fase }),
  listar: (checklistId) => call('GET', `/api/ia/checklists/${checklistId}/analises`),
  obter: (analiseId) => call('GET', `/api/ia/analises/${analiseId}`),
  revisar: (parecerId, revisao, situacaoFinal, comentarioFinal) =>
    call('PATCH', `/api/ia/pareceres/${parecerId}`, { revisao, situacao_final: situacaoFinal, comentario_final: comentarioFinal }),
};
