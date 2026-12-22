// Arquivo de projeto (.locacao.json): pontos locados e trechos, em
// coordenadas do IFC de origem. Versão 2 acrescenta "trechos"; a versão 1
// (só pontos) continua sendo lida.
import { lerPecasArquitetura, pecasArquiteturaVazia, type PecasArquitetura } from "./hidr/substituicao";
import type { ProjectStamp } from "./plan/titleLayout";
import type { SpaceZone } from "./autoCircuits";
import { pruneGroups, readGroups, writeGroups, type GroupData, type StoredGroups } from "./groups";
import type { CoordinateSystem } from "./math";
import { deserializePoints, serializePoints, type LocacaoFile, type PlacedPoint } from "./points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "./runs";
import { newCircuitId, type Circuit, type CircuitType } from "./circuits";
import type { Vec3 } from "./types";
import { EMPTY_PROGRAM, type ProgramState } from "./program";
import type { LinkMeta } from "../ifc/federate";
import { isEmptyRules, type HideRules } from "./visibility";
import type { DoorOverride } from "./plan/build";
import { readArch, writeArch, type ArchElement } from "./arch";
import { EMPTY_CDE, EMPTY_CODING, type CdeData } from "./cde";
import type { GeorefSettings } from "./georef";
import type { BasePoint } from "./dxf/basePoint";
import { eletricaExternaVazia, lerEletricaExterna, type EletricaExterna } from "./eletricaExterna";
import { lerLuminotecnica, luminotecnicaVazia, type Luminotecnica } from "./luz/calculo";
import { refsFromFile, refsToFile, syncDraftIds, type DraftEntity } from "./draft";
import { migrateViews, type ViewDef } from "./views";
import type { SheetDef } from "./viewDrawing";
import type { Discipline } from "./types";
import type { BuildingProfile } from "./building";
import type { ProjectChoices } from "./alternatives";
import { normalizeInstall, withInstallDefaults, type ConduitInstall, type InstallSettings } from "./conduits";
import type { DwgBase, Underlay } from "./dxf/underlay";

/** Vista 3D criada pelo usuário (coordenadas do projeto, m). */
export interface SavedView {
  id: string;
  name: string;
  eye: Vec3;
  target: Vec3;
}

export interface ProjectData {
  points: PlacedPoint[];
  runs: Run[];
  circuits: Circuit[];
  /** Programa de necessidades por ambiente (versão 4). */
  program?: ProgramState;
  /** Vínculos IFC (referências externas). */
  links?: LinkMeta[];
  /** Coordenadas do projeto (do IFC ou informadas). */
  georef?: GeorefSettings | null;
  /** Desenho 2D (anotações) na planta. */
  drafts?: DraftEntity[];
  /** Vistas (trabalho e documentação): plantas, ampliações, cortes e 3D. */
  views?: ViewDef[];
  /** Folhas com as vistas de documentação. */
  sheets?: SheetDef[];
  /** Disciplinas que este projeto entrega (o IFC da disciplina). */
  disciplines?: Discipline[];
  /** Marca de referência por grupo e elemento escolhido entre equivalentes. */
  choices?: ProjectChoices;
  /** Medidas das formas de instalação no empreendimento. */
  installSettings?: InstallSettings;
  /** Perfil do empreendimento (torres, pavimentos, alturas). */
  profile?: BuildingProfile | null;
  /** Visibilidade geral (modelos, tipos, sistemas e elementos ocultos em todas as vistas). */
  visibility?: HideRules;
  /** Ajustes das portas do IFC (por GlobalId). */
  doors?: Record<string, DoorOverride>;
  /** Arquitetura e estrutura modeladas no app (coordenadas do IFC). */
  arch?: ArchElement[];
  /** Gestão da informação (ISO 19650). */
  cde?: CdeData;
  /** Fundos em DWG/DXF por pavimento (coordenadas do projeto, m). */
  underlays?: Underlay[];
  /** Projeto sem IFC: pavimentos do modelo base gerado. */
  base?: DwgBase | null;
  /** Ponto base do projeto: posiciona os fundos DWG de todos os pavimentos. */
  basePoint?: BasePoint | null;
  /** Grupos de instalações repetidas (banheiros, apartamentos, pavimentos). */
  groups?: GroupData;
  /** Ajustes dos pavimentos: nível do modelo → pavimento do modelo cujo andar ele integra ("" = andar próprio). */
  floorMap?: Record<string, string>;
  /** Carimbo padronizado: campos globais (cliente, empreendimento, disciplina…) e logo do cliente. */
  stamp?: ProjectStamp;
  /** Zona escolhida para os ambientes (circuitação automática), por GlobalId do IfcSpace. */
  spaceZones?: Record<string, SpaceZone>;
  /** Peças hidráulicas da arquitetura substituídas pelas do app (correspondência e vínculos). */
  archFixtures?: PecasArquitetura;
  /** Pontos elétricos de arquivos externos. */
  eletricaExterna?: EletricaExterna;
  /** Cálculo luminotécnico: arquivos fotométricos e parâmetros. */
  luminotecnica?: Luminotecnica;
}

