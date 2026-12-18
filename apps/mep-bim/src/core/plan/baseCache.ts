// Desenho-base das plantas (o modelo IFC cortado, sem as instalações), guardado pelo conteúdo:
// a chave é calculada a partir das peças (dados e malhas) e dos parâmetros da vista. Enquanto o
// IFC não muda, a planta vem pronta (da memória ou do disco); quando o IFC é atualizado, as
// peças mudam, a chave muda e a planta é refeita. O armazenamento em disco é ligado pela
// interface (setBaseBackend); sem ele, o cache fica só na memória.
import type { TriangleMesh } from "../obb";
import type { ElementInfo } from "../types";
import type { PlanDrawing } from "./drawing";
import { buildPlan, type PlanInput } from "./build";
import { floorGroups } from "../floors";

/** Gravação em disco (IndexedDB na interface). */
export interface BaseBackend {
  save(group: string, key: string, drawing: PlanDrawing): void;
}

let backend: BaseBackend | null = null;
/** Grupo das plantas gravadas agora (versão do app + modelo aberto). */
let group = "";
/** Plantas na memória, da usada há mais tempo para a mais recente. */
const mem = new Map<string, PlanDrawing>();
export const BASE_MEMORY_MAX = 48;

export function setBaseBackend(b: BaseBackend | null) {
  backend = b;
}

export function setBaseGroup(g: string) {
  group = g;
}

/** Plantas lidas do disco ao abrir o modelo. */
export function primeBases(entries: [string, PlanDrawing][]) {
  for (const [k, d] of entries) remember(k, d);
}

export function clearBaseMemory() {
  mem.clear();
}

export function baseMemorySize() {
  return mem.size;
}

function remember(key: string, d: PlanDrawing) {
  mem.delete(key);
  mem.set(key, d);
  while (mem.size > BASE_MEMORY_MAX)
    mem.delete(mem.keys().next().value as string);
}

// ---- Hash (FNV-1a, duas sementes = 64 bits) ------------------------------------------------

class Hasher {
  private a = 0x811c9dc5;
  private b = 0x01000193 ^ 0x5bd1e995;
  word(x: number) {
    this.a = Math.imul(this.a ^ (x >>> 0), 0x01000193);
    this.b = Math.imul(this.b ^ (x >>> 0), 0x5bd1e995);
    this.b ^= this.b >>> 15;
  }
  words(v: Uint32Array) {
    let a = this.a;
    let b = this.b;
    for (let i = 0; i < v.length; i++) {
      a = Math.imul(a ^ v[i], 0x01000193);
      b = Math.imul(b ^ v[i], 0x5bd1e995);
      b ^= b >>> 15;
    }
    this.a = a;
    this.b = b;
  }
  text(s: string) {
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    this.word(s.length);
  }
  hex() {
    return (
      (this.a >>> 0).toString(16).padStart(8, "0") +
      (this.b >>> 0).toString(16).padStart(8, "0")
    );
  }
}

const meshHashes = new WeakMap<TriangleMesh, string>();
const infoHashes = new WeakMap<ElementInfo, string>();
const jsonHashes = new WeakMap<object, string>();

/** Hash da malha (posições e triângulos), uma vez por malha. */
export function meshHash(m: TriangleMesh): string {
  let h = meshHashes.get(m);
  if (h) return h;
  const H = new Hasher();
  const p = m.positions;
  H.words(new Uint32Array(p.buffer, p.byteOffset, p.length));
  H.word(p.length);
  H.words(
    m.indices instanceof Uint32Array ? m.indices : Uint32Array.from(m.indices),
  );
  h = H.hex();
  meshHashes.set(m, h);
  return h;
}

function infoHash(e: ElementInfo): string {
  let h = infoHashes.get(e);
  if (!h) {
    const H = new Hasher();
    H.text(JSON.stringify(e));
    infoHashes.set(e, (h = H.hex()));
  }
  return h;
}

function jsonHash(o: object | undefined | null): string {
  if (!o) return "-";
  let h = jsonHashes.get(o);
  if (!h) {
    const H = new Hasher();
    H.text(JSON.stringify(o));
    jsonHashes.set(o, (h = H.hex()));
  }
  return h;
}

/** Impressão digital de um conjunto de peças (dados e malhas), na ordem dada. */
export function elementsHash(
  elements: ElementInfo[],
  meshes: Map<number, TriangleMesh>,
): string {
  const H = new Hasher();
  for (const e of elements) {
    H.text(infoHash(e));
    const m = meshes.get(e.expressID);
    H.text(m ? meshHash(m) : "-");
  }
  H.word(elements.length);
  return H.hex();
}

/** Chave do desenho-base: as peças, o sistema de coordenadas, os pavimentos e os parâmetros da vista. */
export function planBaseKey(input: PlanInput): string {
  const H = new Hasher();
  H.text(elementsHash(input.elements, input.meshes));
  H.text(jsonHash(input.storeyLevels));
  // Agrupamento dos níveis em pavimentos (ajustável pelo usuário).
  H.text(JSON.stringify(floorGroups(input.storeyLevels)));
  H.text(jsonHash(input.spaces ?? null));
  // Sistema de coordenadas: pela conversão de três pontos (cobre origem, rotação e escala).
  for (const v of [
    [0, 0, 0],
    [1000, 0, 0],
    [0, 1000, 1000],
  ] as [number, number, number][])
    H.text(
      input.cs
        .worldToIfc(v)
        .map((x) => x.toFixed(6))
        .join(","),
    );
  H.text(
    JSON.stringify({
      storey: input.storey,
      cutHeight: input.cutHeight,
      scale: input.scale,
      disciplines: [...input.disciplines].sort(),
      labels: input.labels,
      beams: input.beams ?? null,
      range: input.range ?? null,
      doors: input.doors ?? null,
      roomLabels: input.roomLabels ?? true,
    }),
  );
  return H.hex();
}

/** Só o modelo (sem instalações, anotações nem eixos): é o que pode ser guardado. */
function isBaseOnly(input: PlanInput): boolean {
  return (
    !input.points.length &&
    !input.runs.length &&
    !input.boxes?.length &&
    !input.drafts?.length &&
    !input.grids?.length &&
    !input.clearance &&
    input.roomLabels === false
  );
}

/** O modelo cortado desta entrada já está pronto na memória? */
export function hasBase(input: PlanInput): boolean {
  return isBaseOnly(input) && mem.has(planBaseKey(input));
}

/**
 * Planta do modelo cortado: da memória, do disco (lida ao abrir o modelo) ou calculada e então
 * guardada. Entradas com instalações são sempre calculadas.
 */
export function cachedBuildPlan(input: PlanInput): PlanDrawing {
  if (!isBaseOnly(input) || !input.elements.length) return buildPlan(input);
  const key = planBaseKey(input);
  const hit = mem.get(key);
  if (hit) {
    remember(key, hit);
    return hit;
  }
  const d = buildPlan(input);
  remember(key, d);
  backend?.save(group, key, d);
  return d;
}
