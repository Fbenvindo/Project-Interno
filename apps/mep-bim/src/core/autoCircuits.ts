// Circuitação automática: agrupa os pontos sem circuito em circuitos de até `limitA` (8 A por
// padrão) na tensão do circuito, sem misturar iluminação, TUG e TUE, nem zonas diferentes
// (área seca, molhada e externa). Ambientes inteiros no mesmo circuito; só se divide um ambiente
// que sozinho passa do limite. TUG pela NBR 5410 (9.5.2.2): 600 VA nas três primeiras tomadas
// de banheiros, cozinhas, copas, áreas de serviço, lavanderias e afins, 100 VA nas demais.
import { COMPONENT_BY_ID } from "./library";
import {
  panelSystem,
  pointPowerVA,
  type CircuitType,
  type PanelSystem,
} from "./circuits";
import type { PlacedPoint } from "./points";
import type { P2 } from "./plan/section";
import { spaceAt, spaceLabel, type Space } from "./spaces";
import type { Vec3 } from "./types";

export type SpaceZone = "seca" | "molhada" | "externa";

export const ZONE_LABEL: Record<SpaceZone, string> = {
  seca: "Área seca",
  molhada: "Área molhada",
  externa: "Área externa",
};

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const EXTERNA =
  /varanda|sacada|terraco|jardim|quintal|fachada|estacionamento|extern|piscina|deck|playground|calcada|patio|pergolado|rampa|acesso descoberto|descobert/;
const MOLHADA =
  /banh|\bwc\b|lavabo|sanit|cozinha|copa|servico|lavanderia|vestiario|\bdml\b|limpeza|churrasq|gourmet|ducha|chuveiro|lava.?pes|area tecnica molhada/;

/** Zona pelo nome do ambiente (varanda e terraço são externos, mesmo cobertos). */
export function zoneFromName(name: string): SpaceZone {
  const n = norm(name);
  if (EXTERNA.test(n)) return "externa";
  if (MOLHADA.test(n)) return "molhada";
  return "seca";
}

export const spaceZone = (
  s: Space,
  overrides?: Record<string, SpaceZone>,
): SpaceZone =>
  overrides?.[s.globalId] ?? zoneFromName(`${s.number} ${s.name}`);

/** Tipo do ponto para a circuitação. */
export function pointCircuitType(p: PlacedPoint): CircuitType {
  const d = COMPONENT_BY_ID[p.componentId];
  if (!d) return "outro";
  if (
    d.group === "Iluminação" ||
    d.ifcType === "IFCSWITCHINGDEVICE" ||
    d.ifcType === "IFCLIGHTFIXTURE" ||
    d.ifcType === "IFCLAMP"
  )
    return "iluminacao";
  const mods = p.assembly?.modules ?? [];
  if (mods.some((m) => m.startsWith("int-"))) return "iluminacao";
  if (
    d.ifcType === "IFCOUTLET" &&
    !mods.includes("forca") &&
    d.id !== "ponto-forca" &&
    d.id !== "tomada-industrial" &&
    pointPowerVA(p, 0.92) < 1000
  )
    return "tug";
  return "tue";
}

export interface AutoOptions {
  /** Corrente máxima por circuito (A). */
  limitA: number;
  /** Aplica a potência mínima da NBR 5410 às TUG (o maior entre a informada e a da norma). */
  nbrPower: boolean;
  powerFactor: number;
}

export const AUTO_DEFAULTS: AutoOptions = {
  limitA: 8,
  nbrPower: true,
  powerFactor: 0.92,
};

export interface AutoPanel {
  guid: string;
  tag: string;
  position: Vec3;
  storey: string | null;
  system: PanelSystem;
}

export interface ProposedCircuit {
  panel: string;
  type: CircuitType;
  zone: SpaceZone;
  poles: 1 | 2;
  points: number[];
  powerVA: number;
  currentA: number;
  rooms: string[];
  /** Ponto que sozinho passa do limite (circuito exclusivo). */
  over?: boolean;
}

export interface AutoResult {
  circuits: ProposedCircuit[];
  /** Potência (VA) a gravar nos pontos (TUG pela NBR 5410), quando muda. */
  power: Map<number, number>;
  /** Pontos sem quadro (nenhum quadro locado). */
  orphans: number[];
  /** Tomadas em área externa sem a tampa à prova de tempo (IP55). */
  weatherproof: number[];
}

interface Unit {
  pts: PlacedPoint[];
  va: number;
  c: P2;
  room: string;
}

