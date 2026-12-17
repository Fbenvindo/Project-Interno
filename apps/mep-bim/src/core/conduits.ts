// Regras de eletrodutos: forma de instalação (piso, laje ou aparente no teto),
// eletrodutos flexíveis × rígidos, caixas de passagem (comprimento e curvas entre
// caixas) e tipo e dimensão das caixas.
// Coordenadas da cena: metros, Y para cima.
import { COMPONENT_BY_ID } from "./library";
import { boxExit, embeddedBox, pointSize, storeyAt, trimAtBoxes, type PlacedPoint, type StoreyLevel } from "./points";
import { closestOnSegment, derivedGuid, diagonalPath, distance, distanceAlongRun, perpendicularPath, pointAlongRun, RUN_TYPE_BY_ID, runSegments, simplify, storeyProbeY, type Run, type RunSize, type RunType } from "./runs";
import type { ElementInfo, PropertyGroup, Vec3 } from "./types";

// ---- Instalação ---------------------------------------------------------------------------

/**
 * Formas de instalação da infraestrutura:
 * piso — embutido no piso (contrapiso); canaleta — em canaleta (de piso ou perimetral na parede);
 * alvenaria — embutido na alvenaria; alvenaria-aparente — aparente fixado na alvenaria;
 * entreforro — aparente no entreforro; laje-aparente — aparente fixado sob a laje; laje — embutido na laje.
 */
export type InstallMode = "piso" | "canaleta" | "alvenaria" | "alvenaria-aparente" | "entreforro" | "laje-aparente" | "laje" | "livre";

/** Formas de instalação dos eletrodutos (a altura livre, informada pelo usuário, vale para todas as redes). */
export const INSTALL_MODES: InstallMode[] = ["piso", "canaleta", "alvenaria", "alvenaria-aparente", "entreforro", "laje-aparente", "laje"];

export interface ConduitInstall {
  mode: InstallMode;
  /** Piso: rede externa (caixas em alvenaria). */
  external?: boolean;
  /** Caixas de teto e piso: tubos lado a lado na horizontal (padrão) ou na vertical. */
  layout?: "horizontal" | "vertical";
  /** Caixas em alvenaria: tubos por linha (horizontal) e por coluna (vertical). */
  matrix?: { cols: number; rows: number };
  /** Piso interno com tubos acima de 1": caixa em alvenaria (padrão) ou caixa na parede. */
  floorLarge?: "alvenaria" | "parede";
  /** Altura livre: eixo acima do piso (m), informada pelo usuário. */
  height?: number;
  /** Caixas de piso em alvenaria: em jardim (tampa de concreto, padrão) ou em rua (tampa de ferro fundido). */
  lid?: "jardim" | "rua";
}

export const INSTALL_LABEL: Record<InstallMode, string> = {
  piso: "embutido no piso",
  canaleta: "em canaleta",
  alvenaria: "embutido na alvenaria",
  "alvenaria-aparente": "aparente na alvenaria",
  entreforro: "aparente no entreforro",
  "laje-aparente": "aparente na laje",
  laje: "embutido na laje",
  livre: "altura livre (informada)",
};

/** Onde fica a instalação (para o pavimento e para o estilo na planta). */
export const INSTALL_ZONE: Record<InstallMode, "piso" | "parede" | "teto"> = {
  piso: "piso",
  canaleta: "piso",
  alvenaria: "parede",
  "alvenaria-aparente": "parede",
  entreforro: "teto",
  "laje-aparente": "teto",
  laje: "teto",
  livre: "teto",
};

/** Instalações aparentes (eletroduto rígido, caixas de sobrepor ou conduletes). */
export const isApparent = (m: InstallMode | undefined) => m === "alvenaria-aparente" || m === "entreforro" || m === "laje-aparente";

export const DEFAULT_INSTALL: ConduitInstall = { mode: "laje", layout: "horizontal" };

/** Instalações de arquivos antigos ("aparente" com referência laje/entreforro). */
export function normalizeInstall(raw: unknown): ConduitInstall | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Omit<ConduitInstall, "mode"> & { mode: string; apparentRef?: string };
  if (r.mode === "aparente") {
    const { apparentRef, ...rest } = r;
    return { ...rest, mode: apparentRef === "entreforro" ? "entreforro" : "laje-aparente" };
  }
  return [...INSTALL_MODES, "livre"].includes(r.mode as InstallMode) ? (r as ConduitInstall) : undefined;
}

/** Eletrodutos (segmentos de eletroduto, não eletrocalhas). */
export const isConduitType = (t: RunType) => t.segmentType === "IFCCABLECARRIERSEGMENT" && t.segmentPredefined === "CONDUITSEGMENT";
export const isConduitRun = (r: Run) => isConduitType(RUN_TYPE_BY_ID[r.typeId]);

/** Flexíveis (PVC/PEAD corrugado) só embutidos ou em canaleta; aparente exige rígido. Demais redes: as formas da família. */
export function typeAllowed(t: RunType, mode: InstallMode): boolean {
  if (!isConduitType(t)) return allowedModes(t).includes(mode);
  return isApparent(mode) ? !t.flexible : true;
}

/**
 * Eletroduto pela forma de instalação (elétrica):
 * - entreforro (aparente sobre o forro): rígido de PVC;
 * - aparente sem forro ou na alvenaria: aço galvanizado eletrolítico (interno) ou a fogo (externo);
 * - embutido na alvenaria: corrugado PVC amarelo; na laje: corrugado reforçado laranja;
 * - piso: corrugado reforçado (interno) ou PEAD (externo/enterrado).
 * Null: a forma não define o material (canaleta, altura livre).
 */
export function conduitTypeFor(mode: InstallMode, external = false): string | null {
  switch (mode) {
    case "entreforro":
      return "eletroduto-pvc";
    case "laje-aparente":
    case "alvenaria-aparente":
      return external ? "eletroduto-aco" : "eletroduto-aco-eletrolitico";
    case "alvenaria":
      return "eletroduto-flexivel";
    case "laje":
      return "eletroduto-flexivel-reforcado";
    case "piso":
      return external ? "eletroduto-pead" : "eletroduto-flexivel-reforcado";
    default:
      return null;
  }
}
/** Bitola do tipo mais próxima de um diâmetro (mm), ao trocar o material. */
export function nearestSize(t: RunType, width: number) {
  return t.sizes.reduce((best, s) => (Math.abs(s.width - width) < Math.abs(best.width - width) ? s : best), t.sizes[0]);
}

// ---- Regras por família de rede --------------------------------------------------------------

/** Família de regras: elétrica e sistemas (eletrodutos, eletrocalhas), hidráulica/incêndio/gás e ar condicionado. */
export type RunFamily = "eletrica" | "hidraulica" | "hvac";
export const familyOf = (t: RunType): RunFamily => (t.discipline === "eletrica" || t.discipline === "telecom" ? "eletrica" : t.discipline === "hvac" ? "hvac" : "hidraulica");
/** Esgoto e águas pluviais (mais fundos na terra). */
const isGravity = (t: RunType) => t.systemType === "SEWAGE" || t.systemType === "STORMWATER";

/**
 * Formas de instalação de cada rede. Nada fica "solto" no meio do pavimento: a altura vem da
 * forma de instalação, a não ser que o usuário escolha a altura livre.
 * - Eletrodutos: as sete formas; eletrocalhas: aparentes (teto, entreforro, parede).
 * - Hidráulica e incêndio: aparente no teto, entreforro, terra, parede; laje só para gás em
 *   cobre (no contrapiso).
 * - Ar condicionado: como a hidráulica, sem rede no piso.
 */
export function allowedModes(t: RunType): InstallMode[] {
  if (isConduitType(t)) return [...INSTALL_MODES, "livre"];
  const f = familyOf(t);
  if (f === "eletrica") return ["laje-aparente", "entreforro", "alvenaria-aparente", "livre"];
  if (f === "hvac") return ["laje-aparente", "entreforro", "alvenaria", "livre"];
  return ["laje-aparente", "entreforro", "piso", "alvenaria", ...(t.id === "gas-cobre" ? (["laje"] as InstallMode[]) : []), "livre"];
}

/** Nome da forma de instalação para a rede (tubulações usam termos próprios). */
export function modeLabel(t: RunType, mode: InstallMode): string {
  if (mode === "laje-aparente") return "aparente no teto (sob a laje)";
  if (familyOf(t) !== "eletrica" || !isConduitType(t)) {
    if (mode === "piso") return "embutido no piso (terra ou enchimento)";
    if (mode === "laje") return "no contrapiso (gás em cobre)";
    if (mode === "alvenaria") return "embutido na parede";
    if (mode === "alvenaria-aparente") return "aparente na parede";
  }
  if (mode === "piso") return "embutido no piso (terra)";
  return INSTALL_LABEL[mode];
}

/** Forma de instalação inicial de cada rede. */
export function defaultInstallFor(t: RunType): ConduitInstall {
  return isConduitType(t) ? DEFAULT_INSTALL : { mode: "laje-aparente", layout: "horizontal" };
}

/** Instalação em parede: a altura acompanha as conexões (curvas, caixas pelo centro). */
export const isWallMode = (m: InstallMode) => m === "alvenaria" || m === "alvenaria-aparente" || m === "canaleta";

/** Meia altura da seção (mm): diâmetro/2 ou altura/2 nas retangulares. */
const halfSection = (t: RunType, size: RunSize) => (t.profile === "retangular" ? size.height : size.width) / 2;

/**
 * Cota (Y) do eixo dos trechos horizontais de qualquer rede, pela forma de instalação e pelas
 * medidas do empreendimento. Elétrica: regras dos eletrodutos. Hidráulica/incêndio/gás e ar
 * condicionado: teto com a face superior a 20 cm da laje, terra 60 cm (esgoto e pluvial) ou
 * 30 cm (demais) abaixo do piso, contrapiso (gás em cobre).
 */
export function runElevation(
  t: RunType,
  install: ConduitInstall,
  floorY: number,
  slabUnderside: number,
  size: RunSize,
  settings: InstallSettings = DEFAULT_INSTALL_SETTINGS,
  /** Face inferior da laje de piso, quando há pavimento abaixo (eletrodutos de piso vão embutidos nela). */
  floorSlab?: number | null,
): number {
  const r = halfSection(t, size);
  if (install.mode === "livre") return floorY + (install.height ?? 2.8);
  if (familyOf(t) === "eletrica") return conduitElevation(install, floorY, slabUnderside, r * 2, settings, floorSlab);
  const n = settings.redes;
  switch (install.mode) {
    case "laje-aparente":
      return slabUnderside - ((familyOf(t) === "hvac" ? n.tetoHvac : n.tetoHidraulica) + r) / 1000;
    case "piso":
      // Com pavimento abaixo: embutido no enchimento do piso (como o gás no contrapiso); no
      // térreo ou subsolo, na terra.
      if (floorSlab != null) return floorY - (n.contrapiso + r) / 1000;
      return floorY - ((isGravity(t) ? n.terraEsgoto : n.terra) + r) / 1000;
    case "laje":
      return floorY - (n.contrapiso + r) / 1000;
    default:
      return conduitElevation(install, floorY, slabUnderside, r * 2, settings);
  }
}

/** Afastamento (mm) da face superior da rede à laje no teto, por família (o que o usuário muda vale para as próximas). */
export function ceilingClearance(t: RunType, s: InstallSettings): number {
  const f = familyOf(t);
  return f === "eletrica" ? s.lajeAparente.afastamento : f === "hvac" ? s.redes.tetoHvac : s.redes.tetoHidraulica;
}
export function withCeilingClearance(t: RunType, s: InstallSettings, mm: number): InstallSettings {
  const v = Math.max(0, Math.round(mm));
  const f = familyOf(t);
  if (f === "eletrica") return { ...s, lajeAparente: { ...s.lajeAparente, afastamento: v } };
  return { ...s, redes: { ...s.redes, ...(f === "hvac" ? { tetoHvac: v } : { tetoHidraulica: v }) } };
}

// ---- Medidas do empreendimento ------------------------------------------------------------------

