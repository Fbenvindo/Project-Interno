// Circuitação automática no painel de circuitos: escolhe o alcance (este quadro ou todos),
// mostra a proposta (circuitos, ambientes, VA, A) e as zonas dos ambientes, e aplica.
import { useMemo, useState } from "react";
import {
  AUTO_DEFAULTS,
  autoPanelOf,
  panelFor,
  proposeCircuits,
  proposedDescription,
  spaceZone,
  ZONE_LABEL,
  type AutoResult,
  type SpaceZone,
} from "../../../core/autoCircuits";
import {
  balancePhases,
  CIRCUIT_TYPE_LABEL,
  isCircuitable,
  isPanel,
  newCircuitId,
  nextCircuitName,
  panelSystem,
  type Circuit,
} from "../../../core/circuits";
import { formatNumber } from "../../../core/format";
import { newGuid, type PlacedPoint } from "../../../core/points";
import { spaceAt, spaceLabel } from "../../../core/spaces";
import type { Vec3 } from "../../../core/types";
import type { LoadedModel } from "../../../ifc/loadIfc";
import type { PointsStore } from "../locacao/usePointsStore";

interface Props {
  model: LoadedModel;
  store: PointsStore;
  panel: PlacedPoint;
  onSelect: (ids: number[], frame?: boolean) => void;
  onMessage: (m: string) => void;
}

const ZONES: SpaceZone[] = ["seca", "molhada", "externa"];

