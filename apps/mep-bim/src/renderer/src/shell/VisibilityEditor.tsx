// Editor de visibilidade (como "Visibilidade/Gráficos" do Revit): modelos IFC, tipos de
// elemento, sistemas e elementos ocultos. Marcado = visível. Usado em cada vista (só nela) e no
// projeto inteiro (todas as vistas, folhas e o 3D).
import { useMemo, useState } from "react";
import { DISCIPLINE_BY_ID, getTypeLabel } from "../../../core/disciplines";
import type { ElementInfo } from "../../../core/types";
import { annotationOn, ANNOTATIONS, setAnnotation, clearIsolate, elementKey, hasIsolate, LOCK_FIELD, toggleRule, type HideRules } from "../../../core/visibility";

export interface VisibilityCatalog {
  models: { key: string; label: string; count: number }[];
  elements: ElementInfo[];
  /** Nomes dos eixos do projeto (IfcGrid). */
  grids?: string[];
}

interface Props {
  title: string;
  hint: string;
  rules: HideRules | undefined;
  onChange: (r: HideRules) => void;
  catalog: VisibilityCatalog;
  /** Mostra os cadeados (travar sem ocultar). */
  locks?: boolean;
  /** Onde a trava vale (texto das dicas). */
  lockScope?: string;
}