/** Medidas de cada forma de instalação (mm), definidas por empreendimento. */
export interface InstallSettings {
  /**
   * Embutido no piso (terra, pavimento sem nível abaixo): face superior do tubo abaixo do piso
   * acabado, dentro do limite da edificação e fora dela (rede externa). Nos pavimentos com nível
   * abaixo, o eletroduto de piso vai embutido na laje de piso (medida da laje).
   */
  piso: { profundidade: number; externa: number };
  /** Canaleta de piso (eixo abaixo do piso) ou perimetral na parede (altura do eixo e afastamento da face). */
  canaleta: { local: "piso" | "parede"; profundidade: number; altura: number; afastamento: number };
  /** Embutido na alvenaria: altura do eixo dos trechos horizontais e profundidade do eixo a partir da face. */
  alvenaria: { altura: number; profundidade: number };
  /** Aparente na alvenaria: altura do eixo e folga entre o tubo e a face (abraçadeira). */
  alvenariaAparente: { altura: number; afastamento: number };
  /** Entreforro: eixo a uma distância abaixo da laje, ou acima do forro (forro na altura informada). */
  entreforro: { referencia: "laje" | "forro"; distancia: number; forroAltura: number };
  /** Aparente no teto: da face superior do tubo à face inferior da laje. */
  lajeAparente: { afastamento: number };
  /** Embutido na laje: face inferior do tubo acima da face inferior da laje. */
  laje: { profundidade: number };
  /** Hidráulica, incêndio, gás e ar condicionado (mm): face superior abaixo da laje (teto) e abaixo do piso (terra, contrapiso). */
  redes: { tetoHidraulica: number; tetoHvac: number; terraEsgoto: number; terra: number; contrapiso: number };
}

export const DEFAULT_INSTALL_SETTINGS: InstallSettings = {
  piso: { profundidade: 200, externa: 600 },
  canaleta: { local: "piso", profundidade: 40, altura: 300, afastamento: 25 },
  alvenaria: { altura: 300, profundidade: 30 },
  alvenariaAparente: { altura: 300, afastamento: 5 },
  entreforro: { referencia: "laje", distancia: 150, forroAltura: 2600 },
  lajeAparente: { afastamento: 100 },
  laje: { profundidade: 30 },
  redes: { tetoHidraulica: 200, tetoHvac: 200, terraEsgoto: 600, terra: 300, contrapiso: 20 },
};

/** Completa as medidas de um arquivo (campos que faltarem ficam com o padrão). */
export function withInstallDefaults(s: { [K in keyof InstallSettings]?: Partial<InstallSettings[K]> } | null | undefined): InstallSettings {
  const d = DEFAULT_INSTALL_SETTINGS;
  const m = <K extends keyof InstallSettings>(k: K): InstallSettings[K] => ({ ...d[k], ...(s?.[k] ?? {}) });
  // Arquivos antigos: uma só profundidade de piso (600 mm, a de fora da edificação).
  if (s?.piso && s.piso.externa == null && s.piso.profundidade != null) {
    const old = s.piso.profundidade;
    s = { ...s, piso: old === 600 ? { profundidade: d.piso.profundidade, externa: 600 } : { profundidade: old, externa: d.piso.externa } };
  }
  return { piso: m("piso"), canaleta: m("canaleta"), alvenaria: m("alvenaria"), alvenariaAparente: m("alvenariaAparente"), entreforro: m("entreforro"), lajeAparente: m("lajeAparente"), laje: m("laje"), redes: m("redes") };
}

/** Nível (Y) do pavimento logo abaixo do piso floorY (null no mais baixo: térreo ou subsolo sobre o terreno). */
export function levelBelow(levels: StoreyLevel[], floorY: number): number | null {
  // Pares "osso"/"acabado" a poucos centímetros são o mesmo andar.
  const below = levels.filter((l) => l.level < floorY - 1.8).map((l) => l.level);
  return below.length ? Math.max(...below) : null;
}

/** Afastamento do eixo em relação ao piso ou à face da laje, quando embutido (m) — padrão. */
export const EMBED_DEPTH = 0.05;

/**
 * Cota (Y) do eixo do eletroduto horizontal conforme a instalação e as medidas do empreendimento.
 * slabUnderside: face inferior da laje acima; floorY: piso acabado.
 */
export function conduitElevation(install: ConduitInstall, floorY: number, slabUnderside: number, sizeMm: number, settings: InstallSettings = DEFAULT_INSTALL_SETTINGS, floorSlab?: number | null): number {
  const s = settings;
  const r = sizeMm / 2;
  switch (install.mode) {
    case "piso":
      // Pavimento com nível abaixo: embutido na laje de piso (face inferior acima da face inferior da laje).
      if (floorSlab != null) return floorSlab + (s.laje.profundidade + r) / 1000;
      return floorY - ((install.external ? s.piso.externa : s.piso.profundidade) + r) / 1000;
    case "canaleta":
      return s.canaleta.local === "parede" ? floorY + s.canaleta.altura / 1000 : floorY - s.canaleta.profundidade / 1000;
    case "alvenaria":
      return floorY + s.alvenaria.altura / 1000;
    case "alvenaria-aparente":
      return floorY + s.alvenariaAparente.altura / 1000;
    case "entreforro":
      return s.entreforro.referencia === "forro" ? floorY + (s.entreforro.forroAltura + s.entreforro.distancia) / 1000 : slabUnderside - s.entreforro.distancia / 1000;
    case "laje-aparente":
      return slabUnderside - (r + s.lajeAparente.afastamento) / 1000;
    case "laje":
      return slabUnderside + (s.laje.profundidade + r) / 1000;
    case "livre":
      return floorY + (install.height ?? 2.8);
  }
}

/**
 * Deslocamento horizontal do eixo em relação à face da parede (m; positivo = para o ambiente):
 * embutido na alvenaria fica dentro da parede; aparente e canaleta perimetral, fora. null = não é de parede.
 */
export function wallOffset(install: ConduitInstall, sizeMm: number, settings: InstallSettings = DEFAULT_INSTALL_SETTINGS): number | null {
  const r = sizeMm / 2;
  if (install.mode === "alvenaria") return -settings.alvenaria.profundidade / 1000;
  if (install.mode === "alvenaria-aparente") return (r + settings.alvenariaAparente.afastamento) / 1000;
  if (install.mode === "canaleta" && settings.canaleta.local === "parede") return settings.canaleta.afastamento / 1000;
  return null;
}

/** Resumo das medidas de uma instalação (para o traçado e as propriedades). */
export function installSummary(mode: InstallMode, s: InstallSettings = DEFAULT_INSTALL_SETTINGS): string {
  switch (mode) {
    case "piso":
      return `térreo: face superior ${s.piso.profundidade} mm abaixo do piso acabado na edificação e ${s.piso.externa} mm fora dela; com pavimento abaixo, embutido na laje de piso`;
    case "canaleta":
      return s.canaleta.local === "parede" ? `canaleta na parede, eixo a ${s.canaleta.altura} mm do piso` : `canaleta de piso, eixo ${s.canaleta.profundidade} mm abaixo do piso`;
    case "alvenaria":
      return `horizontais a ${s.alvenaria.altura} mm do piso, eixo ${s.alvenaria.profundidade} mm dentro da parede`;
    case "alvenaria-aparente":
      return `a ${s.alvenariaAparente.altura} mm do piso, ${s.alvenariaAparente.afastamento} mm de folga da parede`;
    case "entreforro":
      return s.entreforro.referencia === "forro" ? `${s.entreforro.distancia} mm acima do forro (forro a ${s.entreforro.forroAltura} mm)` : `eixo ${s.entreforro.distancia} mm abaixo da laje`;
    case "laje-aparente":
      return `face superior ${s.lajeAparente.afastamento} mm abaixo da laje`;
    case "laje":
      return `face inferior ${s.laje.profundidade} mm acima da face inferior da laje`;
    case "livre":
      return "na altura informada";
  }
}

/** Resumo da forma de instalação para a rede (eletrodutos e eletrocalhas: medidas da elétrica). */
export function modeSummary(t: RunType, mode: InstallMode, s: InstallSettings = DEFAULT_INSTALL_SETTINGS): string {
  const f = familyOf(t);
  if (f === "eletrica" || mode === "entreforro" || mode === "livre") return installSummary(mode, s);
  const n = s.redes;
  switch (mode) {
    case "laje-aparente":
      return `face superior ${f === "hvac" ? n.tetoHvac : n.tetoHidraulica} mm abaixo da laje`;
    case "piso":
      return `face superior ${isGravity(t) ? n.terraEsgoto : n.terra} mm abaixo do piso acabado`;
    case "laje":
      return `no contrapiso, face superior ${n.contrapiso} mm abaixo do piso acabado`;
    default:
      return "acompanha as conexões (curvas e conexões)";
  }
}

// ---- Bitolas ---------------------------------------------------------------------------------

/** Diâmetro nominal em polegadas (para os limites de 1" e 2"). */
const PVC_INCH: Record<number, number> = { 16: 3 / 8, 20: 0.5, 25: 0.75, 32: 1, 40: 1.25, 50: 1.5, 60: 2, 75: 2.5, 85: 3, 110: 4 };
export function nominalInches(size: RunSize): number {
  const m = size.label.match(/^(\d+)(?:\.(\d+)\/(\d+)|\/(\d+))?"$/);
  if (m) {
    if (m[4]) return Number(m[1]) / Number(m[4]); // 3/4"
    return Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0); // 1.1/4"
  }
  return PVC_INCH[Math.round(size.width)] ?? size.width / 25.4;
}

// ---- Caixas de passagem: onde ---------------------------------------------------------------

export const MAX_STRAIGHT = 15; // m sem caixa
export const PER_CURVE = 3; // m a menos por curva de 90°
export const MAX_CURVES = 2;

/** Comprimento máximo entre caixas com `curves` curvas (equivalentes a 90°). */
export const maxLengthFor = (curves: number) => MAX_STRAIGHT - PER_CURVE * curves;

/** Ângulo de deflexão (graus) no vértice i. */
function deflection(v: Vec3[], i: number): number {
  const a = v[i - 1];
  const b = v[i];
  const c = v[i + 1];
  const d1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const d2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const l1 = Math.hypot(...d1);
  const l2 = Math.hypot(...d2);
  if (l1 < 1e-6 || l2 < 1e-6) return 0;
  const cos = (d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]) / (l1 * l2);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/**
 * Curvas equivalentes a 90° de uma mudança de direção (45° = 0,5). Proporcional ao ângulo, para
 * que um arco do flexível (vários vértices de poucos graus) some como a curva inteira: 90° = 1.
 */
export const curveEquivalent = (deg: number) => (deg < 1 ? 0 : deg / 90);

export interface BoxSite {
  position: Vec3;
  runId: number;
  /** Direção do trecho no local (para orientar a caixa). */
  dir: Vec3;
  reason: "comprimento" | "curvas" | "derivacao" | "extremidade" | "indicada";
}

/**
 * Locais das caixas de passagem de um trecho: a cada vez que o comprimento desde a
 * última caixa passaria do máximo para as curvas acumuladas (15 m, 12 m com 1 curva,
 * 9 m com 2), ou haveria uma 3ª curva. A caixa no vértice absorve a curva.
 * `fixed` são caixas obrigatórias no trecho (derivações); as pontas ligadas a pontos
 * locados já são caixas (tomadas, quadros…).
 */
/** Distância (m) da caixa à curva quando ela não pode ficar no vértice (curva com trecho vertical). */
const BOX_NEAR_CURVE = 0.2;
const isVertical = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-3;

