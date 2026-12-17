// Navegador de vistas (como o do Revit): Vistas 3D (geral e uma por pavimento), Plantas,
// Ampliações, Cortes, Vistas específicas (fluxogramas) e Folhas. Cada pavimento (e cada nível de
// laje do pavimento) abre a planta geral de Trabalho; piso/teto (na Documentação), trabalho/documentação e a faixa
// de visualização (base, corte inferior e superior) ficam na barra de vistas.
import { useState } from "react";
import { DISCIPLINES } from "../../../core/disciplines";
import type { Discipline } from "../../../core/types";
import type { SheetDef } from "../../../core/viewDrawing";
import { BUILTIN_3D_PREFIX, isFloorPlanId, type PlanType, type ViewDef, type ViewKind, type ViewSection } from "../../../core/views";

/** Chave da vista aberta: "pav:<pavimento>::<nível>", "view:<id>" ou "sheet:<id>". */
export type ViewKey = string;

/** Entrada de pavimento no navegador: um por pavimento e, se houver, por nível de laje. */
export interface FloorEntry {
  /** Pavimento principal do andar (no modelo). */
  storey: string;
  sub: number;
  /** Nome do andar ("TÉRREO" para "TÉRREO - ACABADO", "TÉRREO (OSSO)" e "TÉRREO FORRO"). */
  name: string;
  /** Nível da laje (ex.: "+0,45") quando o pavimento tem mais de um. */
  levelLabel: string | null;
}

interface Props {
  floors: FloorEntry[];
  views: ViewDef[];
  sheets: SheetDef[];
  active: ViewKey | null;
  /** Disciplinas do projeto (o IFC que este projeto entrega). */
  disciplines: Discipline[];
  available: Discipline[];
  onDisciplines: (d: Discipline[]) => void;
  onOpen: (key: ViewKey) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (key: ViewKey) => void;
  /** Cria uma cópia semelhante da vista, do pavimento (planta à parte), da vista 3D ou da folha. */
  onDuplicate: (key: ViewKey) => void;
  onNewSheet: () => void;
  /** Andares do modelo (uma vista 3D para cada) e a vista 3D por pavimento aberta. */
  storeys: { storey: string; name: string }[];
  /** Níveis de cada andar que ainda não estão no navegador (para criar). */
  levelChoices: { storey: string; name: string; levels: { sub: number; label: string }[] }[];
  /** Cria uma planta em outro nível do andar (sub ≥ 1). */
  onAddLevel: (storey: string, sub: number) => void;
  /** Cria outra vista (planta independente) do andar. */
  onAddPlanView: (storey: string) => void;
  /** Níveis do modelo (de baixo para cima), com a cota e o pavimento (principal) em que estão. */
  modelLevels: { name: string; label: string; floor: string }[];
  /** Passa o nível para o andar do pavimento indicado ("" = andar próprio). */
  onAssignLevel: (storey: string, floor: string) => void;
  /** Volta ao agrupamento automático (pelo conteúdo do modelo). */
  onResetFloors: (() => void) | null;
  storey3d: string | null;
  /** Vista 3D: null = geral (modelo completo). */
  onOpen3d: (storey: string | null) => void;
}

const KINDS: { kind: ViewKind; label: string }[] = [
  { kind: "ampliacao", label: "Ampliações" },
  { kind: "corte", label: "Cortes" },
  { kind: "isometrico", label: "Isométricos" },
  { kind: "fluxograma", label: "Vistas específicas" },
];
const MEP = DISCIPLINES.filter((d) => d.isMep);

export const floorKey = (storey: string, sub = 0) => `pav:${storey}::${sub}`;
export function parseFloorKey(key: ViewKey): { storey: string; sub: number } | null {
  if (!key.startsWith("pav:")) return null;
  const rest = key.slice(4);
  const i = rest.lastIndexOf("::");
  return i < 0 ? { storey: rest, sub: 0 } : { storey: rest.slice(0, i), sub: Number(rest.slice(i + 2)) || 0 };
}