interface StoredCircuit {
  uid: string;
  quadro: string;
  nome: string;
  descricao: string;
  tipo: CircuitType;
  fases: 1 | 2 | 3;
  ligacao: string;
  fatorPotencia: number;
  fca: number;
  quedaMaxima: number;
  smarteasyweb?: import("./circuits").CircuitWebResult;
}

interface StoredRun {
  guid: string;
  tipo: string;
  etiqueta: string;
  bitola: string;
  largura: number;
  altura: number;
  sistema: string;
  declividade: number;
  /** Vértices do eixo em coordenadas IFC (metros, Z para cima). */
  vertices: Vec3[];
  parametros: Record<string, string | number>;
  circuito?: string | null;
  /** Eletrodutos: forma de instalação. */
  instalacao?: ConduitInstall;
  /** Caixas de passagem indicadas pelo usuário: distância (m) desde o início do trecho. */
  caixasEm?: number[];
}

export interface ProjectFile extends LocacaoFile {
  trechos?: StoredRun[];
  circuitos?: StoredCircuit[];
  programa?: ProgramState;
  georreferenciamento?: GeorefSettings;
  desenhos?: DraftEntity[];
  vistas?: ViewDef[];
  folhas?: SheetDef[];
  disciplinas?: Discipline[];
  marcas?: Record<string, string>;
  instalacoes?: InstallSettings;
  empreendimento?: BuildingProfile;
  visibilidade?: HideRules;
  portas?: Record<string, DoorOverride>;
  arquitetura?: Omit<ArchElement, "id">[];
  gestao?: CdeData;
  fundos?: Underlay[];
  pontoBase?: BasePoint;
  pavimentos?: Record<string, string>;
  carimbo?: Record<string, unknown>;
  zonasAmbientes?: Record<string, unknown>;
  pecasArquitetura?: unknown;
  pontosExternos?: unknown;
  luminotecnica?: unknown;
  modeloBase?: DwgBase;
  variantes?: Record<string, string>;
  grupos?: StoredGroups;
  vinculos?: { id: string; nome: string; caminho: string | null; disciplina: LinkMeta["discipline"]; visivel: boolean; transparente: boolean; alinhamento?: LinkMeta["align"]; cde?: LinkMeta["cde"] }[];
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

export function serializeProject(data: ProjectData, cs: CoordinateSystem, modelName: string | null): ProjectFile {
  return {
    ...serializePoints(data.points, cs, modelName),
    versao: 4,
    trechos: data.runs.map((r) => ({
      guid: r.guid,
      tipo: r.typeId,
      etiqueta: r.tag,
      bitola: r.size.label,
      largura: r.size.width,
      altura: r.size.height,
      sistema: r.system,
      declividade: r.slope,
      vertices: r.vertices.map((v) => cs.worldToIfc(v).map(round6) as Vec3),
      parametros: r.params,
      ...(r.circuit ? { circuito: r.circuit } : {}),
      ...(r.install ? { instalacao: r.install } : {}),
      ...(r.boxesAt?.length ? { caixasEm: r.boxesAt.map(round6) } : {}),
    })),
    circuitos: data.circuits.map((c) => ({
      uid: c.uid,
      quadro: c.panel,
      nome: c.name,
      descricao: c.description,
      tipo: c.type,
      fases: c.poles,
      ligacao: c.phases,
      fatorPotencia: c.powerFactor,
      fca: c.correction,
      quedaMaxima: c.dropLimit,
      ...(c.web ? { smarteasyweb: c.web } : {}),
    })),
    ...(data.program && Object.keys(data.program.rooms).length ? { programa: data.program } : {}),
    ...(data.georef ? { georreferenciamento: data.georef } : {}),
    ...(data.drafts?.length ? { desenhos: refsToFile(data.drafts, data.points, data.runs) } : {}),
    ...(data.views?.length ? { vistas: data.views } : {}),
    ...(data.sheets?.length ? { folhas: data.sheets } : {}),
    ...(data.disciplines?.length ? { disciplinas: data.disciplines } : {}),
    ...(data.choices && Object.keys(data.choices.brands).length ? { marcas: data.choices.brands } : {}),
    ...(data.choices && Object.keys(data.choices.variants).length ? { variantes: data.choices.variants } : {}),
    ...(data.installSettings ? { instalacoes: data.installSettings } : {}),
    ...(data.profile?.floors.length || (data.profile?.towers.length ?? 0) > 1 || data.profile?.unidades?.units.length ? { empreendimento: data.profile! } : {}),
    ...(!isEmptyRules(data.visibility) || data.visibility?.annotations?.length || data.visibility?.shown?.length || data.visibility?.ghostDisciplines?.length || data.visibility?.ghostTypes?.length ||
    data.visibility?.lockModels?.length ||
    data.visibility?.lockDisciplines?.length ||
    data.visibility?.lockTypes?.length ||
    data.visibility?.lockSystems?.length
      ? { visibilidade: data.visibility }
      : {}),
    ...(data.doors && Object.keys(data.doors).length ? { portas: data.doors } : {}),
    ...(data.arch?.length ? { arquitetura: writeArch(data.arch) } : {}),
    ...(data.underlays?.length ? { fundos: data.underlays } : {}),
    ...(data.basePoint ? { pontoBase: data.basePoint } : {}),
    ...(data.floorMap && Object.keys(data.floorMap).length ? { pavimentos: data.floorMap } : {}),
    ...(data.stamp && Object.values(data.stamp).some((v) => v) ? { carimbo: data.stamp } : {}),
    ...(data.spaceZones && Object.keys(data.spaceZones).length ? { zonasAmbientes: data.spaceZones } : {}),
    ...(!pecasArquiteturaVazia(data.archFixtures) ? { pecasArquitetura: data.archFixtures } : {}),
    ...(!eletricaExternaVazia(data.eletricaExterna) ? { pontosExternos: data.eletricaExterna } : {}),
    ...(!luminotecnicaVazia(data.luminotecnica) ? { luminotecnica: data.luminotecnica } : {}),
    ...(data.base ? { modeloBase: data.base } : {}),
    ...(() => {
      const g = data.groups && writeGroups(pruneGroups(data.groups, data.points, data.runs), (v) => cs.worldToIfc(v).map(round6) as Vec3);
      return g ? { grupos: g } : {};
    })(),
    ...(data.cde && (data.cde.coding.projeto || data.cde.emissoes.length || Object.keys(data.cde.modelos).length || data.cde.servidor) ? { gestao: data.cde } : {}),
    ...(data.links?.length
      ? { vinculos: data.links.map((l) => ({ id: l.id, nome: l.name, caminho: l.path, disciplina: l.discipline, visivel: l.visible, transparente: l.translucent, ...(l.align ? { alinhamento: l.align } : {}), ...(l.cde ? { cde: l.cde } : {}) })) }
      : {}),
  };
}

export function deserializeProject(json: unknown, cs: CoordinateSystem): ProjectData {
  const points = deserializePoints(json, cs);
  const file = json as ProjectFile;
  const runs: Run[] = (file.trechos ?? []).map((s) => {
    if (!RUN_TYPE_BY_ID[s.tipo]) throw new Error(`Tipo de trecho desconhecido: ${s.tipo}`);
    return {
      id: newRunId(),
      guid: s.guid,
      typeId: s.tipo,
      tag: s.etiqueta,
      size: { label: s.bitola, width: s.largura, height: s.altura },
      system: s.sistema,
      slope: s.declividade ?? 0,
      vertices: s.vertices.map((v) => cs.ifcToWorld(v)),
      params: s.parametros ?? {},
      circuit: s.circuito ?? null,
      ...(normalizeInstall(s.instalacao) ? { install: normalizeInstall(s.instalacao) } : {}),
      ...(Array.isArray(s.caixasEm) && s.caixasEm.length ? { boxesAt: s.caixasEm.map(Number).filter((d) => Number.isFinite(d) && d >= 0) } : {}),
    };
  });
  const circuits: Circuit[] = (file.circuitos ?? []).map((c) => ({
    id: newCircuitId(),
    uid: c.uid,
    panel: c.quadro,
    name: c.nome,
    description: c.descricao ?? "",
    type: c.tipo ?? "tug",
    poles: c.fases ?? 1,
    phases: c.ligacao ?? "A",
    powerFactor: c.fatorPotencia ?? 0.92,
    correction: c.fca ?? 1,
    dropLimit: c.quedaMaxima ?? 4,
    ...(c.smarteasyweb && typeof c.smarteasyweb === "object" ? { web: c.smarteasyweb } : {}),
  }));
  const program: ProgramState = file.programa && typeof file.programa === "object" && file.programa.rooms ? file.programa : EMPTY_PROGRAM;
  const links: LinkMeta[] = (file.vinculos ?? []).map((v) => ({
    id: v.id,
    name: v.nome,
    path: v.caminho ?? null,
    discipline: v.disciplina ?? "auto",
    visible: v.visivel !== false,
    translucent: !!v.transparente,
    ...(v.alinhamento ? { align: v.alinhamento } : {}),
    ...(v.cde && typeof v.cde.docId === "string" ? { cde: v.cde } : {}),
  }));
  const drafts = Array.isArray(file.desenhos) ? refsFromFile(file.desenhos, points, runs) : [];
  syncDraftIds(drafts);
  return { points, runs, circuits, program, links, georef: file.georreferenciamento ?? null, drafts,
    views: migrateViews(file.vistas),
    sheets: Array.isArray(file.folhas) ? file.folhas : [],
    disciplines: Array.isArray(file.disciplinas) ? file.disciplinas : [],
    choices: { brands: file.marcas ?? {}, variants: file.variantes ?? {} },
    installSettings: withInstallDefaults(file.instalacoes),
    profile: file.empreendimento && Array.isArray(file.empreendimento.floors) && Array.isArray(file.empreendimento.towers) ? file.empreendimento : null,
    visibility: file.visibilidade && typeof file.visibilidade === "object" ? file.visibilidade : {},
    doors: file.portas && typeof file.portas === "object" ? file.portas : {},
    arch: readArch(file.arquitetura),
    cde:
      file.gestao && typeof file.gestao === "object"
        ? {
            coding: { ...EMPTY_CODING, ...(file.gestao.coding ?? {}) },
            modelos: dropOldCdeIds(file.gestao.modelos ?? {}),
            emissoes: Array.isArray(file.gestao.emissoes) ? file.gestao.emissoes : [],
            ...(typeof file.gestao.servidor?.empreendimentoId === "string" ? { servidor: file.gestao.servidor } : {}),
          }
        : EMPTY_CDE,
    underlays: readUnderlays(file.fundos),
    basePoint: readBasePoint(file.pontoBase),
    floorMap:
      file.pavimentos && typeof file.pavimentos === "object"
        ? Object.fromEntries(Object.entries(file.pavimentos).filter(([, v]) => typeof v === "string"))
        : {},
    groups: readGroups(file.grupos, (v) => cs.ifcToWorld(v)),
    spaceZones:
      file.zonasAmbientes && typeof file.zonasAmbientes === "object"
        ? (Object.fromEntries(Object.entries(file.zonasAmbientes).filter(([, v]) => v === "seca" || v === "molhada" || v === "externa")) as Record<string, SpaceZone>)
        : {},
    archFixtures: lerPecasArquitetura(file.pecasArquitetura),
    eletricaExterna: lerEletricaExterna(file.pontosExternos),
    luminotecnica: lerLuminotecnica(file.luminotecnica),
    stamp: file.carimbo && typeof file.carimbo === "object" ? Object.fromEntries(Object.entries(file.carimbo).filter(([, v]) => typeof v === "string")) : {},
    base: file.modeloBase && file.modeloBase.tipo === "dwg" && Array.isArray(file.modeloBase.pavimentos) ? file.modeloBase : null,
  };
}

/** Fundos DWG gravados no projeto (descarta os malformados). */
function readBasePoint(v: unknown): BasePoint | null {
  const ok = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x));
  const b = v as BasePoint | undefined;
  return b && typeof b === "object" && ok(b.p) && ok(b.q) ? { p: b.p, q: b.q } : null;
}

function readUnderlays(list: unknown): Underlay[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (u): u is Underlay => !!u && typeof u === "object" && typeof (u as Underlay).storey === "string" && Array.isArray((u as Underlay).layers) && Array.isArray((u as Underlay).lines) && Array.isArray((u as Underlay).texts),
  );
}

/** Ids do antigo CDE local eram números; no SmartEasyWEB são texto (o documento é achado de novo pelo código). */
function dropOldCdeIds<T extends Record<string, { cdeId?: unknown } | undefined>>(m: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(m)) out[k] = v && typeof v.cdeId !== "string" ? (({ cdeId: _old, ...rest }) => rest)(v) : v;
  return out as T;
}
