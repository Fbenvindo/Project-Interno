// Peças hidráulicas da arquitetura: reconhece as louças e metais do IFC, mostra a
// correspondência com as peças do app (por tipo e por tipo do IFC, gravada no projeto),
// substitui (a do arquiteto fica oculta e vinculada pelo GlobalId) e, numa revisão do IFC,
// lista o que entrou, mudou de lugar ou saiu.
import { useMemo, useState } from "react";
import {
  COMPONENT_BY_ID,
  COMPONENTS,
  type ComponentDef,
} from "../../../core/library";
import {
  criarPecas,
  MAPA_PADRAO,
  planejarSubstituicao,
  TIPO_PECA_LABEL,
  type PlanoPeca,
  type TipoPeca,
  type VinculoPeca,
} from "../../../core/hidr/substituicao";
import { defaultParams } from "../../../core/points";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PointsStore } from "./usePointsStore";

interface Props {
  model: LoadedModel;
  store: PointsStore;
  onClose: () => void;
  onSelect: (ids: number[], frame?: boolean) => void;
  onMessage: (m: string) => void;
}

const SITUACAO: Record<PlanoPeca["situacao"], string> = {
  nova: "Nova",
  mantida: "Substituída",
  movida: "Mudou na revisão",
};

const defOf = (id: string): ComponentDef | undefined => COMPONENT_BY_ID[id];

