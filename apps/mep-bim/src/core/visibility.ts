// Visibilidade (como "Visibilidade/Gráficos" do Revit): ocultar um modelo IFC (principal ou
// vínculo), as instalações do projeto, um tipo de elemento (classe IFC), um sistema ou
// elementos isolados. As regras valem numa vista (planta, ampliação, corte, 3D) ou no projeto
// inteiro (todas as vistas, folhas e o 3D).
import { runIdOfElement } from "./runs";
import type { ElementInfo } from "./types";

export interface HideRules {
  /** Modelos ocultos: "principal", id do vínculo ou "projeto" (instalações criadas no app). */
  models?: string[];
  /** Tipos de elemento (classe IFC, ex.: IFCFURNISHINGELEMENT). */
  types?: string[];
  /** Sistemas (nome do sistema). */
  systems?: string[];
  /** Elementos isolados (chave do elemento: id, ou "r<id>" para o trecho inteiro). */
  elements?: string[];
  /** Disciplinas ocultas (arquitetura, estrutura, elétrica…). */
  disciplines?: string[];
  /** Isolar: só o que estiver aqui continua visível (elementos, sistemas ou disciplinas). */
  isolate?: IsolateRule;
  /** Disciplinas e tipos exibidos com transparência (visíveis, mas translúcidos). */
  ghostDisciplines?: string[];
  ghostTypes?: string[];
  /** Indicações ocultas: eixos, cortes/ampliações e nomes dos ambientes. */
  annotations?: AnnotationKind[];
  /** Indicações que só aparecem quando ligadas (ex.: ponto base). */
  shown?: AnnotationKind[];
  /** Eixos ocultos pelo nome (ex.: "B105"). */
  grids?: string[];
  /**
   * Travados (só nas vistas): continuam visíveis, mas não podem ser selecionados nem alterados.
   * Modelos, disciplinas, tipos de elemento e sistemas.
   */
  lockModels?: string[];
  lockDisciplines?: string[];
  lockTypes?: string[];
  lockSystems?: string[];
}

export interface IsolateRule {
  elements?: string[];
  systems?: string[];
  disciplines?: string[];
}
export type IsolateField = keyof IsolateRule;

const isolateActive = (r: HideRules | null | undefined) => !!(r?.isolate && (r.isolate.elements?.length || r.isolate.systems?.length || r.isolate.disciplines?.length));

/** O elemento está entre os isolados da regra. */
function inIsolate(e: ElementInfo, iso: IsolateRule): boolean {
  if (iso.elements?.includes(elementKey(e.expressID))) return true;
  if (iso.systems?.length && e.systems.some((s) => iso.systems!.includes(s))) return true;
  return !!iso.disciplines?.includes(e.discipline);
}

/** Isola (só estes ficam visíveis) elementos, sistemas ou disciplinas; troca o isolamento anterior. */
export const isolateRule = (r: HideRules | null | undefined, field: IsolateField, values: string[]): HideRules => ({ ...(r ?? {}), isolate: { [field]: [...new Set(values)] } });
/** Desfaz o isolamento. */
export function clearIsolate(r: HideRules | null | undefined): HideRules {
  const { isolate: _i, ...rest } = r ?? {};
  return rest;
}
/** Mostra de novo o que foi ocultado (elementos, sistemas e disciplinas) e desfaz o isolamento. */
export function clearHidden(r: HideRules | null | undefined): HideRules {
  const { isolate: _i, elements: _e, systems: _s, disciplines: _d, ...rest } = r ?? {};
  return rest;
}
export const hasIsolate = isolateActive;

/** Campo de trava de cada grupo do editor de visibilidade. */
export const LOCK_FIELD = { models: "lockModels", disciplines: "lockDisciplines", types: "lockTypes", systems: "lockSystems" } as const;

const noLock = (r: HideRules | null | undefined) => !r || !(r.lockModels?.length || r.lockDisciplines?.length || r.lockTypes?.length || r.lockSystems?.length);

/** O elemento está travado (visível, mas sem seleção nem alteração) por alguma das regras. */
export function isLocked(e: ElementInfo, modelOf: (id: number) => string, ...rules: (HideRules | null | undefined)[]): boolean {
  for (const r of rules) {
    if (noLock(r)) continue;
    if (r!.lockModels?.includes(modelOf(e.expressID))) return true;
    if (r!.lockDisciplines?.includes(e.discipline)) return true;
    if (r!.lockTypes?.includes(e.ifcType)) return true;
    if (r!.lockSystems?.length && e.systems.some((s) => r!.lockSystems!.includes(s))) return true;
  }
  return false;
}

/** Ids travados entre os elementos dados. */
export function lockedIds(elements: ElementInfo[], modelOf: (id: number) => string, ...rules: (HideRules | null | undefined)[]): Set<number> {
  const out = new Set<number>();
  if (rules.every(noLock)) return out;
  for (const e of elements) if (isLocked(e, modelOf, ...rules)) out.add(e.expressID);
  return out;
}

