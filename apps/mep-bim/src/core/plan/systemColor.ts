// Cor de impressão dos trechos pelo sistema: na mesma disciplina, cada sistema com a sua cor
// (alimentadores × iluminação e tomadas; água fria × água quente × esgoto × pluvial…).
import type { Discipline } from "../types";
import { RUN_TYPE_BY_ID, type Run } from "../runs";
import { PRINT_COLOR } from "./drawing";
import { systemOf } from "../systemCatalog";

export interface SystemColor {
  /** Nome do sistema na legenda. */
  label: string;
  color: string;
}

/** Sistemas reconhecidos (pela palavra-chave no nome do sistema do trecho), por disciplina. */
const RULES: Partial<
  Record<Discipline, { test: RegExp; label: string; color: string }[]>
> = {
  eletrica: [
    {
      test: /aliment|distribui|entrada|prumada|barrament/i,
      label: "Alimentadores",
      color: "#1a5276",
    },
    {
      test: /comunica|dados|telefon|telecom|sinal/i,
      label: "Comunicação",
      color: "#7d3c98",
    },
    { test: /emerg/i, label: "Emergência", color: "#117a65" },
    {
      test: /ilumina|tomada|tug|tue|circuito|for[çc]a/i,
      label: "Iluminação e tomadas",
      color: PRINT_COLOR.eletrica,
    },
  ],
  hidraulica: [
    { test: /quente/i, label: "Água quente", color: "#c0392b" },
    {
      test: /fria|abastec|recalque|alimenta/i,
      label: "Água fria",
      color: "#1f5fbf",
    },
    { test: /pluvia/i, label: "Águas pluviais", color: "#138d90" },
    { test: /ventila/i, label: "Ventilação", color: "#7f8c8d" },
    { test: /esgoto|sanit|gordura/i, label: "Esgoto", color: "#7a4b1e" },
    { test: /reuso|cinza/i, label: "Água de reúso", color: "#6c3483" },
  ],
  hvac: [
    { test: /refriger|frigor/i, label: "Rede frigorífica", color: "#1f5fbf" },
    { test: /dreno|condensad/i, label: "Dreno", color: "#7a4b1e" },
    { test: /retorno/i, label: "Retorno", color: "#ca6f1e" },
    { test: /exaust/i, label: "Exaustão", color: "#7f8c8d" },
    {
      test: /insufla|climatiza/i,
      label: "Insuflamento",
      color: PRINT_COLOR.hvac,
    },
  ],
  incendio: [
    { test: /sprinkler|chuveiro/i, label: "Sprinklers", color: "#d35400" },
    { test: /hidrante/i, label: "Hidrantes", color: PRINT_COLOR.incendio },
  ],
};

/** Sistema e cor de um trecho: pelo sistema informado no trecho, senão pelo do tipo, senão a cor da disciplina. */
export function runSystemColor(
  run: Pick<Run, "typeId" | "system">,
): SystemColor | null {
  const t = RUN_TYPE_BY_ID[run.typeId];
  if (!t) return null;
  const rules = RULES[t.discipline] ?? [];
  // Sistema do catálogo: a palavra-chave dele decide (RES = recalque de esgoto, não água fria).
  const hint = systemOf(run.system)?.hint;
  for (const name of [hint, run.system, t.system]) {
    if (!name?.trim()) continue;
    const r = rules.find((x) => x.test.test(name));
    if (r) return { label: r.label, color: r.color };
  }
  return null;
}

/** Cor de impressão do trecho (sistema; a cor da disciplina quando o sistema não é reconhecido). */
export function runColor(run: Pick<Run, "typeId" | "system">): string {
  return (
    runSystemColor(run)?.color ??
    PRINT_COLOR[RUN_TYPE_BY_ID[run.typeId].discipline]
  );
}
