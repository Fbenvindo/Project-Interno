// Pontos montados em caixa: instalação embutida (caixa 4×2 ou 4×4) ou aparente (condulete
// simples ou duplo), com módulos: tomadas, interruptores, pontos de força, telecom e TV.
// Telecom e TV podem dividir a mesma caixa; os módulos elétricos ficam em caixa própria.
import type { ComponentDef } from "./library";

export type ModuleKind =
  | "tomada-10a"
  | "tomada-20a"
  | "int-simples"
  | "int-paralelo"
  | "int-intermediario"
  | "int-bipolar"
  | "int-campainha"
  | "forca"
  | "dados"
  | "tv"
  | "cego";
export type Install = "embutida" | "aparente";
/** 20x20: caixa 20×20×12 cm (ponto de força acima de 50 A). */
export type BoxSize = "4x2" | "4x4" | "20x20";

export interface ModuleDef {
  label: string;
  /** Módulos ocupados no suporte. */
  slots: number;
  kind: "tomada" | "interruptor" | "forca" | "dados" | "tv" | "cego";
  /** Sigla na planta: letra do interruptor (S, P, I, B, C) ou corrente da tomada. */
  code: string;
}

/** Módulos de telecom (dados e TV): não dividem caixa com os elétricos. */
export const isTelecomModule = (m: ModuleKind) => MODULES[m].kind === "dados" || MODULES[m].kind === "tv";

export const MODULES: Record<ModuleKind, ModuleDef> = {
  "tomada-10a": { label: "Tomada 2P+T 10 A", slots: 1, kind: "tomada", code: "10A" },
  "tomada-20a": { label: "Tomada 2P+T 20 A", slots: 1, kind: "tomada", code: "20A" },
  "int-simples": { label: "Interruptor simples", slots: 1, kind: "interruptor", code: "S" },
  "int-paralelo": { label: "Interruptor paralelo (three-way)", slots: 1, kind: "interruptor", code: "P" },
  "int-intermediario": { label: "Interruptor intermediário (four-way)", slots: 1, kind: "interruptor", code: "I" },
  "int-bipolar": { label: "Interruptor bipolar", slots: 2, kind: "interruptor", code: "B" },
  "int-campainha": { label: "Pulsador de campainha", slots: 1, kind: "interruptor", code: "C" },
  forca: { label: "Ponto de força", slots: 1, kind: "forca", code: "F" },
  dados: { label: "Ponto de dados/telefone RJ45", slots: 1, kind: "dados", code: "D" },
  tv: { label: "Ponto de TV", slots: 1, kind: "tv", code: "TV" },
  cego: { label: "Módulo cego", slots: 1, kind: "cego", code: "" },
};
export const MODULE_KINDS = Object.keys(MODULES) as ModuleKind[];

export interface DeviceAssembly {
  install: Install;
  box: BoxSize;
  modules: ModuleKind[];
  /**
   * Embutida: espessura do acabamento da parede (mm, reboco + revestimento). A caixa fica com a
   * face na alvenaria sem acabamento; a placa, na face acabada; o espaço entre elas fica vazio.
   */
  finish?: number;
  /**
   * À prova de tempo (tipo "aquatic"): placa com vedação e tampa articulada IP55, para áreas
   * externas e molhadas expostas à chuva.
   */
  weatherproof?: boolean;
  /**
   * Outras caixas do mesmo ponto, na mesma prumada da parede e em alturas diferentes (ex.: uma
   * 4×2 baixa e outra alta). Mesma instalação, acabamento e proteção da caixa principal.
   */
  extra?: ExtraBox[];
  /** Circuito de cada módulo (mesma ordem de `modules`); vazio = o circuito do ponto. */
  wiring?: (ModuleWiring | null)[];
}

/**
 * Circuito de um módulo. Tomadas e força: o número do circuito. Interruptores: o circuito da(s)
 * luminária(s) que comandam, a letra do comando e, em paralelos e intermediários, a ordem na
 * sequência do comando (1º, 2º…), usada na fiação: "1a" (simples), "1b1", "1b2" (paralelos).
 */