export function boxSitesForRun(run: Run, fixed: Vec3[] = [], freeEnds: { start: boolean; end: boolean } = { start: false, end: false }): BoxSite[] {
  const v = run.vertices;
  const out: BoxSite[] = [];
  if (v.length < 2) return out;
  const dirOf = (a: Vec3, b: Vec3): Vec3 => {
    const l = distance(a, b) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  };
  const push = (position: Vec3, dir: Vec3, reason: BoxSite["reason"]) => {
    if (out.some((o) => distance(o.position, position) < 0.05)) return;
    out.push({ position, runId: run.id, dir, reason });
  };
  if (freeEnds.start) push(v[0], dirOf(v[0], v[1]), "extremidade");
  let acc = 0;
  let curves = 0;
  const eps = 1e-6;
  for (const s of runSegments(run)) {
    const dir = dirOf(s.start, s.end);
    // Caixas obrigatórias ao longo deste segmento, em ordem.
    const stops = fixed
      .map((p) => ({ p, ...closestOnSegment(p, s.start, s.end) }))
      .filter((x) => distance(x.p, x.point) < 0.01 && x.t > 1e-4 && x.t < 1 - 1e-4)
      .sort((a, b) => a.t - b.t)
      .map((x) => x.t * s.length);
    let at = 0; // posição ao longo do segmento
    const pointAt = (d: number): Vec3 => [s.start[0] + dir[0] * d, s.start[1] + dir[1] * d, s.start[2] + dir[2] * d];
    const advance = (to: number) => {
      while (acc + (to - at) > maxLengthFor(curves) + eps) {
        const d = maxLengthFor(curves) - acc;
        if (d <= eps) {
          // Já no limite (por curvas acumuladas): caixa aqui.
          push(pointAt(at), dir, curves > 0 ? "curvas" : "comprimento");
          acc = 0;
          curves = 0;
          continue;
        }
        at += d;
        push(pointAt(at), dir, curves > 0 ? "curvas" : "comprimento");
        acc = 0;
        curves = 0;
      }
      acc += to - at;
      at = to;
    };
    for (const stop of stops) {
      advance(stop);
      push(pointAt(stop), dir, "derivacao");
      acc = 0;
      curves = 0;
    }
    advance(s.length);
    // Curva no fim do segmento (vértice interno).
    const i = s.index + 1;
    if (i < v.length - 1 && fixed.some((p) => distance(p, v[i]) < 0.01)) {
      // Caixa obrigatória no próprio vértice: ela absorve a curva e zera a contagem.
      push(v[i], dir, "derivacao");
      acc = 0;
      curves = 0;
    } else if (i < v.length - 1) {
      const eq = curveEquivalent(deflection(v, i));
      if (eq > 0) {
        // Caixa na curva quando a 3ª curva viria, ou quando o próximo segmento já
        // estouraria o limite com esta curva (melhor a caixa no canto do que no meio).
        const next = distance(v[i], v[i + 1]);
        if (curves + eq > MAX_CURVES + eps || acc + next > maxLengthFor(curves + eq) + eps) {
          // Curva entre horizontal e vertical (subida, descida, desvio): a caixa vai para o trecho
          // horizontal, junto à curva, para o eletroduto entrar e sair pelas laterais (nunca pela
          // face de baixo ou de cima).
          const inVert = isVertical(v[i - 1], v[i]);
          const outVert = isVertical(v[i], v[i + 1]);
          if (inVert !== outVert) {
            if (!inVert) {
              const d = Math.min(BOX_NEAR_CURVE, s.length / 2);
              push([v[i][0] - dir[0] * d, v[i][1] - dir[1] * d, v[i][2] - dir[2] * d], dir, "curvas");
              acc = d;
              curves = eq; // a curva fica logo depois da caixa
            } else {
              const dout = dirOf(v[i], v[i + 1]);
              const d = Math.min(BOX_NEAR_CURVE, next / 2);
              push([v[i][0] + dout[0] * d, v[i][1] + dout[1] * d, v[i][2] + dout[2] * d], dout, "curvas");
              acc = -d; // o próximo segmento já começa com d antes da caixa
              curves = 0;
            }
          } else {
            push(v[i], dir, "curvas");
            acc = 0;
            curves = 0;
          }
        } else curves += eq;
      }
    }
  }
  if (freeEnds.end) push(v[v.length - 1], dirOf(v[v.length - 2], v[v.length - 1]), "extremidade");
  return out;
}

/** Resumo de um trecho entre caixas, para conferência. */
export function longestStretch(run: Run, sites: BoxSite[]): { length: number; curves: number } {
  // Percorre o trecho cortando nas caixas; devolve o pior trecho (maior comprimento).
  const v = run.vertices;
  let best = { length: 0, curves: 0 };
  let acc = 0;
  let curves = 0;
  for (const s of runSegments(run)) {
    const cuts = sites
      .map((b) => ({ b, ...closestOnSegment(b.position, s.start, s.end) }))
      .filter((x) => distance(x.b.position, x.point) < 0.01)
      .sort((a, b) => a.t - b.t);
    let at = 0;
    for (const c of cuts) {
      acc += c.t * s.length - at;
      at = c.t * s.length;
      if (acc > best.length) best = { length: acc, curves };
      acc = 0;
      curves = 0;
    }
    acc += s.length - at;
    const i = s.index + 1;
    if (i < v.length - 1) curves += curveEquivalent(deflection(v, i));
  }
  if (acc > best.length) best = { length: acc, curves };
  return best;
}

// ---- Caixas de passagem: tipo e dimensão -----------------------------------------------------

export type BoxKind = "octogonal-pvc" | "ferro-fundido" | "alvenaria" | "pvc-sobrepor" | "condulete" | "metalica" | "parede" | "pvc-embutir" | "embutir-parede";

export const BOX_LABEL: Record<BoxKind, string> = {
  "octogonal-pvc": "Caixa octogonal PVC 4×4\" (laje)",
  "ferro-fundido": "Caixa de ferro fundido 4×4\" (piso)",
  alvenaria: "Caixa de passagem em alvenaria",
  "pvc-sobrepor": "Caixa de passagem PVC de sobrepor",
  condulete: "Condulete metálico",
  metalica: "Caixa de passagem metálica",
  parede: "Caixa de passagem na parede (camada única)",
  "pvc-embutir": "Caixa de passagem PVC de embutir (laje)",
  "embutir-parede": "Caixa de passagem de embutir na parede (chapa de aço)",
};

/** Caixas de aço de sobrepor (só aparentes, em parede ou teto), mm: lado × lado × profundidade. */
export const STEEL_BOXES: [number, number, number][] = [
  [200, 200, 100],
  [300, 300, 150],
  [400, 400, 200],
  [600, 600, 200],
  [800, 800, 200],
  [1000, 1000, 200],
];

/** Caixas de piso em alvenaria (paredes de 10 cm), medidas internas em mm; 2 camadas de eletrodutos só nas de 180 cm. */
export const FLOOR_BOXES: { side: number; depth: number; layers: 1 | 2 }[] = [
  { side: 300, depth: 400, layers: 1 },
  { side: 400, depth: 400, layers: 1 },
  { side: 600, depth: 600, layers: 1 },
  { side: 800, depth: 800, layers: 1 },
  { side: 800, depth: 1400, layers: 1 },
  { side: 1000, depth: 1000, layers: 1 },
  { side: 1000, depth: 1400, layers: 1 },
  { side: 1000, depth: 1800, layers: 2 },
  { side: 1200, depth: 1400, layers: 1 },
  { side: 1200, depth: 1800, layers: 2 },
];

/** Tampão circular de ferro fundido das caixas de piso em rua (diâmetro, mm). */
export const CAST_IRON_LID = 800;

/** Espessura das paredes de alvenaria das caixas de piso (mm). */
export const MASONRY_WALL = 100;

/** Caixas de embutir na parede (chapa de aço), mm: lado × profundidade. */
export const WALL_BOXES: [number, number][] = [
  [200, 80],
  [200, 100],
  [200, 120],
  [400, 80],
  [400, 100],
  [400, 120],
  [600, 100],
  [600, 120],
];

const cmDims = (d: number[]) => d.map((v) => Math.round(v / 10)).join("×") + " cm";

export interface BoxSpec {
  kind: BoxKind;
  label: string;
  /** mm: largura × altura (face) × profundidade. */
  dims: [number, number, number];
  /** Quantidade (conduletes: um por eletroduto). */
  count: number;
  /** Medidas calculadas antes do arredondamento para a caixa comercial. */
  required: [number, number];
  warning?: string;
  /** Caixa de piso em alvenaria: tampa e camadas de eletrodutos. */
  lid?: "concreto" | "ferro-fundido";
  layers?: 1 | 2;
  /** Caixa de aço: acabamento do galvanizado (como o eletroduto). */
  finish?: "eletrolitico" | "fogo";
}

const ceilTo = (v: number, step: number) => Math.ceil(v / step - 1e-9) * step;

/**
 * Comprimento de uma fileira de tubos lado a lado: metade do primeiro e do último
 * entre a face e a lateral da caixa, as bitolas e, entre tubos vizinhos, o afastamento
 * de metade da maior bitola, arredondado para múltiplos de 10 mm.
 */
export function rowLength(ds: number[]): number {
  if (!ds.length) return 0;
  let w = ds[0] / 2 + ds[ds.length - 1] / 2;
  for (let i = 0; i < ds.length; i++) {
    w += ds[i];
    if (i > 0) w += ceilTo(Math.max(ds[i - 1], ds[i]) / 2, 10);
  }
  return w;
}

/** Fileira única: medida ao longo da fileira e a transversal (bitola + metade de cada lado). */
function singleRow(ds: number[]): [number, number] {
  const max = Math.max(...ds);
  return [rowLength(ds), 2 * max];
}

const SQUARE_PVC = [100, 150, 200, 250, 300, 400, 500];

function pickSquare(sizes: number[], need: number): number | null {
  return sizes.find((s) => s >= need - 1e-6) ?? null;
}

/** Matriz em alvenaria: preenche linha a linha (maiores primeiro). */
function matrixDims(ds: number[], cols: number, rows: number): [number, number] {
  const sorted = [...ds].sort((a, b) => b - a);
  const c = Math.max(1, cols);
  const r = Math.max(1, rows, Math.ceil(sorted.length / c));
  const grid: number[][] = Array.from({ length: r }, () => []);
  sorted.forEach((d, i) => grid[Math.floor(i / c)].push(d));
  const widths = grid.filter((row) => row.length).map(rowLength);
  const columns: number[][] = Array.from({ length: c }, (_, j) => grid.map((row) => row[j]).filter((x): x is number => x != null));
  const heights = columns.filter((col) => col.length).map(rowLength);
  return [Math.max(...widths), Math.max(...heights)];
}

export interface BoxConduit {
  size: RunSize;
  type: RunType;
}

/** Eletrodutos por lado da caixa acima do qual a 4×4" não serve (aparente no teto). */
export const MAX_PER_SIDE = 2;

/**
 * Tipo e dimensão da caixa para os eletrodutos que passam por ela. `perSide`: maior número de
 * eletrodutos que chegam por um mesmo lado (aparente no teto: até 2 por lado, caixa 4×4").
 */
