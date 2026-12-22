// Cálculo luminotécnico: arquivos IES/LDT dos fabricantes, fotometria por tipo de luminária,
// parâmetros (fator de manutenção, refletâncias, plano de trabalho) e resultado por ambiente
// (Emédia, Emín, U0, W/m²), com o mapa de iluminâncias em cores na planta.
import { useEffect, useMemo, useRef, useState } from "react";
import { COMPONENT_BY_ID } from "../../../core/library";
import {
  calcularAmbiente,
  corLux,
  ESCALA_LUX,
  fontesDeLuz,
  PARAM_FOTOMETRIA,
  requisitoDoAmbiente,
  type Luminotecnica,
  type ResultadoAmbiente,
} from "../../../core/luz/calculo";
import {
  eficiencia,
  intensidade,
  lerFotometria,
  type Fotometria,
} from "../../../core/luz/fotometria";
import type { Prim } from "../../../core/plan/drawing";
import type { PlacedPoint } from "../../../core/points";
import { centroid, spaceLabel } from "../../../core/spaces";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PointsStore } from "../locacao/usePointsStore";
import type { PlanTool } from "../planta/planTool";

interface Props {
  model: LoadedModel;
  store: PointsStore;
  storey: string;
  onTool: (t: PlanTool | null) => void;
  onSelectPoints: (ids: number[]) => void;
}

const f0 = (v: number) => Math.round(v).toLocaleString("pt-BR");
const f2 = (v: number) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const num = (s: string) => Number(s.replace(",", "."));

/** Luminárias do pavimento agrupadas por elemento do app e potência. */
interface TipoLum {
  key: string;
  label: string;
  ids: number[];
  fot: string;
}