export interface ModuleWiring {
  circuit?: string;
  command?: string;
  order?: number;
}

/** Módulos que recebem circuito (tomadas, força e interruptores). */
export const isWiredModule = (m: ModuleKind) => ["tomada", "forca", "interruptor"].includes(MODULES[m]?.kind);
/** Interruptores que vêm em sequência no mesmo comando (paralelo e intermediário). */
export const isSequencedModule = (m: ModuleKind) => m === "int-paralelo" || m === "int-intermediario";

/** Identificação do módulo na planta e na fiação: "3" (tomada), "1a", "1b2" (interruptores). */
export function moduleCircuitLabel(m: ModuleKind, w: ModuleWiring | null | undefined, pointCircuit = ""): string {
  const circ = (w?.circuit ?? "").trim() || pointCircuit.trim();
  if (MODULES[m]?.kind !== "interruptor") return circ;
  const cmd = (w?.command ?? "").trim();
  const ord = isSequencedModule(m) && w?.order ? String(w.order) : "";
  return `${circ}${cmd}${cmd ? ord : ""}`;
}

/** Identificações dos módulos do ponto (todas as caixas), sem repetir. */
export function assemblyCircuitLabels(a: DeviceAssembly, pointCircuit = ""): string[] {
  const out: string[] = [];
  const add = (mods: ModuleKind[], wiring: (ModuleWiring | null)[] | undefined) =>
    mods.forEach((m, i) => {
      if (!isWiredModule(m)) return;
      const l = moduleCircuitLabel(m, wiring?.[i], pointCircuit);
      if (l && !out.includes(l)) out.push(l);
    });
  add(a.modules, a.wiring);
  for (const e of a.extra ?? []) add(e.modules, e.wiring);
  return out;
}

/**
 * Identificações dos circuitos por caixa, na ordem de `assemblyBoxes` (da mais baixa para a mais
 * alta): na planta, cada altura leva a sua etiqueta; na mesma caixa, separadas por vírgula.
 */
export function boxCircuitLabels(a: DeviceAssembly, heightMm: number, pointCircuit = ""): string[][] {
  const boxes = [{ modules: a.modules, wiring: a.wiring, height: heightMm }, ...(a.extra ?? []).map((e) => ({ modules: e.modules, wiring: e.wiring, height: e.height }))].sort((x, y) => x.height - y.height);
  return boxes.map((b) => {
    const out: string[] = [];
    b.modules.forEach((m, i) => {
      if (!isWiredModule(m)) return;
      const l = moduleCircuitLabel(m, b.wiring?.[i], pointCircuit);
      if (l && !out.includes(l)) out.push(l);
    });
    return out;
  });
}

/** Algum módulo com circuito próprio? */
export const hasModuleWiring = (a: DeviceAssembly) => [a.wiring, ...(a.extra ?? []).map((e) => e.wiring)].some((w) => w?.some((x) => !!(x?.circuit || x?.command)));

/**
 * Próxima ordem livre de um comando (paralelos/intermediários) entre as montagens dadas: o
 * primeiro paralelo é 1, o intermediário 2, o último paralelo 3…
 */
export function nextSwitchOrder(items: { assembly: DeviceAssembly; pointCircuit?: string }[], circuit: string, command: string): number {
  let max = 0;
  for (const { assembly: a, pointCircuit = "" } of items)
    for (const [mods, wiring] of [[a.modules, a.wiring], ...(a.extra ?? []).map((e) => [e.modules, e.wiring] as const)] as const)
      mods.forEach((m, i) => {
        const w = wiring?.[i];
        const circ = (w?.circuit ?? "").trim() || String(pointCircuit).trim();
        if (isSequencedModule(m) && w?.order && circ === circuit.trim() && (w.command ?? "").trim() === command.trim()) max = Math.max(max, w.order);
      });
  return max + 1;
}

