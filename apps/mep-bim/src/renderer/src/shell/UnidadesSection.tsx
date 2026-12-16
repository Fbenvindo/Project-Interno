// Unidades (apartamentos) lidas do IFC de arquitetura: tipos iguais (inclusive girados ou
// espelhados), o grupo de instalações modelo de cada tipo e a inserção das cópias nas unidades.
// Fica no Perfil do empreendimento.
import { useEffect, useMemo, useRef, useState } from "react";
import type { GroupData } from "../../../core/groups";
import {
  replicateLevel,
  typeLetter,
  unitOfCopy,
  type StoredUnit,
  type UnitsState,
} from "../../../core/unidades";

interface Props {
  state: UnitsState | null;
  groups: GroupData;
  busy: boolean;
  /** Níveis do modelo (pavimentos sem os de forro) para repetir as unidades. */
  levels: { y: number; name: string }[];
  onDetect: () => void;
  onChange: (fn: (s: UnitsState) => UnitsState) => void;
  onInsert: (typeId: string, groupId: string) => void;
  onClear: () => void;
}

const COLORS = [
  "#2563eb",
  "#16a34a",
  "#d97706",
  "#9333ea",
  "#dc2626",
  "#0891b2",
  "#65a30d",
  "#db2777",
  "#4b5563",
  "#0d9488",
  "#7c3aed",
  "#ea580c",
];
export const unitTypeColor = (i: number) => COLORS[i % COLORS.length];
const fmt = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

