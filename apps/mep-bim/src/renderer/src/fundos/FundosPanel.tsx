// Fundos em DWG/DXF: uma planta por pavimento, com as camadas visíveis, as que são parede (encaixe
// dos itens de parede), a posição (deslocamento e rotação) e a unidade. Em projeto feito só com DWG,
// também os pavimentos do modelo base.
import { useState } from "react";
import type { DwgBase, Underlay } from "../../../core/dxf/underlay";
import { UNIT_OPTIONS } from "./readDrawing";

interface Props {
  underlays: Underlay[];
  storeys: string[];
  base: DwgBase | null;
  onChange: (fn: (u: Underlay[]) => Underlay[], key?: string | null) => void;
  /** Escolhe e lê a planta para o pavimento (substitui a existente quando `replaceId`). */
  onAdd: (storey: string, replaceId?: string) => Promise<string>;
  /** Projeto DWG: acrescenta um pavimento ao modelo base. */
  onAddFloor?: (name: string, elevation: number) => Promise<void>;
}

const num = (s: string) => {
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
};
const f2 = (v: number) => (Math.round(v * 1000) / 1000).toString().replace(".", ",");

/** Reescala a geometria do fundo (troca de unidade). */
function rescale(u: Underlay, unitToM: number): Underlay {
  const k = unitToM / u.unitToM;
  const r = (v: number) => Math.round(v * k * 1000) / 1000;
  return {
    ...u,
    unitToM,
    lines: u.lines.map((ln) => ({ ...ln, p: ln.p.map(r) })),
    texts: u.texts.map((t) => ({ ...t, p: [r(t.p[0]), r(t.p[1])] as [number, number], h: r(t.h) })),
  };
}

