// Entrada do aplicativo: escolha da disciplina de trabalho. Os menus comuns (Arquivo, Criar,
// Modificar, Geral, Modelo e Pranchas) aparecem em todas; cada disciplina mostra só o seu menu,
// e "Geral" mostra todos.
import { useEffect } from "react";
import { DISCIPLINE_TABS, WORKSPACES, type Workspace } from "./ribbonConfig";
import { LogoMark } from "./icons";

const COLOR: Record<Workspace, string> = {
  eletrica: DISCIPLINE_TABS.eletrica.color,
  eletronica: DISCIPLINE_TABS.eletronica.color,
  hidraulica: DISCIPLINE_TABS.hidraulica.color,
  incendio: DISCIPLINE_TABS.incendio.color,
  hvac: DISCIPLINE_TABS.climatizacao.color,
  coordenacao: "#475569",
  geral: "#0e7490",
};

export const workspaceColor = (w: Workspace) => COLOR[w];

export function WorkspacePicker({
  current,
  onChoose,
  onCancel,
}: {
  current: Workspace | null;
  onChoose: (w: Workspace) => void;
  /** Troca no meio do trabalho: fechar sem mudar. Null na entrada do aplicativo. */
  onCancel: (() => void) | null;
}) {
  useEffect(() => {
    if (!onCancel) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div
      className="ws-picker"
      role="dialog"
      aria-modal="true"
      aria-label="Escolha da disciplina"
    >
      <div className="ws-card">
        <div className="ws-brand">
          <LogoMark size={44} light={false} />
          <h1>
            Smart<span>Easy</span>BIM
          </h1>
        </div>
        <p className="ws-lead">Em qual disciplina você vai atuar?</p>
        <div className="ws-grid">
          {WORKSPACES.map((w) => (
            <button
              key={w.id}
              className={`ws-option ${current === w.id ? "current" : ""}`}
              style={{ ["--ws-color" as string]: COLOR[w.id] }}
              onClick={() => onChoose(w.id)}
              autoFocus={current === w.id}
            >
              <span className="ws-dot" />
              <span className="ws-label">{w.label}</span>
              <span className="ws-hint">{w.hint}</span>
            </button>
          ))}
        </div>
        <p className="ws-foot">
          Arquivo, Criar, Modificar, Geral, Modelo e Pranchas estão em todas.
          Para trocar depois, use o botão da disciplina no topo.
        </p>
        {onCancel && (
          <button className="btn small" onClick={onCancel}>
            Voltar
          </button>
        )}
      </div>
    </div>
  );
}