export function boxSpec(conduits: BoxConduit[], install: ConduitInstall, perSide?: number, settings: InstallSettings = DEFAULT_INSTALL_SETTINGS): BoxSpec {
  const ds = conduits.map((c) => c.size.width);
  const inches = conduits.map((c) => nominalInches(c.size));
  const maxInch = Math.max(...inches);
  const vertical = install.layout === "vertical";
  const orient = ([along, across]: [number, number]): [number, number] => (vertical ? [across, along] : [along, across]);
  const [along, across] = singleRow(ds);
  const need = orient([along, across]);

  const masonry = (warning?: string): BoxSpec => {
    const cols = install.matrix?.cols ?? ds.length;
    const rows = install.matrix?.rows ?? 1;
    const req = matrixDims(ds, cols, rows);
    const layers: 1 | 2 = rows >= 2 ? 2 : 1;
    // Fundo abaixo dos eletrodutos: recobrimento + altura dos tubos (com meia bitola de folga em cima e embaixo).
    const cover = install.mode === "canaleta" ? settings.canaleta.profundidade : install.external ? settings.piso.externa : settings.piso.profundidade;
    const minDepth = cover + req[1];
    const pick = FLOOR_BOXES.find((b) => b.layers === layers && b.side >= req[0] - 1e-6 && b.depth >= minDepth - 1e-6);
    const dims: [number, number, number] = pick ? [pick.side, pick.side, pick.depth] : [Math.max(300, ceilTo(req[0], 100)), Math.max(300, ceilTo(req[0], 100)), ceilTo(minDepth, 100)];
    // Rua: tampão circular de ferro fundido Ø80 cm (só cabe nas caixas acima de 60 cm); jardim e as menores: concreto.
    const lid = install.lid === "rua" && dims[0] > 600 ? "ferro-fundido" : "concreto";
    const lidLabel = lid === "concreto" ? "tampa de concreto" : `tampão de ferro fundido Ø${CAST_IRON_LID / 10} cm`;
    return {
      kind: "alvenaria",
      label: `${BOX_LABEL.alvenaria} ${cmDims(dims)}${layers === 2 ? " (2 camadas)" : ""}, ${lidLabel}`,
      dims,
      count: 1,
      required: req,
      lid,
      layers,
      warning: pick ? warning : `Eletrodutos acima das caixas de piso padronizadas (até 120×120×180 cm): caixa especial ${cmDims(dims)}.`,
    };
  };

  if (install.mode === "piso" || (install.mode === "canaleta" && !install.external)) {
    if (install.external) return masonry();
    if (maxInch <= 1 + 1e-6 && Math.max(...need) <= 100) {
      return { kind: "ferro-fundido", label: BOX_LABEL["ferro-fundido"], dims: [100, 100, 100], count: 1, required: need };
    }
    if (install.floorLarge === "parede") {
      return { kind: "parede", label: BOX_LABEL.parede, dims: [ceilTo(along, 50), ceilTo(across, 50), 100], count: 1, required: [along, across] };
    }
    return masonry('Eletroduto acima de 1" ou mais tubos do que cabem na caixa 4×4" de piso: caixa em alvenaria.');
  }

  if (install.mode === "alvenaria") {
    // Embutido na parede: caixa 4×4" de PVC; acima, caixa de embutir de chapa de aço (tabela).
    if (Math.max(...need) <= 100) return { kind: "pvc-embutir", label: `${BOX_LABEL["pvc-embutir"].replace(" (laje)", "")} 4×4"`, dims: [100, 100, 50], count: 1, required: need };
    const depth = Math.max(...ds) + 30;
    const pick = WALL_BOXES.find(([side, d]) => side >= Math.max(...need) - 1e-6 && d >= depth - 1e-6);
    const dims: [number, number, number] = pick ? [pick[0], pick[0], pick[1]] : [ceilTo(Math.max(...need), 100), ceilTo(Math.max(...need), 100), ceilTo(depth, 10)];
    return {
      kind: "embutir-parede",
      label: `${BOX_LABEL["embutir-parede"]} ${cmDims(dims)}`,
      dims,
      count: 1,
      required: need,
      warning: pick ? undefined : `Eletrodutos acima das caixas de embutir padronizadas (até 60×60×12 cm): caixa especial ${cmDims(dims)}.`,
    };
  }

  if (install.mode === "laje") {
    if (Math.max(...need) <= 100) return { kind: "octogonal-pvc", label: BOX_LABEL["octogonal-pvc"], dims: [100, 100, 50], count: 1, required: need };
    const s = pickSquare(SQUARE_PVC, Math.max(...need));
    return {
      kind: "pvc-embutir",
      label: BOX_LABEL["pvc-embutir"],
      dims: s ? [s, s, 100] : [ceilTo(need[0], 50), ceilTo(need[1], 50), 100],
      count: 1,
      required: need,
      warning: "Os eletrodutos não cabem na caixa octogonal 4×4\": caixa de passagem maior.",
    };
  }

  // Aparentes (alvenaria, entreforro, laje) e canaleta perimetral
  const steel = conduits.some((c) => c.type.conduitMaterial === "aco");
  const finish: "eletrolitico" | "fogo" = install.external || conduits.some((c) => c.type.id === "eletroduto-aco") ? "fogo" : "eletrolitico";
  const ceilingApparent = install.mode === "entreforro" || install.mode === "laje-aparente";
  // Teto aparente: caixa 4×4" com até 2 eletrodutos (até 1") por lado.
  if (ceilingApparent && perSide != null && perSide <= MAX_PER_SIDE && maxInch <= 1 + 1e-6) {
    const kind: BoxKind = steel ? "metalica" : "pvc-sobrepor";
    return { kind, label: `${BOX_LABEL[kind]} 4×4"`, dims: [100, 100, steel ? 60 : 50], count: 1, required: need, ...(steel ? { finish } : {}) };
  }
  const sideWarning =
    ceilingApparent && perSide != null && perSide > MAX_PER_SIDE ? `Mais de ${MAX_PER_SIDE} eletrodutos por um mesmo lado da caixa: redistribua as entradas para usar a caixa 4×4".` : undefined;
  if (steel) {
    if (maxInch <= 1 + 1e-6) {
      return { kind: "condulete", finish, label: `${BOX_LABEL.condulete} até 1"`, dims: [ceilTo(Math.max(...ds) * 2.2, 10), ceilTo(Math.max(...ds) * 2.2, 10), 60], count: conduits.length, required: need };
    }
    const pick = STEEL_BOXES.find(([side]) => side >= Math.max(...need) - 1e-6);
    const dims: [number, number, number] = pick ? [...pick] : [ceilTo(need[0], 100), ceilTo(need[1], 100), 200];
    return {
      kind: "metalica",
      label: `${BOX_LABEL.metalica} ${cmDims(dims)} (${finish === "fogo" ? "galvanizada a fogo" : "galvanizada eletrolítica"})`,
      dims,
      count: 1,
      required: need,
      finish,
      warning: !pick ? `Eletrodutos acima das caixas de aço padronizadas (até 100×100×20 cm): caixa especial ${cmDims(dims)}.` : maxInch > 2 + 1e-6 ? 'Eletroduto acima de 2": confira a caixa metálica com o fabricante.' : sideWarning,
    };
  }
  const s = pickSquare(SQUARE_PVC, Math.max(...need));
  return { kind: "pvc-sobrepor", label: BOX_LABEL["pvc-sobrepor"], dims: s ? [s, s, 80] : [ceilTo(need[0], 50), ceilTo(need[1], 50), 100], count: 1, required: need, warning: sideWarning };
}

// ---- Caixas do projeto ------------------------------------------------------------------------

export interface PullBox {
  /** Índice estável na ordem do projeto (CP-1, CP-2…). */
  index: number;
  tag: string;
  position: Vec3;
  /** Direção do eletroduto principal (para orientar a caixa). */
  dir: Vec3;
  runIds: number[];
  install: ConduitInstall;
  spec: BoxSpec;
  reasons: BoxSite["reason"][];
  /** Entradas dos eletrodutos por lado da caixa (horizontal). */
  entries?: BoxEntry[];
}

/** Lado da caixa por onde um eletroduto entra: 0 = +r, 1 = −r, 2 = +f, 3 = −f (r: direção da caixa). */
export interface BoxEntry {
  runId: number;
  side: 0 | 1 | 2 | 3;
  /** Ponta do eletroduto que termina na caixa (pode ser deslocada para a sua entrada); null se passa por ela. */
  end: "start" | "end" | null;
}

/** Referencial horizontal da caixa (cena): r ao longo do eletroduto principal, f perpendicular. */
export function boxAxes(dir: Vec3): { r: Vec3; f: Vec3 } {
  const l = Math.hypot(dir[0], dir[2]);
  const r: Vec3 = l > 0.3 ? [dir[0] / l, 0, dir[2] / l] : [1, 0, 0];
  return { r, f: [-r[2], 0, r[0]] };
}

/** Por qual lado cada eletroduto entra na caixa (trechos verticais não contam). */
export function boxEntries(position: Vec3, dir: Vec3, runs: Run[]): BoxEntry[] {
  const { r, f } = boxAxes(dir);
  const sideOf = (d: Vec3): 0 | 1 | 2 | 3 => {
    const a = d[0] * r[0] + d[2] * r[2];
    const b = d[0] * f[0] + d[2] * f[2];
    return Math.abs(a) >= Math.abs(b) ? (a >= 0 ? 0 : 1) : b >= 0 ? 2 : 3;
  };
  const out: BoxEntry[] = [];
  for (const run of runs) {
    const v = run.vertices;
    if (v.length < 2) continue;
    // Ponto do trecho mais próximo da caixa.
    let best = { seg: 0, t: 0, d: Infinity };
    for (const s of runSegments(run)) {
      const c = closestOnSegment(position, s.start, s.end);
      const d = distance(c.point, position);
      if (d < best.d) best = { seg: s.index, t: c.t, d };
    }
    const at: Vec3 = [v[best.seg][0] + (v[best.seg + 1][0] - v[best.seg][0]) * best.t, v[best.seg][1] + (v[best.seg + 1][1] - v[best.seg][1]) * best.t, v[best.seg][2] + (v[best.seg + 1][2] - v[best.seg][2]) * best.t];
    /** Direção horizontal do primeiro trecho não vertical a partir de `at`, andando no sentido `step`. */
    const arm = (step: 1 | -1): Vec3 | null => {
      let prev = at;
      for (let i = step === 1 ? best.seg + 1 : best.seg; i >= 0 && i < v.length; i += step) {
        const q = v[i];
        const h = Math.hypot(q[0] - prev[0], q[2] - prev[2]);
        if (h > 1e-4) return [(q[0] - prev[0]) / h, 0, (q[2] - prev[2]) / h];
        prev = q;
      }
      return null;
    };
    const startEnd = best.seg === 0 && distance(v[0], at) < 1e-3;
    const lastEnd = best.seg === v.length - 2 && distance(v[v.length - 1], at) < 1e-3;
    const fwd = lastEnd ? null : arm(1);
    const back = startEnd ? null : arm(-1);
    const ends = startEnd || lastEnd;
    if (fwd) out.push({ runId: run.id, side: sideOf(fwd), end: ends ? "start" : null });
    if (back) out.push({ runId: run.id, side: sideOf(back), end: ends ? "end" : null });
  }
  return out;
}

/** Maior número de eletrodutos que entram por um mesmo lado. */
export const maxPerSide = (entries: BoxEntry[]) => Math.max(0, ...[0, 1, 2, 3].map((k) => entries.filter((e) => e.side === k).length));

/** Modelo 3D e IFC: as duas entradas de um lado ficam a ¼ do lado da caixa do centro (4×4": 25 mm). */
export const realPortOffset = (b: PullBox) => b.spec.dims[0] / 4000;
/** Eletrodutos como ficam na obra: dois pelo mesmo lado da caixa entram lado a lado (sem se sobrepor). */
export const realRuns = (runs: Run[], boxes: PullBox[], points: PlacedPoint[] = []) => layRuns(runs, boxes, points, realPortOffset, 0);

/** Distância máxima (m) de uma ponta à caixa locada para ela ser ligada ao centro da caixa. */
export const BOX_SNAP = 0.15;

/**
 * Pontas que param ao lado de uma caixa locada (teto/forro) chegam ao centro dela: a ponta vai
 * até o eixo da caixa ao longo do último trecho e, se o eixo passa de lado, entra pela face.
 */
export function snapRunsToPlacedBoxes(runs: Run[], points: PlacedPoint[]): Run[] {
  const anchors = points.filter(isJunctionBox).map(pointAnchor);
  if (!anchors.length) return runs;
  return runs.map((run) => {
    if (!isConduitRun(run) || run.vertices.length < 2) return run;
    let v = run.vertices;
    let changed = false;
    for (const end of ["start", "end"] as const) {
      const n = v.length;
      const e = end === "start" ? v[0] : v[n - 1];
      const prev = end === "start" ? v[1] : v[n - 2];
      const a = anchors.find((q) => {
        const dh = Math.hypot(q[0] - e[0], q[2] - e[2]);
        return dh > 1e-3 && dh <= BOX_SNAP && Math.abs(q[1] - e[1]) <= 0.3;
      });
      if (!a) continue;
      const seg: Vec3 = [e[0] - prev[0], e[1] - prev[1], e[2] - prev[2]];
      const l = Math.hypot(seg[0], seg[1], seg[2]);
      if (l < 1e-6) continue;
      const d: Vec3 = [seg[0] / l, seg[1] / l, seg[2] / l];
      // Ponto do último trecho (prolongado) mais próximo do eixo da caixa.
      const k = (a[0] - prev[0]) * d[0] + (a[1] - prev[1]) * d[1] + (a[2] - prev[2]) * d[2];
      const q: Vec3 = [prev[0] + d[0] * k, prev[1] + d[1] * k, prev[2] + d[2] * k];
      const tail: Vec3[] = Math.hypot(q[0] - a[0], q[1] - a[1], q[2] - a[2]) > 1e-3 ? [q, a] : [a];
      v = end === "start" ? [...[...tail].reverse(), ...v.slice(1)] : [...v.slice(0, -1), ...tail];
      changed = true;
    }
    return changed ? { ...run, vertices: v } : run;
  });
}