const dist2 = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Ordena por vizinho mais próximo a partir de `start`. */
function chain<T>(items: T[], at: (t: T) => P2, start: P2): T[] {
  const left = [...items];
  const out: T[] = [];
  let cur = start;
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++)
      if (dist2(at(left[i]), cur) < dist2(at(left[bi]), cur)) bi = i;
    const [t] = left.splice(bi, 1);
    out.push(t);
    cur = at(t);
  }
  return out;
}

/** Quadro que atende o ponto: o mais próximo no mesmo pavimento; sem quadro no pavimento, o mais próximo. */
export function panelFor(
  p: PlacedPoint,
  panels: AutoPanel[],
): AutoPanel | null {
  const same = panels.filter((q) => q.storey === p.storey);
  const pool = same.length ? same : panels;
  let best: AutoPanel | null = null;
  let bd = Infinity;
  for (const q of pool) {
    const d = Math.hypot(
      q.position[0] - p.position[0],
      (q.position[1] - p.position[1]) * 3,
      q.position[2] - p.position[2],
    );
    if (d < bd) ((bd = d), (best = q));
  }
  return best;
}

/**
 * Proposta de circuitos para `points` (os pontos a circuitar). `panels`: quadros que podem
 * atender (um só quando a escolha é por quadro). `toPlan` leva a cena à planta dos ambientes.
 */
