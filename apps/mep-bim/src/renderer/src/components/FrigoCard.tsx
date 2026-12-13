import { useMemo } from "react";
import {
  aplicarFrigo,
  dimensionarFrigo,
  FUNCAO_LABEL,
  LIMITES,
  parLabel,
} from "../../../core/frigo";
import { HVAC_BY_ID, HVAC_PARAM } from "../../../core/hvac";
import { formatNumber } from "../../../core/format";
import type { PointsStore } from "../locacao/usePointsStore";

/** Dimensionamento da rede frigorífica VRF a partir do traçado (trechos ligados às unidades). */
export function FrigoCard({ store }: { store: PointsStore }) {
  const res = useMemo(
    () => dimensionarFrigo(store.runs, store.points),
    [store.runs, store.points],
  );
  const mudam = res.trechos.filter((t) => parLabel(t.par) !== t.atual);
  const coletores = res.sistemas.flatMap((s) => s.coletores);
  const aplicar = () => {
    const ch = aplicarFrigo(res);
    const col = new Map(coletores.map((c) => [c.pointId, c.modelo]));
    store.mutate((cur) => ({
      ...cur,
      runs: cur.runs.map((r) => {
        const c = ch.get(r.id);
        return c
          ? { ...r, size: c.size!, params: { ...r.params, ...c.params } }
          : r;
      }),
      points: cur.points.map((p) => {
        const m = col.get(p.id);
        if (!m) return p;
        const opt = String(p.params?.[HVAC_PARAM.modelo] ?? "");
        return opt.includes(m)
          ? p
          : {
              ...p,
              params: { ...p.params, [HVAC_PARAM.modelo]: modeloColetor(m) },
            };
      }),
    }));
  };
  const m = (v: number) => `${formatNumber(v, 1)} m`;
  return (
    <section className="card">
      <h3>Rede frigorífica (VRF)</h3>
      <p className="muted small">
        Trace a linha frigorífica da condensadora às evaporadoras; os ramais que
        chegam ao meio de outro trecho viram juntas refnet. Bitolas e refnets no
        padrão Daikin VRV 6 (RXYQ-BRYM, R-410A; juntas KHRP26A e coletores
        KHRP26M) pelo índice de capacidade a jusante — confira no manual do
        modelo especificado.
      </p>
      {!res.sistemas.length && (
        <div className="result">
          Nenhuma condensadora ligada a uma linha frigorífica.
        </div>
      )}
      {res.sistemas.map((s) => (
        <div
          key={s.condensadora}
          className={`result ${s.avisos.length ? "fail" : "ok"}`}
        >
          <b>{s.condensadora}</b> — {s.hp} HP, {s.evaporadoras} evaporadora(s),
          índice {s.indiceInstalado} ({formatNumber(s.razao * 100, 0)}%)
          <br />
          Total {m(s.total)} (máx. {LIMITES.total}) · maior {m(s.maiorReal)}{" "}
          (máx. {LIMITES.maiorReal}) · equivalente {m(s.maiorEquivalente)}{" "}
          (máx. {LIMITES.maiorEquivalente}) · após 1º refnet {m(s.aposPrimeiroRefnet)}{" "}
          (máx. {LIMITES.aposPrimeiroRefnet})
          <br />
          Desnível: condensadora acima {m(s.desnivelAcima)}, abaixo{" "}
          {m(s.desnivelAbaixo)}, entre evaporadoras {m(s.entreEvaporadoras)}
          {!!s.refnets.length && (
            <>
              <br />
              Refnets:{" "}
              {s.refnets.map((r) => `${r.modelo} (${r.indice})`).join(", ")}
            </>
          )}
          {!!s.coletores.length && (
            <>
              <br />
              Coletores:{" "}
              {s.coletores.map((c) => `${c.tag} ${c.modelo}`).join(", ")}
            </>
          )}
          {s.avisos.map((a) => (
            <div key={a}>⚠ {a}</div>
          ))}
        </div>
      ))}
      {res.avisos.map((a) => (
        <div key={a} className="result fail">
          {a}
        </div>
      ))}
      {!!res.trechos.length && (
        <table className="small">
          <thead>
            <tr>
              <th>Trecho</th>
              <th>Função</th>
              <th>Índice</th>
              <th>Líquido × gás</th>
              <th>Refnet</th>
            </tr>
          </thead>
          <tbody>
            {res.trechos.map((t) => (
              <tr key={t.runId}>
                <td>{t.tag}</td>
                <td>{FUNCAO_LABEL[t.funcao]}</td>
                <td>{t.indice}</td>
                <td>
                  {parLabel(t.par)}
                  {parLabel(t.par) !== t.atual && (
                    <span className="muted"> (atual {t.atual})</span>
                  )}
                </td>
                <td>{t.refnet ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!res.trechos.length && (
        <button type="button" onClick={aplicar}>
          Aplicar bitolas e refnets
          {mudam.length ? ` (${mudam.length} trecho(s) mudam)` : ""}
        </button>
      )}
    </section>
  );
}

/** Opção do coletor no catálogo de climatização pelo modelo Daikin. */
function modeloColetor(m: string): string {
  const opts = HVAC_BY_ID["refnet-coletor"].models.map((x) => x.label);
  const code = m.split(" ")[0];
  return opts.find((o) => o.includes(code)) ?? opts[0];
}
