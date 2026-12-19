// Grupos de instalações (banheiro, apartamento tipo, pavimento tipo): criar a partir da
// seleção, inserir cópias (com giro e espelhamento) ou repetir em outros pavimentos, editar
// uma cópia (as demais acompanham), desagrupar e excluir cópias.
import { useEffect, useMemo, useRef, useState } from "react";
import { COMPONENT_BY_ID } from "../../../core/library";
import { pointSize, storeyAt, type StoreyLevel } from "../../../core/points";
import { runIdOfElement, segmentElementId } from "../../../core/runs";
import { addToGroup, angleToLocal, angleToWorld, copyName, createGroup, instanceMembers, instanceOfGuid, nearestCopy, placeCopy, releaseCopy, renameCopy, renameGroup, setInsertionPoint, toGroupType, toLocal, toUnitType, toWorld, type GroupInstance, type GroupType } from "../../../core/groups";
import type { Vec3 } from "../../../core/types";
import type { PointsStore } from "../locacao/usePointsStore";
import type { PreviewItem, Viewer } from "../viewer/Viewer";

export interface GroupEdit {
  instanceId: string;
  /** GlobalIds que já existiam ao começar (o que for criado depois entra no grupo). */
  start: Set<string>;
}

interface Props {
  store: PointsStore;
  viewer: Viewer | null;
  selection: number[];
  onSelect: (ids: number[]) => void;
  storeyLevels: StoreyLevel[];
  /** Pavimento da planta aberta. */
  storey: string;
  editing: GroupEdit | null;
  onEdit: (e: GroupEdit | null) => void;
  onMessage: (m: string) => void;
}

const DEG = Math.PI / 180;

