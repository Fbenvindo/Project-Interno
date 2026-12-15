// Montagem do ponto em caixa: embutida (caixa 4×2/4×4) ou aparente (condulete simples/duplo)
// e os módulos do conjunto (tomadas, interruptores, força, telecom e TV).
import { useState, type ReactNode } from "react";
import { assemblyProblem, boxLabel, DEFAULT_WALL_FINISH, capacity, HEIGHT_PRESETS, heightLevel, MODULE_KINDS, MODULES, newExtraBox, isSequencedModule, isWiredModule, moduleCircuitLabel, normalizeAssembly, slotsUsed, type BoxSize, type DeviceAssembly, type ExtraBox, type ModuleKind, type ModuleWiring } from "../../../core/devices";

type Wiring = (ModuleWiring | null)[] | undefined;
/** Circuito do ponto (padrão dos módulos) e a próxima ordem livre de um comando (paralelos). */
interface WiringCtx {
  pointCircuit?: string;
  suggestOrder?: (circuit: string, command: string) => number;
}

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

export function AssemblyEditor({ value, onChange, compact, heightMm, mainRow, pointCircuit, suggestOrder }: { value: DeviceAssembly; onChange: (a: DeviceAssembly) => void; compact?: boolean; /** Altura do ponto (mm): habilita as caixas em outras alturas. */ heightMm?: number; /** Linha extra da caixa principal (ex.: altura), antes das caixas adicionais. */ mainRow?: ReactNode } & WiringCtx) {
  const wctx: WiringCtx = { pointCircuit, suggestOrder };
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
      <ModulesEditor box={value.box} modules={value.modules} wiring={value.wiring} ctx={wctx} onChange={(modules, wiring) => onChange(normalizeAssembly({ ...value, modules, wiring }))} />
      {mainRow}
      {heightMm != null && value.box !== "20x20" && (
        <>
          {(value.extra ?? []).map((e, i) => (
            <ExtraBoxEditor
              key={i}
              index={i + 2}
              value={e}
              install={value.install}
              ctx={wctx}
              onChange={(x) => set({ extra: (value.extra ?? []).map((o, k) => (k === i ? x : o)) })}
              onRemove={() => set({ extra: (value.extra ?? []).filter((_, k) => k !== i) })}
            />
          ))}
          <div className="assembly-row">
            <span className="assembly-label" />
            <button
              className="btn small-btn"
              onClick={() => set({ extra: [...(value.extra ?? []), newExtraBox(value, heightMm)] })}
              title="Outra caixa no mesmo ponto, na mesma prumada da parede e em outra altura (ex.: tomada baixa + tomada alta)"
            >
              + caixa em outra altura
            </button>
          </div>
        </>
      )}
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

/** Módulos de uma caixa: chips (com remover) e a escolha do próximo módulo. */
function ModulesEditor({ box, modules, wiring, ctx, onChange }: { box: BoxSize; modules: ModuleKind[]; wiring: Wiring; ctx: WiringCtx; onChange: (m: ModuleKind[], w: Wiring) => void }) {
  const [adding, setAdding] = useState<ModuleKind>("tomada-10a");
  const used = slotsUsed(modules);
  const cap = capacity(box);
  return (
    <>
      <div className="assembly-row modules">
        <span className="assembly-label">
          Módulos <span className={used > cap ? "warn-text" : "muted"}>{used}/{cap}</span>
        </span>
        <div className="module-chips">
          {modules.map((m, i) => (
            <span key={i} className={`module-chip ${MODULES[m].kind}`} title={MODULES[m].label}>
              {CHIP[MODULES[m].kind](MODULES[m].code)}
              {MODULES[m].slots > 1 && <span className="muted"> ×{MODULES[m].slots}</span>}
              <button className="link" onClick={() => onChange(modules.filter((_, k) => k !== i), wiring?.filter((_, k) => k !== i))} title="Remover módulo">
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
          onClick={() => onChange([...modules, adding], wiring ? [...wiring, null] : undefined)}
          title="Passa para 4×4 / condulete duplo automaticamente quando passar de 3 módulos"
        >
          + módulo
        </button>
      </div>
      <ModuleCircuits modules={modules} wiring={wiring} ctx={ctx} onChange={(w) => onChange(modules, w)} />
    </>
  );
}

const ORDINAL = (n: number) => `${n}º`;

/**
 * Circuito de cada módulo: tomadas e força, o número do circuito; interruptores, o circuito da(s)
 * luminária(s), a letra do comando e, em paralelos/intermediários, a ordem (1º, 2º…).
 */
function ModuleCircuits({ modules, wiring, ctx, onChange }: { modules: ModuleKind[]; wiring: Wiring; ctx: WiringCtx; onChange: (w: Wiring) => void }) {
  const wired = modules.map((m, i) => [m, i] as const).filter(([m]) => isWiredModule(m));
  if (!wired.length) return null;
  const setAt = (i: number, patch: Partial<ModuleWiring>) => {
    const next: (ModuleWiring | null)[] = modules.map((_, k) => wiring?.[k] ?? null);
    const cur = { ...(next[i] ?? {}), ...patch };
    // Paralelo/intermediário com comando novo: sugere a próxima ordem do comando.
    const m = modules[i];
    if (isSequencedModule(m) && "command" in patch && cur.command && !cur.order && ctx.suggestOrder) cur.order = ctx.suggestOrder((cur.circuit ?? "").trim() || (ctx.pointCircuit ?? ""), cur.command);
    for (const k of Object.keys(cur) as (keyof ModuleWiring)[]) if (cur[k] === "" || cur[k] == null) delete cur[k];
    next[i] = Object.keys(cur).length ? cur : null;
    onChange(next.some((x) => x) ? next : undefined);
  };
  return (
    <div className="module-circuits">
      <div className="muted small">Circuito por módulo (vazio = circuito do ponto{ctx.pointCircuit ? ` ${ctx.pointCircuit}` : ""})</div>
      {wired.map(([m, i]) => {
        const w = wiring?.[i] ?? null;
        const sw = MODULES[m].kind === "interruptor";
        const label = moduleCircuitLabel(m, w, ctx.pointCircuit ?? "");
        return (
          <div key={i} className="module-circuit-row">
            <span className={`module-chip ${MODULES[m].kind}`} title={MODULES[m].label}>
              {CHIP[MODULES[m].kind](MODULES[m].code)}
            </span>
            <input
              className="mc-circ"
              value={w?.circuit ?? ""}
              placeholder={ctx.pointCircuit || "circ."}
              title={sw ? "Circuito da(s) luminária(s) que este interruptor comanda" : "Circuito desta tomada / ponto de força"}
              onChange={(e) => setAt(i, { circuit: e.target.value })}
            />
            {sw && (
              <input
                className="mc-cmd"
                value={w?.command ?? ""}
                placeholder="a"
                maxLength={3}
                title="Letra do comando (a mesma das luminárias que ele acende)"
                onChange={(e) => setAt(i, { command: e.target.value.toLowerCase() })}
              />
            )}
            {isSequencedModule(m) && (
              <select value={w?.order ?? ""} title="Ordem na sequência do comando: 1º paralelo, intermediários, último paralelo (para a fiação)" onChange={(e) => setAt(i, { order: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">ordem</option>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {ORDINAL(n)}
                  </option>
                ))}
              </select>
            )}
            <span className="mc-label" title="Identificação na planta e na fiação">
              {label || "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Caixa adicional do ponto, em outra altura: tamanho, altura (baixa/média/alta ou em mm) e módulos. */
function ExtraBoxEditor({ index, value, install, ctx, onChange, onRemove }: { index: number; value: ExtraBox; install: DeviceAssembly["install"]; ctx: WiringCtx; onChange: (e: ExtraBox) => void; onRemove: () => void }) {
  const set = (patch: Partial<ExtraBox>) => onChange({ ...value, ...patch });
  const level = heightLevel(value.height);
  return (
    <div className="assembly-extra">
      <div className="assembly-row">
        <span className="assembly-label">
          <b>Caixa {index}</b>
        </span>
        <div className="segmented">
          {(["4x2", "4x4"] as BoxSize[]).map((b) => (
            <button key={b} className={value.box === b ? "on" : ""} onClick={() => set({ box: b })} title={`até ${capacity(b)} módulos`}>
              {install === "embutida" ? (b === "4x2" ? "Caixa 4×2" : "Caixa 4×4") : b === "4x2" ? "Condulete simples" : "Condulete duplo"}
            </button>
          ))}
        </div>
        <button className="link" onClick={onRemove} title="Remover esta caixa">
          ✕
        </button>
      </div>
      <div className="assembly-row">
        <span className="assembly-label">Altura</span>
        <div className="segmented">
          {HEIGHT_PRESETS.map((p) => (
            <button key={p.level} className={level === p.level ? "on" : ""} onClick={() => set({ height: p.mm })}>
              {p.label}
            </button>
          ))}
        </div>
        <input
          type="number"
          step={10}
          className="assembly-finish"
          value={value.height}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v > 0) set({ height: v });
          }}
          title="Altura do centro da caixa (mm), na mesma referência do ponto"
        />
        <span className="muted small">mm</span>
      </div>
      <label className="assembly-row check-row" title="Eletroduto na parede ligando esta caixa à caixa vizinha do mesmo ponto (aparece no 3D)">
        <span className="assembly-label">Tubulação</span>
        <input type="checkbox" checked={value.conduit !== false} onChange={(e) => set({ conduit: e.target.checked ? undefined : false })} /> Prever eletroduto entre as caixas
      </label>
      <ModulesEditor
        box={value.box}
        modules={value.modules}
        wiring={value.wiring}
        ctx={ctx}
        onChange={(modules, wiring) => {
          const n = normalizeAssembly({ install, box: value.box, modules, wiring });
          set({ modules: n.modules, wiring: n.wiring, box: n.box === "20x20" ? "4x4" : n.box });
        }}
      />
    </div>
  );
}
