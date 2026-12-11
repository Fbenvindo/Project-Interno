import { useState } from "react";
import type { PlacedPoint } from "../../../core/points";
import {
  FAIXAS,
  formatDefinidos,
  modulos,
  PARAM,
  parseDefinidos,
  QGBT_ID,
  qgbtLayout,
} from "../../../core/qgbt";
import type { PointsStore } from "./usePointsStore";

const CORRENTES = [
  100, 125, 160, 200, 250, 320, 400, 500, 630, 800, 1000, 1250, 1600, 2000,
  2500, 3200, 4000,
];

/** QGBT selecionado: arranjo das colunas, estimado × definido e lista dos disjuntores definidos. */
export function QgbtTools({
  point,
  store,
}: {
  point: PlacedPoint;
  store: PointsStore;
}) {
  const [nova, setNova] = useState(250);
  if (point.componentId !== QGBT_ID) return null;
  const l = qgbtLayout(point.params);
  const def = parseDefinidos(point.params[PARAM.definidos]);
  const setDef = (as: number[]) =>
    store.update(
      [point.id],
      (p) => ({
        params: { ...p.params, [PARAM.definidos]: formatDefinidos(as) },
      }),
      "qgbt-def",
    );
  const remove = (a: number) => {
    const i = def.indexOf(a);
    if (i >= 0) setDef([...def.slice(0, i), ...def.slice(i + 1)]);
  };
  const counts = [...new Set(def)]
    .sort((a, b) => b - a)
    .map((a) => [a, def.filter((x) => x === a).length] as const);
  const pct = l.modulosTotais
    ? Math.round((l.modulosUsados / l.modulosTotais) * 100)
    : 0;

  return (
    <div className="mec-tools">
      <div className="muted small">
        {l.sistema.label}, forma {l.forma}, {l.polos}:{" "}
        <b>{l.colunas.length} colunas</b>, {l.largura} × {l.profundidade} ×{" "}
        {l.altura} mm (L × P × A). Saídas: {l.contagem.definidas} definidas,{" "}
        {l.contagem.estimadas} estimadas e {l.contagem.reserva} de reserva;{" "}
        {l.modulosUsados} de {l.modulosTotais} módulos de 50 mm ocupados ({pct}
        %).
        {l.contagem.estimadas > 0 &&
          " Quadro estimado: o tamanho muda conforme os disjuntores forem definidos."}
      </div>
      <div className="qgbt-cols small">
        {l.colunas.map((c, i) => (
          <span key={i} className="muted">
            {i + 1}.{" "}
            {c.tipo === "aberto"
              ? `${c.aberto!.funcao === "entrada" ? "Entrada" : c.aberto!.funcao === "gerador" ? "Gerador" : "Saída"} ${c.aberto!.a} A aberto${c.aberto!.estado === "estimada" ? " (est.)" : ""}`
              : c.tipo === "cabos"
                ? "Cabos"
                : `Saídas ${c.saidas!.length} (${c.ocupados}/${l.sistema.modulos} mód.)`}{" "}
            · {c.largura}
            {i < l.colunas.length - 1 ? " | " : ""}
          </span>
        ))}
      </div>
      {l.problemas.map((p) => (
        <div key={p} className="result fail small">
          {p}
        </div>
      ))}
      <div className="small" style={{ marginTop: 6 }}>
        <b>Disjuntores definidos</b> (substituem os estimados da mesma faixa)
      </div>
      <div className="btn-row wrap">
        {counts.length ? (
          counts.map(([a, n]) => (
            <button
              key={a}
              className="btn"
              title="Remover um"
              onClick={() => remove(a)}
            >
              {n > 1 ? `${n}× ` : ""}
              {a} A ×
            </button>
          ))
        ) : (
          <span className="muted small">
            Nenhum: todas as saídas são estimadas.
          </span>
        )}
      </div>
      <div className="btn-row wrap">
        <select value={nova} onChange={(e) => setNova(Number(e.target.value))}>
          {CORRENTES.map((a) => (
            <option key={a} value={a}>
              {a} A
              {a <= 630
                ? ` · ${modulos(a, l.polos)} mód.`
                : " · coluna própria"}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => setDef([...def, nova])}>
          + Definir disjuntor
        </button>
        {FAIXAS.some(
          (f) => Number(point.params[PARAM[`s${f}` as "s160"]] ?? 0) > 0,
        ) && (
          <button
            className="btn"
            title="Zera as saídas estimadas: o quadro passa a ter só as definidas (mais a reserva)"
            onClick={() =>
              store.update([point.id], (p) => ({
                params: {
                  ...p.params,
                  [PARAM.s160]: 0,
                  [PARAM.s250]: 0,
                  [PARAM.s400]: 0,
                  [PARAM.s630]: 0,
                  [PARAM.sGrande]: 0,
                },
              }))
            }
          >
            Encerrar estimativa
          </button>
        )}
      </div>
      {l.sistema.assumidos.length > 0 && (
        <div className="muted small">
          Não publicado pelo fabricante (regra do padrão):{" "}
          {l.sistema.assumidos.join("; ")}.
        </div>
      )}
      <div className="muted small">Fonte: {l.sistema.fonte}</div>
    </div>
  );
}