/** Caixas locadas como caixas de passagem para o desenho: entradas pela face, lado a lado. */
export function placedBoxSites(runs: Run[], points: PlacedPoint[]): PullBox[] {
  return points.filter(isJunctionBox).flatMap((p, i) => {
    const at = pointAnchor(p);
    const touching = runs.filter((r) => isConduitRun(r) && r.vertices.some((v) => distance(v, at) < 1e-3));
    if (!touching.length) return [];
    const dir: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
    const def = COMPONENT_BY_ID[p.componentId];
    const [w, d, h] = def?.size ?? [100, 100, 50];
    const install = touching[0].install ?? DEFAULT_INSTALL;
    return [
      {
        index: -1 - i,
        tag: p.tag,
        position: at,
        dir,
        runIds: touching.map((r) => r.id),
        install,
        spec: { kind: "pvc-sobrepor" as BoxKind, label: p.tag, dims: [w, d, h] as [number, number, number], count: 1, required: [w, d] as [number, number] },
        reasons: [],
        entries: boxEntries(at, dir, touching),
      },
    ];
  });
}

/** Eletrodutos desenhados (planta, 3D e IFC): ligados às caixas locadas e lado a lado nas entradas. */
export function layRuns(runs: Run[], boxes: PullBox[], points: PlacedPoint[], h: number | ((b: PullBox) => number), minGap = 0): Run[] {
  const snapped = snapRunsToPlacedBoxes(runs, points);
  const spread = spreadRunsAtPoints(snapped, points, minGap);
  return shiftRunsAtBoxes(spread, [...boxes, ...placedBoxSites(spread, points)], h);
}

/** Folga entre dois eletrodutos lado a lado na chegada a um ponto (m). */
export const SIDE_BY_SIDE_GAP = 0.015;

/**
 * Pontos de parede (quadros, tomadas, interruptores…) onde chegam dois ou mais eletrodutos: em vez
 * de todos no mesmo ponto (choque), entram lado a lado ao longo da parede, afastados o diâmetro do
 * tubo + 15 mm (ou `minGap`, m, se maior), na ordem de para onde cada um segue, para não se cruzarem.
 */
export function spreadRunsAtPoints(runs: Run[], points: PlacedPoint[], minGap = 0): Run[] {
  const shifts = new Map<number, { start?: Vec3; end?: Vec3 }>();
  const conduits = runs.filter((r) => isConduitRun(r) && r.vertices.length >= 2);
  if (conduits.length < 2) return runs;
  // Pontas dos eletrodutos numa grade de 1 m (em planta): cada ponto só olha as pontas vizinhas.
  const endGrid = new Map<string, number[]>();
  const gc = (v: number) => Math.floor(v);
  conduits.forEach((run, ci) => {
    const v = run.vertices;
    [v[0], v[v.length - 1]].forEach((e, k) => {
      const key = `${gc(e[0])},${gc(e[2])}`;
      const code = ci * 2 + k;
      const l = endGrid.get(key);
      if (l) l.push(code);
      else endGrid.set(key, [code]);
    });
  });
  for (const p of points) {
    const def = COMPONENT_BY_ID[p.componentId];
    if (!def || def.mounting !== "parede" || isJunctionBox(p)) continue;
    const [w, , h] = pointSize(p, def);
    const t: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
    const anchors = [p.position, pointAnchor(p)];
    const rh = Math.max(0.06, w / 2000);
    const at = (v: Vec3) => anchors.some((a) => Math.hypot(v[0] - a[0], v[2] - a[2]) <= rh && Math.abs(v[1] - a[1]) <= h / 2000 + 0.1);
    const entries: { run: Run; end: "start" | "end"; side: string; lateral: number; at: number }[] = [];
    const near = new Set<number>();
    for (const a of anchors)
      for (let i = gc(a[0] - rh); i <= gc(a[0] + rh); i++) for (let k = gc(a[2] - rh); k <= gc(a[2] + rh); k++) for (const c of endGrid.get(`${i},${k}`) ?? []) near.add(c);
    if (!near.size) continue;
    // Mesma ordem da varredura completa: eletroduto, depois início/fim.
    for (const code of [...near].sort((x, y) => x - y)) {
      const run = conduits[code >> 1];
      const v = run.vertices;
      {
        const end = code & 1 ? ("end" as const) : ("start" as const);
        const e = end === "start" ? v[0] : v[v.length - 1];
        if (!at(e)) continue;
        const seq = end === "start" ? v : [...v].reverse();
        const lat = (q: Vec3) => (q[0] - p.position[0]) * t[0] + (q[2] - p.position[2]) * t[2];
        // Para que lado da parede o eletroduto segue (onde se afasta mais de 10 cm na lateral) e
        // quanto percorre antes de virar: dos que vão para o mesmo lado, o que vira antes fica por
        // fora (mais para aquele lado), para não cruzar com o que segue reto e vira depois.
        let walked = 0;
        let key = 0;
        for (let j = 1; j < seq.length; j++) {
          const dl = lat(seq[j]) - lat(e);
          if (Math.abs(dl) > 0.1) {
            key = Math.sign(dl) * (1000 - walked);
            break;
          }
          walked += distance(seq[j - 1], seq[j]);
        }
        // Por onde entra: por cima, por baixo ou pela frente (só se chocam os do mesmo lado). Um
        // toco curto até a caixa (da face da parede ao centro) não conta: vale o que vem depois.
        const nx = seq.find((q) => distance(q, e) > 0.1) ?? seq[seq.length - 1];
        const side = Math.abs(nx[1] - e[1]) > Math.hypot(nx[0] - e[0], nx[2] - e[2]) ? (nx[1] > e[1] ? "cima" : "baixo") : "frente";
        entries.push({ run, end, side, lateral: key + lat(seq[seq.length - 1]) * 1e-6, at: lat(e) });
      }
    }
    for (const side of ["cima", "baixo", "frente"]) {
      const all = entries.filter((e) => e.side === side);
      if (all.length < 2) continue;
      // Afastamento entre vizinhos: meio diâmetro de cada + folga (ou o `minGap` do desenho, que
      // cabe na largura do ponto). Quem chega onde foi indicado (ponto do quadro escolhido com o
      // mouse), longe dos outros, fica onde está; quem chega junto ou perto demais se afasta o
      // mínimo, em blocos que se juntam até nenhum tubo encostar no vizinho.
      const draw = Math.min(minGap, w / 1000 / all.length);
      const gap = (a: (typeof all)[number], b: (typeof all)[number]) => Math.max(draw, (a.run.size.width + b.run.size.width) / 2000 + SIDE_BY_SIDE_GAP);
      // Ordem: pela posição de chegada; empatados, por para onde seguem (sem cruzar).
      const order = [...all].sort((a, b) => (Math.abs(a.at - b.at) > 0.005 ? a.at - b.at : a.lateral - b.lateral));
      type Block = { items: typeof order; offs: number[]; start: number };
      const place = (b: Block) => {
        // Posição do 1º que deixa o bloco centrado nas chegadas desejadas.
        b.start = b.items.reduce((sum, e, i) => sum + e.at - b.offs[i], 0) / b.items.length;
      };
      const blocks: Block[] = [];
      for (const e of order) {
        const nb: Block = { items: [e], offs: [0], start: e.at };
        blocks.push(nb);
        while (blocks.length > 1) {
          const b = blocks[blocks.length - 1];
          const a = blocks[blocks.length - 2];
          const need = gap(a.items[a.items.length - 1], b.items[0]);
          const aEnd = a.start + a.offs[a.offs.length - 1];
          if (b.start - aEnd >= need - 1e-9) break;
          const base = a.offs[a.offs.length - 1] + need;
          a.items.push(...b.items);
          a.offs.push(...b.offs.map((o) => o + base));
          place(a);
          blocks.pop();
        }
      }
      for (const b of blocks) {
        if (b.items.length < 2) continue;
        b.items.forEach((e, i) => {
          const k = b.start + b.offs[i] - e.at;
          if (Math.abs(k) < 1e-9) return;
          const cur = shifts.get(e.run.id) ?? {};
          cur[e.end] = [t[0] * k, 0, t[2] * k];
          shifts.set(e.run.id, cur);
        });
      }
    }
  }
  return shiftEnds(runs, shifts);
}

/**
 * Desenho: dois eletrodutos que chegam pelo mesmo lado da caixa entram lado a lado, afastados
 * `h` (m) do centro do lado. A ponta que termina na caixa é deslocada junto com o trecho reto
 * até a primeira curva (que absorve o deslocamento); quem passa pela caixa fica no centro.
 */
export function shiftRunsAtBoxes(runs: Run[], boxes: PullBox[], h: number | ((b: PullBox) => number)): Run[] {
  const shifts = new Map<number, { start?: Vec3; end?: Vec3 }>();
  const byId = new Map(runs.map((r) => [r.id, r]));
  for (const b of boxes) {
    if (!b.entries) continue;
    const { r, f } = boxAxes(b.dir);
    for (const side of [0, 1, 2, 3] as const) {
      const es = b.entries.filter((e) => e.side === side);
      if (es.length !== 2) continue;
      const t = side < 2 ? f : r; // tangente do lado
      const movable = es.filter((e) => e.end != null && byId.has(e.runId));
      if (!movable.length) continue;
      // Ordem pela posição lateral de onde cada um vem (sem cruzar).
      const lateral = (e: BoxEntry) => {
        const v = byId.get(e.runId)!.vertices;
        const far = e.end === "start" ? v[Math.min(2, v.length - 1)] : v[Math.max(0, v.length - 3)];
        return (far[0] - b.position[0]) * t[0] + (far[2] - b.position[2]) * t[2];
      };
      const hb = typeof h === "number" ? h : h(b);
      const offs = movable.length === 2 ? [...movable].sort((x, y) => lateral(x) - lateral(y)).map((e, i) => [e, i === 0 ? -hb : hb] as const) : [[movable[0], lateral(movable[0]) >= 0 ? hb : -hb] as const];
      for (const [e, k] of offs) {
        const cur = shifts.get(e.runId) ?? {};
        cur[e.end!] = [t[0] * k, 0, t[2] * k];
        shifts.set(e.runId, cur);
      }
    }
  }
  return shiftEnds(runs, shifts);
}

/** Desloca as pontas dos trechos (e o trecho reto até a primeira curva, que absorve o deslocamento). */
function shiftEnds(runs: Run[], shifts: Map<number, { start?: Vec3; end?: Vec3 }>): Run[] {
  if (!shifts.size) return runs;
  return runs.map((run) => {
    const s = shifts.get(run.id);
    if (!s) return run;
    const v = run.vertices.map((p) => [...p] as Vec3);
    const apply = (order: number[], d: Vec3) => {
      // Desloca a ponta e o trecho reto (e os verticais) até a primeira curva, inclusive.
      let dir: Vec3 | null = null;
      for (let k = 0; k < order.length; k++) {
        const i = order[k];
        v[i] = [v[i][0] + d[0], v[i][1], v[i][2] + d[2]];
        const j = order[k + 1];
        if (j == null) break;
        const a = run.vertices[i];
        const c = run.vertices[j];
        const hl = Math.hypot(c[0] - a[0], c[2] - a[2]);
        if (hl < 1e-6) continue;
        const u: Vec3 = [(c[0] - a[0]) / hl, 0, (c[2] - a[2]) / hl];
        // Trecho ao longo do deslocamento: só muda de comprimento (a curva fica onde está).
        const dl = Math.hypot(d[0], d[2]);
        if (dl > 1e-9 && Math.abs((u[0] * d[0] + u[2] * d[2]) / dl) > 0.9) break;
        if (!dir) dir = u;
        else if (u[0] * dir[0] + u[2] * dir[2] < 1 - 1e-6) break;
      }
    };
    const idx = run.vertices.map((_, i) => i);
    if (s.start) apply(idx, s.start);
    if (s.end) apply([...idx].reverse(), s.end);
    return { ...run, vertices: v };
  });
}

