// @ts-nocheck
// Análise do checklist por IA: o perito escolhe os documentos do CDE, a IA sugere um parecer por
// item (OK / PD / HOLD / NA) com evidências, e o perito aceita, edita ou rejeita cada sugestão.
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sparkles, Loader2, Check, Pencil, X, RotateCcw, ChevronDown, ChevronRight } from 'lucide-react';
import { cdeApi } from '@/lib/cdeApi';
import { analiseIAApi, EM_ANDAMENTO } from '@/lib/analiseIAApi';

const SITUACAO = {
  OK: { label: 'OK', className: 'bg-green-100 text-green-800 border-green-300' },
  PD: { label: 'PD', className: 'bg-red-100 text-red-800 border-red-300' },
  HOLD: { label: 'HOLD', className: 'bg-amber-100 text-amber-800 border-amber-300' },
  NA: { label: 'NA', className: 'bg-gray-100 text-gray-700 border-gray-300' },
};
const STATUS = {
  na_fila: 'Na fila',
  lendo_documentos: 'Lendo documentos',
  analisando: 'Analisando',
  concluida: 'Concluída',
  concluida_com_erros: 'Concluída com erros',
  erro: 'Erro',
};
const REVISAO = { pendente: 'Pendente', aceito: 'Aceito', editado: 'Editado', rejeitado: 'Rejeitado' };

function SituacaoBadge({ situacao }) {
  if (!situacao) return <Badge variant="outline">—</Badge>;
  const s = SITUACAO[situacao];
  return <Badge variant="outline" className={s?.className}>{s?.label || situacao}</Badge>;
}

