// Configurações › Atalhos do teclado: lista dos comandos com os atalhos de cada um, para
// mudar (vários separados por vírgula), voltar ao padrão e ver os repetidos.
import { useMemo, useState } from "react";
import {
  parseShortcutList,
  shortcutConflicts,
  type ShortcutMap,
} from "../../../core/atalhos";
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_BY_ID,
  SHORTCUT_COMMANDS,
  setShortcuts,
  useShortcuts,
} from "./atalhosConfig";

export function AtalhosDialog({ onClose }: { onClose: () => void }) {
  const saved = useShortcuts();
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      SHORTCUT_COMMANDS.map((c) => [c.id, (saved[c.id] ?? []).join(", ")]),
    ),
  );
  const [filter, setFilter] = useState("");
  const parsed = useMemo(() => {
    const map: ShortcutMap = {};
    const bad: Record<string, string[]> = {};
    for (const c of SHORTCUT_COMMANDS) {
      const r = parseShortcutList(draft[c.id] ?? "");
      map[c.id] = r.ok;
      if (r.bad.length) bad[c.id] = r.bad;
    }
    return { map, bad, conflicts: shortcutConflicts(map) };
  }, [draft]);
  const conflictOf = (id: string) =>
    [...parsed.conflicts].filter(([, ids]) => ids.includes(id));
  const q = filter.trim().toLowerCase();
  const shown = SHORTCUT_COMMANDS.filter(
    (c) =>
      !q ||
      c.label.toLowerCase().includes(q) ||
      c.group.toLowerCase().includes(q) ||
      (draft[c.id] ?? "").toLowerCase().includes(q),
  );
  const groups = [...new Set(shown.map((c) => c.group))];
  const nBad = Object.keys(parsed.bad).length;
  const save = () => {
    setShortcuts(parsed.map);
    onClose();
  };
  return (
    <div
      className="dlg-backdrop fixed"
      role="dialog"
      aria-modal="true"
      aria-label="Atalhos do teclado"
    >
      <div className="dlg atalhos-dlg">
        <div className="panel-head">
          <strong>Atalhos do teclado</strong>
        </div>
        <p className="muted small">
          Digite as letras do atalho em qualquer lugar fora de um campo de texto
          (ex.: <b>L</b> linha, <b>MV</b>…). Quando uma sequência também começa
          outra mais longa (<b>M</b> e <b>MM</b>), o comando sai após um
          instante ou com Enter/Espaço. Combinações (<b>Ctrl+S</b>, <b>F3</b>)
          executam na hora. Vários atalhos por comando: separe com vírgula.
        </p>
        <div className="atalhos-bar">
          <input
            placeholder="Procurar comando ou atalho"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <span className="muted small">
            {parsed.conflicts.size
              ? `${parsed.conflicts.size} atalho(s) repetido(s)`
              : "Sem atalhos repetidos"}
            {nBad ? ` · ${nBad} inválido(s)` : ""}
          </span>
        </div>
        <div className="atalhos-list">
          <table className="atalhos-table">
            <tbody>
              {groups.map((g) => [
                <tr key={`g-${g}`} className="atalhos-group">
                  <th colSpan={3}>{g}</th>
                </tr>,
                ...shown
                  .filter((c) => c.group === g)
                  .map((c) => {
                    const conf = conflictOf(c.id);
                    const isDefault =
                      parsed.map[c.id].join(",") ===
                      DEFAULT_SHORTCUTS[c.id].join(",");
                    return (
                      <tr key={c.id}>
                        <td>{c.label}</td>
                        <td>
                          <input
                            className={`atalhos-input ${parsed.bad[c.id] || conf.length ? "warn" : ""}`}
                            value={draft[c.id] ?? ""}
                            placeholder="—"
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                [c.id]: e.target.value,
                              }))
                            }
                            aria-label={`Atalho de ${c.label}`}
                          />
                          {parsed.bad[c.id] && (
                            <div className="small warn-text">
                              Inválido: {parsed.bad[c.id].join(", ")} (use
                              letras A–Z, até 4, ou Ctrl/Alt+tecla, F1–F12)
                            </div>
                          )}
                          {conf.map(([s, ids]) => (
                            <div key={s} className="small warn-text">
                              {s} também em:{" "}
                              {ids
                                .filter((i) => i !== c.id)
                                .map((i) => SHORTCUT_BY_ID[i].label)
                                .join(", ")}
                            </div>
                          ))}
                        </td>
                        <td>
                          {!isDefault && (
                            <button
                              className="link"
                              title={`Padrão: ${DEFAULT_SHORTCUTS[c.id].join(", ") || "sem atalho"}`}
                              onClick={() =>
                                setDraft((d) => ({
                                  ...d,
                                  [c.id]: DEFAULT_SHORTCUTS[c.id].join(", "),
                                }))
                              }
                            >
                              padrão
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  }),
              ])}
            </tbody>
          </table>
        </div>
        <div className="dlg-actions">
          <button
            className="link"
            onClick={() =>
              setDraft(
                Object.fromEntries(
                  SHORTCUT_COMMANDS.map((c) => [c.id, c.defaults.join(", ")]),
                ),
              )
            }
          >
            Restaurar todos os padrões
          </button>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn primary"
            disabled={nBad > 0}
            title={nBad ? "Corrija os atalhos inválidos" : undefined}
            onClick={save}
          >
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Sequência sendo digitada, com o comando que sairia agora (quando há). */
export function TypedShortcut({ typed }: { typed: string }) {
  const map = useShortcuts();
  const id = Object.keys(map).find((k) => map[k].includes(typed));
  return (
    <div className="atalhos-typed" role="status">
      {typed}
      {id ? ` → ${SHORTCUT_BY_ID[id].label}` : "…"}
    </div>
  );
}