/** Caixa adicional do ponto: tamanho, módulos e altura do centro (mm, mesma referência do ponto). */
export interface ExtraBox {
  box: BoxSize;
  modules: ModuleKind[];
  height: number;
  /** Prever o eletroduto entre esta caixa e a vizinha do ponto (padrão: sim). */
  conduit?: boolean;  /** Circuito de cada módulo (mesma ordem de `modules`). */
  wiring?: (ModuleWiring | null)[];
}

/** Caixas do ponto (a principal na altura do ponto e as adicionais), da mais baixa para a mais alta. */
export function assemblyBoxes(a: DeviceAssembly, heightMm: number): { box: BoxSize; modules: ModuleKind[]; height: number; main: boolean }[] {
  return [{ box: a.box, modules: a.modules, height: heightMm, main: true }, ...(a.extra ?? []).map((e) => ({ ...e, main: false }))].sort((x, y) => x.height - y.height);
}

/** Caixa adicional padrão: 4×2 com o primeiro módulo da principal, na altura seguinte livre (baixa → média → alta). */
export function newExtraBox(a: DeviceAssembly, heightMm: number): ExtraBox {
  const used = new Set(assemblyBoxes(a, heightMm).map((b) => heightLevel(b.height)));
  const free = HEIGHT_PRESETS.find((p) => !used.has(p.level)) ?? HEIGHT_PRESETS[HEIGHT_PRESETS.length - 1];
  return { box: "4x2", modules: [a.modules[0] ?? "tomada-10a"], height: free.mm };
}

/** Grau de proteção da montagem à prova de tempo. */
export const WEATHERPROOF_IP = "IP55";
/** Saliência da tampa articulada à frente da placa/condulete (mm). */
export const WEATHERPROOF_DEPTH = 32;

/** Acabamento padrão da parede (mm) entre a alvenaria e a placa. */
export const DEFAULT_WALL_FINISH = 25;

/** Caixa embutida (mm): largura × altura × profundidade (4×2 vertical: 2" de largura e 4" de altura). */
export const embeddedBoxSize = (box: BoxSize): [number, number, number] => (box === "4x2" ? [51, 102, 50] : box === "20x20" ? [200, 200, 120] : [102, 102, 50]);

export const capacity = (box: BoxSize) => (box === "4x2" ? 3 : box === "20x20" ? 1 : 6);
export const slotsUsed = (modules: ModuleKind[]) => modules.reduce((s, m) => s + (MODULES[m]?.slots ?? 1), 0);

/** Caixa embutida 4×2/4×4 ou condulete simples/duplo (aparente). */
export function boxLabel(a: Pick<DeviceAssembly, "install" | "box">): string {
  if (a.box === "20x20") return a.install === "embutida" ? "Caixa 20×20×12 cm embutida" : "Caixa 20×20×12 cm aparente";
  if (a.install === "embutida") return a.box === "4x2" ? "Caixa 4×2 embutida" : "Caixa 4×4 embutida";
  return a.box === "4x2" ? "Condulete simples aparente" : "Condulete duplo aparente";
}

/** Problema da montagem (ou null): módulos demais para a caixa. */
export function assemblyProblem(a: DeviceAssembly): string | null {
  const own = boxProblem(a);
  if (own) return own;
  for (const [i, e] of (a.extra ?? []).entries()) {
    const p = boxProblem({ ...a, box: e.box, modules: e.modules, extra: undefined });
    if (p) return `Caixa ${i + 2}: ${p}`;
  }
  return null;
}

