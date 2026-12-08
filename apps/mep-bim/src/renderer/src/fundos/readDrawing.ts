// Leitura de uma planta em DXF ASCII ou binário (no próprio app) ou DWG (convertida pelo SmartEasyWEB: a biblioteca
// que lê DWG é GPL e fica no servidor, não no app instalado).
import { readDxf, type DxfDrawing } from "../../../core/dxf/readDxf";
import { http, loadSession } from "../gestao/cdeClient";
import type { OpenedFile } from "../../../shared/ipc";

export async function readDrawingFile(f: Pick<OpenedFile, "name" | "data">): Promise<DxfDrawing> {
  if (/\.dxf$/i.test(f.name)) return readDxf(f.data);
  if (!/\.dwg$/i.test(f.name)) throw new Error(`${f.name}: use um arquivo DWG ou DXF.`);
  const s = loadSession();
  if (!s) throw new Error(`${f.name}: para ler DWG, entre no SmartEasyWEB (Pranchas › Documentos e emissões) ou salve o desenho como DXF no AutoCAD (binário é menor e abre mais rápido).`);
  const r = await http(`${s.url.replace(/\/+$/, "")}/api/app/dwg`, "POST", { "Content-Type": "application/octet-stream", Authorization: `Bearer ${s.token}` }, f.data);
  if (r.status === 401) throw new Error("Sessão do SmartEasyWEB expirada: entre de novo (Pranchas › Documentos e emissões).");
  if (r.status === 413) throw new Error(`${f.name}: arquivo grande demais para converter pelo SmartEasyWEB. Salve como DXF no AutoCAD (de preferência binário) e importe o DXF.`);
  if (r.status < 200 || r.status >= 300) {
    let msg = `Erro ${r.status} ao converter ${f.name}.`;
    try {
      msg = JSON.parse(new TextDecoder().decode(r.body)).error || msg;
    } catch {
      /* resposta sem JSON */
    }
    throw new Error(msg);
  }
  return readDxf(r.body);
}

/** Unidade provável quando o desenho não informa ($INSUNITS): pelo tamanho do desenho. */
export function guessUnitToM(d: DxfDrawing): number {
  if (d.unitToM) return d.unitToM;
  const xs: number[] = [];
  for (const it of d.items) if (it.k === "pl") for (const [x] of it.pts) xs.push(x);
  if (!xs.length) return 1;
  xs.sort((a, b) => a - b);
  const w = xs[Math.floor(xs.length * 0.95)] - xs[Math.floor(xs.length * 0.05)];
  return w > 1500 ? 0.001 : w > 150 ? 0.01 : 1;
}

export const UNIT_OPTIONS: { label: string; value: number }[] = [
  { label: "milímetros", value: 0.001 },
  { label: "centímetros", value: 0.01 },
  { label: "metros", value: 1 },
  { label: "polegadas", value: 0.0254 },
  { label: "pés", value: 0.3048 },
];
