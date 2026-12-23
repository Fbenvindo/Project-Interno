// Resultado do CFD no app: roda o caso no computador (desktop) ou importa a pasta calculada,
// e mostra cortes de velocidade/temperatura no 3D e na planta, com setas da direção do ar.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  campoDosArquivos,
  corEscala,
  corHex,
  corte,
  escolherArquivos,
  faixa,
  indicadores,
  volumeNormalizado,
  type CampoCfd,
  type CorteCfd,
  type Grandeza,
} from "../../../core/cfd/resultado";
import type { CasoCfd } from "../../../core/cfd/openfoam";
import type { Prim } from "../../../core/plan/drawing";
import type { Vec3 } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { ProgressoCfdMsg } from "../../../shared/ipc";
import { desktop } from "../platform";
import type { Viewer } from "../viewer/Viewer";
import type { PedidoLbm, RespostaLbm } from "./lbmWorker";

type Modo = "wsl" | "docker" | "nativo";
const MODO_PADRAO: Modo =
  typeof navigator !== "undefined" && /Win/i.test(navigator.platform)
    ? "wsl"
    : "nativo";

interface Props {
  viewer: Viewer | null;
  cs: LoadedModel["coordinates"];
  onVer3D: () => void;
  /** Caso pronto para rodar (arquivos e nome da pasta) ou null se não há ambiente. */
  caso: () => {
    pasta: string;
    arquivos: Record<string, string>;
    total: number;
  } | null;
  /** Geometria do caso para o pré-cálculo LBM (null se não há ambiente). */
  casoLbm: () => CasoCfd | null;
  /** Resultado carregado de outro ambiente: o painel troca o ambiente selecionado. */
  onAmbiente: (globalId: string) => void;
  /** Mapa do corte horizontal na planta. */
  onPrims: (p: Prim[] | null) => void;
}

const br = (v: number, c = 1) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: c,
    maximumFractionDigits: c,
  });