export function UnidadesSection({
  state,
  groups,
  busy,
  levels,
  onDetect,
  onChange,
  onInsert,
  onClear,
}: Props) {
  const [levelY, setLevelY] = useState<number | null>(null);
  const [repFrom, setRepFrom] = useState<number | null>(null);
  const [repTo, setRepTo] = useState<Set<number>>(new Set());
  const lv = state?.levels.filter((l) => l.units > 0) ?? [];
  const curY =
    levelY != null && lv.some((l) => near(l.y, levelY))
      ? levelY
      : (lv[0]?.y ?? null);
  const typeIndex = useMemo(
    () => new Map(state?.types.map((t, i) => [t.id, i]) ?? []),
    [state],
  );

  /** Grupo sugerido para cada tipo: um grupo cuja cópia de referência está numa unidade do tipo. */
  const suggested = useMemo(() => {
    const m = new Map<string, string>();
    if (!state) return m;
    for (const g of groups.types) {
      const src = groups.instances.find((i) => i.id === g.source);
      const u = src && unitOfCopy(state, src);
      if (u && !m.has(u.type)) m.set(u.type, g.id);
    }
    return m;
  }, [state, groups]);

  if (!state)
    return (
      <section className="card">
        <h3>Unidades (apartamentos)</h3>
        <p className="muted small">
          Lê o IFC de arquitetura (paredes, portas e louças, mesmo sem
          IfcSpace), separa os apartamentos e junta os iguais em tipos —
          inclusive os girados e os espelhados. Desenhe as instalações de um
          apartamento de cada tipo, faça um grupo e insira as cópias em todos os
          iguais de uma vez.
        </p>
        <button className="btn primary" disabled={busy} onClick={onDetect}>
          {busy ? "Lendo o IFC…" : "Detectar apartamentos no IFC"}
        </button>
      </section>
    );

  const units = state.units;
  const ofType = (id: string) => units.filter((u) => u.type === id);
  const levelsOf = (id: string) => {
    const m = new Map<string, number>();
    for (const u of ofType(id)) m.set(u.level, (m.get(u.level) ?? 0) + 1);
    return [...m].map(([n, c]) => `${n} (${c})`).join(", ");
  };
  const toggle = (u: StoredUnit) =>
    onChange((s) => ({
      ...s,
      units: s.units.map((o) =>
        o.id === u.id
          ? { ...o, status: o.status === "igual" ? "diferente" : "igual" }
          : o,
      ),
    }));

  return (
    <section className="card unidades">
      <div className="panel-head">
        <h3>Unidades (apartamentos): {units.length}</h3>
        <span className="btn-row tight">
          <button
            className="link"
            disabled={busy}
            onClick={onDetect}
            title="Lê o IFC de novo (mantém os grupos e as cópias das unidades que continuam lá)"
          >
            {busy ? "Lendo…" : "Detectar de novo"}
          </button>
          <button
            className="link danger-link"
            onClick={() =>
              window.confirm(
                "Apagar as unidades detectadas? (as cópias dos grupos ficam)",
              ) && onClear()
            }
          >
            Limpar
          </button>
        </span>
      </div>

      <div className="unid-table">
        <div className="unid-row head">
          <span>Tipo</span>
          <span>Un.</span>
          <span title="Área útil da unidade (m²)">Área</span>
          <span title="Ambientes">Amb.</span>
          <span>Grupo modelo</span>
          <span />
        </div>
        {state.types.map((t, i) => {
          const list = ofType(t.id);
          const group = t.group ?? suggested.get(t.id) ?? "";
          const missing = list.filter((u) => !u.copy).length;
          return (
            <div key={t.id} className="unid-row" title={levelsOf(t.id)}>
              <span className="unid-type">
                <i style={{ background: unitTypeColor(i) }} />
                <input
                  value={t.name}
                  onChange={(e) =>
                    onChange((s) => ({
                      ...s,
                      types: s.types.map((o) =>
                        o.id === t.id ? { ...o, name: e.target.value } : o,
                      ),
                    }))
                  }
                />
              </span>
              <span>{list.length}</span>
              <span>{fmt(t.area, 1)}</span>
              <span>{t.rooms}</span>
              <select
                value={group}
                onChange={(e) =>
                  onChange((s) => ({
                    ...s,
                    types: s.types.map((o) =>
                      o.id === t.id
                        ? { ...o, group: e.target.value || undefined }
                        : o,
                    ),
                  }))
                }
              >
                <option value="">—</option>
                {groups.types.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {!t.group && suggested.get(t.id) === g.id
                      ? " (sugerido)"
                      : ""}
                  </option>
                ))}
              </select>
              <button
                className="btn small"
                disabled={!group || !missing}
                title={
                  group
                    ? `Insere a cópia do grupo nas ${missing} unidade(s) do tipo sem cópia`
                    : "Escolha o grupo de instalações deste tipo"
                }
                onClick={() => onInsert(t.id, group)}
              >
                Inserir {missing ? `(${missing})` : "✓"}
              </button>
            </div>
          );
        })}
      </div>
      <p className="muted small">
        Desenhe as instalações numa unidade, crie o grupo (Grupos) e escolha-o
        aqui como modelo do tipo; as cópias entram giradas ou espelhadas
        conforme cada unidade e acompanham as edições do grupo. Unidade marcada
        como <b>diferente</b> recebe uma cópia num grupo próprio, para ajustar
        só ela.
      </p>

      {lv.length > 0 && curY != null && (
        <>
          <div className="inline-row small">
            <span className="grow">Nível</span>
            <select
              value={String(curY)}
              onChange={(e) => setLevelY(Number(e.target.value))}
            >
              {lv.map((l) => (
                <option key={l.y} value={l.y}>
                  {l.name} ({l.units})
                </option>
              ))}
            </select>
          </div>
          <UnitsMap
            units={units.filter((u) => near(u.levelY, curY))}
            typeIndex={typeIndex}
            onToggle={toggle}
          />
          <p className="muted small">
            Clique numa unidade para marcar como igual ou diferente do tipo. * =
            espelhada; contorno grosso = já tem cópia do grupo.
          </p>
        </>
      )}

      <details className="unid-rep">
        <summary>Repetir unidades em outros pavimentos</summary>
        <p className="muted small">
          Para pavimentos tipo cujo IFC não tem o layout interno (paredes dos
          banheiros, louças): as unidades de um nível entram nos outros na mesma
          posição.
        </p>
        <div className="inline-row small">
          <span className="grow">De</span>
          <select
            value={repFrom ?? ""}
            onChange={(e) =>
              setRepFrom(e.target.value === "" ? null : Number(e.target.value))
            }
          >
            <option value="">—</option>
            {lv
              .filter((l) =>
                units.some((u) => near(u.levelY, l.y) && !u.replicaOf),
              )
              .map((l) => (
                <option key={l.y} value={l.y}>
                  {l.name}
                </option>
              ))}
          </select>
        </div>
        <div className="unid-levels">
          {levels
            .filter((l) => repFrom == null || !near(l.y, repFrom))
            .map((l) => (
              <label key={l.y} className="small">
                <input
                  type="checkbox"
                  checked={repTo.has(l.y)}
                  onChange={(e) =>
                    setRepTo((s) =>
                      e.target.checked
                        ? new Set([...s, l.y])
                        : new Set([...s].filter((y) => y !== l.y)),
                    )
                  }
                />
                {l.name}
              </label>
            ))}
        </div>
        <button
          className="btn small"
          disabled={repFrom == null || !repTo.size}
          onClick={() => {
            onChange((s) =>
              replicateLevel(
                s,
                repFrom!,
                levels.filter((l) => repTo.has(l.y)),
              ),
            );
            setRepTo(new Set());
          }}
        >
          Repetir
        </button>
      </details>
    </section>
  );
}

