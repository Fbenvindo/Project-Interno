import { deviceMaterials, type DeviceAssembly } from "../../../core/devices";
import { useMemo, useState } from "react";
import { MEP_DISCIPLINES } from "../../../core/disciplines";
import { formatNumber, toCsv } from "../../../core/format";
import { buildQuantities, unitTypeQuantities } from "../../../core/quantities";
import type { ElementInfo } from "../../../core/types";
import { openTextFile, saveFile } from "../platform";
import { BOM_GROUPS, parseCodeTable, trayBom, withCodes, type CodeTable } from "../../../core/trayBom";
import type { InstallSettings } from "../../../core/conduits";
import type { Run } from "../../../core/runs";

/** Tabela de códigos do bandejamento: fica no computador (vale para todos os projetos do escritório). */
const CODES_KEY = "smarteasy.bandejamento.codigos.v1";
const loadCodes = (): { table: CodeTable; name: string } => {
  try {
    const v = JSON.parse(localStorage.getItem(CODES_KEY) ?? "null");
    if (v && typeof v.table === "object") return v;
  } catch {
    /* sem tabela */
  }
  return { table: {}, name: "" };
};
const saveCodes = (v: { table: CodeTable; name: string } | null) => {
  try {
    if (v) localStorage.setItem(CODES_KEY, JSON.stringify(v));
    else localStorage.removeItem(CODES_KEY);
  } catch {
    /* armazenamento indisponível */
  }
};

interface Props {
  elements: ElementInfo[];
  /** Montagens (caixas e módulos) dos pontos de tomada e comando visíveis. */
  assemblies?: DeviceAssembly[];
  fileName: string | null;
  onSelect: (ids: number[]) => void;
  /** Trechos de bandeja visíveis (lista de materiais do bandejamento). */
  trayRuns?: Run[];
  installSettings?: InstallSettings;
  /** Face de baixo da laje acima de um ponto (m), para o comprimento dos tirantes. */
  ceilingAt?: (x: number, z: number, y: number) => number | null;
  /** Unidades tipo: nome, número de unidades e elementos da referência. */
  unitTypes?: { name: string; units: number; ids: number[] }[];
}