function boxProblem(a: DeviceAssembly): string | null {
  const used = slotsUsed(a.modules);
  if (!a.modules.length) return "Sem módulos.";
  if (used > capacity(a.box)) return `${used} módulos não cabem em ${a.box === "4x2" ? "4×2 / condulete simples (máx. 3)" : a.box === "20x20" ? "caixa 20×20×12 cm (só o ponto de força)" : "4×4 / condulete duplo (máx. 6)"}.`;
  const tel = a.modules.filter(isTelecomModule).length;
  const elet = a.modules.filter((m) => !isTelecomModule(m) && MODULES[m].kind !== "cego").length;
  if (tel && elet) return "Telecom/TV e módulos elétricos devem ficar em caixas separadas.";
  return null;
}

/** Mantém a montagem válida: passa para 4×4 quando os módulos não cabem em 4×2 e corta o excesso de 6. */
export function normalizeAssembly(a: DeviceAssembly): DeviceAssembly {
  let modules = [...a.modules];
  while (slotsUsed(modules) > 6) modules = modules.slice(0, -1);
  const box: BoxSize = a.box === "20x20" && slotsUsed(modules) > 1 ? "4x4" : slotsUsed(modules) > 3 ? "4x4" : a.box;
  return { ...a, box, modules, ...(a.wiring ? { wiring: a.wiring.slice(0, modules.length) } : {}) };
}

/** Dimensões (mm) do ponto montado: largura × profundidade (para fora da parede) × altura. */
export function assemblySize(a: Pick<DeviceAssembly, "install" | "box" | "weatherproof">): [number, number, number] {
  if (a.weatherproof && a.box !== "20x20") {
    const [w, d, h] = assemblySize({ ...a, weatherproof: false });
    return [w + 16, (a.install === "embutida" ? 10 : d) + WEATHERPROOF_DEPTH, h + 16];
  }
  if (a.box === "20x20") return a.install === "embutida" ? [220, 10, 220] : [206, 120, 206];
  if (a.install === "embutida") return a.box === "4x2" ? [75, 10, 120] : [120, 10, 120];
  return a.box === "4x2" ? [70, 55, 130] : [130, 55, 130];
}

const DEFAULT_MODULE: Record<string, ModuleKind> = {
  "tomada-baixa": "tomada-10a",
  "tomada-media": "tomada-10a",
  "tomada-alta": "tomada-10a",
  "interruptor-simples": "int-simples",
  "interruptor-paralelo": "int-paralelo",
  "interruptor-intermediario": "int-intermediario",
  "interruptor-bipolar": "int-bipolar",
  "ponto-forca": "forca",
  "ponto-dados": "dados",
  "ponto-tv": "tv",
};

/** Componentes da biblioteca montados em caixa (tomadas, interruptores, força, telecom e TV de parede). */
export const supportsAssembly = (def: Pick<ComponentDef, "id">) => def.id in DEFAULT_MODULE;

/** Montagem inicial de um componente (null se ele não é montado em caixa). */
export function defaultAssembly(def: ComponentDef): DeviceAssembly | null {
  const m = DEFAULT_MODULE[def.id];
  if (!m) return null;
  return { install: "embutida", box: "4x2", modules: [m] };
}

/** Texto dos módulos: "2× Tomada 2P+T 10 A + Interruptor paralelo (three-way)". */
export function modulesText(modules: ModuleKind[]): string {
  const counts = new Map<ModuleKind, number>();
  for (const m of modules) counts.set(m, (counts.get(m) ?? 0) + 1);
  return [...counts.entries()].map(([m, n]) => `${n > 1 ? `${n}× ` : ""}${MODULES[m].label}`).join(" + ");
}

export const assemblyDescription = (a: DeviceAssembly) =>
  `${modulesText(a.modules)} — ${boxLabel(a)}${(a.extra ?? []).map((e) => ` + ${modulesText(e.modules)} — ${boxLabel({ install: a.install, box: e.box })} (h = ${Math.round(e.height)} mm)`).join("")}${a.weatherproof ? ` — à prova de tempo ${WEATHERPROOF_IP}` : ""}`;

