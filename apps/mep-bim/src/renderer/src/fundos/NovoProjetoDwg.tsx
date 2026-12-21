// Novo projeto a partir de plantas em DWG/DXF (sem IFC): um pavimento por planta, com nome e cota.
// O app gera o modelo base só com os pavimentos e as plantas entram como fundo de cada um.
import { useState } from "react";
import type { DxfDrawing } from "../../../core/dxf/readDxf";
import { openDrawings } from "../platform";
import type { OpenedFile } from "../../../shared/ipc";
import { guessUnitToM, readDrawingFile, UNIT_OPTIONS } from "./readDrawing";
import { suggestLevel } from "../../../core/dxf/basePoint";

export interface DwgFloorInput {
  name: string;
  elevation: number;
  file: OpenedFile | null;
  drawing: DxfDrawing | null;
  unitToM: number;
}

interface Row extends DwgFloorInput {
  key: string;
  elevText: string;
  status: string | null;
  error: boolean;
}

let seq = 0;
const newRow = (name: string, elevation: number): Row => ({ key: `r${seq++}`, name, elevation, elevText: elevation.toFixed(2).replace(".", ","), file: null, drawing: null, unitToM: 0.001, status: null, error: false });

/** Nome do pavimento pelo arquivo: "ARQ-PB-TERREO.dxf" → "TERREO". */
function floorNameOf(file: string): string {
  const base = file.replace(/\.(dwg|dxf)$/i, "");
  const m = /(subsolo|t[ée]rreo|pav(?:imento)?[\s._-]*\w+|\d+\s*[ºo°]?\s*pav\w*|tipo|cobertura|mezanino|[aá]tico|barrilete|lazer)/i.exec(base);
  return (m ? m[0] : base).replace(/[_]+/g, " ").trim();
}

const parseNum = (s: string) => {
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
};

