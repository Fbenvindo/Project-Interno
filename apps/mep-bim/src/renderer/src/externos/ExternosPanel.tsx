// Pontos elétricos externos: lê os IFC e os fundos DWG do projeto, agrupa as tomadas, interruptores
// e pontos de força (categoria do IFC, nome do bloco ou símbolo recortado na planta), e troca cada
// grupo pelo elemento do app. Os originais ficam ocultos e ligados aos pontos novos.
import { useEffect, useMemo, useState } from "react";
import { underlayTransform, type Underlay } from "../../../core/dxf/underlay";
import {
  acharSimbolo,
  blocoEm,
  criarPontosExternos,
  ehPontoEletricoIfc,
  facesParedesIfc,
  gruposComContagem,
  nomeGrupo,
  ocultarNosFundos,
  paredesDaPlanta,
  planejarExternos,
  recortarSimbolo,
  sugerirElemento,
  todasOcorrencias,
  blocosNaoEletricos,
  potenciaDe,
  potenciaDoNome,
  type EletricaExterna,
  type GrupoExterno,
  type Ocorrencia,
} from "../../../core/eletricaExterna";
import {
  COMPONENTS,
  COMPONENT_BY_ID,
  type ComponentDef,
} from "../../../core/library";
import type { Prim } from "../../../core/plan/drawing";
import type { P2 } from "../../../core/plan/section";
import { spaceAt, spaceLabel } from "../../../core/spaces";
import type { ElementInfo } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PointsStore } from "../locacao/usePointsStore";
import type { PlanTool } from "../planta/planTool";

interface Props {
  model: LoadedModel;
  /** Elementos do modelo e dos vínculos IFC. */
  elements: ElementInfo[];
  store: PointsStore;
  /** Pavimento da planta aberta. */
  storey: string;
  onTool: (t: PlanTool | null) => void;
  onMessage: (m: string) => void;
  onSelectPoints: (ids: number[]) => void;
  /** Plano do forro/laje (Y da cena) acima de um ponto, para as luminárias de teto. */
  teto?: (def: ComponentDef, x: number, z: number, floorY: number) => number;
}

/** Elementos do app que podem substituir os pontos externos. */
const ELEMENTOS = COMPONENTS.filter(
  (c) => c.group === "Tomadas e comandos" && !c.id.startsWith("caixa-"),
);
const LUMINARIAS = COMPONENTS.filter((c) => c.group === "Iluminação");
const WALLS = new Set(["IFCWALL", "IFCWALLSTANDARDCASE", "IFCCURTAINWALL"]);
const COR_OK = "#2f9e44";
const COR_PEND = "#e8590c";

type Modo = "recortar" | "identificar" | "ver";

/** Miniatura (polilinhas locais, centradas) das linhas de uma ocorrência de bloco/símbolo. */
function miniaturaDe(
  o: Ocorrencia | undefined,
  underlays: Underlay[],
): number[][] | null {
  if (!o?.underlay || !o.lines?.length) return null;
  const u = underlays.find((x) => x.id === o.underlay);
  if (!u) return null;
  const pls = o.lines.map((li) => u.lines[li]?.p).filter(Boolean) as number[][];
  const xs = pls.flatMap((p) => p.filter((_, i) => i % 2 === 0));
  const ys = pls.flatMap((p) => p.filter((_, i) => i % 2 === 1));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return pls.map((p) => p.map((v, i) => v - (i % 2 ? cy : cx)));
}