/** Nome do módulo na legenda: singular e plural ("1 tomada 2P+T 10A", "2 tomadas 2P+T 10A"). */
const MODULE_NOUN: Record<ModuleKind, [string, string]> = {
  "tomada-10a": ["tomada 2P+T 10A", "tomadas 2P+T 10A"],
  "tomada-20a": ["tomada 2P+T 20A", "tomadas 2P+T 20A"],
  "int-simples": ["interruptor simples", "interruptores simples"],
  "int-paralelo": ["interruptor paralelo", "interruptores paralelos"],
  "int-intermediario": ["interruptor intermediário", "interruptores intermediários"],
  "int-bipolar": ["interruptor bipolar", "interruptores bipolares"],
  "int-campainha": ["pulsador de campainha", "pulsadores de campainha"],
  forca: ["ponto de força", "pontos de força"],
  dados: ["ponto de dados/telefone RJ45", "pontos de dados/telefone RJ45"],
  tv: ["ponto de TV", "pontos de TV"],
  cego: ["módulo cego", "módulos cegos"],
};

/** Caixa no texto do conjunto: 4x2", 4x4", 20x20x12 cm; aparente (condulete) indicado. */
const boxShort = (install: Install, box: BoxSize) => `${box === "20x20" ? "20x20x12 cm" : `${box}"`}${install === "aparente" ? " aparente (condulete)" : ""}`;

/** Altura no texto do conjunto: baixa/média/alta nas alturas padrão; senão em mm. */
export function heightWord(heightMm: number): string {
  const p = HEIGHT_PRESETS.find((x) => Math.abs(x.mm - heightMm) < 1);
  return p ? p.label.toLowerCase() : `${Math.round(heightMm)} mm`;
}