/** Indicações das vistas que podem ser ocultadas. */
export type AnnotationKind = "eixos" | "cortes" | "ambientes" | "area-ambientes" | "cotas" | "area-livre" | "ponto-base";
/** Indicações desligadas por padrão: aparecem só onde forem ligadas (geral ou na vista). */
export const OPT_IN_ANNOTATIONS: ReadonlySet<AnnotationKind> = new Set(["ponto-base"]);
export const ANNOTATIONS: { key: AnnotationKind; label: string }[] = [
  { key: "eixos", label: "Eixos" },
  { key: "cortes", label: "Cortes e ampliações" },
  { key: "ambientes", label: "Nomes dos ambientes" },
  { key: "area-ambientes", label: "Área dos ambientes" },
  { key: "cotas", label: "Cotas" },
  { key: "area-livre", label: "Área livre dos quadros" },
  { key: "ponto-base", label: "Ponto base do projeto" },
];
/** A indicação aparece (nenhuma das regras a oculta). */
export const annotationShown = (k: AnnotationKind, ...rules: (HideRules | null | undefined)[]) =>
  !rules.some((r) => r?.annotations?.includes(k)) && (!OPT_IN_ANNOTATIONS.has(k) || rules.some((r) => r?.shown?.includes(k)));
/** Liga/desliga uma indicação numa regra (as de padrão desligado usam a lista `shown`). */
export function setAnnotation(r: HideRules | null | undefined, k: AnnotationKind, visible: boolean): HideRules {
  // Desligar uma de padrão desligado também a oculta (vence o "ligado" da visibilidade geral).
  return OPT_IN_ANNOTATIONS.has(k) ? toggleRule(toggleRule(r, "shown", k, visible), "annotations", k, !visible) : toggleRule(r, "annotations", k, !visible);
}
/** A indicação está ligada nesta regra (para as caixas de seleção). */
export const annotationOn = (r: HideRules | null | undefined, k: AnnotationKind) => (OPT_IN_ANNOTATIONS.has(k) ? !!r?.shown?.includes(k) && !r?.annotations?.includes(k) : !r?.annotations?.includes(k));

export const MODEL_HOST = "principal";
export const MODEL_PROJECT = "projeto";

/** Chave de um elemento: o trecho inteiro para segmentos de trecho. */
export const elementKey = (id: number): string => {
  const r = runIdOfElement(id);
  return r != null ? `r${r}` : String(id);
};

export const isEmptyRules = (r: HideRules | null | undefined) =>
  !r || !(r.models?.length || r.types?.length || r.systems?.length || r.elements?.length || r.disciplines?.length || isolateActive(r));
const noGhost = (r: HideRules | null | undefined) => !r || !(r.ghostDisciplines?.length || r.ghostTypes?.length);

/** O elemento está oculto por alguma das regras. `modelOf` dá o modelo do elemento. */
export function isHidden(e: ElementInfo, modelOf: (id: number) => string, ...rules: (HideRules | null | undefined)[]): boolean {
  for (const r of rules) {
    if (!r || isEmptyRules(r)) continue;
    if (r.models?.includes(modelOf(e.expressID))) return true;
    if (r.types?.includes(e.ifcType)) return true;
    if (r.disciplines?.includes(e.discipline)) return true;
    if (r.systems?.length && e.systems.some((s) => r.systems!.includes(s))) return true;
    if (r.elements?.length && r.elements.includes(elementKey(e.expressID))) return true;
    if (isolateActive(r) && !inIsolate(e, r.isolate!)) return true;
  }
  return false;
}

/** Ids ocultos entre os elementos dados. */
export function hiddenIds(elements: ElementInfo[], modelOf: (id: number) => string, ...rules: (HideRules | null | undefined)[]): Set<number> {
  const out = new Set<number>();
  if (rules.every(isEmptyRules)) return out;
  for (const e of elements) if (isHidden(e, modelOf, ...rules)) out.add(e.expressID);
  return out;
}

/** Ids exibidos com transparência (disciplina ou tipo marcado como transparente). */
export function ghostIds(elements: ElementInfo[], ...rules: (HideRules | null | undefined)[]): Set<number> {
  const out = new Set<number>();
  const rs = rules.filter((r) => !noGhost(r)) as HideRules[];
  if (!rs.length) return out;
  for (const e of elements)
    if (rs.some((r) => r.ghostDisciplines?.includes(e.discipline) || r.ghostTypes?.includes(e.ifcType))) out.add(e.expressID);
  return out;
}

type Field = Exclude<keyof HideRules, "isolate">;
/** Liga ou desliga um valor numa regra. */
export function toggleRule(r: HideRules | null | undefined, field: Field, value: string, hide: boolean): HideRules {
  const cur = (r?.[field] ?? []) as string[];
  const next = hide ? [...new Set([...cur, value])] : cur.filter((v) => v !== value);
  return { ...(r ?? {}), [field]: next };
}
/** Acrescenta vários valores (ocultar a seleção). */
export function addToRule(r: HideRules | null | undefined, field: Field, values: string[]): HideRules {
  return { ...(r ?? {}), [field]: [...new Set([...((r?.[field] ?? []) as string[]), ...values])] };
}