const near = (a: Vec3, b: Vec3, tol: number) => Math.hypot(a[0] - b[0], a[2] - b[2]) <= tol && Math.abs(a[1] - b[1]) <= 0.3;

/**
 * Caixas de passagem de todos os eletrodutos: locais exigidos pelas regras, unidos
 * quando ficam próximos (até 30 cm), com tipo e dimensão para os tubos que passam.
 * Eletrodutos flexíveis (corrugados) ficam fora: só o traçado da rede, sem caixas calculadas.
 */
export function pullBoxes(runs: Run[], points: PlacedPoint[], tolerance = 0.3, settings: InstallSettings = DEFAULT_INSTALL_SETTINGS): PullBox[] {
  const { conduits, sites: all } = boxSites(runs, points, tolerance);
  if (!conduits.length) return [];
  // Passou do limite de curvas/comprimento: não se cria a caixa sozinha; o usuário indica o local
  // (`pendingPullBoxes`), e a caixa indicada zera a contagem dali em diante.
  const sites = all.filter((s) => s.reason !== "curvas" && s.reason !== "comprimento");
  // Agrupa os locais próximos e os eletrodutos que passam por cada grupo.
  const groups: { sites: BoxSite[]; position: Vec3 }[] = [];
  for (const s of sites) {
    const g = groups.find((x) => near(x.position, s.position, tolerance));
    if (g) g.sites.push(s);
    else groups.push({ sites: [s], position: s.position });
  }
  const byId = new Map(conduits.map((r) => [r.id, r]));
  return groups.map((g, i) => {
    // Também passam pela caixa os eletrodutos que cruzam o local (paralelos ao principal).
    const ids = new Set(g.sites.map((s) => s.runId));
    const d0 = g.sites.find((s) => s.reason !== "derivacao")?.dir ?? g.sites[0].dir;
    for (const r of conduits) {
      if (ids.has(r.id)) continue;
      const along = runSegments(r).some((s) => {
        const l = s.length || 1;
        const par = Math.abs(((s.end[0] - s.start[0]) * d0[0] + (s.end[1] - s.start[1]) * d0[1] + (s.end[2] - s.start[2]) * d0[2]) / l) > 0.95;
        return par && near(closestOnSegment(g.position, s.start, s.end).point, g.position, tolerance);
      });
      if (along) ids.add(r.id);
    }
    // E os que terminam nela (derivações que chegam à caixa).
    for (const r of conduits) {
      if (ids.has(r.id)) continue;
      const v = r.vertices;
      if (near(v[0], g.position, 0.01) || near(v[v.length - 1], g.position, 0.01)) ids.add(r.id);
    }
    const list = [...ids].map((id) => byId.get(id)!);
    const main = byId.get(g.sites[0].runId)!;
    const install = main.install ?? DEFAULT_INSTALL;
    const dir = g.sites.find((s) => s.reason !== "derivacao")?.dir ?? g.sites[0].dir;
    const entries = boxEntries(g.position, dir, list);
    return {
      index: i,
      tag: `CP-${i + 1}`,
      position: g.position,
      dir,
      runIds: [...ids],
      install,
      spec: boxSpec(list.map((r) => ({ size: r.size, type: RUN_TYPE_BY_ID[r.typeId] })), install, maxPerSide(entries), settings),
      reasons: [...new Set(g.sites.map((s) => s.reason))],
      entries,
    };
  });
}

/** Locais de caixa pelas regras (sem agrupar), já sem os que caem sobre caixas locadas. */
function boxSites(runs: Run[], points: PlacedPoint[], tolerance: number): { conduits: Run[]; sites: BoxSite[] } {
  const conduits = runs.filter((r) => isConduitRun(r) && !RUN_TYPE_BY_ID[r.typeId]?.flexible);
  if (!conduits.length) return { conduits, sites: [] };
  const pointAt = (p: Vec3) => points.some((q) => distance(q.position, p) < 0.25);
  // Derivações: ponta de um eletroduto no meio de outro.
  const taps = new Map<number, Vec3[]>();
  const runAt = (p: Vec3, self: number) =>
    conduits.find((o) => o.id !== self && runSegments(o).some((s) => distance(closestOnSegment(p, s.start, s.end).point, p) < 0.01));
  for (const r of conduits) {
    for (const end of [r.vertices[0], r.vertices[r.vertices.length - 1]]) {
      const host = runAt(end, r.id);
      if (host) taps.set(host.id, [...(taps.get(host.id) ?? []), end]);
    }
  }
  // Caixa já locada (ex.: caixa de passagem do teto): não se cria outra automática em cima dela.
  const placedBoxes = points.filter(isJunctionBox).map(pointAnchor);
  const onPlacedBox = (p: Vec3) => placedBoxes.some((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < tolerance && Math.abs(q[1] - p[1]) < 0.5);
  const sites: BoxSite[] = [];
  for (const r of conduits) {
    const [a, b] = [r.vertices[0], r.vertices[r.vertices.length - 1]];
    const free = (p: Vec3) => !pointAt(p) && !runAt(p, r.id);
    // Caixas indicadas pelo usuário e caixas locadas sobre o eletroduto também cortam a contagem.
    const indicated = (r.boxesAt ?? []).map((d) => pointAlongRun(r, d).point);
    const onRun = placedBoxes.filter((q) => runSegments(r).some((g) => distance(closestOnSegment(q, g.start, g.end).point, q) < 0.05));
    const fixed = [...(taps.get(r.id) ?? []), ...indicated, ...onRun];
    for (const site of boxSitesForRun(r, fixed, { start: free(a), end: free(b) })) {
      const mine = indicated.some((q) => distance(q, site.position) < 0.01);
      sites.push(mine ? { ...site, reason: "indicada" } : site);
    }
    for (const p of indicated) if (!sites.some((x) => x.runId === r.id && distance(x.position, p) < 0.01)) sites.push({ position: p, runId: r.id, dir: pointAlongRun(r, distanceAlongRun(r, p)).dir, reason: "indicada" });
    for (const t of taps.get(r.id) ?? []) sites.push({ position: t, runId: r.id, dir: [1, 0, 0], reason: "derivacao" });
  }
  return { conduits, sites: sites.filter((x) => !onPlacedBox(x.position)) };
}

/** Eletroduto que passou do limite de curvas/comprimento sem caixa: o usuário indica onde ela fica. */
export interface PendingPullBox {
  runId: number;
  tag: string;
  /** Onde a regra poria a caixa (sugestão). */
  position: Vec3;
  reason: "curvas" | "comprimento";
}

/** Primeira caixa que falta em cada eletroduto (a seguinte aparece depois que esta for indicada). */
export function pendingPullBoxes(runs: Run[], points: PlacedPoint[], tolerance = 0.3): PendingPullBox[] {
  const { conduits, sites } = boxSites(runs, points, tolerance);
  const out: PendingPullBox[] = [];
  for (const r of conduits) {
    const s = sites.find((x) => x.runId === r.id && (x.reason === "curvas" || x.reason === "comprimento"));
    if (s) out.push({ runId: r.id, tag: r.tag, position: s.position, reason: s.reason as PendingPullBox["reason"] });
  }
  return out;
}

export const BOX_REASON_LABEL: Record<BoxSite["reason"], string> = {
  comprimento: "15 m sem curva",
  curvas: "limite de curvas/comprimento",
  derivacao: "derivação",
  extremidade: "ponta livre",
  indicada: "indicada pelo usuário",
};

// ---- Caixas como elementos (quantitativos, filtros, interferências, IFC) -------------------------

/** Ids de cena das caixas de passagem: faixa −900.000 (fora de pontos e trechos). */
export const BOX_BASE = 900_000;
export const boxElementId = (index: number) => -(BOX_BASE + index);
export const boxIndexOf = (id: number): number | null => (id <= -BOX_BASE && id > -(BOX_BASE + 50_000) ? -id - BOX_BASE : null);

export const boxSizeLabel = (b: PullBox) => `${b.spec.dims[0]}×${b.spec.dims[1]}×${b.spec.dims[2]} mm`;

export function boxElements(boxes: PullBox[], runs: Run[], levels: StoreyLevel[]): ElementInfo[] {
  const byId = new Map(runs.map((r) => [r.id, r]));
  return boxes.map((b) => {
    const [w, h, d] = b.spec.dims.map((v) => v / 2000);
    const r = byId.get(b.runIds[0])!;
    const half: Vec3 = [Math.max(w, h), Math.max(w, h), d];
    return {
      expressID: boxElementId(b.index),
      globalId: derivedGuid(r.guid, 100_000 + b.index),
      ifcType: "IFCJUNCTIONBOX",
      name: `${b.tag} - ${b.spec.label}`,
      objectType: b.spec.label,
      predefinedType: "PULL",
      storey: storeyAt(storeyProbeY(b, b.position[1]), levels),
      systems: r.system ? [r.system] : [],
      discipline: "eletrica",
      category: "acessorio",
      bbox: { min: b.position.map((v, i) => v - half[i]) as Vec3, max: b.position.map((v, i) => v + half[i]) as Vec3 },
      length: null,
      size: b.spec.count > 1 ? `${b.spec.count}× ${boxSizeLabel(b)}` : boxSizeLabel(b),
      origin: "locacao",
    };
  });
}

export function boxProperties(b: PullBox, runs: Run[]): PropertyGroup[] {
  const tags = runs.filter((r) => b.runIds.includes(r.id)).map((r) => `${r.tag} ${r.size.label}`);
  return [
    {
      name: "Caixa de passagem",
      kind: "propriedades",
      values: [
        { name: "Etiqueta", value: b.tag },
        { name: "Tipo", value: b.spec.label },
        { name: "Dimensões (L×A×P)", value: boxSizeLabel(b) },
        ...(b.spec.count > 1 ? [{ name: "Quantidade", value: b.spec.count }] : []),
        { name: "Medida mínima calculada", value: `${Math.round(b.spec.required[0])}×${Math.round(b.spec.required[1])} mm` },
        { name: "Instalação", value: INSTALL_LABEL[b.install.mode] },
        { name: "Arranjo dos tubos", value: b.spec.kind === "alvenaria" ? `matriz ${b.install.matrix?.cols ?? b.runIds.length} × ${b.install.matrix?.rows ?? 1}` : b.install.layout === "vertical" ? "vertical" : "horizontal" },
        { name: "Eletrodutos", value: tags.join(", ") },
        { name: "Motivo", value: b.reasons.map((r) => BOX_REASON_LABEL[r]).join(", ") },
        ...(b.spec.warning ? [{ name: "Atenção", value: b.spec.warning }] : []),
      ],
    },
  ];
}

// ---- Troca da instalação de um eletroduto já desenhado -------------------------------------------

/** Pavimento (piso) de um eletroduto: pelas cotas, conforme a instalação anterior. */
export function runFloorProbeY(run: Run): number {
  const minY = Math.min(...run.vertices.map((v) => v[1]));
  const zone = INSTALL_ZONE[run.install?.mode ?? "laje"];
  // Piso: até 60 cm abaixo do piso acabado (terra) ou na laje de piso; ainda é do pavimento.
  return zone === "piso" ? minY + 1.0 : zone === "parede" ? minY - 0.1 : minY - 0.3;
}

/**
 * Leva o eletroduto para a cota da nova instalação: as pontas ligadas a pontos locados
 * ficam onde estão (a subida/descida acompanha); o resto passa para a nova cota.
 * Eletroduto flexível em instalação aparente vira rígido de PVC.
 */
export function applyInstall(
  run: Run,
  install: ConduitInstall,
  ctx: { floorY: number; slabUnderside: number; settings?: InstallSettings; points: PlacedPoint[]; floorSlab?: number | null },
): Partial<Run> {
  let t = RUN_TYPE_BY_ID[run.typeId];
  let size = run.size;
  let typeId = run.typeId;
  if (isConduitType(t) && !typeAllowed(t, install.mode)) {
    t = RUN_TYPE_BY_ID["eletroduto-pvc"];
    typeId = t.id;
    size = t.sizes.find((s) => s.width >= run.size.width - 1e-6) ?? t.sizes[t.sizes.length - 1];
  }
  const atPoint = (p: Vec3) => ctx.points.some((q) => distance(q.position, p) < 0.25);
  // Parede: acompanha as conexões (a ponta num ponto locado, pelo centro da caixa); demais: a cota da instalação.
  const wallEnd = isWallMode(install.mode) ? [run.vertices[0], run.vertices[run.vertices.length - 1]].find(atPoint) : undefined;
  const y = wallEnd ? wallEnd[1] : runElevation(t, install, ctx.floorY, ctx.slabUnderside, size, ctx.settings, ctx.floorSlab);
  const v = run.vertices;
  const vertices: Vec3[] = [];
  v.forEach((p, i) => {
    const end = i === 0 || i === v.length - 1;
    if (end && atPoint(p)) {
      // Ponta no ponto locado: mantém e garante a vertical até a nova cota.
      if (i === 0) vertices.push(p, [p[0], y, p[2]]);
      else vertices.push([p[0], y, p[2]], p);
    } else vertices.push([p[0], y, p[2]]);
  });
  // Remove repetidos e colineares (inclusive as antigas subidas que ficaram com comprimento zero).
  const clean: Vec3[] = [];
  for (const p of vertices) {
    if (clean.length && distance(clean[clean.length - 1], p) < 0.0005) continue;
    clean.push(p);
    while (clean.length >= 3) {
      const [a, b, c] = clean.slice(-3);
      const d1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const d2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
      const l1 = Math.hypot(...d1);
      const l2 = Math.hypot(...d2);
      if ((d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]) / (l1 * l2) > 1 - 1e-6) clean.splice(clean.length - 2, 1);
      else break;
    }
  }
  return { install, typeId, size, vertices: clean };
}