export function QuantitiesPanel({ elements, assemblies = [], fileName, onSelect, trayRuns = [], installSettings, ceilingAt, unitTypes = [] }: Props) {
  const [codes, setCodes] = useState(loadCodes);
  const bom = useMemo(() => withCodes(trayBom(trayRuns, { settings: installSettings, ceilingAt }), codes.table), [trayRuns, installSettings, ceilingAt, codes]);
  const missing = bom.filter((l) => !l.code).length;
  const hasPrice = bom.some((l) => l.price != null);
  const total = bom.reduce((s, l) => s + (l.price ?? 0) * l.qty, 0);
  const importCodes = async () => {
    const f = await openTextFile([{ name: "Tabela CSV (Descrição; Código; Preço)", extensions: ["csv", "txt"] }]);
    if (!f) return;
    const res = parseCodeTable(f.content);
    if (res.error) {
      setStatus(res.error);
      return;
    }
    const v = { table: res.table, name: f.name };
    saveCodes(v);
    setCodes(v);
    setStatus(`Tabela "${f.name}" importada: ${res.count} códigos.`);
  };
  const clearCodes = () => {
    saveCodes(null);
    setCodes({ table: {}, name: "" });
  };
  const exportBom = async () => {
    const csv = toCsv(
      ["Grupo", "Descrição", "Unidade", "Quantidade", "Metros", "Código", "Preço unitário", "Total"],
      bom.map((l) => [l.group, l.description, l.unit, l.qty, l.meters ?? null, l.code ?? "", l.price ?? null, l.price != null ? l.price * l.qty : null]),
    );
    const base = (fileName ?? "modelo").replace(/\.ifc$/i, "");
    const saved = await saveFile({ defaultName: `${base}-bandejamento.csv`, content: csv, filters: [{ name: "CSV (Excel)", extensions: ["csv"] }] });
    setStatus(saved ? `Exportado: ${saved}` : null);
  };
  const materials = useMemo(() => deviceMaterials(assemblies), [assemblies]);
  const [onlyMep, setOnlyMep] = useState(true);
  const [byStorey, setByStorey] = useState(true);
  const [bySystem, setBySystem] = useState(true);
  const [byName, setByName] = useState(true);
  const [status, setStatus] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      buildQuantities(onlyMep ? elements.filter((e) => MEP_DISCIPLINES.includes(e.discipline)) : elements, {
        groupByStorey: byStorey,
        groupBySystem: bySystem,
        groupByName: byName,
      }),
    [elements, onlyMep, byStorey, bySystem, byName],
  );

  const units = useMemo(() => unitTypeQuantities(unitTypes, elements, { groupBySystem: bySystem, groupByName: byName }), [unitTypes, elements, bySystem, byName]);
  const fmtQ = (unit: "m" | "un", q: number) => (unit === "m" ? `${formatNumber(q, 2)} m` : `${q} un`);

  const exportCsv = async () => {
    const csv = toCsv(
      ["Disciplina", "Tipo", "Descrição", "Dimensão", "Sistema", "Pavimento", "Unidade", "Quantidade", "Nº de elementos"],
      [
        ...rows.map((r) => [r.disciplineLabel, r.typeLabel, r.description, r.size, r.system, r.storey, r.unit, r.quantity, r.count]),
        ...materials.map((m) => ["Elétrica", "Caixas e módulos", m.description, "", "", "", "un", m.quantity, m.quantity]),
        ...units.flatMap((u) => [
          [`Unidade tipo: ${u.name} (${u.units} unidades)`, "", "", "", "", "", "", "Por unidade", "Total"],
          ...u.rows.map((r) => [r.disciplineLabel, r.typeLabel, r.description, r.size, r.system, "", r.unit, r.quantity, r.total]),
        ]),
      ],
    );
    const base = (fileName ?? "modelo").replace(/\.ifc$/i, "");
    const saved = await saveFile({ defaultName: `${base}-quantitativos.csv`, content: csv, filters: [{ name: "CSV (Excel)", extensions: ["csv"] }] });
    setStatus(saved ? `Exportado: ${saved}` : null);
  };

  let lastDiscipline = "";
  return (
    <div className="panel-body">
      <div className="panel-head">
        <h2>Quantitativos</h2>
        <button className="btn primary" onClick={exportCsv} disabled={!rows.length}>
          Exportar CSV
        </button>
      </div>
      <p className="muted small">Considera os elementos visíveis (filtros à esquerda). Segmentos em metros; demais em unidades.</p>
      <div className="options">
        <label>
          <input type="checkbox" checked={onlyMep} onChange={(e) => setOnlyMep(e.target.checked)} /> Somente MEP
        </label>
        <label>
          <input type="checkbox" checked={byStorey} onChange={(e) => setByStorey(e.target.checked)} /> Por pavimento
        </label>
        <label>
          <input type="checkbox" checked={bySystem} onChange={(e) => setBySystem(e.target.checked)} /> Por sistema
        </label>
        <label>
          <input type="checkbox" checked={byName} onChange={(e) => setByName(e.target.checked)} /> Por descrição
        </label>
      </div>
      {status && <div className="status">{status}</div>}
      <table className="grid-table">
        <thead>
          <tr>
            <th>Tipo / descrição</th>
            <th>Dim.</th>
            {bySystem && <th>Sistema</th>}
            {byStorey && <th>Pav.</th>}
            <th className="num">Qtd.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const header = r.disciplineLabel !== lastDiscipline;
            lastDiscipline = r.disciplineLabel;
            const cols = 3 + (bySystem ? 1 : 0) + (byStorey ? 1 : 0);
            return [
              header && (
                <tr key={r.key + ":h"} className="group-row">
                  <td colSpan={cols}>{r.disciplineLabel}</td>
                </tr>
              ),
              <tr key={r.key} className="clickable" onClick={() => onSelect(r.expressIDs)} title="Selecionar no modelo">
                <td>
                  {r.typeLabel}
                  {r.description && <div className="muted small">{r.description}</div>}
                </td>
                <td>{r.size || "—"}</td>
                {bySystem && <td className="small">{r.system || "—"}</td>}
                {byStorey && <td className="small">{r.storey || "—"}</td>}
                <td className="num">
                  {r.unit === "m" ? `${formatNumber(r.quantity, 2)} m` : `${r.quantity} un`}
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
      {!rows.length && <p className="muted">Nenhum elemento para quantificar com os filtros atuais.</p>}
      {units.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 16 }}>
            Unidades tipo
          </div>
          <p className="muted small">Quantitativo da unidade de referência × número de unidades (já somado na tabela acima).</p>
          <table className="grid-table">
            <thead>
              <tr>
                <th>Tipo / descrição</th>
                <th>Dim.</th>
                <th className="num">Por unidade</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {units.map((u) => [
                <tr key={u.name} className="group-row">
                  <td colSpan={4}>
                    {u.name} · {u.units} {u.units === 1 ? "unidade" : "unidades"}
                  </td>
                </tr>,
                ...u.rows.map((r) => (
                  <tr key={u.name + r.key} className="clickable" onClick={() => onSelect(r.expressIDs)} title="Selecionar na unidade de referência">
                    <td>
                      {r.typeLabel}
                      {r.description && <div className="muted small">{r.description}</div>}
                    </td>
                    <td>{r.size || "—"}</td>
                    <td className="num">{fmtQ(r.unit, r.quantity)}</td>
                    <td className="num">
                      <b>{fmtQ(r.unit, r.total)}</b>
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </>
      )}
      {bom.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 16 }}>
            Bandejamento — lista de materiais
          </div>
          <div className="btn-row wrap tight">
            <button className="btn small primary" onClick={exportBom}>
              Exportar lista (CSV)
            </button>
            <button className="btn small" onClick={importCodes} title="CSV com as colunas Descrição e Código (Preço opcional). Exporte a lista, preencha os códigos e importe de volta.">
              Importar tabela de códigos
            </button>
            {codes.name && (
              <button className="btn small" onClick={clearCodes}>
                Remover tabela
              </button>
            )}
          </div>
          <p className="muted small">
            {codes.name ? `Tabela: ${codes.name}. ` : "Sem tabela de códigos. "}
            {missing ? `${missing} ${missing === 1 ? "item" : "itens"} sem código.` : "Todos os itens com código."} Suportes a cada 1,5 m (leito 2 m) e a até 0,3 m das conexões; tirantes até a laje.
          </p>
          <table className="grid-table">
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Código</th>
                <th className="num">Qtd.</th>
              </tr>
            </thead>
            <tbody>
              {BOM_GROUPS.map((g) => {
                const ls = bom.filter((l) => l.group === g);
                if (!ls.length) return null;
                return [
                  <tr key={g} className="group-row">
                    <td colSpan={3}>{g}</td>
                  </tr>,
                  ...ls.map((l) => (
                    <tr key={g + l.description + l.unit}>
                      <td>
                        {l.description}
                        {l.meters != null && l.unit === "barra" && <div className="muted small">{formatNumber(l.meters, 2)} m</div>}
                      </td>
                      <td className="small">{l.code ?? "—"}</td>
                      <td className="num" title={l.estimated ? "Parte dos tirantes estimada (laje não encontrada acima)" : undefined}>
                        {l.unit === "m" ? `${formatNumber(l.qty, 2)} m (${Math.ceil(l.qty / 3 - 1e-9)} br)` : `${l.qty} ${l.unit === "barra" ? (l.qty === 1 ? "barra" : "barras") : "pç"}`}
                        {l.estimated ? " *" : ""}
                      </td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
          {hasPrice && <p className="small">Total pelos preços da tabela: {formatNumber(total, 2)}</p>}
          {bom.some((l) => l.estimated) && <p className="muted small">* Tirantes estimados em 0,3 m onde a laje acima não foi encontrada.</p>}
        </>
      )}
      {materials.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 16 }}>
            Caixas e módulos (tomadas e comandos)
          </div>
          <table className="grid-table">
            <tbody>
              {materials.map((m) => (
                <tr key={m.description}>
                  <td>{m.description}</td>
                  <td className="num">{m.quantity} un</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
