// Montagem do ponto em caixa: embutida (caixa 4×2/4×4) ou aparente (condulete simples/duplo)
// e os módulos do conjunto (tomadas, interruptores, força, telecom e TV).
import { useState } from "react";
import { assemblyProblem, boxLabel, DEFAULT_WALL_FINISH, capacity, MODULE_KINDS, MODULES, normalizeAssembly, slotsUsed, type BoxSize, type DeviceAssembly, type ModuleKind } from "../../../core/devices";

const CHIP: Record<string, (code: string) => string> = {
  tomada: (c) => `T ${c}`,
  interruptor: (c) => c,
  forca: () => "Força",
  dados: () => "Dados",
  tv: () => "TV",
  cego: () => "cego",
};
const GROUPS: [string, string[]][] = [
  ["Tomadas", ["tomada"]],
  ["Interruptores", ["interruptor"]],
  ["Força", ["forca"]],
  ["Telecom e TV", ["dados", "tv"]],
  ["Outros", ["cego"]],
];

export function AssemblyEditor({ value, onChange, compact }: { value: DeviceAssembly; onChange: (a: DeviceAssembly) => void; compact?: boolean }) {
  const [adding, setAdding] = useState<ModuleKind>("tomada-10a");
  const used = slotsUsed(value.modules);
  const cap = capacity(value.box);
  const problem = assemblyProblem(value);
  const set = (patch: Partial<DeviceAssembly>) => onChange({ ...value, ...patch });
  const caixa = (box: BoxSize) =>
    box === "20x20" ? "Caixa 20×20×12" : value.install === "embutida" ? (box === "4x2" ? "Caixa 4×2" : "Caixa 4×4") : box === "4x2" ? "Condulete simples" : "Condulete duplo";
  // Ponto de força sozinho: também a caixa 20×20×12 cm (acima de 50 A). A caixa segue a corrente do ponto.
  const onlyPower = value.modules.length > 0 && value.modules.every((m) => m === "forca");
  const boxes: BoxSize[] = onlyPower ? ["4x2", "4x4", "20x20"] : ["4x2", "4x4"];
  return (
    <div className={`assembly ${compact ? "compact" : ""}`}>
      <div className="assembly-row">
        <span className="assembly-label">Instalação</span>
        <div className="segmented">
          <button className={value.install === "embutida" ? "on" : ""} onClick={() => set({ install: "embutida" })}>
            Embutida
          </button>
          <button className={value.install === "aparente" ? "on" : ""} onClick={() => set({ install: "aparente" })}>
            Aparente
          </button>
        </div>
      </div>
      <div className="assembly-row">
        <span className="assembly-label">Caixa</span>
        <div className="segmented">
          {boxes.map((b) => (
            <button key={b} className={value.box === b ? "on" : ""} onClick={() => set({ box: b })} title={`até ${capacity(b)} módulos`}>
              {caixa(b)} <span className="muted">({capacity(b)})</span>
            </button>
          ))}
        </div>
      </div>
      {value.install === "embutida" && (
        <div className="assembly-row" title="Reboco + revestimento: a caixa fica com a face na alvenaria sem acabamento e a placa na face acabada; o espaço entre elas fica vazio.">
          <span className="assembly-label">Acabamento</span>
          <input
            type="number"
            min={0}
            max={200}
            step={5}
            className="assembly-finish"
            value={value.finish ?? DEFAULT_WALL_FINISH}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) set({ finish: v });
            }}
          />
          <span className="muted small">mm entre a alvenaria e a placa</span>
        </div>
      )}
      {value.box !== "20x20" && (
        <label className="assembly-row check-row" title="Placa com vedação e tampa articulada IP55 (tipo aquatic): áreas externas, varandas e locais expostos à chuva.">
          <span className="assembly-label">Proteção</span>
          <input type="checkbox" checked={!!value.weatherproof} onChange={(e) => set({ weatherproof: e.target.checked || undefined })} /> À prova de tempo IP55 (tampa articulada)
        </label>
      )}
      <div className="assembly-row modules">
        <span className="assembly-label">
          Módulos <span className={used > cap ? "warn-text" : "muted"}>{used}/{cap}</span>
        </span>
        <div className="module-chips">
          {value.modules.map((m, i) => (
            <span key={i} className={`module-chip ${MODULES[m].kind}`} title={MODULES[m].label}>
              {CHIP[MODULES[m].kind](MODULES[m].code)}
              {MODULES[m].slots > 1 && <span className="muted"> ×{MODULES[m].slots}</span>}
              <button className="link" onClick={() => set({ modules: value.modules.filter((_, k) => k !== i) })} title="Remover módulo">
                ✕
              </button>
            </span>
          ))}
        </div>
      </div>
      <div className="assembly-row">
        <span className="assembly-label" />
        <select value={adding} onChange={(e) => setAdding(e.target.value as ModuleKind)}>
          {GROUPS.map(([label, kinds]) => (
            <optgroup key={label} label={label}>
              {MODULE_KINDS.filter((m) => kinds.includes(MODULES[m].kind)).map((m) => (
                <option key={m} value={m}>
                  {MODULES[m].label}
                  {MODULES[m].slots > 1 ? ` (${MODULES[m].slots} módulos)` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          className="btn small-btn"
          disabled={used + MODULES[adding].slots > 6}
          onClick={() => onChange(normalizeAssembly({ ...value, modules: [...value.modules, adding] }))}
          title="Passa para 4×4 / condulete duplo automaticamente quando passar de 3 módulos"
        >
          + módulo
        </button>
      </div>
      {problem ? (
        <div className="warn-text small">{problem}</div>
      ) : (
        <div className="muted small">
          {boxLabel(value)}
          {onlyPower && " — pela corrente: até 25 A 4×2 / condulete simples, até 50 A 4×4 / condulete duplo, acima caixa 20×20×12 cm."}
        </div>
      )}
    </div>
  );
}
