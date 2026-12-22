// Cálculo luminotécnico: arquivos IES/LDT dos fabricantes, fotometria por tipo de luminária,
// parâmetros (fator de manutenção, refletâncias, plano de trabalho) e resultado por ambiente
// (Emédia, Emín, U0, W/m²), com o mapa de iluminâncias em cores na planta.
import { useEffect, useMemo, useRef, useState } from "react";
import { COMPONENT_BY_ID } from "../../../core/library";
import {
  calcularAmbiente,
  corLux,
  corLuxRgb,
  ESCALA_LUX,
  fontesDeLuz,
  PARAM_FOTOMETRIA,
  prepararAmbiente,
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
import {
  calcularRadiosidade,
  obstaculosDoModelo,
  quadsDoMapa,
  type SuperficiesMapa,
} from "../../../core/luz/radiosidade";
import { memorialSvg } from "../../../core/luz/memorial";
import { calcularUgr } from "../../../core/luz/ugr";
import type { Prim } from "../../../core/plan/drawing";
import type { PlacedPoint } from "../../../core/points";
import { centroid, spaceLabel } from "../../../core/spaces";
import type { ElementInfo, Vec3 } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { Viewer } from "../viewer/Viewer";
import type {
  PedidoRadiosidade,
  RespostaRadiosidade,
} from "./radiosidadeWorker";
import type { PointsStore } from "../locacao/usePointsStore";
import { savePdf } from "../platform";
import type { PlanTool } from "../planta/planTool";

interface Props {
  model: LoadedModel;
  store: PointsStore;
  storey: string;
  onTool: (t: PlanTool | null) => void;
  onSelectPoints: (ids: number[]) => void;
  elements: ElementInfo[];
  viewer: Viewer | null;
  /** Mostra a vista 3D. */
  onVer3D: () => void;
}

// Um worker para o cálculo completo; sem worker (ambiente sem suporte), roda na própria página.
let worker: Worker | null = null;
let semWorker = false;
const ouvintes = new Set<(m: RespostaRadiosidade) => void>();
function enviar(p: PedidoRadiosidade) {
  if (!worker && !semWorker) {
    try {
      worker = new Worker(new URL("./radiosidadeWorker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (ev: MessageEvent<RespostaRadiosidade>) =>
        ouvintes.forEach((f) => f(ev.data));
    } catch {
      semWorker = true;
    }
  }
  if (worker) return worker.postMessage(p);
  let i = 0;
  const passo = () => {
    const t = p.tarefas[i++];
    if (!t) return ouvintes.forEach((f) => f({ id: p.id, tipo: "fim" }));
    const r = calcularRadiosidade(
      t.space,
      p.fontes,
      p.cfg,
      t.piso,
      p.obstaculos,
    );
    ouvintes.forEach((f) => f({ id: p.id, tipo: "ambiente", r }));
    setTimeout(passo, 0);
  };
  setTimeout(passo, 0);
}
let seq = 0;

const f0 = (v: number) => Math.round(v).toLocaleString("pt-BR");
const f2 = (v: number) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const num = (s: string) => Number(s.replace(",", "."));
const f1 = (v: number) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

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
  elements,
  viewer,
  onVer3D,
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
  const tarefas = useMemo(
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
        return { space: s, piso };
      }),
    [espacos, model.storeyLevels],
  );
  // Cálculo rápido (na hora) e o completo, por radiosidade, que chega depois do worker.
  const rapidos = useMemo<ResultadoAmbiente[]>(
    () => tarefas.map((t) => calcularAmbiente(t.space, fontes, cfg, t.piso)),
    [tarefas, fontes, cfg],
  );
  const [completo, setCompleto] = useState(true);
  const [comObstaculos, setComObstaculos] = useState(true);
  const todosObstaculos = useMemo(
    () => obstaculosDoModelo(elements, cs),
    [elements, cs],
  );
  const [rad, setRad] = useState<{
    id: number;
    porId: Record<string, ResultadoAmbiente>;
    faltam: number;
    erro?: string;
  }>({ id: 0, porId: {}, faltam: 0 });
  useEffect(() => {
    const ouvir = (m: RespostaRadiosidade) =>
      setRad((cur) => {
        if (m.id !== cur.id) return cur;
        if (m.tipo === "ambiente")
          return {
            ...cur,
            porId: { ...cur.porId, [m.r.space.globalId]: m.r },
            faltam: Math.max(0, cur.faltam - 1),
          };
        if (m.tipo === "erro") return { ...cur, faltam: 0, erro: m.msg };
        return { ...cur, faltam: 0 };
      });
    ouvintes.add(ouvir);
    return () => {
      ouvintes.delete(ouvir);
    };
  }, []);
  useEffect(() => {
    const id = ++seq;
    const comLuz = tarefas.filter((_, i) => rapidos[i].luminarias > 0);
    setRad({ id, porId: {}, faltam: completo ? comLuz.length : 0 });
    if (!completo || !comLuz.length) return;
    // Espera a edição parar antes de recalcular.
    const t = setTimeout(
      () =>
        enviar({
          id,
          tarefas: comLuz,
          fontes,
          cfg,
          obstaculos: comObstaculos ? todosObstaculos : [],
        }),
      400,
    );
    return () => clearTimeout(t);
  }, [tarefas, rapidos, fontes, cfg, completo, comObstaculos, todosObstaculos]);
  const resultados = useMemo(
    () => rapidos.map((r) => rad.porId[r.space.globalId] ?? r),
    [rapidos, rad],
  );
  // UGR de cada ambiente (com as luminárias dele) e a situação final (Em, U0 e UGR).
  const ugrs = useMemo(
    () =>
      resultados.map((r) => {
        const dentro = prepararAmbiente(r.space, fontes, cfg, r.piso).dentro;
        return {
          dentro,
          ugr: r.luminarias ? calcularUgr(r, dentro, cfg) : null,
        };
      }),
    [resultados, fontes, cfg],
  );
  const situacao = (i: number): { txt: string; ok: boolean } | null => {
    const r = resultados[i];
    if (!r.luminarias) return null;
    const u = ugrs[i].ugr?.max;
    if (r.eMed < r.req.lux)
      return { txt: `≈ ${r.sugeridas} lum. para ${r.req.lux} lx`, ok: false };
    if (r.u0 < r.req.u0 - 1e-9) return { txt: "Uniformidade baixa", ok: false };
    if (r.req.ugr != null && u != null && u > r.req.ugr + 1e-9)
      return { txt: "Ofuscamento acima do limite", ok: false };
    return { txt: "Atende", ok: true };
  };
  const [gerando, setGerando] = useState(false);
  const memorial = async () => {
    setGerando(true);
    try {
      const pages = memorialSvg({
        projeto: store.stamp?.empreendimento || "",
        pavimento: storey,
        data: new Date().toLocaleDateString("pt-BR"),
        autor: store.stamp?.responsavel,
        cfg,
        ambientes: resultados.map((r, i) => ({
          r,
          ugr: ugrs[i].ugr,
          fontes: ugrs[i].dentro,
        })),
        tipos: tipos.map((t) => ({
          label: t.label,
          qtd: t.ids.length,
          fot: cfg.fotometrias.find((f) => f.id === t.fot) ?? null,
        })),
      });
      await savePdf({
        defaultName: `Memorial luminotecnico - ${storey}.pdf`,
        svg: pages.join(""),
        widthMm: 210,
        heightMm: 297,
      });
    } finally {
      setGerando(false);
    }
  };
  const nObstaculos = useMemo(() => {
    const ids = new Set<number>();
    for (const r of resultados) {
      if (!r.luminarias) continue;
      const xs = r.space.polygon.map((p) => p[0]);
      const ys = r.space.polygon.map((p) => p[1]);
      for (const k of todosObstaculos)
        if (
          k.max[0] > Math.min(...xs) &&
          k.min[0] < Math.max(...xs) &&
          k.max[1] > Math.min(...ys) &&
          k.min[1] < Math.max(...ys) &&
          k.max[2] > r.piso &&
          k.min[2] < r.piso + r.alto
        )
          ids.add(k.id ?? -1);
    }
    return ids.size;
  }, [resultados, todosObstaculos]);

  // Mapa em 3D: superfícies coloridas na cena, com corte acima do ambiente para ver por cima.
  const [mapa3d, setMapa3d] = useState(false);
  const [sup, setSup] = useState<SuperficiesMapa>({
    plano: true,
    piso: false,
    paredes: true,
    teto: false,
  });
  const [cortar, setCortar] = useState(true);
  useEffect(() => {
    if (!viewer || !mapa3d) return;
    const quads = quadsDoMapa(resultados, sup);
    viewer.setLightMap(
      quads.map((q) => ({
        p: q.p.map((c) => cs.ifcToWorld(c)),
        c: q.e.map(corLuxRgb),
      })),
    );
    return () => viewer.setLightMap(null);
  }, [viewer, mapa3d, resultados, sup, cs]);
  const topo = useMemo(() => {
    const com = resultados.filter((r) => r.luminarias);
    return com.length ? Math.max(...com.map((r) => r.piso + r.alto)) : null;
  }, [resultados]);
  useEffect(() => {
    if (!viewer || !mapa3d || !cortar || topo == null || viewer.hasExtraClip())
      return;
    const p = cs.ifcToWorld([0, 0, topo - 0.05]);
    viewer.setExtraClip([{ normal: [0, -1, 0], point: p }]);
    return () => viewer.setExtraClip(null);
  }, [viewer, mapa3d, cortar, topo, cs]);
  const ver3d = () => {
    setMapa3d(true);
    onVer3D();
    const com = resultados.filter((r) => r.luminarias);
    if (!viewer || !com.length) return;
    const pts: Vec3[] = com.flatMap((r) =>
      r.space.polygon.flatMap(([x, y]) => [
        cs.ifcToWorld([x, y, r.piso]),
        cs.ifcToWorld([x, y, r.piso + r.alto]),
      ]),
    );
    const min = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))) as Vec3;
    const max = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) as Vec3;
    setTimeout(() => viewer.fitBounds(min, max, [1, 1.4, 1]), 50);
  };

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

  const setAmb = (
    gid: string,
    patch: { lux?: number; u0?: number; ugr?: number },
  ) =>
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
        color: situacao(resultados.indexOf(r))?.ok ? "#0b7a3e" : "#c92a2a",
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
        cada tipo de luminária e veja a iluminância e o ofuscamento (UGR) de
        cada ambiente, com memorial em PDF: luz direta ponto a ponto no plano de
        trabalho pela curva do arquivo, mais a parcela refletida pelas
        superfícies, com o fator de manutenção. É uma estimativa de projeto:
        confira no DIALux ou no Relux antes de emitir.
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
        <label className="check-row small">
          <input
            type="checkbox"
            checked={completo}
            onChange={(e) => setCompleto(e.target.checked)}
          />
          Cálculo completo: reflexões entre piso, paredes e teto (radiosidade)
        </label>
        <label className="check-row small">
          <input
            type="checkbox"
            checked={comObstaculos}
            disabled={!completo}
            onChange={(e) => setComObstaculos(e.target.checked)}
          />
          Sombra dos obstáculos do modelo (pilares, vigas, mobiliário)
          {completo && comObstaculos ? ` · ${nObstaculos} nos ambientes` : ""}
        </label>
        <p className="small muted lt-status">
          {!completo
            ? "Cálculo rápido: luz direta ponto a ponto e reflexão média da sala."
            : rad.erro
              ? `Falha no cálculo completo: ${rad.erro}`
              : rad.faltam > 0
                ? `Calculando reflexões… faltam ${rad.faltam} ambiente(s) (valores provisórios do cálculo rápido).`
                : "Reflexões calculadas por radiosidade."}
        </p>
        <div className="btn-row wrap">
          <button
            className={`btn ${mapa ? "primary" : ""}`}
            onClick={() => setMapa(!mapa)}
          >
            {mapa ? "Ocultar mapa na planta" : "Mapa na planta"}
          </button>
          <button
            className={`btn ${mapa3d ? "primary" : ""}`}
            onClick={() => (mapa3d ? setMapa3d(false) : ver3d())}
          >
            {mapa3d ? "Ocultar mapa 3D" : "Mapa em 3D"}
          </button>
          <button
            className="btn"
            disabled={
              gerando || rad.faltam > 0 || !resultados.some((r) => r.luminarias)
            }
            title={
              rad.faltam > 0
                ? "Aguarde o cálculo completo"
                : "Memorial de cálculo em PDF (A4): parâmetros, luminárias, resumo e mapa de cada ambiente"
            }
            onClick={() => void memorial()}
          >
            {gerando ? "Gerando…" : "Memorial em PDF"}
          </button>
        </div>
        {mapa3d && (
          <div className="lt-sup small">
            {(
              [
                ["plano", "Plano de trabalho"],
                ["piso", "Piso"],
                ["paredes", "Paredes"],
                ["teto", "Teto"],
              ] as const
            ).map(([k, rot]) => (
              <label key={k} className="check-row">
                <input
                  type="checkbox"
                  checked={sup[k]}
                  onChange={(e) => setSup({ ...sup, [k]: e.target.checked })}
                />
                {rot}
              </label>
            ))}
            <label className="check-row">
              <input
                type="checkbox"
                checked={cortar}
                onChange={(e) => setCortar(e.target.checked)}
              />
              Cortar acima dos ambientes
            </label>
          </div>
        )}
        {(mapa || mapa3d) && (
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
            {resultados.map((r, i) => {
              const gid = r.space.globalId;
              const st = situacao(i);
              const ugr = ugrs[i].ugr;
              const sug = requisitoDoAmbiente(r.space.name || r.space.number);
              const amb = cfg.ambientes[gid] ?? {};
              return (
                <div key={gid} className="lt-item small">
                  <div className="lt-linha">
                    <strong className="grow">{spaceLabel(r.space)}</strong>
                    {st && (
                      <span className={st.ok ? "ok-text" : "fail-text"}>
                        {st.txt}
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
                    <span>
                      · UGR{" "}
                      <b>
                        {ugr?.max != null ? f1(ugr.max) : "—"}
                        {ugr?.estimado ? "*" : ""}
                      </b>{" "}
                      de
                    </span>
                    <input
                      className="lt-lux"
                      key={`g${amb.ugr ?? ""}`}
                      defaultValue={amb.ugr ?? ""}
                      placeholder={sug.ugr != null ? String(sug.ugr) : "—"}
                      title="Limite de UGR (EN 12464-1); vazio = o sugerido pelo ambiente"
                      onBlur={(e) =>
                        setAmb(gid, {
                          ugr: e.target.value.trim()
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
          paredes; só contam as luminárias dentro do ambiente. UGR pela CIE 117
          com observadores sentados junto às paredes e no centro; * = área
          luminosa estimada (o arquivo não traz as dimensões).
        </p>
      </section>
    </div>
  );
}