/** Planta esquemática das unidades de um nível (caixas coloridas por tipo). */
function UnitsMap({
  units,
  typeIndex,
  onToggle,
}: {
  units: StoredUnit[];
  typeIndex: Map<string, number>;
  onToggle: (u: StoredUnit) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 300;
  const geo = useMemo(() => {
    if (!units.length) return null;
    const x0 = Math.min(...units.map((u) => u.box[0]));
    const z0 = Math.min(...units.map((u) => u.box[1]));
    const x1 = Math.max(...units.map((u) => u.box[2]));
    const z1 = Math.max(...units.map((u) => u.box[3]));
    const k = Math.min((W - 8) / Math.max(x1 - x0, 1), 232 / Math.max(z1 - z0, 1));
    return { x0, z0, k, h: Math.max(40, (z1 - z0) * k + 8) };
  }, [units]);
  useEffect(() => {
    const c = ref.current;
    if (!c || !geo) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = geo.h * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, geo.h);
    for (const u of units) {
      const [x, y, w, h] = [
        4 + (u.box[0] - geo.x0) * geo.k,
        4 + (u.box[1] - geo.z0) * geo.k,
        (u.box[2] - u.box[0]) * geo.k,
        (u.box[3] - u.box[1]) * geo.k,
      ];
      const col = unitTypeColor(typeIndex.get(u.type) ?? 0);
      g.globalAlpha = u.status === "diferente" ? 0.25 : 0.6;
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
      g.globalAlpha = 1;
      g.strokeStyle = u.copy ? "#111" : col;
      g.lineWidth = u.copy ? 2 : 1;
      if (u.status === "diferente") g.setLineDash([3, 2]);
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      g.setLineDash([]);
      g.fillStyle = "#111";
      g.font = "9px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      const label =
        typeLetter(typeIndex.get(u.type) ?? 0) + (u.pose.mirror ? "*" : "");
      if (w > 8) g.fillText(label, x + w / 2, y + h / 2);
    }
  }, [units, geo, typeIndex]);
  if (!geo) return null;
  return (
    <canvas
      ref={ref}
      className="unid-map"
      style={{ width: W, height: geo.h }}
      onClick={(e) => {
        const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
        const x = geo.x0 + (e.clientX - r.left - 4) / geo.k;
        const z = geo.z0 + (e.clientY - r.top - 4) / geo.k;
        const u = units.find(
          (o) =>
            x >= o.box[0] && x <= o.box[2] && z >= o.box[1] && z <= o.box[3],
        );
        if (u) onToggle(u);
      }}
    />
  );
}
