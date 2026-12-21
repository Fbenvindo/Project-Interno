// Folha (prancha): formato, carimbo e as vistas de documentação colocadas nela.
import { useRef, useState } from "react";
import type { Georef } from "../../../core/georef";
import type { PlanDrawing } from "../../../core/plan/drawing";
import { exportDxf } from "../../../core/plan/dxf";
import { SHEETS, type SheetFormat, type SheetInfo, type SheetResult } from "../../../core/plan/sheet";
import type { SheetDef } from "../../../core/viewDrawing";
import { SECTION_LABEL, type ViewDef } from "../../../core/views";
import { printSheet, saveDwg, saveFile, savePdf } from "../platform";
import { getPrefs } from "../shell/prefs";
import { DraftInput } from "../components/DraftInput";
import { sheetSvgToDxf } from "../../../core/plan/svgToDxf";
import { extraFields, STANDARD_FIELDS } from "../../../core/plan/titleBlock";
import { defaultTitleBlockId, importTitleBlock, readImage, removeTitleBlock, setDefaultTitleBlockId, setOfficeLogo, upsertTitleBlock, useOfficeLogo, useTitleBlocks } from "./titleBlocks";
import { DEFAULT_TITLE_BLOCK, nextRevision, PHASES, PROJECT_FIELDS, SHEET_FIELDS, type ProjectStamp, type SheetStamp, type StampRevision } from "../../../core/plan/titleLayout";