export function VisibilityEditor({ title, hint, rules, onChange, catalog, locks, lockScope = "nesta vista" }: Props) {
  const [open, setOpen] = useState<Record<string, boolean>>({ models: true });
  const [q, setQ] = useState("");
  const r = rules ?? {};
  const { types, systems, byKey, disciplines } = useMemo(() => {
    const disciplines = new Map<string, number>();
    const types = new Map<string, number>();
    const systems = new Map<string, number>();
    const byKey = new Map<string, ElementInfo>();
    for (const e of catalog.elements) {
      types.set(e.ifcType, (types.get(e.ifcType) ?? 0) + 1);
      disciplines.set(e.discipline, (disciplines.get(e.discipline) ?? 0) + 1);
      for (const s of e.systems) systems.set(s, (systems.get(s) ?? 0) + 1);
      byKey.set(elementKey(e.expressID), e);
    }
    return {
      types: [...types.entries()].map(([k, n]) => ({ key: k, label: getTypeLabel(k), count: n })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
      systems: [...systems.entries()].map(([k, n]) => ({ key: k, label: k, count: n })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
      byKey,
      disciplines: [...disciplines.entries()]
        .map(([k, n]) => ({ key: k, label: DISCIPLINE_BY_ID[k as keyof typeof DISCIPLINE_BY_ID]?.label ?? k, count: n }))
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    };
  }, [catalog.elements]);
  const ql = q.trim().toLowerCase();
  const hiddenCount = (r.models?.length ?? 0) + (r.types?.length ?? 0) + (r.systems?.length ?? 0) + (r.elements?.length ?? 0) + (r.disciplines?.length ?? 0) + (r.annotations?.length ?? 0);
  const ghostCount = (r.ghostDisciplines?.length ?? 0) + (r.ghostTypes?.length ?? 0);
  const lockCount = (r.lockModels?.length ?? 0) + (r.lockDisciplines?.length ?? 0) + (r.lockTypes?.length ?? 0) + (r.lockSystems?.length ?? 0);

  const section = (
    k: "models" | "types" | "systems" | "disciplines",
    label: string,
    items: { key: string; label: string; count: number }[],
    ghostField?: "ghostDisciplines" | "ghostTypes",
  ) => {
    const list = ql ? items.filter((i) => i.label.toLowerCase().includes(ql)) : items;
    const hidden = new Set(r[k] ?? []);
    const ghost = new Set(ghostField ? (r[ghostField] ?? []) : []);
    const lockField = LOCK_FIELD[k];
    const locked = new Set(r[lockField] ?? []);
    return (
      <div className="vis-section" key={k}>
        <button className="vb-head sub" onClick={() => setOpen((o) => ({ ...o, [k]: !o[k] }))}>
          <span className={`caret ${open[k] ? "open" : ""}`}>▸</span> {label} <span className="muted">({items.length - items.filter((i) => hidden.has(i.key)).length}/{items.length} visíveis)</span>
        </button>
        {open[k] && (
          <ul className="vis-list">
            {list.map((i) => (
              <li key={i.key}>
                <label>
                  <input type="checkbox" checked={!hidden.has(i.key)} onChange={(e) => onChange(toggleRule(r, k, i.key, !e.target.checked))} />
                  <span className="grow">{i.label}</span>
                  <span className="muted small">{i.count}</span>
                  {ghostField && (
                    <button
                      className={`vis-ghost ${ghost.has(i.key) ? "on" : ""}`}
                      disabled={hidden.has(i.key)}
                      onClick={(e) => {
                        e.preventDefault();
                        onChange(toggleRule(r, ghostField, i.key, !ghost.has(i.key)));
                      }}
                      title={ghost.has(i.key) ? "Transparente: clique para voltar ao normal" : "Mostrar com transparência"}
                      aria-pressed={ghost.has(i.key)}
                    >
                      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                        <circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
                        <path d="M6 1.4a4.6 4.6 0 0 1 0 9.2z" fill="currentColor" />
                      </svg>
                    </button>
                  )}
                  {locks && (
                    <button
                      className={`vis-ghost vis-lock ${locked.has(i.key) ? "on" : ""}`}
                      disabled={hidden.has(i.key)}
                      onClick={(e) => {
                        e.preventDefault();
                        onChange(toggleRule(r, lockField, i.key, !locked.has(i.key)));
                      }}
                      title={
                        locked.has(i.key)
                          ? `Travado ${lockScope}: visível, mas não pode ser selecionado nem alterado. Clique para destravar`
                          : `Travar ${lockScope} (continua visível, sem seleção nem alteração)`
                      }
                      aria-pressed={locked.has(i.key)}
                    >
                      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                        <rect x="2.2" y="5.4" width="7.6" height="5.4" rx="1" fill={locked.has(i.key) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" />
                        <path d={locked.has(i.key) ? "M3.9 5.4V3.8a2.1 2.1 0 0 1 4.2 0v1.6" : "M3.9 5.4V3.8a2.1 2.1 0 0 1 4.2 0"} fill="none" stroke="currentColor" strokeWidth="1.2" />
                      </svg>
                    </button>
                  )}
                </label>
              </li>
            ))}
            {!list.length && <li className="muted small">Nada encontrado.</li>}
          </ul>
        )}
      </div>
    );
  };

  return (
    <div className="vis-editor">
      <div className="panel-head">
        <h3>
          {title} {hiddenCount > 0 && <span className="badge">{hiddenCount} oculto(s)</span>}
          {ghostCount > 0 && <span className="badge">{ghostCount} transparente(s)</span>}
          {lockCount > 0 && <span className="badge">{lockCount} travado(s)</span>}
        </h3>
        {hiddenCount + ghostCount + lockCount > 0 || hasIsolate(r) ? (
          <button className="link" onClick={() => onChange({})} title="Mostrar e destravar tudo de novo">
            mostrar tudo
          </button>
        ) : null}
      </div>
      <p className="muted small">{hint}</p>
      {hasIsolate(r) && (
        <p className="vis-isolate small">
          Isolado: só {r.isolate!.elements?.length ? `${r.isolate!.elements.length} elemento(s)` : r.isolate!.systems?.length ? `o(s) sistema(s) ${r.isolate!.systems.join(", ")}` : `a(s) disciplina(s) ${r.isolate!.disciplines!.map((d) => DISCIPLINE_BY_ID[d as keyof typeof DISCIPLINE_BY_ID]?.label ?? d).join(", ")}`} visível(is).{" "}
          <button className="link" onClick={() => onChange(clearIsolate(r))}>
            desfazer isolamento
          </button>
        </p>
      )}
      <input className="vis-search" placeholder="Buscar disciplina, tipo, sistema ou modelo…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="vis-section">
        <div className="vb-head sub">Indicações</div>
        <ul className="vis-list">
          {ANNOTATIONS.map((a) => (
            <li key={a.key}>
              <label>
                <input type="checkbox" checked={annotationOn(r, a.key)} onChange={(e) => onChange(setAnnotation(r, a.key, e.target.checked))} />
                <span className="grow">{a.label}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      {(catalog.grids?.length ?? 0) > 0 && (
        <div className="vis-section">
          <button className="vb-head sub" onClick={() => setOpen((o) => ({ ...o, grids: !o.grids }))} title="Eixos do IFC pelo nome: desmarque os que não devem aparecer (ex.: eixos fora do lugar no modelo)">
            <span className={`caret ${open.grids ? "open" : ""}`}>▸</span> Eixos <span className="muted">({catalog.grids!.length - catalog.grids!.filter((t) => r.grids?.includes(t)).length}/{catalog.grids!.length} visíveis)</span>
          </button>
          {open.grids && (
            <ul className="vis-list">
              {catalog.grids!.filter((t) => !ql || t.toLowerCase().includes(ql)).map((t) => (
                <li key={t}>
                  <label>
                    <input type="checkbox" checked={!r.grids?.includes(t)} onChange={(e) => onChange(toggleRule(r, "grids", t, !e.target.checked))} />
                    <span className="grow">Eixo {t}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {section("models", "Modelos IFC", catalog.models)}
      {section("disciplines", "Disciplinas", disciplines, "ghostDisciplines")}
      {section("types", "Tipos de elemento", types, "ghostTypes")}
      {systems.length > 0 && section("systems", "Sistemas", systems)}
      {(r.elements?.length ?? 0) > 0 && (
        <div className="vis-section">
          <div className="vb-head sub">Elementos ocultos ({r.elements!.length})</div>
          <ul className="vis-list">
            {r.elements!.slice(0, 50).map((k) => {
              const e = byKey.get(k);
              return (
                <li key={k}>
                  <span className="grow">{e ? `${e.name} · ${getTypeLabel(e.ifcType)}` : `elemento ${k}`}</span>
                  <button className="link" onClick={() => onChange(toggleRule(r, "elements", k, false))}>
                    mostrar
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Ocultar a seleção: o elemento, o tipo ou o sistema, nesta vista ou em todas. */
export function HideSelectionBar({ count, hasView, onHide }: { count: number; hasView: boolean; onHide: (what: "elements" | "types" | "systems", where: "view" | "all") => void }) {
  const [where, setWhere] = useState<"view" | "all">(hasView ? "view" : "all");
  const w = hasView ? where : "all";
  return (
    <div className="hide-bar">
      <span className="small">Ocultar {count > 1 ? `os ${count} selecionados` : "o selecionado"}:</span>
      <div className="btn-row wrap tight">
        <button className="btn small" onClick={() => onHide("elements", w)} title="Só estes elementos">
          Elemento
        </button>
        <button className="btn small" onClick={() => onHide("types", w)} title="Todos os elementos do mesmo tipo">
          Tipo
        </button>
        <button className="btn small" onClick={() => onHide("systems", w)} title="Todos os elementos do mesmo sistema">
          Sistema
        </button>
        <select value={w} onChange={(e) => setWhere(e.target.value as "view" | "all")} disabled={!hasView} title="Onde ocultar">
          <option value="view">nesta vista</option>
          <option value="all">em todas as vistas</option>
        </select>
      </div>
    </div>
  );
}