function NovaAnaliseModal({ empreendimentoId, checklist, fases, onClose, onStarted }) {
  const [selecionados, setSelecionados] = useState([]);
  const [fase, setFase] = useState('PE');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const { data: cde, isLoading } = useQuery({
    queryKey: ['cde-overview', empreendimentoId],
    queryFn: () => cdeApi.overview(empreendimentoId),
  });
  const documentos = (cde?.documentos || []).filter((d) => d.arquivo_key);
  const toggle = (id) => setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const iniciar = async () => {
    setEnviando(true);
    setErro('');
    try {
      const a = await analiseIAApi.iniciar(checklist.id, selecionados, fase);
      onStarted(a);
    } catch (e) {
      setErro(e.message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Analisar checklist com IA</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <p className="text-gray-600">
            Escolha os documentos do projeto (CDE) a analisar. Nesta versão a IA lê PDFs; envie memoriais, memórias de
            cálculo e pranchas em PDF. Os pareceres são sugestões e precisam ser revisados.
          </p>
          <div>
            <div className="font-medium mb-1">Fase do projeto analisado</div>
            <Select value={fase} onValueChange={setFase}>
              <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(fases || {}).map(([k, v]) => <SelectItem key={k} value={k}>{k} – {v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="border rounded max-h-72 overflow-y-auto divide-y">
            {isLoading ? (
              <div className="p-4 text-center"><Loader2 className="w-5 h-5 animate-spin inline" /></div>
            ) : documentos.length === 0 ? (
              <div className="p-4 text-gray-500">Nenhum documento com arquivo no CDE deste empreendimento.</div>
            ) : documentos.map((d) => {
              const pdf = /\.pdf$/i.test(d.arquivo_nome || '');
              return (
                <label key={d.id} className={`flex items-center gap-3 p-2 ${pdf ? 'cursor-pointer hover:bg-gray-50' : 'opacity-50'}`}>
                  <Checkbox checked={selecionados.includes(d.id)} disabled={!pdf} onCheckedChange={() => toggle(d.id)} />
                  <div className="min-w-0">
                    <div className="font-medium truncate">{d.codigo} – {d.titulo}</div>
                    <div className="text-xs text-gray-500 truncate">{d.arquivo_nome} · rev. {d.revisao}{pdf ? '' : ' · formato ainda não lido'}</div>
                  </div>
                </label>
              );
            })}
          </div>
          {erro && <div className="text-red-600">{erro}</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={iniciar} disabled={!selecionados.length || enviando} className="bg-blue-600 hover:bg-blue-700">
            {enviando ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 mr-2" />}
            Iniciar análise
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ParecerLinha({ parecer, onSaved }) {
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [situacao, setSituacao] = useState(parecer.situacao_final || parecer.situacao || 'PD');
  const [comentario, setComentario] = useState(parecer.comentario_final ?? parecer.comentario ?? '');
  const [salvando, setSalvando] = useState(false);

  const revisar = async (revisao, sit, com) => {
    setSalvando(true);
    try {
      await analiseIAApi.revisar(parecer.id, revisao, sit, com);
      setEditando(false);
      await onSaved();
    } catch (e) {
      alert(e.message);
    } finally {
      setSalvando(false);
    }
  };

  const evidencias = parecer.evidencias || [];
  const revisado = parecer.revisao !== 'pendente';
  return (
    <div className={`border-b last:border-b-0 p-3 ${revisado ? 'bg-gray-50' : ''}`}>
      <div className="flex items-start gap-3">
        <button onClick={() => setAberto(!aberto)} className="mt-0.5 text-gray-400 hover:text-gray-700">
          {aberto ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <div className="w-12 shrink-0 font-mono text-xs text-gray-500 mt-1">{parecer.numero_item}</div>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="text-sm text-gray-800">{parecer.descricao}</div>
          {parecer.erro ? (
            <div className="text-xs text-red-600">{parecer.erro}</div>
          ) : (
            <div className="text-sm text-gray-700 whitespace-pre-line">{parecer.comentario}</div>
          )}
          {revisado && parecer.revisao !== 'rejeitado' && parecer.comentario_final !== parecer.comentario && (
            <div className="text-sm text-blue-800 whitespace-pre-line"><strong>Perito:</strong> {parecer.comentario_final}</div>
          )}
          {aberto && (
            <div className="text-xs text-gray-600 space-y-1 pt-1">
              {evidencias.length ? evidencias.map((e, i) => (
                <div key={i} className="border-l-2 border-gray-300 pl-2">
                  <span className="font-medium">{e.documento}{e.pagina ? `, ${e.pagina}` : ''}:</span> “{e.trecho}”
                </div>
              )) : <div>Sem evidência citada.</div>}
              {(parecer.normas || []).length > 0 && <div>Normas: {parecer.normas.join('; ')}</div>}
            </div>
          )}
          {editando && (
            <div className="space-y-2 pt-2">
              <Select value={situacao} onValueChange={setSituacao}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.keys(SITUACAO).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
              <Textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={4} />
              <div className="flex gap-2">
                <Button size="sm" disabled={salvando} onClick={() => revisar('editado', situacao, comentario)}>Salvar</Button>
                <Button size="sm" variant="outline" onClick={() => setEditando(false)}>Cancelar</Button>
              </div>
            </div>
          )}
        </div>
        <div className="w-36 shrink-0 flex flex-col items-end gap-1">
          <div className="flex items-center gap-1">
            <SituacaoBadge situacao={parecer.situacao} />
            {revisado && parecer.situacao_final && parecer.situacao_final !== parecer.situacao && (
              <>→<SituacaoBadge situacao={parecer.situacao_final} /></>
            )}
          </div>
          {parecer.confianca && <span className="text-xs text-gray-500">confiança {parecer.confianca}</span>}
          <span className={`text-xs ${revisado ? 'text-blue-700' : 'text-gray-400'}`}>{REVISAO[parecer.revisao]}</span>
          {!editando && (
            <div className="flex gap-1 pt-1">
              {!revisado ? (
                <>
                  <Button size="icon" variant="outline" className="h-7 w-7" title="Aceitar" disabled={salvando || !parecer.situacao} onClick={() => revisar('aceito')}><Check className="w-4 h-4 text-green-700" /></Button>
                  <Button size="icon" variant="outline" className="h-7 w-7" title="Editar" onClick={() => setEditando(true)}><Pencil className="w-4 h-4" /></Button>
                  <Button size="icon" variant="outline" className="h-7 w-7" title="Rejeitar" disabled={salvando} onClick={() => revisar('rejeitado')}><X className="w-4 h-4 text-red-700" /></Button>
                </>
              ) : (
                <Button size="icon" variant="outline" className="h-7 w-7" title="Desfazer revisão" disabled={salvando} onClick={() => revisar('pendente')}><RotateCcw className="w-4 h-4" /></Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AnaliseIAPanel({ checklist, empreendimentoId }) {
  const queryClient = useQueryClient();
  const [modal, setModal] = useState(false);
  const [analiseId, setAnaliseId] = useState(null);
  const [filtro, setFiltro] = useState('pendente');

  const { data: status } = useQuery({ queryKey: ['ia-status'], queryFn: analiseIAApi.status, staleTime: 60_000 });
  const disponivel = status?.disciplinas?.includes(String(checklist?.tipo || '').trim());

  const { data: analises = [] } = useQuery({
    queryKey: ['ia-analises', checklist?.id],
    queryFn: () => analiseIAApi.listar(checklist.id),
    enabled: !!checklist?.id && !!disponivel,
    refetchInterval: (q) => ((q.state.data || []).some((a) => EM_ANDAMENTO.includes(a.status)) ? 4000 : false),
  });
  const atualId = analiseId || analises[0]?.id;
  const { data: analise } = useQuery({
    queryKey: ['ia-analise', atualId],
    queryFn: () => analiseIAApi.obter(atualId),
    enabled: !!atualId,
    refetchInterval: (q) => (EM_ANDAMENTO.includes(q.state.data?.status) ? 4000 : false),
  });

  const pareceres = analise?.pareceres || [];
  const visiveis = useMemo(() => pareceres.filter((p) => {
    if (filtro === 'pendente') return p.revisao === 'pendente';
    if (filtro === 'todos') return true;
    return (p.situacao_final || p.situacao) === filtro;
  }), [pareceres, filtro]);
  const porSecao = useMemo(() => visiveis.reduce((acc, p) => {
    (acc[p.secao || 'Sem seção'] ||= []).push(p);
    return acc;
  }, {}), [visiveis]);

  if (!disponivel) return null;

  const recarregar = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['ia-analise', atualId] }),
    queryClient.invalidateQueries({ queryKey: ['ia-analises', checklist.id] }),
  ]);
  const emAndamento = EM_ANDAMENTO.includes(analise?.status);
  const revisados = pareceres.filter((p) => p.revisao !== 'pendente').length;
  const contagem = (s) => pareceres.filter((p) => (p.situacao_final || p.situacao) === s).length;

  return (
    <Card className="border-blue-200">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-600" />
            <span className="font-semibold text-gray-800">Análise por IA</span>
            {analises.length > 1 && (
              <Select value={String(atualId)} onValueChange={(v) => setAnaliseId(Number(v))}>
                <SelectTrigger className="h-8 w-64 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {analises.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      #{a.id} · {new Date(a.created_at).toLocaleString('pt-BR')} · {STATUS[a.status] || a.status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <Button size="sm" onClick={() => setModal(true)} disabled={emAndamento || status?.configurada === false} className="bg-blue-600 hover:bg-blue-700">
            <Sparkles className="w-4 h-4 mr-2" /> Nova análise
          </Button>
        </div>

        {status?.configurada === false && (
          <div className="text-sm text-amber-700">A análise por IA ainda não está configurada no servidor (chave da API).</div>
        )}

        {analise && (
          <div className="text-sm text-gray-600 space-y-1">
            <div className="flex flex-wrap gap-x-4 gap-y-1 items-center">
              <span className="flex items-center gap-1">
                {emAndamento && <Loader2 className="w-4 h-4 animate-spin" />}
                <strong>{STATUS[analise.status] || analise.status}</strong>
                {emAndamento && analise.progresso?.lotes ? ` · ${analise.progresso.concluidos}/${analise.progresso.lotes} · ${analise.progresso.secao || ''}` : ''}
              </span>
              {analise.fase && <span>Fase {analise.fase}</span>}
              <span>{(analise.documentos || []).map((d) => d.titulo).filter(Boolean).join(', ')}</span>
              {!emAndamento && pareceres.length > 0 && <span>Revisados {revisados}/{pareceres.length}</span>}
            </div>
            {analise.erro && <div className="text-red-600">{analise.erro}</div>}
            {(analise.avisos || []).map((a, i) => <div key={i} className="text-amber-700">{a}</div>)}
          </div>
        )}

        {pareceres.length > 0 && (
          <>
            <div className="flex gap-1 flex-wrap">
              {[['pendente', `A revisar (${pareceres.length - revisados})`], ['todos', `Todos (${pareceres.length})`],
                ...Object.keys(SITUACAO).map((s) => [s, `${s} (${contagem(s)})`])].map(([k, label]) => (
                <Button key={k} size="sm" variant={filtro === k ? 'default' : 'outline'} className="h-7 text-xs" onClick={() => setFiltro(k)}>{label}</Button>
              ))}
            </div>
            <div className="border rounded max-h-[32rem] overflow-y-auto">
              {Object.keys(porSecao).length === 0 ? (
                <div className="p-4 text-sm text-gray-500 text-center">Nenhum item neste filtro.</div>
              ) : Object.entries(porSecao).map(([secao, lista]) => (
                <div key={secao}>
                  <div className="bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 sticky top-0">{secao}</div>
                  {lista.map((p) => <ParecerLinha key={`${p.id}-${p.revisao}`} parecer={p} onSaved={recarregar} />)}
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>

      {modal && (
        <NovaAnaliseModal
          empreendimentoId={empreendimentoId}
          checklist={checklist}
          fases={status?.fases}
          onClose={() => setModal(false)}
          onStarted={async (a) => {
            setModal(false);
            setAnaliseId(a.id);
            await queryClient.invalidateQueries({ queryKey: ['ia-analises', checklist.id] });
          }}
        />
      )}
    </Card>
  );
}