function tiposDeLuminaria(points: PlacedPoint[]): TipoLum[] {
  const map = new Map<string, TipoLum>();
  for (const p of points) {
    const def = COMPONENT_BY_ID[p.componentId];
    if (def?.group !== "Iluminação") continue;
    const w = p.params["Potência"];
    const fot = String(p.params[PARAM_FOTOMETRIA] ?? "");
    // Com arquivo, o grupo é o do arquivo (a potência passa a ser a dele).
    const key = `${p.componentId}|${fot || `w${w ?? ""}`}`;
    let t = map.get(key);
    if (!t) {
      t = {
        key,
        label: `${def.label}${w != null && w !== "" ? ` · ${w} W` : ""}`,
        ids: [],
        fot: "",
      };
      map.set(key, t);
    }
    t.ids.push(p.id);
    t.fot = fot;
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Curva polar (C0–C180 contínua, C90–C270 tracejada), normalizada pela intensidade máxima. */
function CurvaPolar({ f }: { f: Fotometria }) {
  const max = Math.max(1, ...f.cd.flat());
  const curva = (c: number) => {
    const pts: string[] = [];
    for (let g = 0; g <= 180; g += 2.5) {
      const i = intensidade(f, c, g) / max;
      const a = (g * Math.PI) / 180;
      pts.push(
        `${(i * Math.sin(a)).toFixed(3)},${(i * Math.cos(a)).toFixed(3)}`,
      );
    }
    for (let g = 180; g >= 0; g -= 2.5) {
      const i = intensidade(f, c + 180, g) / max;
      const a = (g * Math.PI) / 180;
      pts.push(
        `${(-i * Math.sin(a)).toFixed(3)},${(i * Math.cos(a)).toFixed(3)}`,
      );
    }
    return pts.join(" ");
  };
  return (
    <svg
      className="lt-polar"
      viewBox="-1.1 -1.1 2.2 2.2"
      width={56}
      height={56}
    >
      <circle r={1} className="lt-grid" />
      <circle r={0.5} className="lt-grid" />
      <line x1={-1} x2={1} y1={0} y2={0} className="lt-grid" />
      <line y1={-1} y2={1} x1={0} x2={0} className="lt-grid" />
      <polygon points={curva(0)} className="lt-c0" />
      <polygon points={curva(90)} className="lt-c90" />
    </svg>
  );
}

export function LuminotecnicoPanel({
  model,
  store,
  storey,
  onTool,
  onSelectPoints,
}: Props) {
  const cfg = store.luminotecnica;
  const set = store.setLuminotecnica;
  const cs = model.coordinates;
  const [mapa, setMapa] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const doPavimento = useMemo(
    () => store.points.filter((p) => p.storey === storey),
    [store.points, storey],
  );
  const tipos = useMemo(() => tiposDeLuminaria(doPavimento), [doPavimento]);
  const espacos = useMemo(
    () => model.spaces.filter((s) => s.storey === storey),
    [model.spaces, storey],
  );
  const fontes = useMemo(
    () => fontesDeLuz(store.points, cfg.fotometrias, cs),
    [store.points, cfg.fotometrias, cs],
  );
  const resultados = useMemo<ResultadoAmbiente[]>(
    () =>
      espacos.map((s) => {
        // Piso pelo pavimento quando o volume do IfcSpace está fora dele (arquivos com o volume deslocado).
        const nivel = model.storeyLevels.find(
          (l) => l.name === s.storey,
        )?.level;
        const piso =
          nivel != null && (s.floorY < nivel - 0.5 || s.floorY > nivel + 2)
            ? nivel
            : s.floorY;
        return calcularAmbiente(s, fontes, cfg, piso);
      }),
    [espacos, fontes, cfg, model.storeyLevels],
  );

  const carregar = async (files: FileList | null) => {
    if (!files?.length) return;
    const novas: Fotometria[] = [];
    const erros: string[] = [];
    for (const file of Array.from(files)) {
      try {
        // UTF-8 ou Latin-1 (o mais comum nos IES e LDT antigos).
        const buf = await file.arrayBuffer();
        let texto: string;
        try {
          texto = new TextDecoder("utf-8", { fatal: true }).decode(buf);
        } catch {
          texto = new TextDecoder("latin1").decode(buf);
        }
        novas.push(lerFotometria(texto, file.name));
      } catch (e) {
        erros.push(e instanceof Error ? e.message : String(e));
      }
    }
    setErro(erros.length ? erros.join(" · ") : null);
    if (novas.length)
      set((c) => ({
        ...c,
        fotometrias: [
          ...c.fotometrias.filter((x) => !novas.some((n) => n.id === x.id)),
          ...novas,
        ],
      }));
  };

  const atribuir = (t: TipoLum, id: string) => {
    const fot = cfg.fotometrias.find((f) => f.id === id);
    store.mutate((cur) => ({
      ...cur,
      points: cur.points.map((p) => {
        if (!t.ids.includes(p.id)) return p;
        const params = { ...p.params };
        if (!fot) delete params[PARAM_FOTOMETRIA];
        else {
          params[PARAM_FOTOMETRIA] = fot.id;
          if (fot.potencia > 0)
            params["Potência"] = Math.round(fot.potencia * 10) / 10;
          if (fot.fluxo > 0) params["Fluxo luminoso"] = fot.fluxo;
        }
        return { ...p, params };
      }),
    }));
  };

  const remover = (id: string) =>
    set((c) => ({
      ...c,
      fotometrias: c.fotometrias.filter((f) => f.id !== id),
    }));

  const setAmb = (gid: string, patch: { lux?: number; u0?: number }) =>
    set((c) => {
      const cur = { ...(c.ambientes[gid] ?? {}), ...patch };
      for (const k of Object.keys(cur) as (keyof typeof cur)[])
        if (cur[k] == null || Number.isNaN(cur[k])) delete cur[k];
      const ambientes = { ...c.ambientes };
      if (Object.keys(cur).length) ambientes[gid] = cur;
      else delete ambientes[gid];
      return { ...c, ambientes };
    }, `amb:${gid}`);

  const setCfg = (patch: Partial<Luminotecnica>, key: string) =>
    set((c) => ({ ...c, ...patch }), key);

  // Mapa de iluminâncias na planta (células coloridas e o resumo de cada ambiente).
  useEffect(() => {
    if (!mapa) {
      onTool(null);
      return;
    }
    const prims: Prim[] = [];
    for (const r of resultados) {
      if (!r.luminarias) continue;
      const h = r.passo / 2;
      r.malha.forEach(([x, y], i) =>
        prims.push({
          t: "poly",
          pts: [
            [x - h, y - h],
            [x + h, y - h],
            [x + h, y + h],
            [x - h, y + h],
          ],
          closed: true,
          weight: 0,
          fill: corLux(r.e[i]),
          color: corLux(r.e[i]),
          opacity: 0.55,
          layer: "PREVIEW",
        }),
      );
      if (r.malha.length <= 150)
        r.malha.forEach(([x, y], i) =>
          prims.push({
            t: "text",
            p: [x, y],
            text: f0(r.e[i]),
            height: Math.min(0.12, r.passo * 0.3),
            anchor: "middle",
            color: "#111",
            layer: "PREVIEW",
          }),
        );
      const c = centroid(r.space.polygon);
      prims.push({
        t: "text",
        p: c,
        text: `Em ${f0(r.eMed)} lx · U0 ${f2(r.u0)}`,
        height: 0.22,
        anchor: "middle",
        color: r.atende ? "#0b7a3e" : "#c92a2a",
        weight: 0.25,
        layer: "PREVIEW",
      });
    }
    onTool({
      prompt: "Mapa de iluminâncias no plano de trabalho (lx) · Esc encerra",
      selecting: false,
      snap: false,
      anchor: null,
      preview: () => prims,
      click() {},
      finish: () => setMapa(false),
      cancel: () => setMapa(false),
    });
  }, [mapa, resultados, onTool]);
  useEffect(() => () => onTool(null), [onTool]);

  const semFot = tipos
    .filter((t) => !t.fot)
    .reduce((s, t) => s + t.ids.length, 0);

  return (
    <div className="panel-body luminotecnico">
      <h2>Cálculo luminotécnico</h2>
      <p className="muted small">
        Carregue os arquivos IES ou LDT dos fabricantes, escolha a fotometria de
        cada tipo de luminária e veja a iluminância de cada ambiente: luz direta
        ponto a ponto no plano de trabalho pela curva do arquivo, mais a parcela
        refletida pelas superfícies, com o fator de manutenção. É uma estimativa
        de projeto: confira no DIALux ou no Relux antes de emitir.
      </p>

      <section className="card">
        <h3>Arquivos fotométricos</h3>
        <input
          ref={fileRef}
          type="file"
          accept=".ies,.IES,.ldt,.LDT"
          multiple
          hidden
          onChange={(e) => {
            void carregar(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="btn-row">
          <button
            className="btn primary"
            onClick={() => fileRef.current?.click()}
          >
            Carregar IES / LDT…
          </button>
        </div>
        {erro && <p className="small fail-text">{erro}</p>}
        {!cfg.fotometrias.length && (
          <p className="muted small">Nenhum arquivo carregado.</p>
        )}
        {cfg.fotometrias.map((f) => (
          <div key={f.id} className="lt-fot">
            <CurvaPolar f={f} />
            <div className="grow small">
              <div className="lt-nome">{f.nome}</div>
              <div className="muted">
                {[f.fabricante, f.arquivo].filter(Boolean).join(" · ")}
              </div>
              <div>
                {f0(f.potencia)} W · {f0(f.fluxo)} lm · {f0(eficiencia(f))} lm/W
              </div>
            </div>
            <button
              className="btn small"
              title="Remover"
              onClick={() => remover(f.id)}
            >
              ✕
            </button>
          </div>
        ))}
      </section>

      <section className="card">
        <h3>Luminárias deste pavimento</h3>
        {!tipos.length && (
          <p className="muted small">
            Nenhuma luminária neste pavimento. Insira pela Locação ou por Pontos
            e luminárias externos.
          </p>
        )}
        {tipos.length > 0 && (
          <div className="lt-lista">
            {tipos.map((t) => (
              <div key={t.key} className="lt-item small">
                <div className="lt-linha">
                  <button
                    className="link grow"
                    title="Selecionar na vista"
                    onClick={() => onSelectPoints(t.ids)}
                  >
                    {t.label}
                  </button>
                  <span className="muted">{t.ids.length} un.</span>
                </div>
                <select
                  value={t.fot}
                  onChange={(e) => atribuir(t, e.target.value)}
                >
                  <option value="">— sem arquivo fotométrico —</option>
                  {cfg.fotometrias.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome} · {f0(f.potencia)} W · {f0(f.fluxo)} lm
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
        {semFot > 0 && cfg.fotometrias.length > 0 && (
          <p className="muted small">
            {semFot} luminária(s) sem arquivo não entram no cálculo.
          </p>
        )}
        <p className="muted small">
          Ao escolher o arquivo, a potência e o fluxo da luminária passam a ser
          os dele (vão para os circuitos e o quadro de cargas).
        </p>
      </section>

      <section className="card">
        <h3>Parâmetros</h3>
        <div className="lt-params small">
          <label>
            Fator de manutenção
            <input
              key={`fm${cfg.fm}`}
              defaultValue={f2(cfg.fm)}
              onBlur={(e) => {
                const v = num(e.target.value);
                if (v > 0 && v <= 1) setCfg({ fm: v }, "fm");
              }}
            />
          </label>
          <label>
            Plano de trabalho (m)
            <input
              key={`pl${cfg.plano}`}
              defaultValue={f2(cfg.plano)}
              onBlur={(e) => {
                const v = num(e.target.value);
                if (v >= 0 && v < 3) setCfg({ plano: v }, "plano");
              }}
            />
          </label>
          {(["teto", "paredes", "piso"] as const).map((k) => (
            <label key={k}>
              Refletância {k} (%)
              <input
                key={`${k}${cfg.refl[k]}`}
                defaultValue={f0(cfg.refl[k] * 100)}
                onBlur={(e) => {
                  const v = num(e.target.value) / 100;
                  if (v >= 0 && v < 1)
                    setCfg({ refl: { ...cfg.refl, [k]: v } }, `r${k}`);
                }}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h3>Ambientes</h3>
        <div className="btn-row">
          <button
            className={`btn ${mapa ? "primary" : ""}`}
            onClick={() => setMapa(!mapa)}
          >
            {mapa ? "Ocultar mapa na planta" : "Mapa na planta"}
          </button>
        </div>
        {mapa && (
          <div className="lt-escala small">
            {ESCALA_LUX.map((v) => (
              <span key={v}>
                <i style={{ background: corLux(v) }} />
                {v}
              </span>
            ))}
            <span className="muted">lx</span>
          </div>
        )}
        {!espacos.length && (
          <p className="muted small">
            Sem ambientes (IfcSpace) neste pavimento no IFC da arquitetura.
          </p>
        )}
        {espacos.length > 0 && (
          <div className="lt-lista">
            {resultados.map((r) => {
              const gid = r.space.globalId;
              const sug = requisitoDoAmbiente(r.space.name || r.space.number);
              const amb = cfg.ambientes[gid] ?? {};
              const estado = !r.luminarias
                ? null
                : r.atende
                  ? "Atende"
                  : r.eMed < r.req.lux
                    ? `≈ ${r.sugeridas} lum. para ${r.req.lux} lx`
                    : "Uniformidade baixa";
              return (
                <div key={gid} className="lt-item small">
                  <div className="lt-linha">
                    <strong className="grow">{spaceLabel(r.space)}</strong>
                    {estado && (
                      <span className={r.atende ? "ok-text" : "fail-text"}>
                        {estado}
                      </span>
                    )}
                  </div>
                  <div className="muted">
                    {r.luminarias
                      ? `${r.luminarias} luminária(s) · ${f0(r.potencia)} W · ${f2(r.wm2)} W/m²`
                      : "Sem luminárias com arquivo"}
                  </div>
                  <div className="lt-linha">
                    <span>
                      Em <b>{r.luminarias ? f0(r.eMed) : "—"}</b> lx de
                    </span>
                    <input
                      className="lt-lux"
                      key={`l${amb.lux ?? ""}`}
                      defaultValue={amb.lux ?? ""}
                      placeholder={String(sug.lux)}
                      title={`Iluminância mantida pedida. Sugerido: ${sug.lux} lx (${sug.fonte})`}
                      onBlur={(e) =>
                        setAmb(gid, {
                          lux: e.target.value.trim()
                            ? num(e.target.value)
                            : undefined,
                        })
                      }
                    />
                    <span>
                      · U0 <b>{r.luminarias ? f2(r.u0) : "—"}</b> de
                    </span>
                    <input
                      className="lt-lux"
                      key={`u${amb.u0 ?? ""}`}
                      defaultValue={amb.u0 != null ? f2(amb.u0) : ""}
                      placeholder={f2(sug.u0)}
                      title="Uniformidade mínima pedida (Emín/Emédia)"
                      onBlur={(e) =>
                        setAmb(gid, {
                          u0: e.target.value.trim()
                            ? num(e.target.value)
                            : undefined,
                        })
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="muted small">
          Iluminância pedida sugerida pelo nome do ambiente (NBR ISO/CIE
          8995-1); troque quando o projeto pedir outra. Malha no plano de
          trabalho com o passo da EN 12464-1, sem a faixa de 0,5 m junto às
          paredes; só contam as luminárias dentro do ambiente.
        </p>
      </section>
    </div>
  );
}