export function FundosPanel({ underlays, storeys, base, onChange, onAdd, onAddFloor }: Props) {
  const [storey, setStorey] = useState(storeys[0] ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [floor, setFloor] = useState({ name: "", elev: "" });
  const set = (id: string, p: Partial<Underlay> | ((u: Underlay) => Underlay), key?: string) =>
    onChange((list) => list.map((u) => (u.id === id ? (typeof p === "function" ? p(u) : { ...u, ...p }) : u)), key ?? null);
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setMsg(null);
    try {
      const t = await fn();
      if (t) setMsg({ ok: true, text: t });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-body fundos">
      <h2>Fundos DWG/DXF</h2>
      <p className="muted small">
        Plantas em DWG ou DXF desenhadas sob as instalações, uma por pavimento. Os pontos encaixam nas linhas das camadas marcadas como <b>parede</b>, e o
        traçado encaixa em qualquer linha do fundo. O fundo vai para as folhas, o PDF e o DXF e fica salvo no projeto (.seb).
      </p>

      <section className="card">
        <h3>Acrescentar planta</h3>
        <div className="inline-row">
          <select className="grow" value={storey} onChange={(e) => setStorey(e.target.value)}>
            {storeys.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busy || !storey} onClick={() => void run(() => onAdd(storey))}>
            Escolher DWG/DXF…
          </button>
        </div>
        {busy && <p className="muted small">Lendo a planta…</p>}
        {msg && <p className={`small ${msg.ok ? "ok-text" : "fail-text"}`}>{msg.text}</p>}
      </section>

      {underlays.length === 0 && <p className="muted small">Nenhum fundo ainda.</p>}
      {storeys
        .filter((s) => underlays.some((u) => u.storey === s))
        .map((s) => (
          <section className="card" key={s}>
            <h3>{s}</h3>
            {underlays
              .filter((u) => u.storey === s)
              .map((u) => {
                const visible = u.layers.filter((l) => l.visible).length;
                const walls = u.layers.filter((l) => l.wall).length;
                const isOpen = open === u.id;
                const q = filter.trim().toLowerCase();
                return (
                  <div key={u.id} className="fundo-item">
                    <div className="inline-row">
                      <b className="grow">{u.name}</b>
                      <button className="link" onClick={() => setOpen(isOpen ? null : u.id)}>
                        {isOpen ? "fechar" : "ajustar"}
                      </button>
                    </div>
                    <label className="inline-row small" title="Com o fundo, a planta deste pavimento não desenha o modelo IFC (arquitetura, estrutura e ambientes). As instalações continuam.">
                      <input type="checkbox" checked={u.hideModel !== false} onChange={(e) => set(u.id, { hideModel: e.target.checked })} />
                      Usar só o DWG na planta (sem o modelo IFC)
                    </label>
                    <div className="muted small">
                      {u.lines.length.toLocaleString("pt-BR")} linhas · {visible} de {u.layers.length} camadas visíveis · {walls} de parede
                    </div>
                    {isOpen && (
                      <>
                        <div className="form-grid">
                          <label>
                            Unidade do desenho
                            <select value={u.unitToM} onChange={(e) => set(u.id, (x) => rescale(x, Number(e.target.value)))}>
                              {UNIT_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Rotação (°)
                            <input defaultValue={f2((u.rotation * 180) / Math.PI)} onBlur={(e) => !Number.isNaN(num(e.target.value)) && set(u.id, { rotation: (num(e.target.value) * Math.PI) / 180 }, `rot:${u.id}`)} />
                          </label>
                          <label>
                            Deslocamento X (m)
                            <input defaultValue={f2(u.offset[0])} onBlur={(e) => !Number.isNaN(num(e.target.value)) && set(u.id, { offset: [num(e.target.value), u.offset[1]] }, `dx:${u.id}`)} />
                          </label>
                          <label>
                            Deslocamento Y (m)
                            <input defaultValue={f2(u.offset[1])} onBlur={(e) => !Number.isNaN(num(e.target.value)) && set(u.id, { offset: [u.offset[0], num(e.target.value)] }, `dy:${u.id}`)} />
                          </label>
                        </div>
                        <label className="inline-row small">
                          <input type="checkbox" checked={u.colored} onChange={(e) => set(u.id, { colored: e.target.checked })} />
                          Cores do DWG (desligado: cinza, como referência)
                        </label>
                        <div className="inline-row">
                          <input className="search inline grow" type="search" placeholder="Filtrar camadas…" value={filter} onChange={(e) => setFilter(e.target.value)} />
                          <button className="link" onClick={() => set(u.id, (x) => ({ ...x, layers: x.layers.map((l) => (!q || l.name.toLowerCase().includes(q) ? { ...l, visible: true } : l)) }))}>
                            todas
                          </button>
                          <button className="link" onClick={() => set(u.id, (x) => ({ ...x, layers: x.layers.map((l) => (!q || l.name.toLowerCase().includes(q) ? { ...l, visible: false } : l)) }))}>
                            nenhuma
                          </button>
                        </div>
                        <table className="grid-table small">
                          <thead>
                            <tr>
                              <th>Camada</th>
                              <th title="Mostrar na planta">Ver</th>
                              <th title="Linhas desta camada são faces de parede (encaixe de tomadas, interruptores…)">Parede</th>
                            </tr>
                          </thead>
                          <tbody>
                            {u.layers.map((l, i) =>
                              q && !l.name.toLowerCase().includes(q) ? null : (
                                <tr key={l.name}>
                                  <td>
                                    <span className="swatch" style={{ background: l.color }} /> {l.name}
                                  </td>
                                  <td>
                                    <input type="checkbox" checked={l.visible} onChange={(e) => set(u.id, (x) => ({ ...x, layers: x.layers.map((y, j) => (j === i ? { ...y, visible: e.target.checked } : y)) }))} />
                                  </td>
                                  <td>
                                    <input type="checkbox" checked={l.wall} onChange={(e) => set(u.id, (x) => ({ ...x, layers: x.layers.map((y, j) => (j === i ? { ...y, wall: e.target.checked } : y)) }))} />
                                  </td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                        <div className="btn-row">
                          <button className="btn" disabled={busy} onClick={() => void run(() => onAdd(u.storey, u.id))}>
                            Substituir arquivo…
                          </button>
                          <button className="link danger-link" onClick={() => window.confirm(`Remover o fundo ${u.name}?`) && onChange((list) => list.filter((x) => x.id !== u.id))}>
                            remover
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
          </section>
        ))}

      {base && onAddFloor && (
        <section className="card">
          <h3>Pavimentos do projeto</h3>
          <p className="muted small">Projeto feito sobre DWG: os pavimentos e as cotas formam o modelo base.</p>
          <ul className="sel-list">
            {[...base.pavimentos]
              .sort((a, b) => b.elevation - a.elevation)
              .map((p) => (
                <li key={p.name}>
                  <span className="grow">{p.name}</span>
                  <span className="muted small">{f2(p.elevation)} m</span>
                </li>
              ))}
          </ul>
          <div className="inline-row">
            <input className="grow" placeholder="Novo pavimento" value={floor.name} onChange={(e) => setFloor({ ...floor, name: e.target.value })} />
            <input style={{ width: 80 }} placeholder="Cota (m)" value={floor.elev} onChange={(e) => setFloor({ ...floor, elev: e.target.value })} />
            <button
              className="btn"
              disabled={busy || !floor.name.trim() || Number.isNaN(num(floor.elev)) || !floor.elev.trim()}
              onClick={() =>
                void run(async () => {
                  if (base.pavimentos.some((p) => p.name === floor.name.trim())) throw new Error("Já existe um pavimento com esse nome.");
                  await onAddFloor(floor.name.trim(), num(floor.elev));
                  setFloor({ name: "", elev: "" });
                  return "Pavimento acrescentado.";
                })
              }
            >
              Acrescentar
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