function Miniatura({ pls }: { pls: number[][] | null | undefined }) {
  if (!pls?.length) return <span className="ext-thumb muted small">IFC</span>;
  const all = pls.flat();
  const r = Math.max(...all.map(Math.abs), 1e-3) * 1.15;
  return (
    <svg
      className="ext-thumb"
      viewBox={`${-r} ${-r} ${2 * r} ${2 * r}`}
      width={40}
      height={40}
    >
      {pls.map((p, i) => (
        <polyline
          key={i}
          points={p.map((v, j) => (j % 2 ? -v : v)).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth={r / 18}
        />
      ))}
    </svg>
  );
}

export function ExternosPanel({
  model,
  elements,
  store,
  storey,
  onTool,
  onMessage,
  onSelectPoints,
  teto,
}: Props) {
  const estado = store.eletricaExterna;
  const cs = model.coordinates;
  const levels = model.storeyLevels;
  const [modo, setModo] = useState<Modo | null>(null);
  const [first, setFirst] = useState<P2 | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [todosBlocos, setTodosBlocos] = useState(false);

  const ocorrencias = useMemo(
    () =>
      todasOcorrencias(elements, store.underlays, estado, cs, levels, {
        todosBlocos,
      }),
    [elements, store.underlays, estado, cs, levels, todosBlocos],
  );
  const naoEletricos = useMemo(
    () => blocosNaoEletricos(store.underlays),
    [store.underlays],
  );
  const comNota = ocorrencias.filter((o) => o.nota).length;
  const grupos = useMemo(
    () => gruposComContagem(ocorrencias, estado, (n) => sugerirElemento(n)),
    [ocorrencias, estado],
  );
  const porGrupo = useMemo(() => {
    const m = new Map<string, Ocorrencia[]>();
    for (const o of ocorrencias) m.set(o.grupo, [...(m.get(o.grupo) ?? []), o]);
    return m;
  }, [ocorrencias]);

  const walls = useMemo(
    () =>
      elements.filter((e) => WALLS.has(e.ifcType) && e.origin !== "locacao"),
    [elements],
  );
  const plano = useMemo(
    () =>
      planejarExternos(
        ocorrencias,
        estado,
        grupos,
        (id) => COMPONENT_BY_ID[id],
        levels,
        cs,
        (s) => {
          const lv = levels.find((l) => l.name === s)?.level ?? 0;
          return paredesDaPlanta(
            store.underlays,
            s,
            facesParedesIfc(walls, cs, lv),
          );
        },
        teto,
      ),
    [ocorrencias, estado, grupos, levels, cs, store.underlays, walls, teto],
  );
  const pontosPorGuid = useMemo(
    () => new Map(store.points.map((p) => [p.guid, p])),
    [store.points],
  );
  const novas = plano.planos.filter(
    (p) =>
      p.situacao === "nova" ||
      !pontosPorGuid.has(estado.vinculos[p.ocorrencia.key]?.ponto ?? ""),
  );
  const movidas = plano.planos.filter(
    (p) =>
      p.situacao === "movida" &&
      pontosPorGuid.has(estado.vinculos[p.ocorrencia.key]?.ponto ?? ""),
  );
  const semElemento = ocorrencias.filter(
    (o) => !grupos.find((g) => g.key === o.grupo)?.componentId,
  ).length;

  // Símbolos substituídos ficam ocultos no fundo (e voltam se o ponto do app for apagado).
  useEffect(() => {
    if (!Object.keys(estado.vinculos).length) return;
    const next = ocultarNosFundos(
      store.underlays,
      ocorrencias,
      estado,
      store.points,
    );
    if (next.some((u, i) => u !== store.underlays[i]))
      store.setUnderlays(() => next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.points.length]);

  /** Grava o grupo (cria se ainda não estiver no projeto). */
  const salvarGrupo = (g: GrupoExterno, patch: Partial<GrupoExterno>) =>
    store.setEletricaExterna((s) => {
      const cur = s.grupos.find((x) => x.key === g.key);
      const { n: _n, ...base } = g as GrupoExterno & { n?: number };
      const next = { ...(cur ?? base), ...patch };
      return {
        ...s,
        grupos: cur
          ? s.grupos.map((x) => (x.key === g.key ? next : x))
          : [...s.grupos, next],
      };
    });

  const toPlan = (v: [number, number, number]): [number, number] => {
    const p = cs.worldToIfc(v);
    return [p[0], p[1]];
  };

  const inserir = () => {
    if (!novas.length) return;
    store.mutate((cur) => {
      const { pontos, vinculos } = criarPontosExternos(
        novas,
        cur.points,
        (pl) => {
          const room = spaceAt(model.spaces, toPlan, pl.position);
          return room
            ? { Ambiente: spaceLabel(room) }
            : ({} as Record<string, string>);
        },
      );
      // Os grupos usados (com a sugestão aceita) passam a ficar no projeto.
      const base = cur.eletricaExterna ?? estado;
      const keys = new Set(base.grupos.map((g) => g.key));
      const usados = grupos
        .filter(
          (g) =>
            !keys.has(g.key) && novas.some((p) => p.ocorrencia.grupo === g.key),
        )
        .map(({ n: _n, ...g }) => g);
      const novoEstado: EletricaExterna = {
        grupos: [...base.grupos, ...usados],
        vinculos: { ...base.vinculos, ...vinculos },
      };
      const points = [...cur.points, ...pontos];
      return {
        ...cur,
        points,
        eletricaExterna: novoEstado,
        underlays: ocultarNosFundos(
          cur.underlays ?? [],
          ocorrencias,
          novoEstado,
          points,
        ),
      };
    });
    setMsg({
      ok: true,
      text: `${novas.length} ponto(s) inserido(s). Os originais ficam ocultos; apagar um ponto faz o original voltar.`,
    });
    onMessage(`${novas.length} ponto(s) elétrico(s) externo(s) inserido(s).`);
  };

  const atualizarMovidas = () => {
    store.mutate((cur) => {
      const byGuid = new Map(
        movidas.map((pl) => [estado.vinculos[pl.ocorrencia.key].ponto, pl]),
      );
      const points = cur.points.map((p) => {
        const pl = byGuid.get(p.guid);
        return pl
          ? {
              ...p,
              componentId: pl.def.id,
              position: pl.position,
              rotation: pl.rotation,
              height: pl.height,
              refLevel: pl.refLevel,
              storey: pl.storey,
            }
          : p;
      });
      const vinculos = { ...estado.vinculos };
      for (const pl of movidas)
        vinculos[pl.ocorrencia.key] = {
          ...vinculos[pl.ocorrencia.key],
          grupo: pl.ocorrencia.grupo,
          centro: pl.ocorrencia.centro,
        };
      return { ...cur, points, eletricaExterna: { ...estado, vinculos } };
    });
    setMsg({
      ok: true,
      text: `${movidas.length} ponto(s) atualizado(s) para a revisão.`,
    });
  };

  const removerSaidos = () => {
    const guids = new Set(plano.removidas.map((r) => r.vinculo.ponto));
    const ids = store.points.filter((p) => guids.has(p.guid)).map((p) => p.id);
    if (
      !window.confirm(
        `Apagar ${ids.length} ponto(s) cujo original saiu do arquivo externo?`,
      )
    )
      return;
    store.mutate((cur) => {
      const vinculos = { ...estado.vinculos };
      for (const r of plano.removidas) delete vinculos[r.key];
      return {
        ...cur,
        points: cur.points.filter((p) => !guids.has(p.guid)),
        eletricaExterna: { ...estado, vinculos },
      };
    });
  };

  // ---- Ferramenta na planta: identificar (clique) ou recortar (janela) -----------------------------
  const recortar = (a: P2, b: P2) => {
    const us = store.underlays.filter((u) => u.storey === storey);
    for (const u of us) {
      const cut = recortarSimbolo(u, a, b);
      if (!cut) continue;
      // Janela com a inserção de um bloco: é o grupo do bloco.
      const T = underlayTransform(u);
      const ins = (u.inserts ?? []).find((i) => {
        const p = T(i.p[0], i.p[1]);
        return (
          p[0] >= Math.min(a[0], b[0]) &&
          p[0] <= Math.max(a[0], b[0]) &&
          p[1] >= Math.min(a[1], b[1]) &&
          p[1] <= Math.max(a[1], b[1])
        );
      });
      if (ins) {
        setSel(`blk:${ins.name}`);
        return setMsg({
          ok: true,
          text: `É o bloco ${ins.name}: todos os blocos com esse nome já estão no grupo.`,
        });
      }
      const key = `sym:${Date.now().toString(36)}`;
      const n = acharSimbolo(u, cut.simbolo, key).length;
      if (n < 1)
        return setMsg({
          ok: false,
          text: "Não deu para reconhecer o símbolo: recorte só ele, com pelo menos duas linhas retas.",
        });
      const nome = `Símbolo ${estado.grupos.filter((g) => g.origem === "simbolo").length + 1}`;
      store.setEletricaExterna((s) => ({
        ...s,
        grupos: [
          ...s.grupos,
          {
            key,
            origem: "simbolo",
            nome,
            componentId: null,
            altura: null,
            simbolo: cut.simbolo,
            miniatura: cut.miniatura,
          },
        ],
      }));
      setSel(key);
      return setMsg({
        ok: true,
        text: `${nome}: ${n} ocorrência(s) neste DWG. Escolha o elemento do app na tabela.`,
      });
    }
    setMsg({
      ok: false,
      text: "Nenhuma linha de DWG dentro da janela, neste pavimento.",
    });
  };

  const identificar = (p: P2, id: number | null) => {
    const e = id != null ? elements.find((x) => x.expressID === id) : undefined;
    if (e && ehPontoEletricoIfc(e)) {
      const o = ocorrencias.find((x) => x.elemento === e.expressID);
      if (o) {
        setSel(o.grupo);
        return setMsg({
          ok: true,
          text: `${nomeGrupo(o.grupo)}: ${porGrupo.get(o.grupo)?.length ?? 0} elemento(s).`,
        });
      }
    }
    const blk = blocoEm(store.underlays, storey, p);
    if (blk) {
      setSel(`blk:${blk}`);
      return setMsg({
        ok: true,
        text: `Bloco ${blk}: ${porGrupo.get(`blk:${blk}`)?.length ?? 0} ocorrência(s).`,
      });
    }
    const o = ocorrencias.find(
      (x) =>
        x.storey === storey &&
        Math.hypot(x.centro[0] - p[0], x.centro[1] - p[1]) < 0.3,
    );
    if (o) return setSel(o.grupo);
    setMsg({
      ok: false,
      text: "Nada reconhecido aqui. Para símbolos explodidos, use Recortar símbolo.",
    });
  };

  useEffect(() => {
    if (!modo) {
      onTool(null);
      return;
    }
    const doStorey = ocorrencias.filter((o) => o.storey === storey);
    const tool: PlanTool = {
      prompt:
        modo === "recortar"
          ? first
            ? "Recortar símbolo: clique no canto oposto da janela (só o símbolo dentro dela)"
            : "Recortar símbolo: clique no primeiro canto de uma janela em volta de um símbolo · Esc encerra"
          : modo === "identificar"
            ? "Clique num símbolo do DWG ou num elemento do IFC para achar o grupo dele · Esc encerra"
            : "Pontos externos neste pavimento: verde = com elemento do app; laranja = falta escolher · Esc encerra",
      selecting: false,
      snap: false,
      anchor: first,
      preview(cursor) {
        const out: Prim[] = [];
        for (const o of doStorey) {
          const g = grupos.find((x) => x.key === o.grupo);
          const on = o.grupo === sel;
          out.push({
            t: "circle",
            c: o.centro,
            r: on ? 0.2 : 0.14,
            weight: on ? 0.5 : 0.25,
            color: g?.componentId ? COR_OK : COR_PEND,
            layer: "PREVIEW",
          });
        }
        if (modo === "recortar" && first && cursor)
          out.push({
            t: "poly",
            pts: [first, [cursor[0], first[1]], cursor, [first[0], cursor[1]]],
            closed: true,
            weight: 0.25,
            dashed: true,
            color: COR_PEND,
            layer: "PREVIEW",
          });
        return out;
      },
      click(p, info) {
        if (modo === "recortar") {
          if (!first) return setFirst(p);
          setFirst(null);
          return recortar(first, p);
        }
        if (modo === "identificar") identificar(p, info.id);
      },
      finish() {
        setModo(null);
      },
      cancel() {
        setFirst(null);
        setModo(null);
      },
    };
    onTool(tool);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, first, sel, ocorrencias, grupos, storey]);
  useEffect(() => () => onTool(null), [onTool]);

  const total = ocorrencias.length;
  const nIfc = ocorrencias.filter((o) => o.origem === "ifc").length;
  const nDwg = total - nIfc;

  return (
    <div className="panel-body externos">
      <h2>Pontos elétricos e luminárias externos</h2>
      <p className="muted small">
        Tomadas, interruptores, pontos de força e luminárias de arquivos de
        outros escritórios (arquitetura, luminotécnica, decoração) — os IFC do
        projeto (e vínculos) e os fundos DWG — trocados pelos elementos do app.
        No IFC, pela categoria e pelo tipo; no DWG, pelo nome do bloco ou por um
        símbolo recortado na planta (o app acha os iguais pelas linhas, em
        qualquer rotação). Os originais ficam ocultos e ligados aos pontos
        novos.
      </p>

      <section className="card">
        <h3>Encontrados</h3>
        <div className="small">
          {nIfc} no IFC · {nDwg} nos DWG · {grupos.length} grupo(s)
          {semElemento ? ` · ${semElemento} sem elemento escolhido` : ""}
        </div>
        {comNota > 0 && (
          <div className="small muted">
            {comNota} ponto(s) com nota ligada por chamada: altura, potência e
            tensão lidas da nota.
          </div>
        )}
        {naoEletricos > 0 && (
          <label className="check-row small">
            <input
              type="checkbox"
              checked={todosBlocos}
              onChange={(e) => setTodosBlocos(e.target.checked)}
            />
            Mostrar também os {naoEletricos} bloco(s) sem nome elétrico
            (mobiliário, hidráulica…)
          </label>
        )}
        <div className="btn-row wrap">
          <button
            className={`btn ${modo === "identificar" ? "primary" : ""}`}
            onClick={() =>
              setModo(modo === "identificar" ? null : "identificar")
            }
            title="Clique num símbolo na planta para achar o grupo"
          >
            Identificar na planta
          </button>
          <button
            className={`btn ${modo === "recortar" ? "primary" : ""}`}
            onClick={() => setModo(modo === "recortar" ? null : "recortar")}
            title="Janela em volta de um símbolo explodido (só linhas) no DWG"
          >
            Recortar símbolo
          </button>
          <button
            className={`btn ${modo === "ver" ? "primary" : ""}`}
            onClick={() => setModo(modo === "ver" ? null : "ver")}
          >
            Ver na planta
          </button>
        </div>
        {msg && (
          <p className={`small ${msg.ok ? "ok-text" : "fail-text"}`}>
            {msg.text}
          </p>
        )}
      </section>

      <section className="card">
        <h3>Grupos</h3>
        {!grupos.length && (
          <p className="muted small">
            Nenhum ponto elétrico reconhecido. Ponha o DWG em Fundos DWG
            (alinhado ao ponto base) ou vincule o IFC; para símbolos explodidos,
            use Recortar símbolo.
          </p>
        )}
        {grupos.length > 0 && (
          <table className="grid-table small ext-table">
            <thead>
              <tr>
                <th />
                <th>Grupo</th>
                <th className="num">Qtd.</th>
                <th>Elemento do app</th>
                <th title="Altura (mm; nas luminárias de teto, abaixo do forro) e potência de cada item (W). Vazio = do arquivo ou a padrão do elemento">
                  Altura / W
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <tr
                  key={g.key}
                  className={g.key === sel ? "on" : ""}
                  onClick={() => setSel(g.key)}
                >
                  <td>
                    <Miniatura
                      pls={
                        g.miniatura ??
                        miniaturaDe(porGrupo.get(g.key)?.[0], store.underlays)
                      }
                    />
                  </td>
                  <td>
                    {g.origem === "simbolo" ? (
                      <input
                        value={g.nome}
                        onChange={(e) =>
                          salvarGrupo(g, { nome: e.target.value })
                        }
                      />
                    ) : (
                      g.nome
                    )}
                  </td>
                  <td className="num">{g.n}</td>
                  <td>
                    <select
                      value={g.componentId ?? ""}
                      onChange={(e) =>
                        salvarGrupo(g, { componentId: e.target.value || null })
                      }
                    >
                      <option value="">— não substituir —</option>
                      <optgroup label="Tomadas e comandos">
                        {ELEMENTOS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Iluminação">
                        {LUMINARIAS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </td>
                  <td>
                    <input
                      placeholder="auto"
                      title={
                        COMPONENT_BY_ID[g.componentId ?? ""]?.mounting ===
                        "teto"
                          ? "Afastamento abaixo do forro (mm)"
                          : "Altura (mm)"
                      }
                      value={g.altura ?? ""}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        salvarGrupo(g, {
                          altura: v
                            ? Number(v.replace(",", ".")) || null
                            : null,
                        });
                      }}
                    />
                    {COMPONENT_BY_ID[g.componentId ?? ""]?.params.some(
                      (x) => x.name === "Potência",
                    ) && (
                      <input
                        className="ext-pot"
                        title="Potência de cada item (W). Vazio = a da nota, do atributo, do nome do tipo ou a padrão do elemento"
                        placeholder={(() => {
                          const o = porGrupo.get(g.key)?.[0];
                          const p = o
                            ? potenciaDe(o, { ...g, potencia: null })
                            : potenciaDoNome(g.nome);
                          return p ? `${p} W` : "W";
                        })()}
                        value={g.potencia ?? ""}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          salvarGrupo(g, {
                            potencia: v
                              ? Number(v.replace(",", ".")) || null
                              : null,
                          });
                        }}
                      />
                    )}
                  </td>
                  <td>
                    {g.origem === "simbolo" && (
                      <button
                        className="link danger-link"
                        title="Remover o símbolo recortado"
                        onClick={() =>
                          store.setEletricaExterna((s) => ({
                            ...s,
                            grupos: s.grupos.filter((x) => x.key !== g.key),
                          }))
                        }
                      >
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h3>Inserir</h3>
        <div className="small">
          {novas.length} novo(s) · {movidas.length} movido(s) na revisão ·{" "}
          {plano.removidas.length} saíram do arquivo ·{" "}
          {plano.planos.length - novas.length - movidas.length} já inserido(s)
        </div>
        <div className="btn-row wrap">
          <button
            className="btn primary"
            disabled={!novas.length}
            onClick={inserir}
          >
            Inserir {novas.length} ponto(s)
          </button>
          {movidas.length > 0 && (
            <button className="btn" onClick={atualizarMovidas}>
              Atualizar {movidas.length} movido(s)
            </button>
          )}
          {plano.removidas.length > 0 && (
            <button className="btn" onClick={removerSaidos}>
              Apagar {plano.removidas.length} que saíram
            </button>
          )}
          {Object.keys(estado.vinculos).length > 0 && (
            <button
              className="link"
              onClick={() => {
                const g = new Set(
                  Object.values(estado.vinculos).map((v) => v.ponto),
                );
                onSelectPoints(
                  store.points.filter((p) => g.has(p.guid)).map((p) => p.id),
                );
              }}
            >
              selecionar os inseridos
            </button>
          )}
        </div>
        <p className="muted small">
          Itens de parede encostam na face da parede mais próxima (IFC ou
          camadas de parede do DWG). Altura: a da tabela; senão a do IFC, do
          atributo ALTURA do bloco ou da nota ligada ao símbolo ("h=0,50m");
          senão a padrão do elemento. Potência e tensão da nota vão para o
          ponto. Luminárias de teto ficam no forro (ou na laje) do modelo; a
          altura da tabela é o afastamento abaixo dele. Potência: a da tabela;
          senão a da nota, do atributo POT do bloco ou do nome do tipo ("12W").
          Depois, circuite em Elétrica › Circuitos (circuitação automática ou
          selecionando os inseridos); os circuitos ficam nas revisões.
        </p>
      </section>
    </div>
  );
}