export function GruposPanel({ store, viewer, selection, onSelect, storeyLevels, storey, editing, onEdit, onMessage }: Props) {
  const groups = store.groups;
  const [name, setName] = useState("");
  const [placing, setPlacing] = useState<{ typeId: string; rotation: number; mirror: boolean } | null>(null);
  const [floorsFor, setFloorsFor] = useState<string | null>(null);
  const [floors, setFloors] = useState<Set<string>>(new Set());

  // Seleção → pontos e trechos.
  const sel = useMemo(() => {
    const ids = new Set(selection);
    const runIds = new Set(selection.map(runIdOfElement).filter((x): x is number => x != null));
    return { points: store.points.filter((p) => ids.has(p.id)), runs: store.runs.filter((r) => runIds.has(r.id)) };
  }, [selection, store.points, store.runs]);
  const selInstance = useMemo(() => {
    const g = sel.points[0]?.guid ?? sel.runs[0]?.guid;
    return g ? instanceOfGuid(groups, g) : null;
  }, [sel, groups]);
  /** Pontos e trechos da seleção que não são de nenhum grupo (podem ser acrescentados a um). */
  const loose = useMemo(() => [...sel.points.map((p) => p.guid), ...sel.runs.map((r) => r.guid)].filter((g) => !instanceOfGuid(groups, g)), [sel, groups]);
  /** Cópia da seleção (do grupo `typeId`) ou a mais próxima dos elementos soltos selecionados. */
  const targetCopy = (typeId: string): GroupInstance | null => {
    for (const g of [...sel.points.map((p) => p.guid), ...sel.runs.map((r) => r.guid)]) {
      const i = instanceOfGuid(groups, g);
      if (i?.typeId === typeId) return i;
    }
    const pts = [...sel.points.filter((p) => loose.includes(p.guid)).map((p) => p.position), ...sel.runs.filter((r) => loose.includes(r.guid)).flatMap((r) => r.vertices)];
    if (!pts.length) return null;
    const c: Vec3 = [pts.reduce((s, p) => s + p[0], 0) / pts.length, 0, pts.reduce((s, p) => s + p[2], 0) / pts.length];
    return nearestCopy(groups, typeId, c);
  };
  const addSelection = (typeId: string) => {
    const inst = targetCopy(typeId);
    if (!inst || !loose.length) return;
    const n = loose.length;
    store.mutate((cur) => ({ ...cur, ...addToGroup(cur, inst.id, loose, storeyLevels) }));
    const others = groups.instances.filter((i) => i.typeId === typeId).length - 1;
    onMessage(`${n} elemento(s) acrescentado(s) ao grupo${others ? `; as outras ${others} cópia(s) também os receberam` : ""}.`);
  };
  /** Escolha do ponto de inserção do grupo (na cópia dada). */
  const [basePick, setBasePick] = useState<string | null>(null);
  const levelOf = (y: number) => {
    const n = storeyAt(y, storeyLevels);
    return storeyLevels.find((s) => s.name === n)?.level ?? 0;
  };
  const currentLevel = storeyLevels.find((s) => s.name === storey)?.level ?? 0;

  const idsOf = (inst: GroupInstance) => {
    const out: number[] = [];
    for (const m of instanceMembers(inst, store.points, store.runs)) {
      if (m?.kind === "p") out.push(m.point.id);
      else if (m?.kind === "r") m.run.vertices.slice(1).forEach((_, i) => out.push(segmentElementId(m.run.id, i)));
    }
    return out;
  };

  const create = () => {
    const floorY = levelOf(Math.min(...sel.points.map((p) => p.refLevel), ...sel.runs.flatMap((r) => r.vertices.map((v) => v[1]))) + 0.05);
    let made: ReturnType<typeof createGroup> = null;
    store.mutate((cur) => {
      made = createGroup(cur.groups, name || `Grupo ${cur.groups.types.length + 1}`, sel.points, sel.runs, floorY);
      return made ? { ...cur, groups: made.groups } : cur;
    });
    setName("");
    onMessage(`Grupo criado com ${sel.points.length} ponto(s) e ${sel.runs.length} trecho(s). Use "Inserir cópia" para repetir.`);
  };

  // ---- Inserir cópia (clique na planta ou no 3D) --------------------------------------
  const live = useRef({ placing, store, levelOf });
  live.current = { placing, store, levelOf };
  useEffect(() => {
    if (!viewer || !placing) return;
    const at = (hit: { point: Vec3 } | null): Pick<GroupInstance, "origin" | "rotation" | "mirror"> | null => {
      const P = live.current.placing;
      if (!hit || !P) return null;
      return { origin: [hit.point[0], live.current.levelOf(hit.point[1] + 0.05), hit.point[2]], rotation: P.rotation, mirror: P.mirror };
    };
    const preview = (to: Pick<GroupInstance, "origin" | "rotation" | "mirror">): PreviewItem[] => {
      const S = live.current.store;
      const P = live.current.placing!;
      const type = S.groups.types.find((t) => t.id === P.typeId);
      const src = type && S.groups.instances.find((i) => i.id === type.source);
      if (!src) return [];
      const map = (v: Vec3) => toWorld(to, toLocal(src, v));
      const out: PreviewItem[] = [];
      for (const m of instanceMembers(src, S.points, S.runs)) {
        if (m?.kind === "p") {
          const def = COMPONENT_BY_ID[m.point.componentId];
          if (!def) continue;
          const sz = pointSize(m.point, def).map((v) => v / 1000) as Vec3;
          out.push({ shape: def.shape, size: sz, position: map(m.point.position), rotation: angleToWorld(to, angleToLocal(src, m.point.rotation)), ok: true });
        } else if (m?.kind === "r") {
          const vs = m.run.vertices.map(map);
          for (let i = 0; i + 1 < vs.length; i++) out.push({ kind: "segmento", profile: "circular", width: m.run.size.width / 1000, height: m.run.size.height / 1000, start: vs[i], end: vs[i + 1], ok: true });
        }
      }
      return out;
    };
    viewer.setPlacementHandler({
      surface: () => "piso",
      hover(hit) {
        const to = at(hit);
        return to ? preview(to) : [];
      },
      click(hit) {
        const to = at(hit);
        const P = live.current.placing;
        if (!to || !P) return;
        let n = 0;
        live.current.store.mutate((cur) => {
          const c = placeCopy(cur.groups, P.typeId, to, cur.points, cur.runs, storeyLevels);
          if (!c) return cur;
          n = cur.groups.instances.filter((i) => i.typeId === P.typeId).length + 1;
          return { ...cur, points: [...cur.points, ...c.points], runs: [...cur.runs, ...c.runs], groups: c.groups };
        });
        onMessage(`Cópia inserida (${n} no total). Clique para inserir outra · R gira 90° · M espelha · Esc termina.`);
      },
    });
    const key = (e: KeyboardEvent) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement)?.tagName ?? "")) return;
      if (e.key === "Escape") setPlacing(null);
      else if (e.key === "r" || e.key === "R") setPlacing((p) => p && { ...p, rotation: (p.rotation + Math.PI / 2) % (2 * Math.PI) });
      else if (e.key === "m" || e.key === "M") setPlacing((p) => p && { ...p, mirror: !p.mirror });
      else return;
      e.preventDefault(); // a letra é da inserção do grupo, não um atalho
      viewer.refreshPlacement();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      viewer.setPlacementHandler(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, placing?.typeId]);
  useEffect(() => viewer?.refreshPlacement(), [viewer, placing?.rotation, placing?.mirror]);

  // ---- Ponto de inserção: clique na planta ou no 3D --------------------------------------
  useEffect(() => {
    if (!viewer || !basePick) return;
    const mark = (p: Vec3, ok: boolean): PreviewItem[] => [
      { kind: "segmento", profile: "circular", width: 0.02, height: 0.02, start: [p[0] - 0.25, p[1], p[2]], end: [p[0] + 0.25, p[1], p[2]], ok },
      { kind: "segmento", profile: "circular", width: 0.02, height: 0.02, start: [p[0], p[1], p[2] - 0.25], end: [p[0], p[1], p[2] + 0.25], ok },
    ];
    viewer.setPlacementHandler({
      surface: () => "piso",
      hover(hit, ctx) {
        const inst = live.current.store.groups.instances.find((i) => i.id === basePick);
        const cur = inst ? mark(inst.origin, false) : [];
        const p = ctx.objectPoint ?? hit?.point;
        return p ? [...cur, ...mark([p[0], inst?.origin[1] ?? p[1], p[2]], true)] : cur;
      },
      click(hit, ctx) {
        const p = ctx.objectPoint ?? hit?.point;
        if (!p) return;
        live.current.store.mutate((cur) => ({ ...cur, groups: setInsertionPoint(cur.groups, basePick, p) }));
        setBasePick(null);
        onMessage("Ponto de inserção do grupo definido: as próximas cópias são inseridas por ele (nenhum elemento saiu do lugar).");
      },
    });
    const key = (e: KeyboardEvent) => e.key === "Escape" && setBasePick(null);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      viewer.setPlacementHandler(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, basePick]);

  /** Repete o grupo nos pavimentos marcados, na mesma posição em planta. */
  const copyToFloors = (typeId: string) => {
    const type = groups.types.find((t) => t.id === typeId);
    const src = type && groups.instances.find((i) => i.id === type.source);
    if (!src) return;
    const baseLevel = levelOf(src.origin[1] + 0.05);
    let n = 0;
    store.mutate((cur) => {
      let st = cur;
      for (const s of storeyLevels) {
        if (!floors.has(s.name)) continue;
        const c = placeCopy(st.groups, typeId, { origin: [src.origin[0], s.level + (src.origin[1] - baseLevel), src.origin[2]], rotation: src.rotation, mirror: src.mirror }, st.points, st.runs, storeyLevels);
        if (!c) continue;
        n++;
        st = { ...st, points: [...st.points, ...c.points], runs: [...st.runs, ...c.runs], groups: c.groups };
      }
      return st;
    });
    setFloorsFor(null);
    setFloors(new Set());
    onMessage(`${n} cópia(s) inserida(s) nos pavimentos escolhidos.`);
  };

  const editingType = editing && groups.instances.find((i) => i.id === editing.instanceId);
  const [copiesOf, setCopiesOf] = useState<string | null>(null);

  /** Grupo ↔ unidade tipo. */
  const toggleUnit = (t: GroupType, n: number) => {
    if (!t.unit) {
      if (
        !window.confirm(
          `Transformar "${t.name}" em unidade tipo?\n\nA cópia de referência continua com os pontos, trechos, quadro e circuitos; as outras ${n - 1} cópia(s) passam a ser referências a ela (iguais em tudo) e deixam de ter elementos próprios. Quantitativos e quadros contam a unidade ${n} vez(es).`,
        )
      )
        return;
      store.mutateStored((cur) => ({ ...cur, ...toUnitType(cur, t.id) }));
      onSelect([]);
      onMessage(`"${t.name}" agora é unidade tipo: ${n} unidade(s), elementos só na referência.`);
    } else {
      if (!window.confirm(`Voltar "${t.name}" a grupo comum? As ${n - 1} cópia(s) ganham os seus próprios pontos e trechos.`)) return;
      store.mutateStored((cur) => ({ ...cur, ...toGroupType(cur, t.id, storeyLevels) }));
      onMessage(`"${t.name}" voltou a ser grupo comum.`);
    }
  };

  return (
    <div className="panel-body grupos-panel">
      <div className="panel-head">
        <h3>Grupos</h3>
      </div>
      <p className="muted small">
        Conjuntos de pontos e trechos que se repetem (banheiro, apartamento tipo, pavimento tipo). Edite uma cópia e conclua: as demais são atualizadas. Etiquetas e circuitos são de cada cópia. Unidade tipo: apartamento inteiro igual (quadro e circuitos incluídos) — só a referência fica no arquivo e as unidades contam pela multiplicação; alterar qualquer unidade altera todas.
      </p>

      {editing && editingType && (
        <div className="grupo-edit">
          Editando <b>{groups.types.find((t) => t.id === editingType.typeId)?.name}</b>. Mova, acrescente ou apague pontos e trechos desta cópia.
        </div>
      )}

      {!editing && selInstance && (
        <div className="grupo-sel">
          <div className="field-label">Seleção: cópia de “{groups.types.find((t) => t.id === selInstance.typeId)?.name}”</div>
          <div className="btn-row wrap tight">
            <button className="btn small" onClick={() => onSelect(idsOf(selInstance))}>
              Selecionar a cópia
            </button>
            <button
              className="btn small primary"
              onClick={() => {
                onEdit({ instanceId: selInstance.id, start: new Set([...store.points.map((p) => p.guid), ...store.runs.map((r) => r.guid)]) });
                onSelect(idsOf(selInstance));
              }}
              title="Edite esta cópia; ao concluir, as demais acompanham"
            >
              Editar grupo
            </button>
            <button
              className={`btn small ${basePick === selInstance.id ? "on" : ""}`}
              onClick={() => setBasePick(basePick === selInstance.id ? null : selInstance.id)}
              title="Clique na planta ou no 3D (num ponto, canto ou no piso) para definir o ponto por onde o grupo é inserido; Esc cancela"
            >
              {basePick === selInstance.id ? "Clique o ponto… (Esc)" : "Ponto de inserção"}
            </button>
            <button className="btn small" onClick={() => store.mutateStored((cur) => ({ ...cur, ...releaseCopy(cur, selInstance.id, "desagrupar", storeyLevels) }))} title="Os pontos e trechos ficam, fora do grupo">
              Desagrupar
            </button>
            <button
              className="btn small danger"
              onClick={() => {
                if (!window.confirm("Excluir esta cópia com os seus pontos e trechos?")) return;
                store.mutateStored((cur) => ({ ...cur, ...releaseCopy(cur, selInstance.id, "excluir", storeyLevels) }));
                onSelect([]);
              }}
            >
              Excluir cópia
            </button>
          </div>
        </div>
      )}

      {!editing && (sel.points.length > 0 || sel.runs.length > 0) && (
        <div className="grupo-new">
          <div className="field-label">
            Novo grupo com a seleção ({sel.points.length} ponto(s), {sel.runs.length} trecho(s))
          </div>
          <div className="btn-row tight">
            <input placeholder="Nome (ex.: Banheiro tipo)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
            <button className="btn small primary" onClick={create}>
              Criar grupo
            </button>
          </div>
        </div>
      )}
      {!editing && !sel.points.length && !sel.runs.length && (
        <p className="muted small">Para criar um grupo, selecione na planta ou no 3D os pontos e trechos do ambiente (arraste uma janela).</p>
      )}

      <div className="field-label">Grupos do projeto ({groups.types.length})</div>
      {!groups.types.length && <p className="muted small">Nenhum grupo ainda.</p>}
      <ul className="grupo-list">
        {groups.types.map((t) => {
          const copies = groups.instances.filter((i) => i.typeId === t.id);
          const src = copies.find((i) => i.id === t.source);
          const isPlacing = placing?.typeId === t.id;
          return (
            <li key={t.id}>
              <div className="btn-row tight">
                <input className="grow" value={t.name} onChange={(e) => store.mutate((cur) => ({ ...cur, groups: renameGroup(cur.groups, t.id, e.target.value) }))} />
                <span className="muted small">{t.unit ? `${copies.length} unidade(s)` : `${copies.length} cópia(s)`}</span>
              </div>
              <div className="muted small">
                {t.unit && <b className="grupo-unit">Unidade tipo · </b>}
                {src ? `${src.members.length} membro(s)${t.unit ? " na referência" : ""}` : ""}
              </div>
              <div className="btn-row wrap tight">
                <button
                  className={`btn small ${isPlacing ? "on" : ""}`}
                  disabled={!!editing}
                  onClick={() => setPlacing(isPlacing ? null : { typeId: t.id, rotation: 0, mirror: false })}
                  title="Clique na planta ou no 3D para inserir; R gira 90°, M espelha, Esc termina"
                >
                  {isPlacing ? "Inserindo… (Esc)" : "Inserir cópia"}
                </button>
                <button className="btn small" disabled={!!editing} onClick={() => setFloorsFor(floorsFor === t.id ? null : t.id)} title="Mesma posição em planta, em outros pavimentos">
                  Repetir em pavimentos
                </button>
                <button className="btn small" onClick={() => onSelect(copies.flatMap(idsOf))}>
                  Selecionar todas
                </button>
                <button
                  className="btn small"
                  disabled={!!editing || !loose.length}
                  onClick={() => addSelection(t.id)}
                  title="Acrescenta ao grupo os pontos e trechos selecionados que não são de grupo (entram na cópia selecionada ou na mais próxima; as outras cópias também os recebem)"
                >
                  Acrescentar seleção{loose.length ? ` (${loose.length})` : ""}
                </button>
                <button
                  className="btn small"
                  disabled={!!editing}
                  onClick={() => toggleUnit(t, copies.length)}
                  title={
                    t.unit
                      ? "Volta a grupo comum: cada cópia ganha os seus elementos (circuitos e etiquetas próprios)"
                      : "Apartamento inteiro igual (quadro, circuitos, eletrodutos): só a referência tem elementos; as cópias contam pela multiplicação"
                  }
                >
                  {t.unit ? "Voltar a grupo" : "Tornar unidade tipo"}
                </button>
                {t.unit && (
                  <button className={`btn small ${copiesOf === t.id ? "on" : ""}`} onClick={() => setCopiesOf(copiesOf === t.id ? null : t.id)}>
                    Unidades…
                  </button>
                )}
              </div>
              {t.unit && copiesOf === t.id && (
                <ul className="grupo-units">
                  {copies.map((c) => (
                    <li key={c.id} className="btn-row tight">
                      <input
                        className="grow"
                        value={c.name ?? ""}
                        placeholder={copyName(groups, c)}
                        onChange={(e) => store.mutate((cur) => ({ ...cur, groups: renameCopy(cur.groups, c.id, e.target.value) }))}
                      />
                      {c.id === t.source ? (
                        <span className="muted small">referência</span>
                      ) : (
                        <>
                          <button
                            className="btn small"
                            title="Unidade diferente: sai do tipo com os seus próprios pontos e trechos, para ajustar"
                            onClick={() => {
                              store.mutateStored((cur) => ({ ...cur, ...releaseCopy(cur, c.id, "desagrupar", storeyLevels) }));
                              onMessage(`${copyName(groups, c)} saiu do tipo, com os seus próprios elementos.`);
                            }}
                          >
                            Tornar diferente
                          </button>
                          <button
                            className="btn small danger"
                            onClick={() => {
                              if (window.confirm(`Excluir ${copyName(groups, c)}?`)) store.mutateStored((cur) => ({ ...cur, ...releaseCopy(cur, c.id, "excluir", storeyLevels) }));
                            }}
                          >
                            ✕
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {isPlacing && placing && (
                <div className="btn-row wrap tight">
                  <label className="small">
                    Giro{" "}
                    <select value={Math.round(placing.rotation / DEG)} onChange={(e) => setPlacing({ ...placing, rotation: Number(e.target.value) * DEG })}>
                      {[0, 90, 180, 270].map((d) => (
                        <option key={d} value={d}>
                          {d}°
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="small">
                    <input type="checkbox" checked={placing.mirror} onChange={(e) => setPlacing({ ...placing, mirror: e.target.checked })} /> Espelhado
                  </label>
                  <span className="muted small">Pavimento: {storey} ({currentLevel.toFixed(2).replace(".", ",")} m)</span>
                </div>
              )}
              {floorsFor === t.id && (
                <div className="grupo-floors">
                  {storeyLevels.map((s) => (
                    <label key={s.name} className="small">
                      <input
                        type="checkbox"
                        disabled={!!src && storeyAt(src.origin[1] + 0.05, storeyLevels) === s.name}
                        checked={floors.has(s.name)}
                        onChange={(e) =>
                          setFloors((f) => {
                            const n = new Set(f);
                            if (e.target.checked) n.add(s.name);
                            else n.delete(s.name);
                            return n;
                          })
                        }
                      />{" "}
                      {s.name}
                    </label>
                  ))}
                  <button className="btn small primary" disabled={!floors.size} onClick={() => copyToFloors(t.id)}>
                    Inserir nos {floors.size} pavimento(s)
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
