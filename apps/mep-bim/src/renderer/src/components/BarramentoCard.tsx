import { useState } from "react";
import {
  calcularBarramento,
  COS_PHI_PADRAO,
  fatorK,
  trechosDaPrumada,
  type TipoTrecho,
  type TrechoBarramento,
  type UsoEdificacao,
} from "../../../core/calc/barramento";
import { formatNumber } from "../../../core/format";

// Começa com o exemplo 1 da norma (edifício residencial, rede aérea).
const EXEMPLO = trechosDaPrumada({
  ramal: { comprimento: 25, corrente: 700, k: 0.0025, circuitos: 3 },
  kBarramento: 0.01615,
  correnteNominal: 500,
  comprimentoInicial: 26,
  peDireito: 3,
  demandas: [500, 400, 300, 200],
});

function num(v: string): number {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

export function BarramentoCard() {
  const [tensao, setTensao] = useState(220);
  const [uso, setUso] = useState<UsoEdificacao>("residencial");
  const [trechos, setTrechos] = useState<TrechoBarramento[]>(EXEMPLO);
  // Calculadora de k a partir dos dados do fabricante
  const [r, setR] = useState(0.08);
  const [x, setX] = useState(0.03);
  const [cos, setCos] = useState(COS_PHI_PADRAO);
  const [copiado, setCopiado] = useState(false);

  const set = (i: number, patch: Partial<TrechoBarramento>) =>
    setTrechos((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const add = (tipo: TipoTrecho) =>
    setTrechos((ts) => {
      const ult = [...ts].reverse().find((t) => t.tipo === tipo);
      const n = ts.filter((t) => t.tipo === "barramento").length;
      return [
        ...ts,
        tipo === "barramento"
          ? {
              nome: `Barramento ${n}ª → ${n + 1}ª derivação`,
              tipo,
              comprimento: 3,
              corrente: ult?.corrente ?? 400,
              k: ult?.k ?? 0.01615,
              correnteNominal: ult?.correnteNominal,
            }
          : {
              nome: "Cabos",
              tipo,
              comprimento: 10,
              corrente: 400,
              k: 0.025,
              circuitos: 1,
            },
      ];
    });

  let res: ReturnType<typeof calcularBarramento> | Error;
  try {
    res = calcularBarramento({ tensao, uso, trechos });
  } catch (e) {
    res = e as Error;
  }
  const kCalc = (() => {
    try {
      return fatorK(r, x, cos);
    } catch {
      return NaN;
    }
  })();

  const copiar = () => {
    if (res instanceof Error) return;
    const linhas = [
      [
        "Trecho",
        "Tipo",
        "L (m)",
        "I (A)",
        "Circuitos",
        "k (V/100m·A)",
        "k efetivo",
        "L×I (m·A)",
        "ΔV (V)",
        "ΔV (%)",
        "ΔV acum. (V)",
        "ΔV acum. (%)",
        "In (A)",
      ],
      ...res.trechos.map((t) => [
        t.nome,
        t.tipo,
        t.comprimento,
        t.corrente,
        t.circuitos ?? 1,
        t.k,
        t.kEfetivo.toFixed(6),
        t.momento,
        t.quedaVolts.toFixed(4),
        t.quedaPercentual.toFixed(3),
        t.quedaAcumuladaVolts.toFixed(4),
        t.quedaAcumuladaPercentual.toFixed(3),
        t.correnteNominal ?? "",
      ]),
      [],
      [
        "Tensão (V)",
        tensao,
        "Uso",
        uso,
        "Limite (%)",
        res.limitePercentual,
        "Queda total (%)",
        res.quedaPercentual.toFixed(3),
      ],
    ];
    const tsv = linhas
      .map((l) => l.map((c) => String(c).replace(".", ",")).join("\t"))
      .join("\n");
    void navigator.clipboard?.writeText(tsv).then(() => {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    });
  };

  return (
    <section className="card">
      <h3>Barramento blindado: queda de tensão (Enel)</h3>
      <div className="form-grid">
        <label>
          Tensão entre fases (V)
          <select
            value={tensao}
            onChange={(e) => setTensao(Number(e.target.value))}
          >
            <option value={220}>220 (127/220)</option>
            <option value={208}>208 (120/208)</option>
            <option value={380}>380 (220/380)</option>
          </select>
        </label>
        <label>
          Uso da edificação
          <select
            value={uso}
            onChange={(e) => setUso(e.target.value as UsoEdificacao)}
          >
            <option value="residencial">
              Residencial / misto ≥ 50% habitacional (2%)
            </option>
            <option value="comercial">
              Comercial, industrial ou misto (1%)
            </option>
          </select>
        </label>
      </div>

      <div className="busway-list">
        {trechos.map((t, i) => {
          const c = res instanceof Error ? null : res.trechos[i];
          return (
            <div key={i} className="busway-row">
              <div className="busway-head">
                <span className="busway-idx">{i + 1}</span>
                <input
                  value={t.nome}
                  onChange={(e) => set(i, { nome: e.target.value })}
                />
                <select
                  value={t.tipo}
                  onChange={(e) =>
                    set(i, { tipo: e.target.value as TipoTrecho })
                  }
                >
                  <option value="cabos">Cabos</option>
                  <option value="barramento">Barramento</option>
                </select>
                <button
                  className="link"
                  title="Remover trecho"
                  onClick={() =>
                    setTrechos((ts) => ts.filter((_, j) => j !== i))
                  }
                >
                  ×
                </button>
              </div>
              <div className="busway-fields">
                <label>
                  L (m)
                  <input
                    type="number"
                    step="any"
                    value={t.comprimento}
                    onChange={(e) =>
                      set(i, { comprimento: num(e.target.value) })
                    }
                  />
                </label>
                <label>
                  I demanda (A)
                  <input
                    type="number"
                    step="any"
                    value={t.corrente}
                    onChange={(e) => set(i, { corrente: num(e.target.value) })}
                  />
                </label>
                <label>
                  k (V/100m·A)
                  <input
                    type="number"
                    step="any"
                    value={t.k}
                    onChange={(e) => set(i, { k: num(e.target.value) })}
                  />
                </label>
                {t.tipo === "cabos" ? (
                  <label>
                    Circuitos
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={t.circuitos ?? 1}
                      onChange={(e) =>
                        set(i, {
                          circuitos: Math.max(
                            1,
                            Math.round(num(e.target.value)),
                          ),
                        })
                      }
                    />
                  </label>
                ) : (
                  <label>
                    In (A)
                    <input
                      type="number"
                      step="any"
                      value={t.correnteNominal ?? ""}
                      className={
                        c?.nominalAtende === false ? "invalid" : undefined
                      }
                      onChange={(e) =>
                        set(i, {
                          correnteNominal: e.target.value
                            ? num(e.target.value)
                            : undefined,
                        })
                      }
                    />
                  </label>
                )}
              </div>
              {c && (
                <div className="busway-out">
                  ΔV {formatNumber(c.quedaVolts, 3)} V (
                  {formatNumber(c.quedaPercentual, 3)}%) · acumulada{" "}
                  <b>
                    {formatNumber(c.quedaAcumuladaVolts, 3)} V (
                    {formatNumber(c.quedaAcumuladaPercentual, 3)}%)
                  </b>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="btn-row wrap">
        <button className="btn" onClick={() => add("barramento")}>
          + Trecho de barramento
        </button>
        <button className="btn" onClick={() => add("cabos")}>
          + Trecho de cabos
        </button>
        <button className="btn" onClick={() => setTrechos(EXEMPLO)}>
          Exemplo da norma
        </button>
        <button
          className="btn"
          onClick={copiar}
          disabled={res instanceof Error}
        >
          {copiado ? "Copiado" : "Copiar planilha"}
        </button>
      </div>

      {res instanceof Error ? (
        <div className="result fail">{res.message}</div>
      ) : (
        <div className={`result ${res.atende ? "ok" : "fail"}`}>
          Queda até a medição mais distante:{" "}
          <b>{formatNumber(res.quedaVolts, 3)} V</b> (
          <b>{formatNumber(res.quedaPercentual, 2)}%</b>) —{" "}
          {res.atende ? "atende" : "não atende"} ao limite de{" "}
          {formatNumber(res.limitePercentual, 0)}%
          <br />
          Cabos: {formatNumber(res.quedaCabosVolts, 3)} V · Barramento:{" "}
          {formatNumber(res.quedaBarramentoVolts, 3)} V
          {res.correnteMaximaBarramento > 0 && (
            <>
              <br />
              Demanda máxima no barramento:{" "}
              <b>{formatNumber(res.correnteMaximaBarramento, 0)} A</b> →
              corrente nominal mínima{" "}
              <b>
                {res.correnteNominalSugerida
                  ? `${res.correnteNominalSugerida} A`
                  : "acima de 6000 A"}
              </b>{" "}
              (proteção geral dimensionada para a demanda)
            </>
          )}
          {res.kMaximoBarramento != null && (
            <>
              <br />k máximo do barramento para fechar no limite:{" "}
              <b>
                {res.kMaximoBarramento > 0
                  ? `${formatNumber(res.kMaximoBarramento, 5)} V/100m·A`
                  : "os cabos já passam do limite"}
              </b>
            </>
          )}
          {res.avisos.map((a) => (
            <div key={a}>⚠ {a}</div>
          ))}
        </div>
      )}

      <h3 style={{ marginTop: 14 }}>k a partir do fabricante</h3>
      <div className="form-grid">
        <label>
          R (mΩ/m)
          <input
            type="number"
            step="any"
            value={r}
            onChange={(e) => setR(num(e.target.value))}
          />
        </label>
        <label>
          X (mΩ/m)
          <input
            type="number"
            step="any"
            value={x}
            onChange={(e) => setX(num(e.target.value))}
          />
        </label>
        <label>
          cos φ (ensaio)
          <input
            type="number"
            step="0.01"
            value={cos}
            onChange={(e) => setCos(num(e.target.value))}
          />
        </label>
      </div>
      <div className="result">
        k = √3/10 × (R cos φ + X sen φ) ={" "}
        <b>{Number.isFinite(kCalc) ? formatNumber(kCalc, 5) : "—"} V/100m·A</b>
      </div>
      <p className="muted small">
        Enel, Conexão coletiva (GRI-0018), itens 7.22.14 e 7.22.15: carga
        concentrada trecho a trecho, do ponto de conexão até a última medição.
        Use R e X em corrente alternada na temperatura de equilíbrio térmico e o
        cos φ do ensaio (na falta dele, 0,92), com os valores do fabricante
        homologado (Anexos 8.104 e 8.105).
      </p>
    </section>
  );
}