// ---- Ligação nos pontos ------------------------------------------------------------------

/**
 * Onde o eletroduto se liga a um ponto locado: no centro da peça; nos pontos de parede com caixa
 * embutida (tomadas, interruptores…), no centro da caixa, dentro da parede (a posição do ponto é a
 * da placa, na face). Aparente (condulete): no centro do condulete.
 */
/** Caixa locada (de passagem, octogonal…): o eletroduto entra pela lateral, na altura dela. */
export const isJunctionBox = (p: Pick<PlacedPoint, "componentId">) => COMPONENT_BY_ID[p.componentId]?.ifcType === "IFCJUNCTIONBOX";

/**
 * Face da caixa locada (no teto/forro) mais próxima do cursor: normal horizontal para fora da face
 * (eixos da caixa pela rotação). Null perto do centro (sem face escolhida) ou em pontos de parede.
 */
export function boxFaceAt(p: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId">, cursor: Vec3 | null | undefined): Vec3 | null {
  const def = COMPONENT_BY_ID[p.componentId];
  if (!cursor || !def || def.ifcType !== "IFCJUNCTIONBOX" || def.mounting === "parede") return null;
  const at = pointAnchor(p);
  const d: [number, number] = [cursor[0] - at[0], cursor[2] - at[2]];
  const half = Math.max(def.size[0], def.size[1]) / 2000;
  if (Math.hypot(d[0], d[1]) < half * 0.25) return null;
  const r: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
  const f: Vec3 = [Math.sin(p.rotation), 0, Math.cos(p.rotation)];
  const kr = d[0] * r[0] + d[1] * r[2];
  const kf = d[0] * f[0] + d[1] * f[2];
  const [axis, k] = Math.abs(kr) >= Math.abs(kf) ? [r, kr] : [f, kf];
  const sg = Math.sign(k) || 1;
  return [axis[0] * sg + 0, 0, axis[2] * sg + 0];
}

/** Forma padrão dos eletrodutos de iluminação: no entreforro. */
export const LIGHTING_INSTALL_MODE: InstallMode = "entreforro";
/** Ponto de iluminação (luminária, caixa de passagem do teto…). */
export const isLightingPoint = (p: Pick<PlacedPoint, "componentId">) => p.componentId !== "caixa-octogonal-laje" && COMPONENT_BY_ID[p.componentId]?.systemType === "LIGHTING";

/** Caixa do teto (alimentação das luminárias) conforme a instalação dos eletrodutos que chegam nela. */
export type CeilingBoxKind = "caixa-4x4" | "condulete" | "octogonal";
export const CEILING_BOX_LABEL: Record<CeilingBoxKind, string> = {
  "caixa-4x4": "Caixa de passagem 4×4\" (entreforro)",
  condulete: "Condulete (aparente, sem forro)",
  octogonal: "Caixa octogonal 4×4\" (embutida na laje)",
};
/** Caixa de passagem locada no teto: pelos eletrodutos ligados a ela, 4×4 no entreforro, condulete aparente sem forro e octogonal na laje. */
export const isCeilingBox = (p: Pick<PlacedPoint, "componentId">) => p.componentId === "caixa-passagem-teto";
export function ceilingBoxKind(p: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId">, runs: Run[]): CeilingBoxKind | null {
  if (!isCeilingBox(p)) return null;
  const at = pointAnchor(p);
  const near = (v: Vec3) => Math.hypot(v[0] - at[0], v[2] - at[2]) < 0.05 && Math.abs(v[1] - at[1]) < 0.5;
  const modes = runs.filter((r) => isConduitRun(r) && r.vertices.length && (near(r.vertices[0]) || near(r.vertices[r.vertices.length - 1]))).map((r) => r.install?.mode ?? DEFAULT_INSTALL.mode);
  if (modes.includes("laje")) return "octogonal";
  if (modes.includes("laje-aparente")) return "condulete";
  return "caixa-4x4";
}

/**
 * Pontas em caixas locadas (ex.: caixa no forro a 3 m): o eletroduto passa a correr na altura da
 * caixa e entra pela lateral dela, mesmo que a instalação configurada dê outra altura. Com caixas
 * em alturas diferentes nas duas pontas, a mudança de altura fica na última curva antes da segunda.
 */
