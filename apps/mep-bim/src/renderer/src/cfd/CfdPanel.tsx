// CFD de climatização (etapa 1): caso OpenFOAM de um ambiente, com os difusores, grelhas,
// exaustores e evaporadoras da locação, as janelas e portas do IFC e os obstáculos do modelo.
import { useEffect, useMemo, useState } from "react";
import {
  gerarCasoOpenFOAM,
  montarCaso,
  nomeSeguro,
  PARAMETROS_CFD,
  portasDoModelo,
  terminaisDaLocacao,
  terminaisDoAmbiente,
  terminaisDoIfc,
  zipArquivos,
  type ParametrosCfd,
  type ResumoCaso,
  type TerminalAr,
  type TipoTerminal,
} from "../../../core/cfd/openfoam";
import { COMPONENT_BY_ID } from "../../../core/library";
import {
  janelasDoAmbiente,
  janelasDoModelo,
  obstaculosDoModelo,
} from "../../../core/luz/radiosidade";
import type { Prim } from "../../../core/plan/drawing";
import { pointInPolygon, spaceLabel } from "../../../core/spaces";
import type { ElementInfo } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PointsStore } from "../locacao/usePointsStore";
import { saveFile } from "../platform";
import type { Viewer } from "../viewer/Viewer";
import { CfdResultado } from "./CfdResultado";
import type { PlanTool } from "../planta/planTool";

interface Props {
  model: LoadedModel;
  store: PointsStore;
  storey: string;
  onTool: (t: PlanTool | null) => void;
  elements: ElementInfo[];
  viewer: Viewer | null;
  onVer3D: () => void;
}

type Chave = keyof ParametrosCfd;
const CAMPOS: [Chave, string, number][] = [
  ["tExterna", "Temperatura externa (°C)", 0.5],
  ["tInsuflamento", "Insuflamento (°C)", 0.5],
  ["tInicial", "Ar no início (°C)", 0.5],
  ["tSolo", "Solo (°C)", 0.5],
  ["trocasHora", "Renovações/h (terminais sem vazão)", 1],
  ["iteracoes", "Iterações do solver", 500],
];
const CAMPOS_U: [Chave, string][] = [
  ["uParede", "Parede"],
  ["uJanela", "Janela"],
  ["uCobertura", "Cobertura"],
  ["uPorta", "Porta"],
  ["uPiso", "Piso no solo"],
];
const CAMPOS_CARGA: [Chave, string][] = [
  ["pessoas", "Pessoas"],
  ["wPessoa", "W por pessoa"],
  ["equipamentos", "Equipamentos (W)"],
  ["iluminacao", "Iluminação (W)"],
];
const NOME_TIPO: Record<TipoTerminal, string> = {
  difusor: "Difusor",
  retorno: "Retorno",
  exaustao: "Exaustão",
  cassete: "Cassete",
  hiwall: "Hi-wall",
  pisoTeto: "Piso-teto",
  fora: "Não modelado",
};
const COR_TIPO: Record<TipoTerminal, string> = {
  difusor: "#1971c2",
  cassete: "#1971c2",
  hiwall: "#1971c2",
  pisoTeto: "#1971c2",
  retorno: "#c92a2a",
  exaustao: "#e8590c",
  fora: "#868e96",
};
const br = (v: number, c = 2) =>
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: c,
    maximumFractionDigits: c,
  });
const num = (s: string) => Number(s.replace(",", "."));