export function AutoCircuitos({
  model,
  store,
  panel,
  onSelect,
  onMessage,
}: Props) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"quadro" | "todos">("quadro");
  const [limitA, setLimitA] = useState(AUTO_DEFAULTS.limitA);
  const [nbrPower, setNbrPower] = useState(true);
  const [ip55, setIp55] = useState(true);
  const toPlan = useMemo(
    () =>
      (v: Vec3): [number, number] => {
        const p = model.coordinates.worldToIfc(v);
        return [p[0], p[1]];
      },
    [model.coordinates],
  );
  const panels = useMemo(
    () => store.points.filter(isPanel).map(autoPanelOf),
    [store.points],
  );
  /** Pontos sem circuito no alcance: os atendidos por este quadro, ou todos. */
  const todo = useMemo(() => {
    const free = store.points.filter(
      (p) => isCircuitable(p) && !isPanel(p) && !p.circuit,
    );
    if (scope === "todos") return free;
    return free.filter((p) => panelFor(p, panels)?.guid === panel.guid);
  }, [store.points, scope, panels, panel.guid]);
  const targetPanels =
    scope === "todos" ? panels : panels.filter((q) => q.guid === panel.guid);
  const result: AutoResult | null = useMemo(
    () =>
      open
        ? proposeCircuits(
            todo,
            targetPanels,
            model.spaces,
            toPlan,
            store.spaceZones,
            { ...AUTO_DEFAULTS, limitA, nbrPower },
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      open,
      todo,
      scope,
      panel.guid,
      panels,
      model.spaces,
      toPlan,
      store.spaceZones,
      limitA,
      nbrPower,
    ],
  );
  // Ambientes com pontos a circuitar (para conferir ou trocar a zona).
  const rooms = useMemo(() => {
    const m = new Map<
      string,
      { id: string; label: string; zone: SpaceZone; n: number }
    >();
    if (!open) return [];
    for (const p of todo) {
      const s = spaceAt(model.spaces, toPlan, p.position);
      if (!s) continue;
      const r = m.get(s.globalId) ?? {
        id: s.globalId,
        label: spaceLabel(s) || "(sem nome)",
        zone: spaceZone(s, store.spaceZones),
        n: 0,
      };
      r.n++;
      m.set(s.globalId, r);
    }
    return [...m.values()].sort((a, b) =>
      a.label.localeCompare(b.label, "pt-BR"),
    );
  }, [open, todo, model.spaces, toPlan, store.spaceZones]);

  const tagOf = (guid: string) =>
    panels.find((q) => q.guid === guid)?.tag ?? "";

  const apply = () => {
    if (!result || !result.circuits.length) return;
    store.mutate((cur) => {
      const circuits = [...cur.circuits];
      const created: Circuit[] = [];
      const pointCircuit = new Map<number, string>();
      for (const pc of result.circuits) {
        const c: Circuit = {
          id: newCircuitId(),
          uid: newGuid(),
          panel: pc.panel,
          name: nextCircuitName(circuits, pc.panel),
          description: proposedDescription(pc),
          type: pc.type,
          poles: pc.poles,
          phases: pc.poles === 2 ? "AB" : "A",
          powerFactor: AUTO_DEFAULTS.powerFactor,
          correction: 1,
          dropLimit: 4,
        };
        circuits.push(c);
        created.push(c);
        for (const id of pc.points) pointCircuit.set(id, c.uid);
      }
      // Fases: os circuitos novos de cada quadro, do mais carregado para o menos.
      const phaseOf = new Map<number, string>();
      for (const guid of new Set(created.map((c) => c.panel))) {
        const q = cur.points.find((p) => p.guid === guid);
        const calcs = created
          .filter((c) => c.panel === guid)
          .map((c) => ({
            circuit: c,
            powerVA: result.circuits[created.indexOf(c)].powerVA,
          }));
        for (const [id, ph] of balancePhases(
          calcs,
          panelSystem(q?.params.Sistema).phases,
        ))
          phaseOf.set(id, ph);
      }
      const wp = new Set(ip55 ? result.weatherproof : []);
      return {
        ...cur,
        circuits: circuits.map((c) =>
          phaseOf.has(c.id) ? { ...c, phases: phaseOf.get(c.id)! } : c,
        ),
        points: cur.points.map((p) => {
          const uid = pointCircuit.get(p.id);
          if (!uid) return p;
          const va = result.power.get(p.id);
          return {
            ...p,
            circuit: uid,
            ...(va != null ? { params: { ...p.params, Potência: va } } : {}),
            ...(wp.has(p.id) && p.assembly
              ? { assembly: { ...p.assembly, weatherproof: true } }
              : {}),
          };
        }),
      };
    });
    const over = result.circuits.filter((c) => c.over).length;
    onMessage(
      `${result.circuits.length} circuito(s) criado(s) automaticamente` +
        (result.power.size
          ? ` · ${result.power.size} TUG com a potência da NBR 5410`
          : "") +
        (ip55 && result.weatherproof.length
          ? ` · ${result.weatherproof.length} tomada(s) externa(s) com tampa IP55`
          : "") +
        (over
          ? ` · ${over} ponto(s) acima de ${limitA} A em circuito próprio`
          : "") +
        ".",
    );
    setOpen(false);
  };

  return (
    <section className="card">
      <div className="btn-row wrap">
        <button
          className={`btn ${open ? "" : "primary"}`}
          onClick={() => setOpen(!open)}
        >
          {open ? "Fechar circuitação automática" : "Circuitação automática…"}
        </button>
        {!open && (
          <span className="muted small">
            Agrupa os pontos sem circuito em circuitos de até {limitA} A.
          </span>
        )}
      </div>
      {open && (
        <>
          <div className="form-grid">
            <label>
              Alcance
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as "quadro" | "todos")}
              >
                <option value="quadro">Este quadro ({panel.tag})</option>
                <option value="todos">
                  Todos os quadros ({panels.length})
                </option>
              </select>
            </label>
            <label>
              Corrente máxima por circuito (A)
              <input
                type="number"
                min={1}
                step={0.5}
                value={limitA}
                onChange={(e) =>
                  setLimitA(Math.max(1, Number(e.target.value) || 8))
                }
              />
            </label>
          </div>
          <label
            className="check-row"
            title="Banheiros, cozinhas, copas, áreas de serviço, lavanderias e afins: 600 VA nas três primeiras tomadas e 100 VA nas demais; outros ambientes: 100 VA (o maior entre o informado e o da norma)."
          >
            <input
              type="checkbox"
              checked={nbrPower}
              onChange={(e) => setNbrPower(e.target.checked)}
            />{" "}
            Potência das TUG pela NBR 5410 (9.5.2.2)
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={ip55}
              onChange={(e) => setIp55(e.target.checked)}
            />{" "}
            Tampa à prova de tempo IP55 nas tomadas de áreas externas
            {result?.weatherproof.length
              ? ` (${result.weatherproof.length})`
              : ""}
          </label>
          <p className="muted small">
            Regras: iluminação, TUG e TUE em circuitos separados; áreas secas,
            molhadas e externas nunca no mesmo circuito; cada ambiente inteiro
            num só circuito (dividido só se passar do limite sozinho); pontos
            fora de ambientes contam como área externa.{" "}
            {scope === "todos"
              ? "Cada ponto vai para o quadro mais próximo do seu pavimento."
              : ""}
          </p>

          {rooms.length > 0 && (
            <details>
              <summary>Zonas dos ambientes ({rooms.length})</summary>
              <table className="grid-table">
                <tbody>
                  {rooms.map((r) => (
                    <tr key={r.id}>
                      <td>{r.label}</td>
                      <td className="num">{r.n} pt</td>
                      <td>
                        <select
                          value={r.zone}
                          onChange={(e) =>
                            store.setSpaceZones((z) => ({
                              ...z,
                              [r.id]: e.target.value as SpaceZone,
                            }))
                          }
                        >
                          {ZONES.map((z) => (
                            <option key={z} value={z}>
                              {ZONE_LABEL[z]}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}

          {result && (
            <>
              {!todo.length && (
                <p className="muted">
                  Nenhum ponto sem circuito no alcance escolhido.
                </p>
              )}
              {result.orphans.length > 0 && (
                <p className="warn-text">
                  {result.orphans.length} ponto(s) sem quadro para atender.
                </p>
              )}
              {result.circuits.length > 0 && (
                <table className="grid-table loads">
                  <thead>
                    <tr>
                      {scope === "todos" && <th>Quadro</th>}
                      <th>Tipo</th>
                      <th>Zona</th>
                      <th>Ambientes</th>
                      <th className="num">Pts</th>
                      <th className="num">VA</th>
                      <th className="num">A</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.circuits.map((c, i) => (
                      <tr
                        key={i}
                        className={c.over ? "warn-text" : ""}
                        onClick={() => onSelect(c.points, true)}
                        style={{ cursor: "pointer" }}
                        title="Clique para ver os pontos"
                      >
                        {scope === "todos" && <td>{tagOf(c.panel)}</td>}
                        <td>{CIRCUIT_TYPE_LABEL[c.type]}</td>
                        <td>{ZONE_LABEL[c.zone].replace("Área ", "")}</td>
                        <td>{c.rooms.join(", ")}</td>
                        <td className="num">{c.points.length}</td>
                        <td className="num">{formatNumber(c.powerVA, 0)}</td>
                        <td className="num">
                          {formatNumber(c.currentA, 1)}
                          {c.over ? " ⚠" : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {result.circuits.some((c) => c.over) && (
                <p className="warn-text small">
                  ⚠ Ponto que sozinho passa de {limitA} A: fica em circuito
                  exclusivo.
                </p>
              )}
              <div className="btn-row">
                <button
                  className="btn primary"
                  disabled={!result.circuits.length}
                  onClick={apply}
                >
                  Criar {result.circuits.length} circuito(s)
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
