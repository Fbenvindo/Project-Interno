import { useState } from "react";
import {
  newGuid,
  type PlacedPoint,
  type StoreyLevel,
} from "../../../core/points";
import {
  COFRE_ID,
  mecCapacity,
  mecCommRoutes,
  mecFeedRoute,
  mecModelOf,
  mecProblems,
  mecUnits,
  nearestCofre,
  PARAM,
} from "../../../core/mec";
import {
  newRunId,
  nextRunTag,
  RUN_TYPE_BY_ID,
  type Run,
} from "../../../core/runs";
import type { Vec3 } from "../../../core/types";
import type { PointsStore } from "./usePointsStore";

/** Caixa MEC selecionada: conferência e geração dos eletrodutos de comunicação e do alimentador do cofre. */
export function MecTools({
  point,
  store,
  storeyLevels,
}: {
  point: PlacedPoint;
  store: PointsStore;
  storeyLevels: StoreyLevel[];
}) {
  const [msg, setMsg] = useState("");
  const modelo = mecModelOf(point.componentId);
  if (!modelo) return null;
  const problems = mecProblems(modelo, point.params);
  const units = mecUnits(point.params);
  const viaCofre =
    String(point.params[PARAM.alimentacao] ?? "") === "Cofre de derivação";

  const levels = [...storeyLevels].sort((a, b) => a.level - b.level);
  const floor =
    [...levels].reverse().find((s) => s.level <= point.position[1] + 0.01)
      ?.level ?? 0;
  const next = levels.find((s) => s.level > floor + 0.5)?.level ?? floor + 3;

  const make = (
    typeId: string,
    size: string,
    vertices: Vec3[],
    all: Run[],
    system: string,
  ): Run => {
    const t = RUN_TYPE_BY_ID[typeId];
    return {
      id: newRunId(),
      guid: newGuid(),
      typeId,
      tag: nextRunTag(all, t.tagPrefix),
      size:
        t.sizes.find((s) => s.label === size) ??
        t.sizes.find((s) => s.label === t.defaultSize)!,
      system,
      slope: 0,
      vertices,
      params: { Comentários: `${point.tag} (MEC ${modelo})` },
    };
  };

  const comm = () => {
    const routes = mecCommRoutes(point, floor, next);
    if (!routes) return;
    let all = [...store.runs];
    const created = routes.map((v) => {
      const r = make("eletroduto-pvc", "Ø32", v, all, "Comunicação da medição");
      all = [...all, r];
      return r;
    });
    store.addRuns(created);
    setMsg(
      "2 eletrodutos Ø32 de comunicação gerados: um vindo do pavimento de cima e outro descendo para o de baixo.",
    );
  };

  const feed = () => {
    const cofre = nearestCofre(
      point,
      store.points.filter((p) => p.componentId === COFRE_ID),
    );
    if (!cofre)
      return setMsg(
        "Nenhum cofre de derivação no pavimento. Loque um cofre no barramento, acima da caixa.",
      );
    const v = mecFeedRoute(point, cofre);
    if (!v)
      return setMsg(
        `O cofre ${cofre.tag} precisa estar acima da entrada lateral inferior da caixa.`,
      );
    store.addRuns([
      make(
        "eletroduto-aco-eletrolitico",
        '2"',
        v,
        store.runs,
        "Entrada de energia",
      ),
    ]);
    setMsg(
      `Alimentador 2" gerado do cofre ${cofre.tag} até a lateral inferior da caixa.`,
    );
  };

  return (
    <div className="mec-tools">
      <div className="muted small">
        MEC {modelo}: {units.length} de {mecCapacity(modelo)} posições ocupadas
        {units.length
          ? ` (${units.filter((u) => u === 1).length} mono, ${units.filter((u) => u === 2).length} bi, ${units.filter((u) => u === 3).length} tri)`
          : ""}
        . Deixe 600 mm livres à frente com a porta aberta.
      </div>
      {problems.map((p) => (
        <div key={p} className="result fail small">
          {p}
        </div>
      ))}
      <div className="btn-row wrap">
        <button className="btn" onClick={comm}>
          Gerar eletrodutos de comunicação
        </button>
        {viaCofre && (
          <button className="btn" onClick={feed}>
            Gerar alimentador do cofre
          </button>
        )}
      </div>
      {msg && <div className="muted small">{msg}</div>}
    </div>
  );
}