export function proposeCircuits(
  points: PlacedPoint[],
  panels: AutoPanel[],
  spaces: Space[],
  toPlan: (v: Vec3) => P2,
  zones: Record<string, SpaceZone> | undefined,
  opts: AutoOptions = AUTO_DEFAULTS,
): AutoResult {
  const power = new Map<number, number>();
  const orphans: number[] = [];
  const out: ProposedCircuit[] = [];
  const weatherproof = points
    .filter(
      (p) =>
        p.assembly &&
        p.assembly.box !== "20x20" &&
        !p.assembly.weatherproof &&
        p.assembly.modules.some((m) => m.startsWith("tomada") || m === "forca"),
    )
    .map((p) => p.id);
  if (!panels.length)
    return {
      circuits: [],
      power,
      orphans: points.map((p) => p.id),
      weatherproof: [],
    };
  const hasSpaces = spaces.length > 0;
  const info = points.map((p) => {
    const s = hasSpaces ? spaceAt(spaces, toPlan, p.position) : null;
    // Fora de qualquer ambiente (com ambientes no modelo): área externa.
    const zone: SpaceZone = s
      ? spaceZone(s, zones)
      : hasSpaces
        ? "externa"
        : "seca";
    return {
      p,
      s,
      zone,
      type: pointCircuitType(p),
      panel: panelFor(p, panels),
    };
  });

  // Potência das TUG pela NBR 5410: 600 VA nas três primeiras de cada ambiente molhado.
  const vaOf = new Map<number, number>();
  const tugBySpace = new Map<string, typeof info>();
  for (const it of info) {
    vaOf.set(it.p.id, pointPowerVA(it.p, opts.powerFactor));
    if (it.type === "tug" && opts.nbrPower) {
      const k = it.s?.globalId ?? `#${it.p.id}`;
      tugBySpace.set(k, [...(tugBySpace.get(k) ?? []), it]);
    }
  }
  for (const list of tugBySpace.values()) {
    const wet = list[0].s
      ? zoneFromName(`${list[0].s.number} ${list[0].s.name}`) === "molhada" ||
        list[0].zone === "molhada"
      : false;
    // As três primeiras na ordem em que foram locadas.
    list.forEach((it, i) => {
      const min = wet && i < 3 ? 600 : 100;
      const cur = vaOf.get(it.p.id) ?? 0;
      if (cur < min) {
        vaOf.set(it.p.id, min);
        // Tomadas guardam a potência em VA.
        power.set(it.p.id, min);
      }
    });
  }

  // Grupos: quadro + tipo + zona + polos.
  const groups = new Map<
    string,
    {
      panel: AutoPanel;
      type: CircuitType;
      zone: SpaceZone;
      poles: 1 | 2;
      items: typeof info;
    }
  >();
  for (const it of info) {
    if (!it.panel) {
      orphans.push(it.p.id);
      continue;
    }
    const sys = it.panel.system;
    const v = Number(it.p.params["Tensão"]);
    const poles: 1 | 2 =
      it.type === "tue" && sys.vFF !== sys.vFN && Math.abs(v - sys.vFF) < 1
        ? 2
        : 1;
    const k = `${it.panel.guid}|${it.type}|${it.zone}|${poles}`;
    const g = groups.get(k) ?? {
      panel: it.panel,
      type: it.type,
      zone: it.zone,
      poles,
      items: [],
    };
    g.items.push(it);
    groups.set(k, g);
  }

  const order: CircuitType[] = ["iluminacao", "tug", "tue", "outro"];
  const zoneOrder: SpaceZone[] = ["seca", "molhada", "externa"];
  const sorted = [...groups.values()].sort(
    (a, b) =>
      order.indexOf(a.type) - order.indexOf(b.type) ||
      zoneOrder.indexOf(a.zone) - zoneOrder.indexOf(b.zone) ||
      a.panel.tag.localeCompare(b.panel.tag),
  );
  for (const g of sorted) {
    const V = g.poles === 2 ? g.panel.system.vFF : g.panel.system.vFN;
    const maxVA = opts.limitA * V;
    const origin = toPlan(g.panel.position);
    // Unidades: ambiente inteiro; ambiente acima do limite é dividido em partes que cabem.
    const bySpace = new Map<string, typeof info>();
    for (const it of g.items) {
      const k = it.s?.globalId ?? "";
      bySpace.set(k, [...(bySpace.get(k) ?? []), it]);
    }
    const units: Unit[] = [];
    for (const [k, list] of bySpace) {
      const room = list[0].s ? spaceLabel(list[0].s) : ZONE_LABEL[g.zone];
      // Fora de ambientes: cada ponto é uma unidade (agrupados por vizinhança).
      const parts: (typeof info)[] = k === "" ? list.map((x) => [x]) : [list];
      for (const part of parts) {
        const total = part.reduce((s, x) => s + (vaOf.get(x.p.id) ?? 0), 0);
        if (total <= maxVA + 1e-9 || part.length === 1) {
          units.push({
            pts: part.map((x) => x.p),
            va: total,
            c: centroid(part.map((x) => toPlan(x.p.position))),
            room,
          });
          continue;
        }
        let cur: PlacedPoint[] = [];
        let va = 0;
        for (const x of chain(part, (y) => toPlan(y.p.position), origin)) {
          const a = vaOf.get(x.p.id) ?? 0;
          if (cur.length && va + a > maxVA + 1e-9) {
            units.push({
              pts: cur,
              va,
              c: centroid(cur.map((q) => toPlan(q.position))),
              room,
            });
            cur = [];
            va = 0;
          }
          cur.push(x.p);
          va += a;
        }
        if (cur.length)
          units.push({
            pts: cur,
            va,
            c: centroid(cur.map((q) => toPlan(q.position))),
            room,
          });
      }
    }
    // Encadeia as unidades a partir do quadro e enche cada circuito até o limite.
    let open: ProposedCircuit | null = null;
    const close = () => {
      if (open) out.push(open);
      open = null;
    };
    for (const u of chain(units, (x) => x.c, origin)) {
      if (open && (open as ProposedCircuit).powerVA + u.va > maxVA + 1e-9)
        close();
      if (!open)
        open = {
          panel: g.panel.guid,
          type: g.type,
          zone: g.zone,
          poles: g.poles,
          points: [],
          powerVA: 0,
          currentA: 0,
          rooms: [],
        };
      const o: ProposedCircuit = open;
      o.points.push(...u.pts.map((p) => p.id));
      o.powerVA += u.va;
      o.currentA = o.powerVA / V;
      if (!o.rooms.includes(u.room)) o.rooms.push(u.room);
      if (o.currentA > opts.limitA + 1e-9) {
        o.over = true;
        close();
      }
    }
    close();
  }
  const externalIds = new Set(
    info.filter((it) => it.zone === "externa").map((it) => it.p.id),
  );
  return {
    circuits: out,
    power,
    orphans,
    weatherproof: weatherproof.filter((id) => externalIds.has(id)),
  };
}

function centroid(ps: P2[]): P2 {
  if (!ps.length) return [0, 0];
  return [
    ps.reduce((s, p) => s + p[0], 0) / ps.length,
    ps.reduce((s, p) => s + p[1], 0) / ps.length,
  ];
}

/** Descrição do circuito: "Iluminação — Sala, Circulação (área seca)". */
export function proposedDescription(c: ProposedCircuit): string {
  const t =
    c.type === "iluminacao"
      ? "Iluminação"
      : c.type === "tug"
        ? "Tomadas"
        : c.type === "tue"
          ? "Uso específico"
          : "Outros";
  return `${t} — ${c.rooms.join(", ")}${c.zone !== "seca" && !c.rooms.every((r) => r === ZONE_LABEL[c.zone]) ? ` (${ZONE_LABEL[c.zone].toLowerCase()})` : ""}`;
}

export const autoPanelOf = (p: PlacedPoint): AutoPanel => ({
  guid: p.guid,
  tag: p.tag,
  position: p.position,
  storey: p.storey,
  system: panelSystem(p.params.Sistema),
});
