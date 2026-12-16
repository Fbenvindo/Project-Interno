// Menu do botão direito sobre um elemento (planta, cortes e 3D): ocultar ou isolar o elemento,
// o sistema ou a disciplina dele, e mostrar tudo de novo.
import { useEffect } from "react";
import { DISCIPLINE_BY_ID } from "../../../core/disciplines";
import type { ElementInfo } from "../../../core/types";
import type { IsolateField } from "../../../core/visibility";

export type VisibilityAction =
  | { op: "hide" | "isolate"; field: IsolateField }
  | { op: "show-all" };

interface Props {
  x: number;
  y: number;
  /** Elementos sob o clique (a seleção, quando o clique foi num selecionado). */
  elements: ElementInfo[];
  /** Onde as regras valem ("nesta vista" ou "em todas as vistas"). */
  scope: string;
  /** Há algo oculto ou isolado onde as regras valem. */
  canShowAll: boolean;
  onAction: (a: VisibilityAction) => void;
  onClose: () => void;
}

export function VisibilityMenu({
  x,
  y,
  elements,
  scope,
  canShowAll,
  onAction,
  onClose,
}: Props) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) =>
      e.key === "Escape" && (e.stopPropagation(), onClose());
    const away = () => onClose();
    window.addEventListener("keydown", esc, true);
    window.addEventListener("pointerdown", away);
    window.addEventListener("wheel", away, { passive: true });
    return () => {
      window.removeEventListener("keydown", esc, true);
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("wheel", away);
    };
  }, [onClose]);
  const systems = [...new Set(elements.flatMap((e) => e.systems))];
  const discs = [...new Set(elements.map((e) => e.discipline))];
  const n = elements.length;
  const row = (field: IsolateField, label: string, detail: string | null) => (
    <div className="vis-menu-row" key={field}>
      <span className="vis-menu-label" title={detail ?? undefined}>
        {label}
        {detail && <span className="muted small"> {detail}</span>}
      </span>
      <button className="btn small" onClick={() => act({ op: "hide", field })}>
        Ocultar
      </button>
      <button
        className="btn small"
        onClick={() => act({ op: "isolate", field })}
      >
        Isolar
      </button>
    </div>
  );
  const act = (a: VisibilityAction) => {
    onAction(a);
    onClose();
  };
  const short = (l: string[]) =>
    l.length > 2
      ? `${l.slice(0, 2).join(", ")} +${l.length - 2}`
      : l.join(", ");
  const rows = 3 + (n ? 3 : 0);
  return (
    <div
      className="aid-menu vis-menu"
      style={{
        left: Math.min(x + 4, window.innerWidth - 320),
        top: Math.min(y + 4, window.innerHeight - 30 - rows * 30),
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="aid-menu-head">Visibilidade {scope}</div>
      {n > 0 && (
        <>
          {row(
            "elements",
            n > 1 ? `${n} elementos` : "Elemento",
            n === 1 ? elements[0].name || null : null,
          )}
          {systems.length > 0 &&
            row(
              "systems",
              systems.length > 1 ? "Sistemas" : "Sistema",
              short(systems),
            )}
          {row(
            "disciplines",
            discs.length > 1 ? "Disciplinas" : "Disciplina",
            short(discs.map((d) => DISCIPLINE_BY_ID[d]?.label ?? d)),
          )}
        </>
      )}
      {!n && <p className="muted small">Nenhum elemento sob o cursor.</p>}
      <button
        className="stack-item"
        disabled={!canShowAll}
        onClick={() => act({ op: "show-all" })}
      >
        Mostrar tudo (desfazer ocultar e isolar)
      </button>
    </div>
  );
}