export function CfdPanel({
  model,
  store,
  storey,
  onTool,
  elements,
  viewer,
  onVer3D,
}: Props) {
  const cs = model.coordinates;
  const espacos = useMemo(
    () =>
      model.spaces.filter((s) => s.storey === storey && s.polygon.length >= 3),
    [model.spaces, storey],
  );
  const [gid, setGid] = useState<string>("");
  const space = espacos.find((s) => s.globalId === gid) ?? espacos[0] ?? null;
  const [txt, setTxt] = useState<Partial<Record<Chave, string>>>({});
  const [teto, setTeto] = useState<"auto" | "interno" | "cobertura">("auto");
  const [pisoT, setPisoT] = useState<"auto" | "interno" | "solo">("auto");
  const [resumo, setResumo] = useState<ResumoCaso | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [mapa, setMapa] = useState<Prim[] | null>(null);

  // Piso pelo pavimento quando o volume do IfcSpace está fora dele (como no luminotécnico).
  const geo = useMemo(() => {
    if (!space) return null;
    const nivel = model.storeyLevels.find(
      (l) => l.name === space.storey,
    )?.level;
    const pisoCena =
      nivel != null && (space.floorY < nivel - 0.5 || space.floorY > nivel + 2)
        ? nivel
        : space.floorY;
    return {
      piso: cs.worldToIfc([0, pisoCena, 0])[2],
      alto: space.topY - space.floorY,
    };
  }, [space, model.storeyLevels, cs]);

  // Pavimento mais alto com ambientes: cobertura; mais baixo: piso sobre o solo.
  const autoTeto = useMemo(() => {
    const comAmb = model.storeyLevels
      .filter((l) => model.spaces.some((s) => s.storey === l.name))
      .sort((a, b) => a.level - b.level);
    const i = comAmb.findIndex((l) => l.name === storey);
    return {
      teto: i >= 0 && i === comAmb.length - 1 ? "cobertura" : "interno",
      piso: i === 0 ? "solo" : "interno",
    } as const;
  }, [model.storeyLevels, model.spaces, storey]);
  const tetoFinal = teto === "auto" ? autoTeto.teto : teto;
  const pisoFinal = pisoT === "auto" ? autoTeto.piso : pisoT;

  const janelas = useMemo(() => janelasDoModelo(elements, cs), [elements, cs]);
  const portas = useMemo(() => portasDoModelo(elements, cs), [elements, cs]);
  const obstaculos = useMemo(
    () => obstaculosDoModelo(elements, cs),
    [elements, cs],
  );
  const terminais = useMemo<TerminalAr[]>(
    () => [
      ...terminaisDaLocacao(store.points, cs),
      ...terminaisDoIfc(elements, cs),
    ],
    [store.points, elements, cs],
  );
  const doAmbiente = useMemo(
    () =>
      space && geo
        ? terminaisDoAmbiente(space, geo.piso, geo.alto, terminais)
        : [],
    [space, geo, terminais],
  );
  const aberturas = useMemo(() => {
    if (!space || !geo) return { j: [], p: [] };
    return {
      j: janelasDoAmbiente(space.polygon, geo.piso, geo.alto, janelas),
      p: janelasDoAmbiente(space.polygon, geo.piso, geo.alto, portas),
    };
  }, [space, geo, janelas, portas]);
  // Potência das luminárias lançadas no ambiente (sugestão para a carga de iluminação).
  const wLuminarias = useMemo(() => {
    if (!space) return 0;
    let w = 0;
    for (const p of store.points) {
      if (
        COMPONENT_BY_ID[p.componentId]?.ifcType !== "IFCLIGHTFIXTURE" ||
        p.storey !== storey
      )
        continue;
      const q = cs.worldToIfc(p.position);
      if (pointInPolygon([q[0], q[1]], space.polygon))
        w += Number(p.params["Potência"]) || 0;
    }
    return w;
  }, [space, store.points, storey, cs]);

  const params = useMemo<ParametrosCfd>(() => {
    const out = { ...PARAMETROS_CFD };
    for (const k of Object.keys(PARAMETROS_CFD) as Chave[]) {
      const v = txt[k];
      if (v != null && v.trim() !== "" && Number.isFinite(num(v)))
        out[k] = num(v);
    }
    return out;
  }, [txt]);

  useEffect(() => setResumo(null), [space, params, tetoFinal, pisoFinal]);

  // Ambiente, aberturas e terminais destacados na planta.
  useEffect(() => {
    if (!space) {
      onTool(null);
      return;
    }
    const prims: Prim[] = [
      ...(mapa ?? []),
      {
        t: "poly",
        pts: space.polygon,
        closed: true,
        weight: 0.5,
        color: "#0d9488",
        fill: "#0d9488",
        opacity: 0.12,
        layer: "PREVIEW",
      },
    ];
    for (const j of aberturas.j)
      prims.push({
        t: "line",
        a: j.a,
        b: j.b,
        weight: 0.8,
        color: "#1971c2",
        layer: "PREVIEW",
      });
    for (const j of aberturas.p)
      prims.push({
        t: "line",
        a: j.a,
        b: j.b,
        weight: 0.8,
        color: "#ae3ec9",
        layer: "PREVIEW",
      });
    for (const t of doAmbiente) {
      const w = t.tam[0] / 2;
      const d = t.tam[1] / 2;
      const c = (sa: number, sb: number): [number, number] => [
        t.c[0] + t.ex[0] * w * sa + t.fr[0] * d * sb,
        t.c[1] + t.ex[1] * w * sa + t.fr[1] * d * sb,
      ];
      prims.push({
        t: "poly",
        pts: [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)],
        closed: true,
        weight: 0.4,
        color: COR_TIPO[t.tipo],
        fill: COR_TIPO[t.tipo],
        opacity: 0.35,
        layer: "PREVIEW",
      });
      if (t.tipo !== "retorno" && t.tipo !== "exaustao" && t.tipo !== "fora")
        prims.push({
          t: "line",
          a: [t.c[0], t.c[1]],
          b: [t.c[0] + t.fr[0] * (d + 0.35), t.c[1] + t.fr[1] * (d + 0.35)],
          weight: 0.4,
          color: COR_TIPO[t.tipo],
          layer: "PREVIEW",
        });
    }
    onTool({
      prompt: `CFD: ${spaceLabel(space)} · azul = insuflamento/janelas, vermelho = retorno, roxo = portas · Esc encerra`,
      selecting: false,
      snap: false,
      anchor: null,
      preview: () => prims,
      click() {},
      finish: () => onTool(null),
      cancel: () => onTool(null),
    });
  }, [space, aberturas, doAmbiente, onTool, mapa]);
  useEffect(() => () => onTool(null), [onTool]);

  const entrada = () => {
    if (!space || !geo) return null;
    return {
      space,
      piso: geo.piso,
      alto: geo.alto,
      vizinhos: espacos.filter((s) => s !== space),
      janelas,
      portas,
      obstaculos,
      terminais,
      teto: tetoFinal,
      pisoTipo: pisoFinal,
      norteDeg: model.georef?.trueNorthDeg ?? null,
    };
  };

  const gerar = async () => {
    const e = entrada();
    if (!e) return;
    setErro(null);
    setGerando(true);
    try {
      const { arquivos, resumo: r } = gerarCasoOpenFOAM(e, params);
      const pasta = `caso_${nomeSeguro(r.ambiente)}`;
      const salvo = await saveFile({
        defaultName: `${pasta}.zip`,
        content: zipArquivos(arquivos, pasta),
        filters: [{ name: "Caso OpenFOAM (.zip)", extensions: ["zip"] }],
      });
      if (salvo) setResumo(r);
    } catch (err) {
      setErro((err as Error).message || "Falha ao gerar o caso.");
    } finally {
      setGerando(false);
    }
  };

  const campo = (k: Chave, rot: string, step = 0.1) => (
    <label key={k}>
      <span className="muted">{rot}</span>
      <input
        type="number"
        step={step}
        value={txt[k] ?? String(PARAMETROS_CFD[k])}
        onChange={(ev) => setTxt({ ...txt, [k]: ev.target.value })}
      />
    </label>
  );
  const celulas =
    space && geo
      ? Math.round(
          (Math.abs(space.area) * geo.alto) / params.tamanhoCelula ** 3,
        )
      : 0;

  return (
    <div className="panel-body cfd">
      <h2>CFD de climatização</h2>
      <p className="muted small">
        Gera o caso OpenFOAM de um ambiente: escoamento do ar e temperatura em
        regime permanente, com empuxo (buoyantSimpleFoam, k-ε). Entram o volume
        do IfcSpace, as janelas e portas do IFC, os difusores, grelhas,
        exaustores e evaporadoras lançados (com as vazões do projeto), os
        obstáculos do modelo e as cargas internas. O .zip traz a malha
        (snappyHexMesh), as condições de contorno e o script Allrun; rode no
        OpenFOAM v2412 (linha openfoam.com; no Windows, pelo WSL ou Docker) e
        veja no ParaView.
      </p>

      <section className="card">
        <h3>Ambiente</h3>
        {!espacos.length && (
          <p className="muted small">
            Sem ambientes (IfcSpace) neste pavimento no IFC da arquitetura.
          </p>
        )}
        {espacos.length > 0 && (
          <select
            value={space?.globalId ?? ""}
            onChange={(e) => setGid(e.target.value)}
            style={{ width: "100%" }}
          >
            {espacos.map((s) => (
              <option key={s.globalId} value={s.globalId}>
                {spaceLabel(s) || s.globalId} · {br(Math.abs(s.area))} m²
              </option>
            ))}
          </select>
        )}
        {space && geo && (
          <div className="small cfd-info">
            <div>
              Área {br(Math.abs(space.area))} m² · pé-direito {br(geo.alto)} m ·
              volume {br(Math.abs(space.area) * geo.alto)} m³
            </div>
            <div>
              {aberturas.j.length} janela(s) · {aberturas.p.length} porta(s)
            </div>
            <div className="lt-params">
              <label>
                <span className="muted">Teto</span>
                <select
                  value={teto}
                  onChange={(e) => setTeto(e.target.value as typeof teto)}
                >
                  <option value="auto">
                    Automático (
                    {autoTeto.teto === "cobertura"
                      ? "cobertura"
                      : "ambiente acima"}
                    )
                  </option>
                  <option value="interno">Ambiente acima (adiabático)</option>
                  <option value="cobertura">Cobertura (externa)</option>
                </select>
              </label>
              <label>
                <span className="muted">Piso</span>
                <select
                  value={pisoT}
                  onChange={(e) => setPisoT(e.target.value as typeof pisoT)}
                >
                  <option value="auto">
                    Automático (
                    {autoTeto.piso === "solo"
                      ? "sobre o solo"
                      : "ambiente abaixo"}
                    )
                  </option>
                  <option value="interno">Ambiente abaixo (adiabático)</option>
                  <option value="solo">Sobre o solo</option>
                </select>
              </label>
            </div>
          </div>
        )}
      </section>

      {space && (
        <section className="card">
          <h3>Terminais e evaporadoras no ambiente</h3>
          {!doAmbiente.length && (
            <p className="muted small">
              Nenhum: o caso fica só com convecção natural. Lance difusores,
              grelhas ou evaporadoras na locação.
            </p>
          )}
          <div className="lt-lista">
            {doAmbiente.map((t) => (
              <div key={t.id} className="lt-item small">
                <div className="lt-linha">
                  <i
                    className="cfd-cor"
                    style={{ background: COR_TIPO[t.tipo] }}
                  />
                  <strong className="grow">
                    {t.tag ? `${t.tag} · ` : ""}
                    {t.rotulo}
                  </strong>
                  <span className="muted">{NOME_TIPO[t.tipo]}</span>
                </div>
                <div className="muted">
                  {t.tipo === "retorno" || t.tipo === "exaustao"
                    ? "saída de ar (pressão)"
                    : t.tipo === "fora"
                      ? "o ar sai pelos difusores e volta pelas grelhas do ambiente"
                      : t.vazao != null
                        ? `${br(t.vazao, 0)} m³/h`
                        : "sem vazão no modelo: pelas renovações de ar"}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {space && (
        <section className="card">
          <h3>Parâmetros</h3>
          <div className="lt-params small">
            <label>
              <span className="muted">Tamanho das células</span>
              <select
                value={String(params.tamanhoCelula)}
                onChange={(e) =>
                  setTxt({ ...txt, tamanhoCelula: e.target.value })
                }
              >
                {[0.1, 0.15, 0.2, 0.25].map((v) => (
                  <option key={v} value={String(v)}>
                    {br(v)} m{v === 0.15 ? " (padrão)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="muted">Células (antes do refino)</span>
              <span>≈ {celulas.toLocaleString("pt-BR")}</span>
            </label>
            {CAMPOS.map(([k, rot, step]) => campo(k, rot, step))}
          </div>
          <h4>Transmitância U (W/m²K)</h4>
          <div className="lt-params small">
            {CAMPOS_U.map(([k, rot]) => campo(k, rot))}
          </div>
          <h4>Cargas internas</h4>
          <div className="lt-params small">
            {CAMPOS_CARGA.map(([k, rot]) => campo(k, rot, 1))}
          </div>
          {wLuminarias > 0 && (
            <button
              className="btn small"
              onClick={() =>
                setTxt({ ...txt, iluminacao: String(wLuminarias) })
              }
            >
              Usar as luminárias do ambiente ({br(wLuminarias, 0)} W)
            </button>
          )}
          <p className="muted small">
            Carga total{" "}
            {br(
              params.pessoas * params.wPessoa +
                params.equipamentos +
                params.iluminacao,
              0,
            )}{" "}
            W, distribuída no ar.
          </p>
          <div className="btn-row">
            <button
              className="btn primary"
              disabled={gerando}
              onClick={() => void gerar()}
            >
              {gerando ? "Gerando…" : "Gerar caso OpenFOAM (.zip)"}
            </button>
          </div>
          {erro && <p className="small fail-text">{erro}</p>}
        </section>
      )}

      <CfdResultado
        viewer={viewer}
        cs={cs}
        onVer3D={onVer3D}
        onAmbiente={(g) => {
          if (espacos.some((s) => s.globalId === g)) setGid(g);
        }}
        onPrims={setMapa}
        casoLbm={() => {
          const e = entrada();
          if (!e) return null;
          try {
            return montarCaso(e, params).caso;
          } catch (err) {
            setErro((err as Error).message);
            return null;
          }
        }}
        caso={() => {
          const e = entrada();
          if (!e) return null;
          const { arquivos, resumo: r } = gerarCasoOpenFOAM(e, params);
          setResumo(r);
          return {
            pasta: `caso_${nomeSeguro(r.ambiente)}`,
            arquivos,
            total: Math.max(100, Math.round(params.iteracoes / 100) * 100),
          };
        }}
      />

      {resumo && (
        <section className="card">
          <h3>Caso gerado</h3>
          <p className="small ok-text">
            Descompacte e rode <code>./Allrun</code> num terminal com o OpenFOAM
            v2412 carregado. Veja o README.md do caso.
          </p>
          <p className="small">
            Volume de ar {br(resumo.volume_m3)} m³ · ≈{" "}
            {resumo.celulas_estimadas.toLocaleString("pt-BR")} células ·
            insuflamento {br(resumo.vazao_insuflamento_m3h, 0)} m³/h · carga{" "}
            {br(resumo.carga_w, 0)} W · {resumo.obstaculos} obstáculo(s)
          </p>
          {resumo.avisos.length > 0 && (
            <div className="small cfd-avisos">
              {resumo.avisos.map((a) => (
                <p key={a}>⚠ {a}</p>
              ))}
            </div>
          )}
          <table className="cfd-tab small">
            <thead>
              <tr>
                <th>Patch</th>
                <th>m²</th>
                <th>Condição</th>
              </tr>
            </thead>
            <tbody>
              {resumo.patches.map((p) => (
                <tr key={p.nome}>
                  <td>
                    <code>{p.nome}</code>
                  </td>
                  <td className="num">{p.area_m2 ? br(p.area_m2) : "—"}</td>
                  <td>
                    {p.tipo === "entrada"
                      ? "Insuflamento"
                      : p.tipo === "saida"
                        ? "Saída de ar"
                        : p.termico.modo === "externo"
                          ? `Externa, U ${br(p.termico.valor)}`
                          : "Adiabática"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
