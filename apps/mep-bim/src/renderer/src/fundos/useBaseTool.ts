// Ferramenta da planta para o ponto base do projeto e o alinhamento dos fundos DWG: dois cliques
// (ponto base e ponto de direção), com encaixe nas linhas do desenho e do modelo.
import { useEffect, useMemo, useState } from "react";
import {
  alignToBase,
  checkUnit,
  realignAll,
  rescaleUnderlay,
  underlayInverse,
  type BasePoint,
  type UnderlayRef,
} from "../../../core/dxf/basePoint";
import type { Underlay } from "../../../core/dxf/underlay";
import type { Prim } from "../../../core/plan/drawing";
import type { P2 } from "../../../core/plan/section";
import type { PlanTool, ToolQuestion } from "../planta/planTool";
import type { PointsStore } from "../locacao/usePointsStore";

/** O que se indica na planta: o ponto base do projeto ou os pontos de um fundo. */
export type FundoPick = { mode: "base" } | { mode: "align"; id: string };

const COLOR = "#d9480f";
const f2 = (v: number) => v.toFixed(2).replace(".", ",");

/** Marca do ponto base: círculo com cruz e a direção até o segundo ponto. */
export function baseMarker(b: BasePoint, color = COLOR): Prim[] {
  const r = 0.25;
  const [x, y] = b.p;
  const L = "PONTO-BASE";
  return [
    { t: "circle", c: b.p, r, weight: 0.35, color, layer: L },
    {
      t: "line",
      a: [x - r * 1.6, y],
      b: [x + r * 1.6, y],
      weight: 0.25,
      color,
      layer: L,
    },
    {
      t: "line",
      a: [x, y - r * 1.6],
      b: [x, y + r * 1.6],
      weight: 0.25,
      color,
      layer: L,
    },
    { t: "line", a: b.p, b: b.q, weight: 0.18, dashed: true, color, layer: L },
    { t: "circle", c: b.q, r: r * 0.5, weight: 0.25, color, layer: L },
    {
      t: "text",
      p: [x + r * 1.2, y + r * 1.2],
      text: "PB",
      height: 0.2,
      anchor: "start",
      color,
      layer: L,
    },
  ];
}

export function useBaseTool({
  pick,
  store,
  onDone,
}: {
  pick: FundoPick | null;
  store: PointsStore;
  onDone: (msg: string, ok?: boolean) => void;
}): PlanTool | null {
  const [first, setFirst] = useState<P2 | null>(null);
  const [question, setQuestion] = useState<ToolQuestion | null>(null);
  const key = pick ? (pick.mode === "base" ? "base" : pick.id) : "";
  useEffect(() => {
    setFirst(null);
    setQuestion(null);
  }, [key]);

  return useMemo(() => {
    if (!pick) return null;
    const u =
      pick.mode === "align"
        ? store.underlays.find((x) => x.id === pick.id)
        : undefined;
    if (pick.mode === "align" && !u) return null;
    const base = store.basePoint ?? null;
    const what = u ? `DWG ${u.name}: ` : "Ponto base do projeto: ";
    const prompt = question
      ? question.text
      : !first
        ? `${what}clique no ponto base (ex.: cruzamento dos eixos A-1 ou quina de um pilar) · Esc cancela`
        : `${what}clique no segundo ponto, o mesmo em todos os desenhos (ex.: eixo A-5), que dá a direção`;

    const finishBase = (b: BasePoint) => {
      const moved = store.underlays.filter((x) => x.ref).length;
      const warn = store.underlays
        .flatMap((x) => (x.ref ? [checkUnit(x, x.ref, b)] : []))
        .find((c) => c);
      store.setBasePoint(b);
      onDone(
        `Ponto base definido em (${f2(b.p[0])}; ${f2(b.p[1])}) m.${moved ? ` ${moved} fundo(s) reposicionado(s).` : " Agora alinhe cada DWG a ele no painel Fundos."}${warn ? ` Atenção: ${warn.text}` : ""}`,
        !warn,
      );
    };

    const finishAlign = (x: Underlay, ref: UnderlayRef, clicked: BasePoint) => {
      if (!base) {
        // Sem ponto base: este desenho fica onde está e define o ponto base do projeto.
        const b = clicked;
        store.setBasePoint(b, (list) =>
          realignAll(
            list.map((y) => (y.id === x.id ? { ...y, ref } : y)),
            b,
          ),
        );
        onDone(
          `${x.name} definiu o ponto base do projeto. Os outros DWG alinham a ele.`,
        );
        return;
      }
      const chk = checkUnit(x, ref, base);
      const apply = (y: Underlay, r: UnderlayRef, extra = "") => {
        store.setUnderlays(
          (list) =>
            list.map((z) => (z.id === y.id ? alignToBase(y, r, base) : z)),
          null,
        );
        onDone(`${y.name} alinhado ao ponto base.${extra}`, !extra);
      };
      if (chk?.unitToM) {
        const fixed = rescaleUnderlay({ ...x, ref }, chk.unitToM);
        setQuestion({
          text: `${chk.text} Corrigir a unidade?`,
          options: [
            {
              label: "Corrigir unidade",
              primary: true,
              run: () => apply(fixed, fixed.ref!),
            },
            {
              label: "Manter",
              run: () =>
                apply(
                  x,
                  ref,
                  " Atenção: a unidade não confere com o ponto base.",
                ),
            },
          ],
        });
        return;
      }
      apply(x, ref, chk ? ` Atenção: ${chk.text}` : "");
    };

    const tool: PlanTool = {
      prompt,
      question,
      selecting: false,
      snap: true,
      anchor: first,
      preview(cursor) {
        const out: Prim[] = base ? baseMarker(base) : [];
        if (first) {
          out.push({
            t: "circle",
            c: first,
            r: 0.12,
            weight: 0.3,
            color: COLOR,
            layer: "PREVIEW",
          });
          if (cursor)
            out.push({
              t: "line",
              a: first,
              b: cursor,
              weight: 0.2,
              dashed: true,
              color: COLOR,
              layer: "PREVIEW",
            });
        }
        return out;
      },
      click(p) {
        if (question) return;
        if (!first) return setFirst(p);
        if (Math.hypot(p[0] - first[0], p[1] - first[1]) < 0.05) return;
        if (pick.mode === "base") return finishBase({ p: first, q: p });
        const inv = underlayInverse(u!);
        finishAlign(u!, { a: inv(first), b: inv(p) }, { p: first, q: p });
      },
      finish() {},
      cancel() {
        onDone("", true);
      },
    };
    return tool;
  }, [pick, store, first, question, onDone]);
}