export function CfdResultado({
  viewer,
  cs,
  onVer3D,
  caso,
  casoLbm,
  onAmbiente,
  onPrims,
}: Props) {
  const [modo, setModo] = useState<Modo>(
    () => (localStorage.getItem("cfd.modo") as Modo | null) ?? MODO_PADRAO,
  );
  const [bashrc, setBashrc] = useState(
    () => localStorage.getItem("cfd.bashrc") ?? "",
  );
  const [prog, setProg] = useState<ProgressoCfdMsg | null>(null);
  const [rodando, setRodando] = useState(false);
  const [campo, setCampo] = useState<CampoCfd | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [g, setG] = useState<Grandeza>("vel");
  const [altura, setAltura] = useState(1.1);
  const [verH, setVerH] = useState(true);
  const [verX, setVerX] = useState(false);
  const [verY, setVerY] = useState(true);
  const [px, setPx] = useState(0.5);
  const [py, setPy] = useState(0.5);
  const [setas, setSetas] = useState(true);
  const [em3d, setEm3d] = useState(false);
  // Volume (nuvem no ambiente todo).
  const [volume, setVolume] = useState(true);
  const [realce, setRealce] = useState<"auto" | 0 | 1 | 2>("auto");
  const [limiar, setLimiar] = useState(0.35);
  const [dens, setDens] = useState(0.5);
  const [naPlanta, setNaPlanta] = useState(true);
  const pastaRef = useRef<HTMLInputElement>(null);
  // Pré-cálculo LBM no app.
  const [hLbm, setHLbm] = useState(0.2);
  const [tLbm, setTLbm] = useState(60);
  const [lbm, setLbm] = useState<{
    celulas: number;
    t: number;
    tFim: number;
    inicio: number;
  } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const pararLbm = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setLbm(null);
  };
  useEffect(() => () => workerRef.current?.terminate(), []);
  const preCalcular = () => {
    const c = casoLbm();
    if (!c) return;
    pararLbm();
    setErro(null);
    let w: Worker;
    try {
      w = new Worker(new URL("./lbmWorker.ts", import.meta.url), {
        type: "module",
      });
    } catch (e) {
      setErro(`Sem suporte a workers: ${(e as Error).message}`);
      return;
    }
    workerRef.current = w;
    const inicio = performance.now();
    w.onmessage = (ev: MessageEvent<RespostaLbm>) => {
      const m = ev.data;
      if (m.tipo === "erro") {
        setErro(m.msg);
        pararLbm();
      } else if (m.tipo === "inicio") {
        setLbm({ celulas: m.celulas, t: 0, tFim: 1, inicio });
        if (m.avisos.length) setErro(m.avisos.join("\n"));
      } else {
        setLbm((l) => l && { ...l, t: m.p.t, tFim: m.p.tFim });
        if (m.campo) carregar(m.campo);
        if (m.fim) {
          w.terminate();
          workerRef.current = null;
          setLbm(null);
        }
      }
    };
    const pedido: PedidoLbm = { caso: c, opcoes: { h: hLbm, tempo: tLbm } };
    w.postMessage(pedido);
  };

  useEffect(() => localStorage.setItem("cfd.modo", modo), [modo]);
  useEffect(() => localStorage.setItem("cfd.bashrc", bashrc), [bashrc]);

  const carregar = (c: CampoCfd) => {
    setCampo(c);
    if (c.fonte !== "lbm") setErro(null);
    onAmbiente(c.meta.ambiente);
  };

  const lerPasta = async (dir?: string) => {
    if (!desktop) return;
    const r = await desktop.cfd.readResult(dir);
    if (!r) return;
    if ("error" in r) {
      setErro(r.error);
      return;
    }
    try {
      carregar(campoDosArquivos(r.meta, r.tempo, r.txt));
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  // Progresso do cálculo no computador; no fim, lê o resultado.
  useEffect(() => {
    if (!desktop) return;
    return desktop.cfd.onProgress((p) => {
      setProg(p);
      if (p.fim) {
        setRodando(false);
        if (p.erro) setErro(p.erro);
        else if (p.dir) void lerPasta(p.dir);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rodar = async () => {
    const c = caso();
    if (!c || !desktop) return;
    setErro(null);
    setProg(null);
    try {
      const dir = await desktop.cfd.run({
        ...c,
        modo,
        bashrc: modo === "docker" ? undefined : bashrc || undefined,
      });
      if (dir) {
        setRodando(true);
        setProg({ etapa: "Iniciando", iteracao: 0, total: c.total, dir });
      }
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  // Navegador: a pasta do caso calculado (input de pasta).
  const importarArquivos = async (files: FileList | null) => {
    if (!files?.length) return;
    const porCaminho = new Map<string, File>();
    for (const f of Array.from(files))
      porCaminho.set(
        (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
          f.name,
        f,
      );
    const esc = escolherArquivos([...porCaminho.keys()]);
    if (!esc) {
      setErro(
        "A pasta não tem smarteasybim.json ou ainda não tem resultado (rode o Allrun até o fim).",
      );
      return;
    }
    try {
      const ler = (p: string) => porCaminho.get(p)!.text();
      const [meta, C, V, U, T] = await Promise.all([
        ler(esc.meta),
        ler(esc.arquivos.C),
        ler(esc.arquivos.V),
        ler(esc.arquivos.U),
        ler(esc.arquivos.T),
      ]);
      carregar(campoDosArquivos(meta, esc.tempo, { C, V, U, T }));
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  const ind = useMemo(() => (campo ? indicadores(campo) : null), [campo]);
  const lim = useMemo(() => (campo ? faixa(campo, g) : null), [campo, g]);
  const tam = campo?.meta.tamanho ?? [1, 1, 1];
  const cortes = useMemo(() => {
    if (!campo) return [];
    const out: CorteCfd[] = [];
    if (verH) out.push(corte(campo, "z", altura, g));
    if (verX) out.push(corte(campo, "x", px * tam[0], g));
    if (verY) out.push(corte(campo, "y", py * tam[1], g));
    return out;
  }, [campo, verH, verX, verY, altura, px, py, g, tam]);
  const horizontal = useMemo(
    () => (campo ? corte(campo, "z", altura, g, 0.5) : null),
    [campo, altura, g],
  );

  const cor = (v: number): [number, number, number] =>
    lim ? corEscala((v - lim[0]) / (lim[1] - lim[0])) : [0.5, 0.5, 0.5];

  // Cortes e setas no 3D (coordenadas do caso → planta → cena).
  useEffect(() => {
    if (!viewer || !campo || !em3d) return;
    const o = campo.meta.origem;
    const w = (p: Vec3) =>
      cs.ifcToWorld([p[0] + o[0], p[1] + o[1], p[2] + o[2]]);
    const quads = cortes.flatMap((k) =>
      k.celulas.map((c) => ({ p: c.p.map(w), c: cor(c.v) })),
    );
    const lines: { a: Vec3; b: Vec3; c: [number, number, number] }[] = [];
    if (setas)
      for (const k of cortes)
        for (const s of k.setas) {
          const d: Vec3 = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]];
          // Ponta da seta: dois traços a ±25° no plano do corte.
          const eixo = k.eixo === "x" ? 0 : k.eixo === "y" ? 1 : 2;
          const [a, b] = eixo === 0 ? [1, 2] : eixo === 1 ? [0, 2] : [0, 1];
          const ponta = (ang: number): Vec3 => {
            const q: Vec3 = [...s.b];
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            q[a] = s.b[a] - 0.3 * (d[a] * ca - d[b] * sa);
            q[b] = s.b[b] - 0.3 * (d[a] * sa + d[b] * ca);
            return q;
          };
          const preto: [number, number, number] = [0.08, 0.08, 0.1];
          lines.push({ a: w(s.a), b: w(s.b), c: preto });
          lines.push({ a: w(s.b), b: w(ponta(0.45)), c: preto });
          lines.push({ a: w(s.b), b: w(ponta(-0.45)), c: preto });
        }
    viewer.setCfd({ quads, lines });
    return () => viewer.setCfd(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, campo, em3d, cortes, setas, lim, cs]);

  // Volume colorido no ambiente todo.
  const textura = useMemo(
    () => (campo && lim ? volumeNormalizado(campo, g, lim) : null),
    [campo, g, lim],
  );
  const modoVol: 0 | 1 | 2 = realce === "auto" ? (g === "vel" ? 0 : 2) : realce;
  useEffect(() => {
    if (!viewer || !campo || !em3d || !volume || !textura || !lim) return;
    const o = campo.meta.origem;
    const ini: Vec3 = [
      campo.o[0] - campo.h / 2,
      campo.o[1] - campo.h / 2,
      campo.o[2] - campo.h / 2,
    ];
    const w = (p: Vec3) =>
      cs.ifcToWorld([p[0] + o[0], p[1] + o[1], p[2] + o[2]]);
    const p0 = w(ini);
    const aresta = (k: number): Vec3 => {
      const q: Vec3 = [...ini];
      q[k] += campo.n[k] * campo.h;
      const p = w(q);
      return [p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]];
    };
    // Neutro da temperatura: média da zona ocupada.
    const centro =
      ind && g === "temp" ? (ind.tMedia - lim[0]) / (lim[1] - lim[0]) : 0.5;
    viewer.setCfdVolume({
      dados: textura,
      n: campo.n,
      o: p0,
      ex: aresta(0),
      ey: aresta(1),
      ez: aresta(2),
      modo: modoVol,
      centro: Math.max(0, Math.min(1, centro)),
      limiar,
      densidade: dens,
    });
    return () => viewer.setCfdVolume(null);
  }, [
    viewer,
    campo,
    em3d,
    volume,
    textura,
    lim,
    modoVol,
    limiar,
    dens,
    ind,
    g,
    cs,
  ]);

  // Teto cortado para ver os cortes de cima.
  useEffect(() => {
    if (!viewer || !campo || !em3d || viewer.hasExtraClip()) return;
    const o = campo.meta.origem;
    const p = cs.ifcToWorld([0, 0, o[2] + campo.meta.tamanho[2] - 0.05]);
    viewer.setExtraClip([{ normal: [0, -1, 0], point: p }]);
    return () => viewer.setExtraClip(null);
  }, [viewer, campo, em3d, cs]);

  // Corte horizontal na planta.
  useEffect(() => {
    if (!campo || !naPlanta || !horizontal) {
      onPrims(null);
      return;
    }
    const o = campo.meta.origem;
    const prims: Prim[] = horizontal.celulas.map((c) => ({
      t: "poly",
      pts: c.p.map((p) => [p[0] + o[0], p[1] + o[1]] as [number, number]),
      closed: true,
      weight: 0,
      color: corHex(cor(c.v)),
      fill: corHex(cor(c.v)),
      opacity: 0.75,
      layer: "PREVIEW",
    }));
    if (setas)
      for (const s of horizontal.setas) {
        const a: [number, number] = [s.a[0] + o[0], s.a[1] + o[1]];
        const b: [number, number] = [s.b[0] + o[0], s.b[1] + o[1]];
        const d = [b[0] - a[0], b[1] - a[1]];
        const ponta = (ang: number): [number, number] => [
          b[0] - 0.3 * (d[0] * Math.cos(ang) - d[1] * Math.sin(ang)),
          b[1] - 0.3 * (d[0] * Math.sin(ang) + d[1] * Math.cos(ang)),
        ];
        for (const [p, q] of [
          [a, b],
          [b, ponta(0.45)],
          [b, ponta(-0.45)],
        ] as const)
          prims.push({
            t: "line",
            a: p,
            b: q,
            weight: 0.25,
            color: "#212529",
            layer: "PREVIEW",
          });
      }
    onPrims(prims);
    return () => onPrims(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campo, naPlanta, horizontal, setas, lim]);

  const ver3d = () => {
    if (!campo) return;
    setEm3d(true);
    onVer3D();
    const o = campo.meta.origem;
    const t = campo.meta.tamanho;
    const pts = [0, 1].flatMap((i) =>
      [0, 1].flatMap((j) =>
        [0, 1].map((k) =>
          cs.ifcToWorld([o[0] + i * t[0], o[1] + j * t[1], o[2] + k * t[2]]),
        ),
      ),
    );
    const min = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))) as Vec3;
    const max = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) as Vec3;
    setTimeout(() => viewer?.fitBounds(min, max, [1, 1.4, 1]), 50);
  };

  const pct = prog?.total
    ? Math.min(100, Math.round((100 * prog.iteracao) / prog.total))
    : 0;

  return (
    <section className="card">
      <h3>Resultado</h3>
      <h4 className="cfd-sub">Pré-cálculo rápido no app (LBM)</h4>
      <p className="muted small">
        Prévia em segundos, sem instalar nada: simula o ar do ambiente por
        alguns instantes (lattice Boltzmann com empuxo) na mesma geometria do
        caso. Serve para comparar posições e vazões; o resultado final é o do
        OpenFOAM.
      </p>
      <div className="lt-params">
        <label>
          <span className="muted">Células</span>
          <select
            value={hLbm}
            onChange={(e) => setHLbm(Number(e.target.value))}
            disabled={!!lbm}
          >
            <option value={0.25}>0,25 m (mais rápido)</option>
            <option value={0.2}>0,20 m (padrão)</option>
            <option value={0.15}>0,15 m (detalhado)</option>
            <option value={0.1}>0,10 m (lento)</option>
          </select>
        </label>
        <label>
          <span className="muted">Tempo de ar simulado</span>
          <select
            value={tLbm}
            onChange={(e) => setTLbm(Number(e.target.value))}
            disabled={!!lbm}
          >
            <option value={30}>30 s</option>
            <option value={60}>60 s</option>
            <option value={120}>2 min</option>
            <option value={300}>5 min</option>
          </select>
        </label>
      </div>
      <div className="lt-linha">
        {lbm ? (
          <button className="btn" onClick={pararLbm}>
            Parar
          </button>
        ) : (
          <button className="btn primary" onClick={preCalcular}>
            Pré-calcular
          </button>
        )}
      </div>
      {lbm && (
        <div className="small cfd-prog">
          <div className="cfd-barra">
            <div
              style={{ width: `${Math.min(100, (100 * lbm.t) / lbm.tFim)}%` }}
            />
          </div>
          <span className="muted">
            {lbm.celulas.toLocaleString("pt-BR")} células · {br(lbm.t, 0)} de{" "}
            {br(lbm.tFim, 0)} s de ar ·{" "}
            {br((performance.now() - lbm.inicio) / 1000, 0)} s
          </span>
        </div>
      )}
      <h4 className="cfd-sub">Cálculo completo (OpenFOAM)</h4>
      {desktop ? (
        <>
          <p className="muted small">
            Roda o caso neste computador e traz o resultado de volta. No
            Windows, use o WSL (Ubuntu com o OpenFOAM v2412) ou o Docker Desktop
            (imagem opencfd/openfoam-default:2412).
          </p>
          <div className="lt-params">
            <label>
              <span className="muted">Executar com</span>
              <select
                value={modo}
                onChange={(e) => setModo(e.target.value as Modo)}
                disabled={rodando}
              >
                <option value="wsl">WSL (Windows)</option>
                <option value="docker">Docker</option>
                <option value="nativo">OpenFOAM instalado</option>
              </select>
            </label>
            {modo !== "docker" && (
              <label>
                <span className="muted">bashrc do OpenFOAM (opcional)</span>
                <input
                  value={bashrc}
                  placeholder="/usr/lib/openfoam/openfoam2412/etc/bashrc"
                  onChange={(e) => setBashrc(e.target.value)}
                  disabled={rodando}
                />
              </label>
            )}
          </div>
          <div className="lt-linha">
            {rodando ? (
              <button
                className="btn"
                onClick={() => void desktop?.cfd.cancel()}
              >
                Cancelar
              </button>
            ) : (
              <button className="btn primary" onClick={() => void rodar()}>
                Calcular neste computador
              </button>
            )}
            <button
              className="btn"
              onClick={() => void lerPasta()}
              disabled={rodando}
            >
              Abrir caso calculado…
            </button>
          </div>
          {prog && rodando && (
            <div className="small cfd-prog">
              <div className="cfd-barra">
                <div style={{ width: `${pct}%` }} />
              </div>
              <span className="muted">
                {prog.etapa === "buoyantSimpleFoam"
                  ? `Solver: iteração ${prog.iteracao} de ${prog.total}`
                  : `Etapa: ${prog.etapa}`}
              </span>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="muted small">
            Rode o caso no OpenFOAM (./Allrun) e escolha aqui a pasta do caso
            calculado para ver os cortes de velocidade e temperatura. No app
            desktop o cálculo roda direto do painel.
          </p>
          <input
            ref={pastaRef}
            type="file"
            hidden
            multiple
            {...({ webkitdirectory: "" } as Record<string, string>)}
            onChange={(e) => {
              void importarArquivos(e.target.files);
              e.target.value = "";
            }}
          />
          <button className="btn" onClick={() => pastaRef.current?.click()}>
            Importar pasta do caso calculado…
          </button>
        </>
      )}
      {erro && <pre className="small cfd-erro">{erro}</pre>}
      {campo && ind && lim && (
        <>
          <p className="small">
            <b>{campo.meta.rotulo}</b> ·{" "}
            {campo.fonte === "lbm"
              ? `pré-cálculo LBM, ${campo.iteracao} s de ar`
              : `OpenFOAM, iteração ${campo.iteracao}`}{" "}
            · {campo.nCelulas.toLocaleString("pt-BR")} células
          </p>
          <table className="cfd-tab small">
            <tbody>
              <tr>
                <td>Temperatura na zona ocupada</td>
                <td className="num">
                  {br(ind.tMedia)} °C ({br(ind.tMin)} a {br(ind.tMax)})
                </td>
              </tr>
              <tr>
                <td>Velocidade média / máxima</td>
                <td className="num">
                  {br(ind.vMedia, 2)} / {br(ind.vMax, 2)} m/s
                </td>
              </tr>
              <tr>
                <td>Volume acima de 0,25 m/s</td>
                <td className={`num ${ind.acima025 > 0.2 ? "cfd-alerta" : ""}`}>
                  {br(ind.acima025 * 100, 0)} %
                </td>
              </tr>
              <tr>
                <td>Diferença 1,1 m − 0,1 m</td>
                <td
                  className={`num ${ind.estratificacao > 3 ? "cfd-alerta" : ""}`}
                >
                  {br(ind.estratificacao)} °C
                </td>
              </tr>
            </tbody>
          </table>
          <p className="muted small">
            Zona ocupada: de 0,1 a 1,8 m do piso. Referências (ISO 7730 / ASHRAE
            55): velocidade até 0,25 m/s no verão e diferença de temperatura
            cabeça–tornozelo até 3 °C.
          </p>
          <div className="lt-linha">
            <button
              className={`btn ${g === "vel" ? "primary" : ""}`}
              onClick={() => setG("vel")}
            >
              Velocidade
            </button>
            <button
              className={`btn ${g === "temp" ? "primary" : ""}`}
              onClick={() => setG("temp")}
            >
              Temperatura
            </button>
          </div>
          <div className="cfd-escala small">
            <span>{br(lim[0], g === "vel" ? 2 : 1)}</span>
            <div
              style={{
                background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1]
                  .map((t) => corHex(corEscala(t)))
                  .join(", ")})`,
              }}
            />
            <span>
              {br(lim[1], g === "vel" ? 2 : 1)} {g === "vel" ? "m/s" : "°C"}
            </span>
          </div>
          <div className="cfd-cortes">
            <label className="check-row small">
              <input
                type="checkbox"
                checked={verH}
                onChange={(e) => setVerH(e.target.checked)}
              />
              Corte horizontal a {br(altura, 2)} m
            </label>
            <input
              type="range"
              min={0.1}
              max={Math.max(0.2, tam[2] - 0.1)}
              step={0.05}
              value={altura}
              onChange={(e) => setAltura(Number(e.target.value))}
            />
            <label className="check-row small">
              <input
                type="checkbox"
                checked={verX}
                onChange={(e) => setVerX(e.target.checked)}
              />
              Corte vertical (YZ) em x = {br(px * tam[0], 2)} m
            </label>
            <input
              type="range"
              min={0.02}
              max={0.98}
              step={0.01}
              value={px}
              onChange={(e) => setPx(Number(e.target.value))}
            />
            <label className="check-row small">
              <input
                type="checkbox"
                checked={verY}
                onChange={(e) => setVerY(e.target.checked)}
              />
              Corte vertical (XZ) em y = {br(py * tam[1], 2)} m
            </label>
            <input
              type="range"
              min={0.02}
              max={0.98}
              step={0.01}
              value={py}
              onChange={(e) => setPy(Number(e.target.value))}
            />
            <label className="check-row small">
              <input
                type="checkbox"
                checked={volume}
                onChange={(e) => setVolume(e.target.checked)}
              />
              Volume no 3D (nuvem no ambiente todo)
            </label>
            {volume && (
              <>
                <label className="small cfd-campo">
                  <span className="muted">Realçar</span>
                  <select
                    value={String(realce)}
                    onChange={(e) =>
                      setRealce(
                        e.target.value === "auto"
                          ? "auto"
                          : (Number(e.target.value) as 0 | 1 | 2),
                      )
                    }
                  >
                    <option value="auto">
                      Automático (
                      {g === "vel" ? "valores altos" : "quente e frio"})
                    </option>
                    <option value="0">Valores altos</option>
                    <option value="1">Valores baixos</option>
                    <option value="2">Extremos (quente e frio)</option>
                  </select>
                </label>
                <span className="small muted">
                  Esconder o que estiver abaixo de {br(limiar * 100, 0)} % da
                  escala
                </span>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={limiar}
                  onChange={(e) => setLimiar(Number(e.target.value))}
                />
                <span className="small muted">Densidade</span>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={dens}
                  onChange={(e) => setDens(Number(e.target.value))}
                />
              </>
            )}
            <label className="check-row small">
              <input
                type="checkbox"
                checked={setas}
                onChange={(e) => setSetas(e.target.checked)}
              />
              Setas da direção do ar
            </label>
            <label className="check-row small">
              <input
                type="checkbox"
                checked={naPlanta}
                onChange={(e) => setNaPlanta(e.target.checked)}
              />
              Corte horizontal na planta
            </label>
          </div>
          <div className="lt-linha">
            {em3d ? (
              <button className="btn" onClick={() => setEm3d(false)}>
                Ocultar no 3D
              </button>
            ) : (
              <button className="btn primary" onClick={ver3d}>
                Ver cortes em 3D
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                setCampo(null);
                setEm3d(false);
              }}
            >
              Fechar resultado
            </button>
          </div>
        </>
      )}
    </section>
  );
}
