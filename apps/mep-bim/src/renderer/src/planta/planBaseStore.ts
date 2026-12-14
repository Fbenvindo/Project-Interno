// Plantas do modelo (IFC cortado) guardadas no IndexedDB deste computador. Cada registro é de
// um grupo (versão do app + impressão digital do modelo): ao abrir o modelo, as plantas do grupo
// são lidas de volta e as vistas abrem sem recortar o IFC de novo. Se o IFC for atualizado, a
// impressão digital muda e as plantas são refeitas (as antigas saem com o tempo).
import type { PlanDrawing } from "../../../core/plan/drawing";
import {
  clearBaseMemory,
  elementsHash,
  primeBases,
  setBaseBackend,
  setBaseGroup,
} from "../../../core/plan/baseCache";
import type { TriangleMesh } from "../../../core/obb";
import type { ElementInfo } from "../../../core/types";

const DB = "smarteasybim-plantas";
const META = "indice";
const DATA = "dados";
/** Plantas lidas de volta por modelo e guardadas no total (as usadas há mais tempo saem). */
const PER_GROUP = 40;
const TOTAL = 240;

/** Muda a cada versão do app: plantas desenhadas por outra versão não são usadas. */
declare const __BUILD_ID__: string | undefined;
const BUILD = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";

interface Meta {
  key: string;
  group: string;
  usedAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const m = req.result.createObjectStore(META, { keyPath: "key" });
      m.createIndex("group", "group");
      req.result.createObjectStore(DATA);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const db = () =>
  (dbPromise ??= open().catch((e) => ((dbPromise = null), Promise.reject(e))));

/** Gravações em fila, uma de cada vez, sem atrapalhar a interface. */
let queue = Promise.resolve();
let sinceEvict = 0;

async function save(group: string, key: string, drawing: PlanDrawing) {
  const d = await db();
  const tx = d.transaction([META, DATA], "readwrite");
  tx.objectStore(DATA).put(drawing, key);
  tx.objectStore(META).put({ key, group, usedAt: Date.now() } satisfies Meta);
  await done(tx);
  if (++sinceEvict >= 10) {
    sinceEvict = 0;
    await evict(d);
  }
}

async function evict(d: IDBDatabase) {
  const tx = d.transaction([META, DATA], "readwrite");
  const all = (await request(tx.objectStore(META).getAll())) as Meta[];
  if (all.length > TOTAL) {
    all.sort((a, b) => a.usedAt - b.usedAt);
    for (const m of all.slice(0, all.length - TOTAL)) {
      tx.objectStore(META).delete(m.key);
      tx.objectStore(DATA).delete(m.key);
    }
  }
  await done(tx);
}

/** Liga (ou desliga) a gravação das plantas em disco. */
export function enablePlanBaseStore(on: boolean) {
  setBaseBackend(
    on
      ? {
          save: (group, key, drawing) => {
            if (!group) return;
            queue = queue
              .then(() => save(group, key, drawing))
              .catch((e) =>
                console.warn("Plantas guardadas indisponíveis:", e),
              );
          },
        }
      : null,
  );
}

/**
 * Ao abrir um modelo: calcula a impressão digital (peças e malhas) e lê as plantas guardadas
 * dele. Devolve quantas plantas vieram do disco.
 */
export async function loadPlanBases(
  elements: ElementInfo[],
  meshes: { expressID: number }[],
): Promise<number> {
  const byId = new Map(
    meshes.map((m) => [m.expressID, m as unknown as TriangleMesh]),
  );
  const group = `${BUILD}:${elementsHash(elements, byId)}`;
  setBaseGroup(group);
  try {
    const d = await db();
    const tx = d.transaction([META, DATA], "readwrite");
    const metas = (
      (await request(
        tx.objectStore(META).index("group").getAll(group),
      )) as Meta[]
    )
      .sort((a, b) => a.usedAt - b.usedAt)
      .slice(-PER_GROUP);
    const entries: [string, PlanDrawing][] = [];
    for (const m of metas) {
      const v = (await request(tx.objectStore(DATA).get(m.key))) as
        | PlanDrawing
        | undefined;
      if (v) entries.push([m.key, v]);
    }
    const now = Date.now();
    for (const m of metas) tx.objectStore(META).put({ ...m, usedAt: now });
    await done(tx);
    primeBases(entries);
    return entries.length;
  } catch (e) {
    console.warn("Plantas guardadas indisponíveis:", e);
    return 0;
  }
}

/** Apaga as plantas guardadas (junto com o cache de modelos). */
export async function clearPlanBases() {
  clearBaseMemory();
  try {
    const d = await db();
    const tx = d.transaction([META, DATA], "readwrite");
    tx.objectStore(META).clear();
    tx.objectStore(DATA).clear();
    await done(tx);
  } catch (e) {
    console.warn("Plantas guardadas indisponíveis:", e);
  }
}