export function PecasArquitetura({
  model,
  store,
  onClose,
  onSelect,
  onMessage,
}: Props) {
  const estado = store.archFixtures;
  const familias = useMemo(
    () => COMPONENTS.filter((c) => c.ifcType === "IFCSANITARYTERMINAL"),
    [],
  );
  const rel = useMemo(
    () =>
      planejarSubstituicao(model.elements, estado, defOf, model.storeyLevels),
    [model, estado],
  );
  const vivos = useMemo(
    () => new Map(store.points.map((p) => [p.guid, p])),
    [store.points],
  );
  // Vinculadas cuja peça do app foi apagada contam como novas (a do arquiteto reaparece).
  const planos = useMemo(
    () =>
      rel.planos.map((p) =>
        p.situacao !== "nova" &&
        !vivos.has(estado.vinculos[p.elemento.globalId]?.ponto ?? "")
          ? { ...p, situacao: "nova" as const }
          : p,
      ),
    [rel, vivos, estado],
  );
  const pendentes = planos.filter((p) => p.situacao !== "mantida" && p.familia);
  const [marcadas, setMarcadas] = useState<Set<string> | null>(null);
  const sel = marcadas ?? new Set(pendentes.map((p) => p.elemento.globalId));
  const tiposIfc = useMemo(() => {
    const m = new Map<string, { tipo: TipoPeca; n: number }>();
    for (const p of planos)
      m.set(p.tipoIfc, { tipo: p.tipo, n: (m.get(p.tipoIfc)?.n ?? 0) + 1 });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [planos]);
  const tipos = useMemo(
    () => [...new Set(planos.map((p) => p.tipo))],
    [planos],
  );

  const toggle = (g: string) => {
    const s = new Set(sel);
    if (s.has(g)) s.delete(g);
    else s.add(g);
    setMarcadas(s);
  };

  const aplicar = () => {
    const escolhidos = pendentes.filter((p) => sel.has(p.elemento.globalId));
    const novos = escolhidos.filter((p) => p.situacao === "nova");
    const movidos = escolhidos.filter((p) => p.situacao === "movida");
    const removerGuids = new Set(rel.removidas.map((r) => r.vinculo.ponto));
    let criadas = 0;
    store.mutate((cur) => {
      const { pontos, vinculos } = criarPecas(
        novos,
        cur.points,
        defOf,
        defaultParams,
      );
      criadas = pontos.length;
      const vinc: Record<string, VinculoPeca> = {
        ...(cur.archFixtures?.vinculos ?? {}),
        ...vinculos,
      };
      const moved = new Map<string, PlanoPeca>();
      for (const p of movidos) {
        const v = vinc[p.elemento.globalId];
        if (!v) continue;
        moved.set(v.ponto, p);
        const b = p.elemento.bbox!;
        vinc[p.elemento.globalId] = {
          ...v,
          tipo: p.tipo,
          tipoIfc: p.tipoIfc,
          centro: [
            (b.min[0] + b.max[0]) / 2,
            (b.min[1] + b.max[1]) / 2,
            (b.min[2] + b.max[2]) / 2,
          ],
        };
      }
      for (const r of rel.removidas) delete vinc[r.guid];
      const points = cur.points
        .filter((p) => !removerGuids.has(p.guid))
        .map((p) => {
          const m = moved.get(p.guid);
          return m
            ? {
                ...p,
                position: m.position,
                rotation: m.rotation,
                refLevel: m.refLevel,
                storey: m.storey,
              }
            : p;
        })
        .concat(pontos);
      return {
        ...cur,
        points,
        archFixtures: {
          mapa: cur.archFixtures?.mapa ?? {},
          porTipoIfc: cur.archFixtures?.porTipoIfc ?? {},
          vinculos: vinc,
        },
      };
    });
    onMessage(
      `Peças da arquitetura: ${criadas} substituída(s), ${movidos.length} reposicionada(s), ${rel.removidas.length} removida(s). As originais ficam ocultas e vinculadas; apagar a peça do app faz a original reaparecer.`,
    );
    setMarcadas(null);
  };

  const famLabel = (id: string) => COMPONENT_BY_ID[id]?.label ?? id;

  return (
    <div
      className="dlg-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Peças hidráulicas da arquitetura"
    >
      <div className="dlg" style={{ maxWidth: 980 }}>
        <div className="panel-head">
          <strong>Peças hidráulicas da arquitetura</strong>
        </div>
        <p className="muted small">
          Louças e metais reconhecidos no IFC (tipo IFC, PredefinedType e nome).
          Ao substituir, a peça do arquiteto não é apagada: fica oculta e
          vinculada pelo GlobalId à peça do app, com os pontos de água fria,
          quente e esgoto. A correspondência fica gravada neste projeto.
        </p>

        {!planos.length && !rel.removidas.length && (
          <p className="small">
            Nenhuma louça ou metal sanitário reconhecido nos modelos abertos.
          </p>
        )}

        {!!tipos.length && (
          <>
            <h4>Correspondência por tipo</h4>
            <table className="grid-table dlg-table">
              <tbody>
                {tipos.map((t) => (
                  <tr key={t}>
                    <td>{TIPO_PECA_LABEL[t]}</td>
                    <td>
                      <select
                        value={estado.mapa[t] ?? MAPA_PADRAO[t]}
                        onChange={(e) =>
                          store.setArchFixtures((s) => ({
                            ...s,
                            mapa: { ...s.mapa, [t]: e.target.value },
                          }))
                        }
                      >
                        {familias.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h4>Por tipo do IFC (sobrepõe o anterior)</h4>
            <table className="grid-table dlg-table">
              <tbody>
                {tiposIfc.map(([nome, { tipo, n }]) => (
                  <tr key={nome}>
                    <td title={nome}>
                      {nome || "(sem nome)"}{" "}
                      <span className="muted small">× {n}</span>
                    </td>
                    <td>
                      <select
                        value={
                          nome in estado.porTipoIfc
                            ? estado.porTipoIfc[nome] || "-"
                            : ""
                        }
                        onChange={(e) =>
                          store.setArchFixtures((s) => {
                            const porTipoIfc = { ...s.porTipoIfc };
                            if (e.target.value === "") delete porTipoIfc[nome];
                            else
                              porTipoIfc[nome] =
                                e.target.value === "-" ? "" : e.target.value;
                            return { ...s, porTipoIfc };
                          })
                        }
                      >
                        <option value="">
                          Pelo tipo ({TIPO_PECA_LABEL[tipo]})
                        </option>
                        <option value="-">Não substituir</option>
                        {familias.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {!!planos.length && (
          <>
            <h4>
              Peças ({planos.length}) — {pendentes.length} a aplicar
            </h4>
            <div style={{ maxHeight: 280, overflow: "auto" }}>
              <table className="grid-table dlg-table">
                <thead>
                  <tr>
                    <th />
                    <th>Situação</th>
                    <th>Peça da arquitetura</th>
                    <th>Pavimento</th>
                    <th>Substituir por</th>
                  </tr>
                </thead>
                <tbody>
                  {planos.map((p) => {
                    const g = p.elemento.globalId;
                    const ativo = p.situacao !== "mantida" && !!p.familia;
                    return (
                      <tr key={g}>
                        <td>
                          {ativo && (
                            <input
                              type="checkbox"
                              checked={sel.has(g)}
                              onChange={() => toggle(g)}
                            />
                          )}
                        </td>
                        <td
                          className={
                            p.situacao === "movida"
                              ? "fail-text"
                              : p.situacao === "mantida"
                                ? "muted"
                                : ""
                          }
                        >
                          {SITUACAO[p.situacao]}
                        </td>
                        <td>
                          <button
                            className="link"
                            onClick={() =>
                              onSelect([p.elemento.expressID], true)
                            }
                            title={g}
                          >
                            {p.elemento.name || p.tipoIfc}
                          </button>
                          <div className="muted small">
                            {TIPO_PECA_LABEL[p.tipo]}
                          </div>
                        </td>
                        <td>{p.storey ?? "—"}</td>
                        <td>
                          {p.familia ? (
                            famLabel(p.familia)
                          ) : (
                            <span className="muted">não substituir</span>
                          )}
                          {p.familia && !p.naParede && (
                            <div className="muted small">
                              sem parede próxima: no centro, confira a rotação
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {!!rel.removidas.length && (
          <>
            <h4 className="fail-text">
              Saíram do IFC nesta revisão ({rel.removidas.length})
            </h4>
            <p className="muted small">
              A peça do app vinculada a cada uma será apagada ao aplicar.
            </p>
            <ul className="small">
              {rel.removidas.map((r) => {
                const pt = vivos.get(r.vinculo.ponto);
                return (
                  <li key={r.guid}>
                    {TIPO_PECA_LABEL[r.vinculo.tipo]} —{" "}
                    {r.vinculo.tipoIfc || r.guid}
                    {pt ? ` (${pt.tag})` : " (peça do app já apagada)"}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <div className="btn-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose}>
            Fechar
          </button>
          <button
            className="btn primary"
            disabled={!sel.size && !rel.removidas.length}
            onClick={aplicar}
          >
            Aplicar
          </button>
        </div>
      </div>
    </div>
  );
}