interface Props {
  sheet: SheetDef;
  onChange: (s: SheetDef) => void;
  /** Vistas de documentação disponíveis (plantas de todos os pavimentos, ampliações, cortes e 3D). */
  docViews: ViewDef[];
  /** Pavimentos para as vistas 3D novas (geral ou do pavimento). */
  storeys3d: { storey: string; name: string }[];
  onAdd3d: (storey: string | null) => void;
  rendered: SheetResult;
  /** Desenho de cada vista da folha (DXF). */
  drawings: Map<string, PlanDrawing>;
  fileName: string | null;
  georef?: Georef;
  moveMode: boolean;
  onMoveMode: (on: boolean) => void;
  onOpenView: (viewId: string) => void;
  /** Gira a planta/ampliação 90° (anti-horário com +1, horário com −1), na tela e na folha. */
  onRotateView?: (viewId: string, turns: 1 | -1) => void;
  onRefreshImage: (viewId: string) => void;
  /** Nome padronizado (ISO 19650: código_revisão) para os arquivos exportados, se o projeto tiver codificação. */
  docName?: string | null;
  /** Carimbo padronizado: campos globais do projeto (uma disciplina por modelo). */
  projectStamp: ProjectStamp;
  onProjectStamp: (fn: (s: ProjectStamp) => ProjectStamp, key?: string | null) => void;
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

export function FolhaPanel({ storeys3d, onAdd3d, docName, projectStamp, onProjectStamp, sheet, onChange, docViews, rendered, drawings, fileName, georef, moveMode, onMoveMode, onOpenView, onRotateView, onRefreshImage }: Props) {
  const [message, setMessage] = useState<string | null>(null);
  const set = <K extends keyof SheetDef>(k: K, v: SheetDef[K]) => onChange({ ...sheet, [k]: v });
  const setInfo = (k: Exclude<keyof SheetInfo, "extras" | "stamp">, v: string) => onChange({ ...sheet, info: { ...sheet.info, [k]: v } });
  const setExtra = (k: string, v: string) => onChange({ ...sheet, info: { ...sheet.info, extras: { ...sheet.info.extras, [k]: v } } });
  const blocks = useTitleBlocks();
  const officeLogo = useOfficeLogo();
  const stamp: SheetStamp = sheet.stamp ?? {};
  const setStamp = (patch: Partial<SheetStamp>) => onChange({ ...sheet, stamp: { ...stamp, ...patch } });
  const revs = stamp.revisoes ?? [];
  const setRev = (i: number, patch: Partial<StampRevision>) => setStamp({ revisoes: revs.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  const pickImage = (apply: (url: string) => void) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".png,.jpg,.jpeg,.svg";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (f) apply(await readImage(f));
    };
    inp.click();
  };
  const current = blocks.find((b) => b.id === sheet.titleBlockId) ?? null;
  const isLayout = (current ?? DEFAULT_TITLE_BLOCK).kind === "layout";
  const [editProject, setEditProject] = useState(false);
  const extras = extraFields(current);
  const fileInput = useRef<HTMLInputElement>(null);
  const [isDefault, setIsDefault] = useState(() => defaultTitleBlockId());
  const importFile = async (file: File) => {
    try {
      const tb = await importTitleBlock(file);
      const warn = upsertTitleBlock(tb);
      set("titleBlockId", tb.id);
      setMessage(warn ?? `Carimbo "${tb.name}" importado (${tb.width} × ${tb.height} mm).`);
    } catch (e) {
      setMessage(`Não foi possível importar o carimbo: ${e instanceof Error ? e.message : e}`);
    }
  };
  const resize = (width: number) => {
    if (!current || !(width > 0)) return;
    upsertTitleBlock({ ...current, width, height: Math.round(((width * current.height) / current.width) * 10) / 10 });
    onChange({ ...sheet });
  };
  const base = docName ?? `${(fileName ?? "modelo").replace(/\.(ifc|sebmod)$/i, "")}-${slug(sheet.name)}`;
  const byId = new Map(docViews.map((v) => [v.id, v]));
  const free = docViews.filter((v) => !sheet.viewports.some((vp) => vp.viewId === v.id));

  const exportPdf = async () => {
    const f = SHEETS[sheet.format];
    const saved = await savePdf({ defaultName: `${base}.pdf`, svg: rendered.svg, widthMm: f.w, heightMm: f.h });
    if (saved) setMessage(`PDF: ${saved}`);
  };
  // Impressora, cor e cópias vêm de Configurações › Impressão.
  const printNow = async () => {
    const f = SHEETS[sheet.format];
    const pr = getPrefs().print;
    const err = await printSheet({ svg: rendered.svg, widthMm: f.w, heightMm: f.h, printer: pr.printer, color: pr.color, copies: pr.copies, dialog: pr.dialog });
    setMessage(err ? `Impressão não enviada: ${err}.` : `Folha enviada para ${pr.printer ?? "a impressora padrão"}.`);
  };
  const exportSvg = async () => {
    const saved = await saveFile({ defaultName: `${base}.svg`, content: rendered.svg, filters: [{ name: "SVG", extensions: ["svg"] }] });
    if (saved) setMessage(`SVG: ${saved}`);
  };
  /** Erro na exportação: aparece em alerta (o status fica abaixo dos botões e passava despercebido). */
  const fail = (what: string, e: unknown) => {
    const msg = `Não foi possível exportar ${what}: ${e instanceof Error ? e.message : String(e)}`;
    setMessage(msg);
    window.alert(msg);
  };
  const exportSheetDxf = async () => {
    try {
      const saved = await saveFile({ defaultName: `${base}.dxf`, content: sheetSvgToDxf(rendered.svg, SHEETS[sheet.format].h), filters: [{ name: "DXF", extensions: ["dxf"] }] });
      if (saved) setMessage(`DXF da folha: ${saved}`);
    } catch (e) {
      fail("o DXF da folha", e);
    }
  };
  const exportSheetDwg = async () => {
    try {
      const r = await saveDwg({ defaultName: `${base}.dwg`, dxf: sheetSvgToDxf(rendered.svg, SHEETS[sheet.format].h) });
      if (r && typeof r === "object") {
        setMessage(r.error);
        window.alert(r.error);
      } else if (r) setMessage(`DWG da folha: ${r}`);
    } catch (e) {
      fail("o DWG da folha", e);
    }
  };
  const [dxfCoords, setDxfCoords] = useState<"projeto" | "mapa">("projeto");
  const exportDxfOf = async (viewId: string) => {
    const d = drawings.get(viewId);
    const v = byId.get(viewId);
    if (!d || !v) return;
    const utm = dxfCoords === "mapa" && georef?.map && v.kind !== "corte";
    try {
      const saved = await saveFile({
        defaultName: `${base}-${slug(v.name)}${utm ? "-utm" : ""}.dxf`,
        content: exportDxf(d, { map: utm ? georef!.map : null }),
        filters: [{ name: "DXF (AutoCAD)", extensions: ["dxf"] }],
      });
      if (saved) setMessage(`DXF: ${saved} (em mm, escala real; símbolos para 1:${d.scale})`);
    } catch (e) {
      fail(`o DXF de ${v.name}`, e);
    }
  };
  const updateVp = (viewId: string, patch: Partial<SheetDef["viewports"][number]>) =>
    set("viewports", sheet.viewports.map((vp) => (vp.viewId === viewId ? { ...vp, ...patch } : vp)));

  return (
    <div className="panel-body locacao folha">
      <h2>Folha</h2>
      <section className="card">
        <div className="form-grid">
          <label>
            Nome / número
            <DraftInput value={sheet.name} onCommit={(v) => set("name", v)} />
          </label>
          <label>
            Formato
            <select value={sheet.format} onChange={(e) => set("format", e.target.value as SheetFormat)}>
              {(Object.keys(SHEETS) as SheetFormat[]).map((f) => (
                <option key={f} value={f}>
                  {f} ({SHEETS[f].w}×{SHEETS[f].h} mm)
                </option>
              ))}
            </select>
          </label>
        </div>
        {sheet.format !== "A4" && (
          <label className="inline-check" title="Marcas nas margens para dobrar a cópia no formato A4 (NBR 16752)">
            <input type="checkbox" checked={sheet.folds !== false} onChange={(e) => set("folds", e.target.checked)} /> Marcas de dobra (NBR 16752)
          </label>
        )}
        <label className="field" title="Onde ficam a legenda e o carimbo">
          <span>Legenda</span>
          <select value={sheet.legend ?? "coluna"} onChange={(e) => set("legend", e.target.value as SheetDef["legend"])}>
            <option value="coluna">Coluna à direita</option>
            <option value="rodape">Faixa no rodapé</option>
          </select>
        </label>
        {sheet.legend === "rodape" && (
          <>
            <label className="field" title="Colunas da legenda na faixa do rodapé (texto e símbolos sempre no mesmo tamanho)">
              <span>Colunas da legenda</span>
              <select value={sheet.legendCols ?? 0} onChange={(e) => set("legendCols", Number(e.target.value) || undefined)}>
                <option value={0}>Automático</option>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="field" title="Lado da faixa onde a legenda fica">
              <span>Alinhamento da legenda</span>
              <select value={sheet.legendAlign ?? "esquerda"} onChange={(e) => set("legendAlign", e.target.value as SheetDef["legendAlign"])}>
                <option value="esquerda">À esquerda (margem)</option>
                <option value="direita">À direita (junto ao carimbo)</option>
              </select>
            </label>
          </>
        )}
        <label className="field" title="Nome e escala embaixo de cada vista">
          <span>Título das vistas</span>
          <select value={sheet.caption ?? "esquerda"} onChange={(e) => set("caption", e.target.value as SheetDef["caption"])}>
            <option value="esquerda">À esquerda</option>
            <option value="centro">Ao centro</option>
            <option value="direita">À direita</option>
          </select>
        </label>
        {!rendered.fits && <div className="status warn">As vistas não cabem na área de desenho da folha {sheet.format}. Aumente o formato, reduza a escala ou reposicione as vistas.</div>}
      </section>

      <section className="card">
        <div className="panel-head">
          <h3>Vistas na folha</h3>
          <label className="inline-check" title="Arraste as vistas na folha para posicioná-las">
            <input type="checkbox" checked={moveMode} onChange={(e) => onMoveMode(e.target.checked)} /> Mover vistas
          </label>
        </div>
        {!sheet.viewports.length && <p className="muted small">Nenhuma vista: adicione plantas, ampliações, cortes, isométricos ou vistas 3D abaixo.</p>}
        <ul className="sel-list">
          {sheet.viewports.map((vp) => {
            const v = byId.get(vp.viewId);
            return (
              <li key={vp.viewId}>
                <button className="link grow vb-open" onClick={() => onOpenView(vp.viewId)} title="Abrir a vista">
                  {v ? v.name : `(vista removida ou de trabalho)`} {v && <span className="muted">· {v.kind === "3d" && v.projection !== "axonometrica" ? "3D" : `1:${v.scale}`}</span>}
                </button>
                {v?.kind === "3d" && (
                  <>
                    {v.projection !== "axonometrica" && <input
                      className="narrow"
                      type="number"
                      min={30}
                      step={10}
                      value={vp.widthMm ?? 150}
                      title="Largura da imagem na folha (mm)"
                      onChange={(e) => updateVp(vp.viewId, { widthMm: Math.max(30, Number(e.target.value) || 150) })}
                    />}
                    <button className="link" title="Atualizar a imagem da vista 3D" onClick={() => onRefreshImage(vp.viewId)}>
                      ⟳
                    </button>
                  </>
                )}
                {v && (v.kind === "planta" || v.kind === "ampliacao") && onRotateView && (
                  <>
                    <button className="link" title="Girar a vista 90° no sentido anti-horário (na tela e na folha)" onClick={() => onRotateView(vp.viewId, 1)}>
                      ⟲ 90°
                    </button>
                    <button className="link" title="Girar a vista 90° no sentido horário (na tela e na folha)" onClick={() => onRotateView(vp.viewId, -1)}>
                      ⟳ 90°
                    </button>
                  </>
                )}
                {v && v.kind !== "3d" && (
                  <button className="link" title="Exportar esta vista em DXF" onClick={() => void exportDxfOf(vp.viewId)}>
                    DXF
                  </button>
                )}
                {vp.pos && (
                  <button className="link" title="Voltar à posição automática" onClick={() => updateVp(vp.viewId, { pos: undefined })}>
                    auto
                  </button>
                )}
                <button className="link danger-link" title="Tirar da folha" onClick={() => set("viewports", sheet.viewports.filter((x) => x.viewId !== vp.viewId))}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
        <select
          value=""
          onChange={(e) => {
            const val = e.target.value;
            if (!val) return;
            if (val.startsWith("novo3d:")) return onAdd3d(val === "novo3d:" ? null : val.slice(7));
            set("viewports", [...sheet.viewports, { viewId: val }]);
          }}
        >
          <option value="">+ Adicionar vista…</option>
          {(
            [
              ["planta", "Plantas"],
              ["ampliacao", "Ampliações"],
              ["corte", "Cortes"],
              ["isometrico", "Isométricos"],
              ["3d", "Vistas 3D"],
            ] as const
          ).map(([kind, label]) => {
            const list = free.filter((v) => v.kind === kind);
            return (
              <optgroup key={kind} label={label}>
                {list.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.section === "trabalho" ? " (trabalho)" : ""}
                  </option>
                ))}
                {kind === "3d" && (
                  <>
                    <option value="novo3d:">Nova vista 3D — Geral</option>
                    {storeys3d.map((s) => (
                      <option key={s.storey} value={`novo3d:${s.storey}`}>
                        Nova vista 3D — {s.name}
                      </option>
                    ))}
                  </>
                )}
              </optgroup>
            );
          })}
        </select>
        <p className="muted small">
          Qualquer vista pode entrar na folha. As de {SECTION_LABEL.documentacao} mostram só as disciplinas do projeto (as de referência em meio-tom); as de
          Trabalho entram como estão. As vistas 3D entram como imagem (a câmera é a salva na vista). A legenda junta os itens das vistas da folha.
        </p>
      </section>

      <section className="card">
        <h3>Carimbo</h3>
        <div className="form-grid">
          <label className="span-2">
            Modelo de carimbo
            <select value={sheet.titleBlockId ?? ""} onChange={(e) => set("titleBlockId", e.target.value || null)}>
              <option value="">Padrão do SmartEasyBIM (com campos)</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.kind === "image" ? "imagem" : "vetorial"})
                </option>
              ))}
            </select>
          </label>
          {current && (
            <label>
              Largura (mm)
              <input type="number" step={1} min={20} value={current.width} onChange={(e) => resize(Number(e.target.value))} title={`Altura: ${current.height} mm (proporcional)`} />
            </label>
          )}
        </div>
        <div className="btn-row wrap tight">
          <button className="btn" onClick={() => fileInput.current?.click()}>
            Importar carimbo…
          </button>
          {!blocks.length && (
            <button
              className="btn"
              onClick={async () => {
                const res = await fetch(new URL("samples/carimbo-exemplo.dxf", document.baseURI));
                await importFile(new File([await res.blob()], "carimbo-exemplo.dxf"));
              }}
              title="Carimbo em DXF com campos {{...}}, para ver como funciona"
            >
              Usar exemplo
            </button>
          )}
          {current && (
            <button
              className="btn danger"
              onClick={() => {
                if (!window.confirm(`Remover o carimbo "${current.name}" da biblioteca?`)) return;
                removeTitleBlock(current.id);
                set("titleBlockId", null);
              }}
            >
              Remover
            </button>
          )}
          <label className="inline-check">
            <input
              type="checkbox"
              checked={(isDefault ?? null) === (sheet.titleBlockId ?? null) && isDefault != null}
              onChange={(e) => {
                const id = e.target.checked ? sheet.titleBlockId : null;
                setDefaultTitleBlockId(id);
                setIsDefault(id);
              }}
              disabled={!sheet.titleBlockId}
            />
            Padrão das novas folhas
          </label>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,.svg,.dxf,.png,.jpg,.jpeg"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = "";
          }}
        />
        {isLayout && (
          <>
            <div className="panel-head">
              <h3>Dados do empreendimento (todas as folhas)</h3>
              <button className="btn small" onClick={() => setEditProject(true)}>
                Editar…
              </button>
            </div>
            <div className="muted small">
              {[projectStamp.cliente, projectStamp.empreendimento, projectStamp.fase].filter(Boolean).join(" · ") || "Ainda não preenchidos: clique em Editar para informar cliente, empreendimento, endereço, fase e os logos."}
            </div>
            <h3>Esta folha</h3>
            <div className="form-grid">
              {SHEET_FIELDS.map((f) => (
                <label key={f.key}>
                  {f.label}
                  <DraftInput
                    value={stamp[f.key] ?? ""}
                    placeholder={
                      f.key === "titulo1"
                        ? sheet.info.conteudo || sheet.name
                        : f.key === "folha"
                          ? sheet.info.folha
                        : f.key === "arquivo"
                        ? (docName ? docName.replace(/_/g, "-") : "")
                        : f.key === "responsavel" || f.key === "coordenador" || f.key === "desenhista"
                          ? (projectStamp[f.key] ?? "")
                          : ""
                    }
                    onCommit={(v) => setStamp({ [f.key]: v })}
                  />
                </label>
              ))}
            </div>
            <div className="panel-head">
              <h3>Revisões</h3>
              <button
                className="btn small"
                onClick={() => setStamp({ revisoes: [...revs, { rev: nextRevision(revs), data: new Date().toLocaleDateString("pt-BR"), descricao: revs.length ? "" : "EMISSÃO INICIAL" }] })}
              >
                + Nova revisão
              </button>
            </div>
            {revs.length ? (
              <table className="small rev-table">
                <thead>
                  <tr>
                    <th>Nº</th>
                    <th>Data</th>
                    <th>Descrição da modificação</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {[...revs.keys()].reverse().map((i) => (
                    <tr key={i}>
                      <td>
                        <DraftInput value={revs[i].rev} onCommit={(v) => setRev(i, { rev: v })} />
                      </td>
                      <td>
                        <DraftInput value={revs[i].data} onCommit={(v) => setRev(i, { data: v })} />
                      </td>
                      <td>
                        <DraftInput value={revs[i].descricao} onCommit={(v) => setRev(i, { descricao: v })} />
                      </td>
                      <td>
                        <button className="link danger-link" title="Excluir revisão" onClick={() => setStamp({ revisoes: revs.filter((_, k) => k !== i) })}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted small">Nenhuma revisão: crie a R00 (emissão inicial). A revisão do carimbo é sempre a última da lista.</div>
            )}
          </>
        )}
        {!isLayout && (
        <div className="form-grid">
          {(
            [
              ["projeto", "Projeto"],
              ["conteudo", "Conteúdo"],
              ["responsavel", "Responsável técnico"],
              ["data", "Data"],
              ["revisao", "Revisão"],
              ["folha", "Folha"],
            ] as [Exclude<keyof SheetInfo, "extras" | "stamp">, string][]
          ).map(([k, label]) => (
            <label key={k}>
              {label}
              <DraftInput value={sheet.info[k] ?? ""} onCommit={(v) => setInfo(k, v)} />
            </label>
          ))}
          {extras.map((k) => (
            <label key={k}>
              {k}
              <DraftInput value={sheet.info.extras?.[k] ?? ""} onCommit={(v) => setExtra(k, v)} />
            </label>
          ))}
        </div>
        )}
        <details className="small">
          <summary>Como preparar o carimbo do empreendimento</summary>
          <p className="muted">
            O carimbo padrão do app já tem os campos. Para usar o do escritório, importe um <b>DXF</b> (texto ou binário, desenhado em mm, 1:1) ou{" "}
            <b>SVG</b> em que os textos das células tenham o nome do campo: CLIENTE, EMPREENDIMENTO, ENDEREÇO, CÓDIGO, INSTALAÇÕES, FASE, TÍTULO 1,
            TÍTULO 2, TÍTULO 3, FOLHA, REVISÃO, ESCALA, ARQUIVO, RESPONSÁVEL, COORDENADOR, DESENHISTA; LOGO CLIENTE e LOGO para as áreas dos logos; e uma linha de exemplo da tabela
            de revisões (R00, data, descrição). O app reconhece as células e passa a preencher o carimbo com os dados acima.
          </p>
          <p className="muted">
            Também dá para usar campos entre chaves duplas nos textos, como {STANDARD_FIELDS.slice(0, 4).map((f) => `{{${f.key}}}`).join(", ")}: qualquer
            outro nome, como {"{{art}}"}, vira um campo para preencher aqui. Imagens PNG/JPG entram como estão, sem campos.
          </p>
        </details>
      </section>

      {editProject && (
        <div className="dlg-backdrop" style={{ position: "fixed" }} role="dialog" aria-modal="true" aria-label="Dados do empreendimento" onClick={(e) => e.target === e.currentTarget && setEditProject(false)}>
          <div className="dlg" style={{ width: "min(640px, 100%)" }}>
            <div className="panel-head">
              <h2>Dados do empreendimento</h2>
              <button className="btn" onClick={() => setEditProject(false)}>
                Fechar
              </button>
            </div>
            <p className="muted small">Valem para o carimbo de todas as folhas deste projeto. Responsável, coordenador e desenhista são o padrão: cada folha pode trocar.</p>
            <div className="form-grid">
              {PROJECT_FIELDS.map((f) => (
                <label key={f.key}>
                  {f.label}
                  <DraftInput
                    value={projectStamp[f.key] ?? ""}
                    list={f.key === "fase" ? "carimbo-fases" : undefined}
                    onCommit={(v) => onProjectStamp((s) => ({ ...s, [f.key]: v }), f.key)}
                  />
                </label>
              ))}
              {(["responsavel", "coordenador", "desenhista"] as const).map((k) => (
                <label key={k} title="Padrão das folhas (cada folha pode trocar)">
                  {k === "responsavel" ? "Responsável" : k === "coordenador" ? "Coordenador" : "Desenhista"} (padrão)
                  <DraftInput value={projectStamp[k] ?? ""} onCommit={(v) => onProjectStamp((s) => ({ ...s, [k]: v }), k)} />
                </label>
              ))}
            </div>
            <datalist id="carimbo-fases">
              {PHASES.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            <div className="logo-row">
              {(
                [
                  ["Logo do cliente (deste projeto)", projectStamp.logoCliente, (u: string | null) => onProjectStamp((s) => ({ ...s, logoCliente: u ?? undefined }))],
                  ["Logo da Interativa (todos os projetos, neste computador)", officeLogo, (u: string | null) => setMessage(setOfficeLogo(u))],
                ] as [string, string | null | undefined, (u: string | null) => void][]
              ).map(([label, url, apply]) => (
                <div key={label} className="logo-slot">
                  <div className="field-label">{label}</div>
                  {url ? <img src={url} alt={label} /> : <div className="muted small">sem imagem</div>}
                  <div className="inline-row">
                    <button className="btn small" onClick={() => pickImage(apply)}>
                      {url ? "Trocar" : "Inserir imagem"}
                    </button>
                    {url && (
                      <button className="link danger-link" onClick={() => apply(null)}>
                        remover
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="btn-row wrap">
        <button className="btn primary" onClick={exportPdf}>
          Exportar PDF
        </button>
        <button className="btn" onClick={printNow} title="Imprime na impressora de Configurações › Impressão">
          Imprimir
        </button>
        <button className="btn" onClick={exportSheetDwg} title="Folha inteira em DWG (mm, 1:1), pelo ODA File Converter instalado">
          Exportar DWG
        </button>
        <button className="btn" onClick={exportSheetDxf} title="Folha inteira em DXF (mm, 1:1): quadro, vistas, legenda, carimbo e marcas de dobra">
          Exportar DXF
        </button>
        <button className="btn" onClick={exportSvg}>
          Exportar SVG
        </button>
        {georef?.map && (
          <select value={dxfCoords} onChange={(e) => setDxfCoords(e.target.value as "projeto" | "mapa")} title="Coordenadas do DXF das plantas">
            <option value="projeto">DXF em coordenadas do projeto (mm)</option>
            <option value="mapa">DXF das plantas em coordenadas do mapa / UTM (m)</option>
          </select>
        )}
      </div>
      {message && <div className="status small">{message}</div>}
      <p className="muted small">DXF/DWG da folha: tudo em mm de papel (1:1); vistas 3D e logos entram só como contorno. Para o desenho de uma vista em escala real, use o botão DXF da vista. A simbologia elétrica segue a prática baseada na NBR 5444; confira com o padrão gráfico do escritório antes de emitir.</p>
    </div>
  );
}
