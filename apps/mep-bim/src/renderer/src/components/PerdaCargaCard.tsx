import { useMemo, useState } from "react";
import {
  aplicarPerda,
  PARAMETROS_PERDA,
  PARAM_PERDA,
  perdaDeCarga,
  type ParametrosPerda,
  type SistemaAr,
} from "../../../core/calc/perdaCarga";
import { formatNumber } from "../../../core/format";
import type { PointsStore } from "../locacao/usePointsStore";

const SISTEMA: Record<SistemaAr, string> = {
  insuflamento: "Insuflamento",
  retorno: "Retorno",
  exaustao: "Exaustão",
};

/** Perda de carga das redes de dutos traçadas: atrito, conexões, caminho crítico e equilíbrio. */
export function PerdaCargaCard({ store }: { store: PointsStore }) {
  const [par, setPar] = useState<ParametrosPerda>(PARAMETROS_PERDA);
  const res = useMemo(
    () => perdaDeCarga(store.runs, store.points, par),
    [store.runs, store.points, par],
  );
  const [aberto, setAberto] = useState<number | null>(null);
  const mudam = res.trechos.filter((t) => t.sugerida);
  const aplicar = (bitolas: boolean) => {
    const ch = aplicarPerda(res, store.runs, bitolas);
    store.mutate((cur) => ({
      ...cur,
      runs: cur.runs.map((r) => {
        const c = ch.get(r.id);
        return c
          ? {
              ...r,
              size: c.size ?? r.size,
              params: { ...r.params, ...c.params },
            }
          : r;
      }),
    }));
  };
  const num = (
    k: keyof ParametrosPerda,
    rotulo: string,
    unid: string,
    passo: number,
  ) => (
    <label>
      {rotulo} ({unid})
      <input
        type="number"
        step={passo}
        min={0}
        value={par[k]}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v > 0) setPar({ ...par, [k]: v });
        }}
      />
    </label>
  );
  const pa = (v: number) => `${formatNumber(v, 1)} Pa`;
  return (
    <section className="card">
      <h3>Perda de carga dos dutos</h3>
      <p className="muted small">
        Método trecho a trecho (ASHRAE Fundamentals, cap. 21): atrito por
        Darcy–Weisbach e Colebrook no diâmetro hidráulico, com as curvas,
        derivações e reduções por coeficientes de perda. A rede parte da
        evaporadora dutada (ou do ventilador) e soma as vazões dos difusores e
        grelhas a jusante. Informe “{PARAM_PERDA.terminal}” no terminal e “
        {PARAM_PERDA.disponivel}” no equipamento para usar os valores do
        fabricante.
      </p>
      <div className="form-grid">
        {num("difusorPa", "Perda no difusor", "Pa", 1)}
        {num("grelhaPa", "Perda na grelha", "Pa", 1)}
        {num("atritoAlvo", "Atrito alvo", "Pa/m", 0.1)}
        {num("vPrincipal", "Velocidade máx. (tronco)", "m/s", 0.5)}
        {num("vRamal", "Velocidade máx. (ramal final)", "m/s", 0.5)}
      </div>
      {!res.redes.length && <div className="result">Nenhum duto traçado.</div>}
      {res.avisos.map((a) => (
        <div key={a} className="result fail">
          {a}
        </div>
      ))}
      {res.redes.map((r) => {
        const falta = r.disponivel != null && r.perda > r.disponivel;
        return (
          <div
            key={r.indice}
            className={`result ${falta || r.avisos.length ? "fail" : "ok"}`}
          >
            <b>
              {SISTEMA[r.sistema]} — {r.origem}
            </b>{" "}
            · {formatNumber(r.vazao, 0)} m³/h
            <br />
            Pressão estática externa necessária: <b>{pa(r.perda)}</b>
            {r.critico && <> (caminho crítico até {r.critico})</>}
            {r.disponivel != null && <> · disponível {pa(r.disponivel)}</>}
            {r.terminais.length > 1 && (
              <>
                <br />
                Equilíbrio (fechar no registro):{" "}
                {r.terminais
                  .filter((t) => t.excesso > 0.5)
                  .map((t) => `${t.tag} ${formatNumber(t.excesso, 0)} Pa`)
                  .join(", ") || "rede equilibrada"}
              </>
            )}
            {r.avisos.map((a) => (
              <div key={a}>⚠ {a}</div>
            ))}
          </div>
        );
      })}
      {!!res.trechos.length && (
        <table className="small">
          <thead>
            <tr>
              <th>Trecho</th>
              <th>Vazão (m³/h)</th>
              <th>Bitola</th>
              <th>V (m/s)</th>
              <th>Pa/m</th>
              <th>Atrito</th>
              <th>Conexões</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {res.trechos.map((t) => {
              const con = t.conexoes.reduce((s, c) => s + c.pa, 0);
              return [
                <tr
                  key={t.runId}
                  className={t.critico ? "critico" : undefined}
                  title={t.conexoes
                    .map((c) => `${c.descricao}: ${formatNumber(c.pa, 1)} Pa`)
                    .join("\n")}
                  onClick={() => setAberto(aberto === t.runId ? null : t.runId)}
                >
                  <td>
                    {t.critico ? "● " : ""}
                    {t.tag}
                  </td>
                  <td>{formatNumber(t.vazao, 0)}</td>
                  <td>
                    {t.bitola}
                    {t.sugerida && (
                      <span className="muted"> → {t.sugerida}</span>
                    )}
                  </td>
                  <td className={t.avisos.length ? "fail" : undefined}>
                    {formatNumber(t.velocidade, 2)}
                  </td>
                  <td>{formatNumber(t.paM, 2)}</td>
                  <td>{formatNumber(t.atrito, 1)}</td>
                  <td>{formatNumber(con, 1)}</td>
                  <td>{formatNumber(t.total, 1)}</td>
                </tr>,
                aberto === t.runId && (
                  <tr key={`${t.runId}-c`} className="muted">
                    <td colSpan={8}>
                      {formatNumber(t.comprimento, 2)} m de duto
                      {t.conexoes.map((c, i) => (
                        <div key={i}>
                          {c.descricao}: {formatNumber(c.pa, 1)} Pa
                        </div>
                      ))}
                      {t.avisos.map((a) => (
                        <div key={a}>⚠ {a}</div>
                      ))}
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      )}
      {!!res.trechos.length && (
        <p className="muted small">
          ● caminho crítico. Clique num trecho para ver as conexões. A bitola
          sugerida é a menor do tipo com atrito e velocidade dentro dos limites
          (retangulares mantêm a altura e a razão até 4:1).
        </p>
      )}
      {!!res.trechos.length && (
        <div className="perda-acoes">
          <button type="button" onClick={() => aplicar(false)}>
            Gravar vazão e velocidade nos trechos
          </button>
          {!!mudam.length && (
            <button type="button" onClick={() => aplicar(true)}>
              Aplicar bitolas sugeridas ({mudam.length})
            </button>
          )}
        </div>
      )}
    </section>
  );
}
