import type { PlacedPoint } from "../../../core/points";
import {
  CONTAGEM,
  contarCircuitos,
  QD_ID,
  QD_LINHAS,
  QP,
  qdLayout,
} from "../../../core/qdTerminal";
import type { PointsStore } from "./usePointsStore";

/** Quadro terminal selecionado: tamanho escolhido, contagem de módulos e ligação com os circuitos. */
export function QdTools({
  point,
  store,
}: {
  point: PlacedPoint;
  store: PointsStore;
}) {
  if (point.componentId !== QD_ID) return null;
  const l = qdLayout(point.params);
  const t = l.tamanho;
  const c = l.contagem;
  const proprios = store.circuits.filter((x) => x.panel === point.guid);
  const n = contarCircuitos(proprios);
  const doProjeto = point.params[QP.contagem] === CONTAGEM[1];
  const usados = l.necessarios;
  const pct = Math.round((Math.min(usados, t.modulos) / t.modulos) * 100);
  const set = (patch: Record<string, string | number>) =>
    store.update([point.id], (p) => ({ params: { ...p.params, ...patch } }));
  // Mesmo tamanho nas outras linhas (comparação rápida).
  const outras = QD_LINHAS.filter((x) => x.id !== l.linha.id).map((x) => {
    const o = qdLayout({ ...point.params, [QP.linha]: x.label });
    return { x, o };
  });

  return (
    <div className="mec-tools">
      <div className="muted small">
        {l.linha.label} ({l.linha.construcao.toLowerCase()},{" "}
        {l.instalacao.toLowerCase()}, {l.linha.ip[l.instalacao]}):{" "}
        <b>
          {t.modulos} módulos DIN{t.ref ? ` (${t.ref})` : ""}, {t.fileiras}{" "}
          fileira{t.fileiras > 1 ? "s" : ""}
        </b>
        , {Math.round(t.w)} × {Math.round(t.h)} × {Math.round(t.d)} mm (L × A ×
        P). Ocupação {usados} de {t.modulos} ({pct}%).
      </div>
      <div className="muted small">
        Geral {c.geral} · DPS {c.dps} · DR {c.dr} · {c.circuitos} circuitos ={" "}
        {c.polosCircuitos} polos · reserva {c.reserva} (NBR 5410: {c.reservaNbr}{" "}
        p/ {c.circuitos} circuitos).
        {l.nicho &&
          ` Nicho na alvenaria: ${l.nicho[0]} × ${l.nicho[1]} × ${l.nicho[2]} mm.`}
      </div>
      {l.problemas.map((p) => (
        <div key={p} className="result fail small">
          {p}
        </div>
      ))}
      <div className="btn-row wrap">
        {doProjeto ? (
          <>
            <span className="muted small">
              Contagem pelos circuitos do projeto ({proprios.length}: {n.c1}×1P,{" "}
              {n.c2}×2P, {n.c3}×3P), atualizada ao criar ou alterar circuitos.
            </span>
            <button
              className="btn"
              onClick={() => set({ [QP.contagem]: CONTAGEM[0] })}
            >
              Voltar à estimativa
            </button>
          </>
        ) : (
          <button
            className="btn"
            disabled={!proprios.length}
            title={
              proprios.length
                ? "O tamanho passa a seguir os circuitos ligados a este quadro"
                : "Nenhum circuito ligado a este quadro ainda"
            }
            onClick={() =>
              set({
                [QP.contagem]: CONTAGEM[1],
                [QP.c1]: n.c1,
                [QP.c2]: n.c2,
                [QP.c3]: n.c3,
              })
            }
          >
            Usar circuitos do projeto ({proprios.length})
          </button>
        )}
      </div>
      <div className="small" style={{ marginTop: 6 }}>
        <b>Mesma montagem em outras linhas</b>
      </div>
      <div className="muted small">
        {outras.map(({ x, o }, i) => (
          <span key={x.id}>
            {x.label}:{" "}
            {o.problemas.length
              ? "não comporta"
              : `${o.tamanho.modulos} mód., ${Math.round(o.tamanho.w)} × ${Math.round(o.tamanho.h)}`}
            {i < outras.length - 1 ? " · " : ""}
          </span>
        ))}
      </div>
      {l.linha.assumidos !== "—" && (
        <div className="muted small">
          Estimado (confirmar com o fabricante): {l.linha.assumidos}
        </div>
      )}
      <div className="muted small">Fonte: {l.linha.fonte}</div>
    </div>
  );
}