/** "2 tomadas 2P+T 10A e 1 interruptor simples". */
export function modulesPhrase(modules: ModuleKind[]): string {
  const counts = new Map<ModuleKind, number>();
  for (const m of modules) counts.set(m, (counts.get(m) ?? 0) + 1);
  const parts = [...counts.entries()].map(([m, n]) => `${n} ${MODULE_NOUN[m][n > 1 ? 1 : 0]}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

/**
 * Texto do conjunto na legenda: "Cj. 4x2" com 2 tomadas 2P+T 10A, h = média." Com caixas em
 * outras alturas, uma frase por caixa (da mais baixa para a mais alta).
 */
export function assemblyText(a: DeviceAssembly, heightMm: number): string {
  const boxes = [{ box: a.box, modules: a.modules, height: heightMm }, ...(a.extra ?? [])].sort((x, y) => x.height - y.height);
  // Caixa sem módulos: tampa cega.
  const text = boxes.map((b) => `Cj. ${boxShort(a.install, b.box)} com ${modulesPhrase(b.modules) || "tampa cega"}, h = ${heightWord(b.height)}`).join("; ");
  return `${text}${a.weatherproof ? `, à prova de tempo ${WEATHERPROOF_IP}` : ""}.`;
}

/** Altura do ponto na simbologia: baixa (até 0,60 m), média (até 1,50 m) ou alta. */
export type HeightLevel = "baixa" | "media" | "alta";
export const heightLevel = (heightMm: number): HeightLevel => (heightMm <= 600 ? "baixa" : heightMm <= 1500 ? "media" : "alta");
export const HEIGHT_PRESETS: { level: HeightLevel; label: string; mm: number }[] = [
  { level: "baixa", label: "Baixa", mm: 300 },
  { level: "media", label: "Média", mm: 1100 },
  { level: "alta", label: "Alta", mm: 2000 },
];

/**
 * Componente da biblioteca que representa a caixa (circuito, sistema, etiqueta e IFC): a
 * tomada pela altura, se houver tomada; senão ponto de força, interruptor, dados ou TV.
 */
export function componentForAssembly(a: Pick<DeviceAssembly, "modules">, heightMm: number): string {
  const has = (k: ModuleDef["kind"]) => a.modules.find((m) => MODULES[m].kind === k);
  if (has("tomada")) return `tomada-${heightLevel(heightMm)}`;
  if (has("forca")) return "ponto-forca";
  const sw = has("interruptor");
  if (sw) return sw === "int-paralelo" ? "interruptor-paralelo" : sw === "int-intermediario" ? "interruptor-intermediario" : sw === "int-bipolar" ? "interruptor-bipolar" : "interruptor-simples";
  if (has("dados")) return "ponto-dados";
  if (has("tv")) return "ponto-tv";
  return `tomada-${heightLevel(heightMm)}`;
}

/** Sigla dos interruptores do conjunto: S, S2, S3 (seções), P, I, B, C; combinações com "+". */
export function switchCode(modules: ModuleKind[]): string {
  const sw = modules.filter((m) => MODULES[m].kind === "interruptor");
  if (!sw.length) return "";
  const simples = sw.filter((m) => m === "int-simples").length;
  const parts: string[] = [];
  if (simples) parts.push(simples === 1 ? "S" : `S${simples}`);
  for (const m of sw) if (m !== "int-simples") parts.push(MODULES[m].code);
  return parts.join("+");
}

/** Assinatura (para a legenda): instalação, caixa e módulos. */
export const assemblyKey = (a: DeviceAssembly) =>
  `${a.install}|${a.box}|${a.weatherproof ? "ip" : ""}|${[...a.modules].sort().join(",")}${(a.extra ?? []).map((e) => `|+${e.box}@${heightLevel(e.height)}:${[...e.modules].sort().join(",")}${e.conduit === false ? ":sem-tubo" : ""}`).join("")}`;

/** Quantitativo de caixas e módulos de uma lista de montagens. */
export function deviceMaterials(assemblies: DeviceAssembly[]): { description: string; quantity: number }[] {
  const rows = new Map<string, number>();
  const add = (k: string, n = 1) => rows.set(k, (rows.get(k) ?? 0) + n);
  for (const a0 of assemblies) for (const a of [a0, ...(a0.extra ?? []).map((e) => ({ ...a0, box: e.box, modules: e.modules, extra: undefined }))]) {
    add(boxLabel(a));
    add(
      a.box === "20x20"
        ? `Tampa 20×20 com saída de fio (${a.install})`
        : a.weatherproof
          ? `Suporte e placa à prova de tempo ${WEATHERPROOF_IP} com tampa articulada ${a.box === "4x2" ? "4×2" : "4×4"} (${a.install})`
          : `Suporte e placa ${a.box === "4x2" ? "4×2" : "4×4"} (${a.install})`,
    );
    for (const m of a.modules) add(`Módulo: ${MODULES[m].label}`);
  }
  return [...rows.entries()].map(([description, quantity]) => ({ description, quantity })).sort((x, y) => x.description.localeCompare(y.description, "pt-BR"));
}

/** Corrente do ponto (A) pelos parâmetros: potência (VA) ÷ tensão (V). */
export function pointCurrent(params: Record<string, string | number>): number {
  const va = Number(params["Potência"]);
  const v = Number(params["Tensão"]) || 127;
  return Number.isFinite(va) && va > 0 ? va / v : 0;
}

/** Caixa do ponto de força pela corrente: até 25 A 4×2 (condulete simples), até 50 A 4×4 (duplo); acima, 20×20×12 cm. */
export const powerBoxFor = (currentA: number): BoxSize => (currentA <= 25 + 1e-9 ? "4x2" : currentA <= 50 + 1e-9 ? "4x4" : "20x20");

/** Ponto de força sozinho na caixa: a caixa segue a corrente; os demais conjuntos não mudam. */
export function applyPowerBox(a: DeviceAssembly, currentA: number): DeviceAssembly {
  const only = a.modules.length > 0 && a.modules.every((m) => m === "forca");
  if (!only) return a;
  const box = powerBoxFor(currentA);
  return box === a.box ? a : { ...a, box, modules: ["forca"] };
}