export function NovoProjetoDwg({ onCancel, onCreate }: { onCancel: () => void; onCreate: (name: string, floors: DwgFloorInput[]) => Promise<void> }) {
  const [name, setName] = useState("Projeto");
  const [rows, setRows] = useState<Row[]>([newRow("Térreo", 0)]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const load = async (key: string, f: OpenedFile) => {
    patch(key, { file: f, drawing: null, status: `Lendo ${f.name}…`, error: false });
    try {
      const d = await readDrawingFile(f);
      const unit = guessUnitToM(d);
      const lines = d.items.filter((i) => i.k === "pl").length;
      const unitLabel = UNIT_OPTIONS.find((u) => u.value === unit)?.label ?? `${unit} m`;
      // Cota do pavimento pelas marcas de nível da planta (o valor mais frequente), para conferir.
      const lv = suggestLevel(d.items.flatMap((i) => (i.k === "pl" ? [] : [i.text])));
      const lvText = lv ? lv.level.toFixed(2).replace(".", ",") : null;
      patch(key, {
        drawing: d,
        unitToM: unit,
        ...(lvText ? { elevText: lvText, elevation: lv!.level } : {}),
        status: `${lines.toLocaleString("pt-BR")} linhas, ${d.layers.length} camadas · ${d.unitToM ? `unidade do arquivo: ${unitLabel}` : `unidade não informada no arquivo: ${unitLabel} (confira)`}${
          lv ? ` · cota pelas marcas de nível: ${lv.level >= 0 ? "+" : ""}${lvText} m (${lv.count} de ${lv.total}; confira)` : ""
        }`,
        error: false,
      });
    } catch (e) {
      patch(key, { status: (e as Error).message, error: true });
    }
  };

  const pickFor = async (key: string) => {
    const [f] = await openDrawings();
    if (f) await load(key, f);
  };

  /** Várias plantas de uma vez: uma linha por arquivo (as vazias são aproveitadas). */
  const pickMany = async () => {
    const files = await openDrawings();
    if (!files.length) return;
    const free = rows.filter((r) => !r.file);
    const used = rows.filter((r) => r.file);
    let elev = used.length ? Math.max(...used.map((r) => r.elevation)) + 3 : (free[0]?.elevation ?? 0);
    const added: Row[] = [];
    files.forEach((f, i) => {
      const r = free[i] ?? newRow("", elev);
      if (!free[i]) elev += 3;
      added.push({ ...r, name: r.name && free[i] && r.name !== "Térreo" ? r.name : floorNameOf(f.name) || `Pavimento ${used.length + i + 1}` });
    });
    setRows([...used, ...added, ...free.slice(files.length)]);
    await Promise.all(added.map((r, i) => load(r.key, files[i])));
  };

  const create = async () => {
    const list = rows.map((r) => ({ ...r, elevation: parseNum(r.elevText) }));
    if (!name.trim()) return setMsg("Informe o nome do projeto.");
    if (!list.length) return setMsg("Inclua pelo menos um pavimento.");
    if (list.some((r) => !r.name.trim())) return setMsg("Todo pavimento precisa de nome.");
    if (new Set(list.map((r) => r.name.trim())).size !== list.length) return setMsg("Há pavimentos com o mesmo nome.");
    if (list.some((r) => Number.isNaN(r.elevation))) return setMsg("Confira as cotas (em metros, ex.: 3,06).");
    if (list.some((r) => r.file && !r.drawing)) return setMsg("Espere a leitura das plantas terminar (ou remova as que deram erro).");
    setBusy(true);
    setMsg(null);
    try {
      await onCreate(
        name.trim(),
        list.map((r) => ({ name: r.name.trim(), elevation: r.elevation, file: r.file, drawing: r.drawing, unitToM: r.unitToM })),
      );
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="dlg-backdrop" role="dialog" aria-modal="true" aria-label="Novo projeto a partir de DWG ou DXF">
      <div className="dlg">
        <div className="panel-head">
          <h2>Novo projeto a partir de DWG/DXF</h2>
        </div>
        <p className="muted small">
          Um pavimento por planta. O app cria os pavimentos com as cotas e coloca cada planta como fundo da planta do pavimento: dá para locar pontos, traçar,
          fazer circuitos e pranchas sobre ela. DXF (texto ou binário) é lido direto; DWG é convertido pelo SmartEasyWEB (precisa estar conectado).
        </p>
        <label className="inline-row">
          <span style={{ width: 140 }}>Nome do projeto</span>
          <input className="grow" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <table className="grid-table dlg-table">
          <thead>
            <tr>
              <th>Pavimento</th>
              <th style={{ width: 90 }}>Cota (m)</th>
              <th>Planta (DWG/DXF)</th>
              <th style={{ width: 120 }}>Unidade</th>
              <th style={{ width: 28 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>
                  <input value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} />
                </td>
                <td>
                  <input value={r.elevText} onChange={(e) => patch(r.key, { elevText: e.target.value })} />
                </td>
                <td>
                  <button className="link" disabled={busy} onClick={() => void pickFor(r.key)}>
                    {r.file ? r.file.name : "escolher arquivo…"}
                  </button>
                  {r.status && <div className={`small ${r.error ? "fail-text" : "muted"}`}>{r.status}</div>}
                </td>
                <td>
                  <select value={r.unitToM} disabled={!r.drawing} onChange={(e) => patch(r.key, { unitToM: Number(e.target.value) })}>
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button className="link danger-link" title="Remover o pavimento" disabled={busy || rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="btn-row wrap">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              setRows((rs) => {
                const top = rs.length ? Math.max(...rs.map((r) => parseNum(r.elevText) || 0)) : -3;
                return [...rs, newRow(`Pavimento ${rs.length + 1}`, top + 3)];
              })
            }
          >
            + pavimento
          </button>
          <button className="btn" disabled={busy} onClick={() => void pickMany()}>
            Escolher várias plantas…
          </button>
        </div>
        <p className="muted small">
          Pavimento sem planta também pode: ele fica vazio, e a planta pode ser posta depois em Modelo › Fundos DWG. As alturas piso a piso vêm das cotas e vão
          para o Perfil do empreendimento. Depois, em Modelo › Fundos DWG, alinhe as plantas pelo ponto base para que todos os pavimentos fiquem na mesma
          posição.
        </p>
        {msg && <p className="small fail-text">{msg}</p>}
        <div className="btn-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" disabled={busy} onClick={onCancel}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void create()}>
            {busy ? "Criando…" : "Criar projeto"}
          </button>
        </div>
      </div>
    </div>
  );
}