export function fitToBoxes(v: Vec3[], points: PlacedPoint[]): Vec3[] {
  if (v.length < 2) return v;
  const boxAt = (p: Vec3) => points.find((q) => isJunctionBox(q) && distance(pointAnchor(q), p) < 1e-3);
  const s = boxAt(v[0]);
  const e = boxAt(v[v.length - 1]);
  if (!s && !e) return v;
  // Altura dos trechos horizontais (a de maior comprimento).
  const len = new Map<number, number>();
  for (let i = 0; i + 1 < v.length; i++) {
    const h = Math.hypot(v[i + 1][0] - v[i][0], v[i + 1][2] - v[i][2]);
    if (h > 1e-6 && Math.abs(v[i + 1][1] - v[i][1]) < 1e-6) {
      const y = Math.round(v[i][1] * 1000) / 1000;
      len.set(y, (len.get(y) ?? 0) + h);
    }
  }
  if (!len.size) return v;
  const h0 = [...len.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const target = s ? v[0][1] : v[v.length - 1][1];
  let out: Vec3[] = v.map((p) => (Math.abs(p[1] - h0) < 0.0015 ? [p[0], target, p[2]] : ([...p] as Vec3)));
  const end = out[out.length - 1];
  if (s && e && Math.abs(end[1] - target) > 0.005) {
    // Último vértice horizontalmente fora da caixa final: ali o eletroduto muda de altura.
    let j = out.length - 2;
    while (j > 0 && Math.hypot(out[j][0] - end[0], out[j][2] - end[2]) < 1e-6) j--;
    const a = out[j];
    out = [...out.slice(0, j + 1), [a[0], end[1], a[2]], end];
  }
  return simplify(out);
}

/** Largura mínima (mm) de um ponto de parede para a chegada no lugar indicado (quadros). */
export const PANEL_ARRIVAL_MIN_WIDTH = 250;

/**
 * Chegada a um quadro (ponto de parede largo) no lugar indicado pelo cursor: o centro deslocado
 * ao longo da parede até a posição do cursor (de 5 em 5 mm), sem passar das bordas (folga de
 * 30 mm). Null nos demais pontos ou sem cursor.
 */
export function panelArrival(p: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId" | "params">, cursor: Vec3 | null | undefined): Vec3 | null {
  const def = COMPONENT_BY_ID[p.componentId];
  if (!cursor || !def || def.mounting !== "parede" || isJunctionBox(p)) return null;
  const [w] = pointSize(p as PlacedPoint, def);
  if (w < PANEL_ARRIVAL_MIN_WIDTH) return null;
  const a = pointAnchor(p);
  const t: Vec3 = [Math.cos(p.rotation), 0, -Math.sin(p.rotation)];
  const half = Math.max(0, w / 2000 - 0.03);
  const lat = (cursor[0] - a[0]) * t[0] + (cursor[2] - a[2]) * t[2];
  const k = Math.round(Math.max(-half, Math.min(half, lat)) * 200) / 200;
  return [a[0] + t[0] * k, a[1], a[2] + t[2] * k];
}

/** Normal horizontal (para o ambiente) de um ponto de parede; null nos demais. */
export function wallNormalOf(p: Pick<PlacedPoint, "rotation" | "componentId">): Vec3 | null {
  return COMPONENT_BY_ID[p.componentId]?.mounting === "parede" ? [Math.sin(p.rotation), 0, Math.cos(p.rotation)] : null;
}

export function pointAnchor(p: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId"> & { params?: PlacedPoint["params"] }): Vec3 {
  return embeddedBox(p)?.center ?? p.position;
}

/**
 * Traçado automático dos pontos até o destino (quadro ou ponto escolhido): cada ponto direto ao
 * destino ("individual") ou em cadeia, do destino ao ponto mais próximo e daí ao seguinte.
 * Na cadeia, dois pontos vizinhos na mesma parede e na mesma altura (ex.: duas tomadas baixas) são
 * ligados pela lateral das caixas, por dentro da parede, sem subir nem descer (`sameWallLink`).
 */
export function routePoints(
  points: PlacedPoint[],
  target: Vec3,
  elevation: number,
  mode: "individual" | "cadeia",
  /** Normal da parede do destino (quadro na parede), para chegar perpendicular a ela. */
  targetPointOf?: Vec3 | null,
  /** Curvas de 45° (um reto e um a 45°) em vez do caminho ortogonal. */
  at45 = false,
): { vertices: Vec3[]; mode?: InstallMode }[] {
  const path = (from: Vec3, to: Vec3, nFrom: Vec3 | null, nTo: Vec3 | null) => (at45 ? diagonalPath(from, to, elevation, nFrom, nTo) : perpendicularPath(from, to, elevation, nFrom, nTo));
  const at = points.map(pointAnchor);
  // Ponto de parede: o eletroduto sai perpendicular à parede (nunca correndo ao longo dela).
  const nOf = points.map(wallNormalOf);
  const targetPoint = targetPointOf ?? null;
  if (mode === "individual") return at.map((a, i) => ({ vertices: fitToBoxes(trimAtBoxes(path(a, target, nOf[i], targetPoint), points), points) }));
  const depth = (p: PlacedPoint) => {
    const def = COMPONENT_BY_ID[p.componentId];
    return def ? pointSize(p, def)[1] / 1000 : 0;
  };
  const isWall = (p: PlacedPoint) => COMPONENT_BY_ID[p.componentId]?.mounting === "parede";
  const remaining = points.map((_, i) => i);
  const out: { vertices: Vec3[]; mode?: InstallMode }[] = [];
  let cur: number | null = null;
  let curPos = target;
  while (remaining.length) {
    // Próximo: o vizinho na mesma parede, se houver; senão o mais próximo.
    let pick = -1;
    if (cur != null && isWall(points[cur])) {
      let bestD = Infinity;
      for (let k = 0; k < remaining.length; k++) {
        const i = remaining[k];
        if (!isWall(points[i])) continue;
        const link = sameWallLink(points[i], points[cur], [depth(points[i]), depth(points[cur])], { others: points }) ?? cornerWallLink(points[i], points[cur]);
        const d = distance(at[i], curPos);
        if (link && d < bestD) {
          bestD = d;
          pick = k;
        }
      }
    }
    if (pick < 0) {
      pick = 0;
      for (let k = 1; k < remaining.length; k++) if (distance(at[remaining[k]], curPos) < distance(at[remaining[pick]], curPos)) pick = k;
    }
    const i = remaining.splice(pick, 1)[0];
    const link =
      cur != null && isWall(points[i]) && isWall(points[cur])
        ? (sameWallLink(points[i], points[cur], [depth(points[i]), depth(points[cur])], { others: points }) ?? cornerWallLink(points[i], points[cur]))
        : null;
    const nTo = cur != null ? nOf[cur] : targetPoint;
    out.push(link ? { vertices: link.vertices, mode: link.mode } : { vertices: fitToBoxes(trimAtBoxes(path(at[i], curPos, nOf[i], nTo), points), points) });
    cur = i;
    curPos = at[i];
  }
  return out;
}

/** Maior distância (m) de cada ponto ao canto para a ligação pela parede, sem subir ao teto. */
export const CORNER_LINK_MAX = 4;

/**
 * Dois pontos de parede na mesma altura em paredes que se encontram num canto (ex.: tomadas baixas
 * em paredes vizinhas): o eletroduto vai pela parede até o canto e segue pela outra, na mesma
 * altura, em vez de subir ao teto e descer. Null se não for o caso.
 */
export function cornerWallLink(
  a: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId">,
  b: Pick<PlacedPoint, "position" | "rotation" | "assembly" | "componentId">,
): { vertices: Vec3[]; mode: InstallMode } | null {
  if (Math.abs(a.position[1] - b.position[1]) > 0.05) return null;
  // Paredes perpendiculares entre si.
  if (Math.abs(Math.cos(a.rotation - b.rotation)) > 0.1) return null;
  const apparent = a.assembly?.install === "aparente" && b.assembly?.install === "aparente";
  const ba = embeddedBox(a);
  const bb = embeddedBox(b);
  if (!apparent && (!ba || !bb)) return null;
  const y = (a.position[1] + b.position[1]) / 2;
  const tangent = (rot: number): Vec3 => [Math.cos(rot), 0, -Math.sin(rot)];
  const ca: Vec3 = apparent ? [a.position[0], y, a.position[2]] : [ba!.center[0], y, ba!.center[2]];
  const cb: Vec3 = apparent ? [b.position[0], y, b.position[2]] : [bb!.center[0], y, bb!.center[2]];
  const ra = tangent(a.rotation);
  const rb = tangent(b.rotation);
  // ca + s·ra = cb + u·rb (no plano horizontal)
  const det = ra[0] * -rb[2] - ra[2] * -rb[0];
  if (Math.abs(det) < 1e-6) return null;
  const dx = cb[0] - ca[0];
  const dz = cb[2] - ca[2];
  const s = (dx * -rb[2] - dz * -rb[0]) / det;
  const u = (ra[0] * dz - ra[2] * dx) / det;
  if (Math.abs(s) > CORNER_LINK_MAX || Math.abs(u) > CORNER_LINK_MAX || Math.abs(s) < 0.05 || Math.abs(u) < 0.05) return null;
  const corner: Vec3 = [ca[0] + ra[0] * s, y, ca[2] + ra[2] * s];
  if (apparent) return { vertices: [ca, corner, cb], mode: "alvenaria-aparente" };
  return { vertices: [boxExit({ ...ba!, center: ca }, corner), corner, boxExit({ ...bb!, center: cb }, corner)], mode: "alvenaria" };
}

// ---- Ligação na mesma parede -------------------------------------------------------------

/**
 * Caminho entre caixas da mesma parede em alturas diferentes: "piso-teto" desce (ou sobe) na
 * vertical de cada caixa e faz o horizontal embutido no piso ou na laje do teto (sem horizontal
 * na parede); "lateral" sai pela lateral e entra por cima/baixo; "vertical", o contrário.
 */
export type WallLinkPath = "piso-teto" | "lateral" | "vertical";
/** Desvio de uma caixa no caminho entre duas caixas da mesma parede e altura. */
export type WallDetour = "fundo" | "cima" | "baixo";

/**
 * Dois pontos de parede na mesma parede (ex.: duas tomadas): o eletroduto vai de uma caixa à
 * outra embutido na alvenaria (ou aparente, entre conduletes), sem subir ao teto nem descer ao piso.
 * - Mesma altura: reto, da lateral de uma caixa à lateral da outra. Se outra caixa da parede estiver
 *   no caminho (`opts.others`), sai pelo fundo das caixas e passa por trás dela (duas curvas de 90°
 *   em cada caixa).
 * - Alturas diferentes (só com `opts.heights`): em L — "lateral" sai pela lateral da primeira e
 *   entra por cima/baixo da segunda; "vertical" sai por cima/baixo da primeira e entra pela lateral.
 * Null se não for o caso. `depth`: profundidade (m) de cada ponto, cujo centro fica à frente da face da parede.
 */
export function sameWallLink(
  a: Pick<PlacedPoint, "position" | "rotation" | "assembly">,
  b: Pick<PlacedPoint, "position" | "rotation" | "assembly">,
  depth: [number, number],
  opts: {
    others?: PlacedPoint[];
    dia?: number;
    heights?: boolean;
    path?: WallLinkPath;
    /** Caixa da mesma parede no caminho (mesma altura): desvia por trás (fundo, padrão), por cima ou por baixo. */
    detour?: WallDetour;
    /** Cota (Y) dos horizontais no piso e na laje do teto, para o caminho "piso-teto". */
    levels?: { piso: number; teto: number };
  } = {},
): { vertices: Vec3[]; mode: InstallMode } | null {
  const pa = a.position;
  const pb = b.position;
  const dy = pb[1] - pa[1];
  const level = Math.abs(dy) <= 0.05;
  if (!level && !opts.heights) return null;
  // Mesma orientação (normal da parede para dentro do ambiente).
  if (Math.cos(a.rotation - b.rotation) < 0.99) return null;
  const n: Vec3 = [Math.sin(a.rotation), 0, Math.cos(a.rotation)];
  const d: Vec3 = [pb[0] - pa[0], 0, pb[2] - pa[2]];
  const along = Math.hypot(d[0], d[2]);
  if (along < 0.05 && level) return null;
  // Mesmo plano de parede: o afastamento entre os centros, na direção da normal, é pequeno.
  const off = d[0] * n[0] + d[2] * n[2] - (depth[1] - depth[0]) / 2;
  if (Math.abs(off) > 0.08) return null;
  const apparent = a.assembly?.install === "aparente" && b.assembly?.install === "aparente";
  const ba = "componentId" in a ? embeddedBox(a as PlacedPoint) : null;
  const bb = "componentId" in b ? embeddedBox(b as PlacedPoint) : null;
  if (!level) {
    // Alturas diferentes: em L pela parede (precisa das caixas embutidas e de um afastamento lateral).
    if (apparent || !ba || !bb || along < 0.05) return null;
    const ca = ba.center;
    const cb = bb.center;
    if (opts.path === "piso-teto" && opts.levels) {
      // Só verticais na parede: o horizontal vai pelo piso ou pelo teto, o que der menos vertical.
      const { piso, teto } = opts.levels;
      const viaPiso = ca[1] - piso + (cb[1] - piso) <= teto - ca[1] + (teto - cb[1]);
      const yh = viaPiso ? piso : teto;
      const Ka: Vec3 = [ca[0], yh, ca[2]];
      const Kb: Vec3 = [cb[0], yh, cb[2]];
      return { vertices: [boxExit(ba, Ka), Ka, Kb, boxExit(bb, Kb)], mode: viaPiso ? "piso" : "laje" };
    }
    const K: Vec3 = opts.path === "vertical" ? [ca[0], cb[1], ca[2]] : [cb[0], ca[1], cb[2]];
    return { vertices: [boxExit(ba, K), K, boxExit(bb, K)], mode: "alvenaria" };
  }
  // Embutido: da lateral de uma caixa à lateral da outra, na alvenaria; aparente: entre os conduletes.
  const y = (pa[1] + pb[1]) / 2;
  if (!apparent && ba && bb) {
    const ca: Vec3 = [ba.center[0], y, ba.center[2]];
    const cb: Vec3 = [bb.center[0], y, bb.center[2]];
    const dia = opts.dia ?? 0.025;
    // Outra caixa da mesma parede no caminho: passa por trás dela, saindo pelo fundo das caixas.
    const dot = (v: Vec3, w: Vec3) => v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
    const r = ba.r;
    const ta = dot(ca, r);
    const tb = dot(cb, r);
    let back = Infinity;
    let obstTop = -Infinity;
    let obstBot = Infinity;
    for (const o of opts.others ?? []) {
      if (o === a || o === b || ("id" in a && o.id === (a as PlacedPoint).id) || ("id" in b && o.id === (b as PlacedPoint).id)) continue;
      const bo = embeddedBox(o);
      if (!bo || Math.cos(o.rotation - a.rotation) < 0.99) continue;
      if (Math.abs(dot([bo.center[0] - ca[0], 0, bo.center[2] - ca[2]], n)) > 0.08) continue;
      const to = dot(bo.center, r);
      if (to <= Math.min(ta, tb) || to >= Math.max(ta, tb)) continue;
      const half = bo.size[0] / 2;
      if (to + half <= Math.min(ta, tb) || to - half >= Math.max(ta, tb)) continue;
      if (Math.abs(bo.center[1] - y) >= bo.size[1] / 2 + dia / 2 + 0.005) continue;
      back = Math.min(back, dot(bo.center, n) - bo.size[2] / 2);
      obstTop = Math.max(obstTop, bo.center[1] + bo.size[1] / 2);
      obstBot = Math.min(obstBot, bo.center[1] - bo.size[1] / 2);
    }
    if (back < Infinity && (opts.detour === "cima" || opts.detour === "baixo")) {
      // Desvio por cima (ou por baixo) da caixa no caminho: sai pelo topo (base) das caixas,
      // passa acima (abaixo) dela, na parede, e entra pelo topo (base) da outra.
      const up = opts.detour === "cima";
      const clear = dia / 2 + 0.005;
      const ends = [ba, bb].map((bx) => bx.center[1] + ((up ? 1 : -1) * bx.size[1]) / 2);
      const yd = up ? Math.max(obstTop + clear, ...ends.map((e) => e + 0.05)) : Math.min(obstBot - clear, ...ends.map((e) => e - 0.05));
      const ea: Vec3 = [ca[0], ends[0], ca[2]];
      const eb: Vec3 = [cb[0], ends[1], cb[2]];
      return { vertices: [ea, [ca[0], yd, ca[2]], [cb[0], yd, cb[2]], eb], mode: "alvenaria" };
    }
    if (back < Infinity) {
      const fa: Vec3 = [ca[0] - n[0] * (ba.size[2] / 2), y, ca[2] - n[2] * (ba.size[2] / 2)];
      const fb: Vec3 = [cb[0] - n[0] * (bb.size[2] / 2), y, cb[2] - n[2] * (bb.size[2] / 2)];
      // Eixo do desvio atrás do fundo de todas as caixas envolvidas.
      const s = Math.min(back, dot(fa, n), dot(fb, n)) - dia / 2 - 0.005;
      const behind = (p: Vec3): Vec3 => {
        const k = s - dot(p, n);
        return [p[0] + n[0] * k, y, p[2] + n[2] * k];
      };
      return { vertices: [fa, behind(fa), behind(fb), fb], mode: "alvenaria" };
    }
    return { vertices: [boxExit({ ...ba, center: ca }, cb), boxExit({ ...bb, center: cb }, ca)], mode: "alvenaria" };
  }
  const inset = (p: Vec3, dep: number): Vec3 => {
    const k = apparent ? 0 : -(dep / 2 + EMBED_DEPTH / 2);
    return [p[0] + n[0] * k, p[1], p[2] + n[2] * k];
  };
  const va = inset([pa[0], y, pa[2]], depth[0]);
  const vb = inset([pb[0], y, pb[2]], depth[1]);
  return { vertices: [va, vb], mode: apparent ? "alvenaria-aparente" : "alvenaria" };
}