export function VistasBrowser({ floors, views, sheets, active, disciplines, available, onDisciplines, onOpen, onRename, onDelete, onDuplicate, onNewSheet, storeys, onOpen3d, levelChoices, onAddLevel, onAddPlanView, modelLevels, onAssignLevel, onResetFloors }: Props) {
  const [arranging, setArranging] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  /** Formulário "novo nível ou vista do pavimento". */
  const [adding, setAdding] = useState<{ storey: string; what: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const toggle = (k: string) => setClosed((c) => ({ ...c, [k]: !c[k] }));
  /** Ordem das folhas na lista: de criação, crescente ou decrescente pelo nome (001, 002… 101). */
  const [sheetOrder, setSheetOrder] = useState<"criacao" | "asc" | "desc">("criacao");
  const sortedSheets = sortSheets(sheets, sheetOrder);

  const item = (key: ViewKey, label: string, opts: { id?: string; deletable?: boolean; copyable?: boolean; hint?: string; tag?: string } = {}) => (
    <li key={key} className={`vb-item ${active === key ? "on" : ""}`} title={opts.hint}>
      {editing === key && opts.id ? (
        <input
          className="vb-rename"
          autoFocus
          defaultValue={label}
          onBlur={(e) => (onRename(opts.id!, e.target.value.trim() || label), setEditing(null))}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(null);
          }}
        />
      ) : (
        <button className="vb-open" onClick={() => (key === "3d:geral" ? onOpen3d(null) : key.startsWith("3d:pav:") ? onOpen3d(key.slice(7)) : onOpen(key))} onDoubleClick={() => opts.id && setEditing(key)}>
          {label}
          {opts.tag && <span className="vb-tag small">{opts.tag}</span>}
        </button>
      )}
      {opts.copyable !== false && (
        <button className="link vb-act vb-copy" title="Criar uma cópia semelhante" onClick={() => onDuplicate(key)}>
          +
        </button>
      )}
      <button
        className="link danger-link vb-act vb-del"
        disabled={!opts.deletable}
        title={opts.deletable ? "Excluir" : "Vem do modelo e não pode ser excluída (crie uma cópia para trabalhar à parte)"}
        onClick={() => opts.deletable && window.confirm(`Excluir "${label}"?`) && onDelete(key)}
      >
        ✕
      </button>
    </li>
  );

  const group = (k: string, label: string, list: JSX.Element[], empty?: string, extra?: JSX.Element, tools?: JSX.Element) => (
    <li key={k} className="vb-group">
      <div className="vb-head-row">
        <button className="vb-head" onClick={() => toggle(k)}>
          <span className={`caret ${closed[k] ? "" : "open"}`}>▸</span> {label} <span className="muted">({list.length})</span>
        </button>
        {tools}
      </div>
      {!closed[k] && (
        <ul>
          {list.length ? list : empty ? <div className="vb-empty muted small">{empty}</div> : null}
          {extra}
        </ul>
      )}
    </li>
  );

  const tagOf = (v: ViewDef) => (v.section === "documentacao" ? "doc" : undefined);
  const custom = (kind: ViewKind) =>
    views
      .filter((v) => v.kind === kind && !isFloorPlanId(v.id) && !v.id.startsWith(BUILTIN_3D_PREFIX))
      .map((v) => item(`view:${v.id}`, v.name, { id: v.id, deletable: true, tag: tagOf(v), hint: v.section === "documentacao" ? "Documentação (vai para as folhas)" : "Trabalho" }));

  // Vistas à parte de cada pavimento logo abaixo dele.
  const planViews = views.filter((v) => v.kind === "planta" && !isFloorPlanId(v.id));
  const viewItem = (v: ViewDef) => item(`view:${v.id}`, v.name, { id: v.id, deletable: true, tag: tagOf(v), hint: v.section === "documentacao" ? "Documentação (vai para as folhas)" : "Trabalho" });
  const floorItems = floors.flatMap((f, i) => [
    item(floorKey(f.storey, f.sub), f.levelLabel ? `${f.name} (${f.levelLabel})` : f.name, {
      hint: "Abre a planta geral de trabalho; Piso/Teto (na Documentação) e Trabalho/Documentação na barra de vistas",
      deletable: f.sub > 0,
    }),
    ...(floors[i + 1]?.storey === f.storey ? [] : planViews.filter((v) => v.storey === f.storey).map(viewItem)),
  ]);
  const choice = adding ? levelChoices.find((c) => c.storey === adding.storey) : undefined;
  const addForm = adding ? (
    <li className="vb-add">
      <select value={adding.storey} onChange={(e) => setAdding({ storey: e.target.value, what: "vista" })} title="Pavimento">
        {levelChoices.map((c) => (
          <option key={c.storey} value={c.storey}>
            {c.name}
          </option>
        ))}
      </select>
      <select value={adding.what} onChange={(e) => setAdding({ ...adding, what: e.target.value })} title="O que criar">
        <option value="vista">Nova vista (planta à parte)</option>
        {choice?.levels.map((l) => (
          <option key={l.sub} value={String(l.sub)}>
            Nível {l.label}
          </option>
        ))}
      </select>
      <button
        className="btn small"
        onClick={() => {
          if (adding.what === "vista") onAddPlanView(adding.storey);
          else onAddLevel(adding.storey, Number(adding.what));
          setAdding(null);
        }}
      >
        Criar
      </button>
      <button className="link" onClick={() => setAdding(null)}>
        Cancelar
      </button>
    </li>
  ) : arranging ? (
    <li className="vb-arrange">
      <div className="muted small">
        Cada nível do modelo e o pavimento em que ele entra. Automático: os níveis com paredes e laje de piso são os pavimentos; forros, níveis de
        referência e de acabamento entram no pavimento de baixo.
      </div>
      <table className="small">
        <tbody>
          {modelLevels.map((l) => (
            <tr key={l.name}>
              <td title={l.name}>{l.name}</td>
              <td className="muted">{l.label}</td>
              <td>
                <select value={l.floor} onChange={(e) => onAssignLevel(l.name, e.target.value)}>
                  {storeys.map((s) => (
                    <option key={s.storey} value={s.storey}>
                      {s.name}
                    </option>
                  ))}
                  {!storeys.some((s) => s.storey === l.name) && <option value="">próprio pavimento</option>}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="inline-row">
        {onResetFloors && (
          <button className="link" onClick={onResetFloors}>
            voltar ao automático
          </button>
        )}
        <button className="btn small" onClick={() => setArranging(false)}>
          Fechar
        </button>
      </div>
    </li>
  ) : (
    <li>
      <button className="link vb-new" title="Quais níveis do modelo formam cada pavimento" onClick={() => setArranging(true)}>
        Ajustar pavimentos…
      </button>
      <button
        className="link vb-new"
        title="Cria outro nível do pavimento (osso, forro, laje em outro nível) ou outra vista da planta"
        onClick={() => levelChoices.length && setAdding({ storey: levelChoices[0].storey, what: "vista" })}
      >
        + Nível ou vista do pavimento
      </button>
    </li>
  );
  // Plantas extras de outros pavimentos (de projetos antigos) entram no fim.
  const extraPlans = planViews.filter((v) => !floors.some((f) => f.storey === v.storey)).map(viewItem);

  const toggleDisc = (d: Discipline) => onDisciplines(disciplines.includes(d) ? disciplines.filter((x) => x !== d) : [...disciplines, d]);

  return (
    <div className="vistas-browser">
      <ul className="vb-tree">
        {group("3d", "Vistas 3D", [
          item("3d:geral", "Geral", { hint: "Modelo completo em 3D" }),
          ...storeys.map(({ storey: st, name }) => item(`3d:pav:${st}`, name, { hint: `3D só do pavimento ${name}` })),
          ...custom("3d"),
        ])}
        {group("pav", "Plantas", [...floorItems, ...extraPlans], undefined, addForm)}
        {KINDS.map(({ kind, label }) => group(`k:${kind}`, label, custom(kind), emptyHint(kind)))}
        {group(
          "folhas",
          "Folhas",
          sortedSheets.map((s) => item(`sheet:${s.id}`, s.name, { deletable: true })),
          undefined,
          <li>
            <button className="link vb-new" onClick={onNewSheet}>
              + Nova folha
            </button>
          </li>,
          sheets.length > 1 ? (
            <button
              className="vb-sort"
              onClick={() => setSheetOrder((o) => (o === "criacao" ? "asc" : o === "asc" ? "desc" : "criacao"))}
              title={
                sheetOrder === "criacao"
                  ? "Ordem de criação. Clique: ordem crescente (A→Z, 001→999)"
                  : sheetOrder === "asc"
                    ? "Ordem crescente. Clique: ordem decrescente"
                    : "Ordem decrescente. Clique: volta à ordem de criação"
              }
            >
              {sheetOrder === "criacao" ? "Ordenar" : sheetOrder === "asc" ? "A→Z ↑" : "Z→A ↓"}
            </button>
          ) : undefined,
        )}
      </ul>
      <div className="vb-disc">
        <div className="field-label" title="As disciplinas que o IFC deste projeto entrega. Na Documentação, só elas aparecem (as demais podem entrar em meio-tom).">
          Disciplinas do projeto (IFC)
        </div>
        <div className="chips">
          {MEP.filter((d) => available.includes(d.id) || disciplines.includes(d.id) || ["eletrica", "hidraulica", "hvac", "incendio"].includes(d.id)).map((d) => {
            const on = disciplines.includes(d.id);
            return (
              <button key={d.id} className={`chip small ${on ? "on" : ""}`} style={on ? { borderColor: d.color, background: d.color + "33" } : undefined} onClick={() => toggleDisc(d.id)}>
                {d.label.replace(" / Climatização", "").replace(" / Dados", "")}
              </button>
            );
          })}
        </div>
        {!disciplines.length && <div className="muted small">Nenhuma marcada: a documentação mostra todas as instalações.</div>}
      </div>
    </div>
  );
}

function emptyHint(kind: ViewKind): string {
  if (kind === "ampliacao") return "Geral › Ampliação";
  if (kind === "corte") return "Geral › Corte por linha";
  if (kind === "isometrico") return "Hidráulica › Isométrico";
  if (kind === "3d") return "Geral › Vista 3D no local ou Corte pela seleção";
  if (kind === "fluxograma") return "Elétrica › Novo fluxograma";
  return "";
}

/** Prefixo da planta de pavimento aberta (estado da barra de vistas) por seção e tipo. */
export const PLAN_PREFIX = {
  trabalho: { piso: "trab", teto: "trab-teto", geral: "trab-geral" },
  documentacao: { piso: "doc", teto: "doc-teto", geral: "doc-geral" },
} as const;
/** Planta aberta ao entrar num pavimento: a geral de Trabalho. */
export const DEFAULT_PLAN_KEY = "trab-geral";
/** Planta de pavimento pela chave do estado ("trab", "trab-teto", "doc", "doc-teto"). */
export function parsePlanKey(key: string): { section: ViewSection; type: PlanType } | null {
  const p = key.includes(":") ? key.slice(0, key.indexOf(":")) : key;
  if (p === "trab") return { section: "trabalho", type: "piso" };
  if (p === "trab-teto") return { section: "trabalho", type: "teto" };
  if (p === "doc") return { section: "documentacao", type: "piso" };
  if (p === "doc-teto") return { section: "documentacao", type: "teto" };
  if (p === "trab-geral") return { section: "trabalho", type: "geral" };
  if (p === "doc-geral") return { section: "documentacao", type: "geral" };
  return null;
}

/** Folhas em ordem de criação, crescente ou decrescente pelo nome (números em ordem numérica: 2 antes de 10). */
export function sortSheets<T extends { name: string }>(sheets: T[], order: "criacao" | "asc" | "desc"): T[] {
  if (order === "criacao") return sheets;
  const cmp = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" }).compare;
  const out = [...sheets].sort((a, b) => cmp(a.name, b.name));
  return order === "desc" ? out.reverse() : out;
}
