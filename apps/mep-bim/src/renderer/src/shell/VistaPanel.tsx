// Propriedades da vista aberta (aparece na paleta de Propriedades quando nada está selecionado).
import { useEffect, useState } from "react";
import type { P2 } from "../../../core/plan/section";
import { DISCIPLINES } from "../../../core/disciplines";
import type { PlanLabels } from "../../../core/plan/build";
import { ISO_DIR_LABEL, ISO_DISCIPLINES, type IsoDir } from "../../../core/plan/isometric";
import { RUN_TYPES } from "../../../core/runs";

/** Sistemas de tubulação que podem entrar num isométrico. */
const ISO_SYSTEMS = [...new Set(RUN_TYPES.filter((t) => ISO_DISCIPLINES.includes(t.discipline)).map((t) => t.system))];
import type { Discipline } from "../../../core/types";
import type { SheetDef } from "../../../core/viewDrawing";
import { DEFAULT_LABELS, primaryDisciplines, SECTION_LABEL, PLAN_TYPE_LABEL, type PlanType, type ViewDef } from "../../../core/views";
import { isFloorPlanId, parseFloorPlanId, rangeOf } from "../../../core/views";
import { detailDepthOf } from "../../../core/plan/levels";
import type { ModelDisplay } from "../../../core/view3d";

const SCALES = [10, 20, 25, 50, 75, 100, 125, 200];

interface Props {
  /** Faixa da planta de pavimento com o automático já calculado. */
  shownRange?: { below: number; above: number } | null;
  /** null = planta de trabalho do pavimento. */
  view: ViewDef | null;
  storey: string;
  projectDisciplines: Discipline[];
  available: Discipline[];
  sheets: SheetDef[];
  onChange: (v: ViewDef) => void;
  onAddToSheet: (sheetId: string | null) => void;
  /** Corte: recorta o 3D pelo plano do corte. */
  onShow3D?: () => void;
  /** Vista 3D: grava a câmera atual na vista. */
  onSaveCamera?: () => void;
  /** Ampliação: cria uma vista 3D recortada pela região dela. */
  onAmpliacao3D?: () => void;
  /** Vista 3D: modelos (IFC principal e vínculos) com exibição ajustável só nesta vista. */
  models3d?: { key: string; name: string }[];
  /** Plantas de trabalho: tipo de planta e vigas. */
  workDisplay: BeamFields;
  onWorkDisplay: (d: BeamFields) => void;
  /** Plantas: DWGs de fundo do pavimento e atalho para inseri-los ou ajustá-los. */
  underlayCount?: number;
  onUnderlays?: () => void;
}

type BeamFields = Pick<ViewDef, "planType" | "showBeams" | "showBeamText">;

/** Planta de piso/teto e vigas (projeção tracejada com largura × altura). */
function BeamControls({ value, onChange, fixedType }: { value: BeamFields; onChange: (v: BeamFields) => void; fixedType?: boolean }) {
  return (
    <>
      <div className="field-label">{fixedType ? `${PLAN_TYPE_LABEL[value.planType ?? "piso"]} · vigas` : "Planta e vigas"}</div>
      {!fixedType && <div className="segmented small">
        <button className={(value.planType ?? "piso") === "piso" ? "on" : ""} onClick={() => onChange({ ...value, planType: "piso" })} title="Vigas da laje de baixo">
          Planta de piso
        </button>
        <button className={value.planType === "teto" ? "on" : ""} onClick={() => onChange({ ...value, planType: "teto" })} title="Vigas do pavimento de cima">
          Planta de teto
        </button>
      </div>}
      <div className="options">
        <label>
          <input type="checkbox" checked={value.showBeams !== false} onChange={(e) => onChange({ ...value, showBeams: e.target.checked })} /> Vigas
        </label>
        <label>
          <input type="checkbox" checked={value.showBeamText !== false} disabled={value.showBeams === false} onChange={(e) => onChange({ ...value, showBeamText: e.target.checked })} /> Textos das vigas
          (L×A)
        </label>
      </div>
    </>
  );
}

/** Vista 3D: cada modelo simplificado ou renderizado e com transparência, só nesta vista. */
function ModelsDisplay({ view, models, onChange }: { view: ViewDef; models: { key: string; name: string }[]; onChange: (v: ViewDef) => void }) {
  const setModel = (key: string, d: ModelDisplay) => {
    const next = { ...(view.models ?? {}) };
    if (d.mode == null && d.transparency == null) delete next[key];
    else next[key] = d;
    onChange({ ...view, models: Object.keys(next).length ? next : undefined });
  };
  return (
    <>
      <div className="field-label">Modelos nesta vista</div>
      {models.map((m) => {
        const d = view.models?.[m.key] ?? {};
        return (
          <div key={m.key} className="model-display">
            <div className="small" title={m.name}>
              {m.name}
            </div>
            <div className="inline-row small">
              <select
                value={d.mode ?? ""}
                onChange={(e) => setModel(m.key, { ...d, mode: (e.target.value || undefined) as ModelDisplay["mode"] })}
                title="Simplificado: peças muito detalhadas mais leves. Renderizado: geometria completa (mais memória). Padrão: segue Modelo › Renderizar."
              >
                <option value="">Padrão</option>
                <option value="simplificado">Simplificado</option>
                <option value="renderizado">Renderizado</option>
              </select>
              <label title="Transparência do modelo nesta vista">
                Transp.
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={5}
                  value={d.transparency ?? 0}
                  onChange={(e) => setModel(m.key, { ...d, transparency: Number(e.target.value) || undefined })}
                />
                <span className="num">{d.transparency ?? 0}%</span>
              </label>
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Fundo DWG do pavimento: quantos há e atalho para Modelo › Fundos DWG. */
function UnderlayRow({ count, onOpen }: { count: number; onOpen?: () => void }) {
  if (!onOpen) return null;
  return (
    <>
      <div className="field-label">Fundo DWG</div>
      <div className="btn-row">
        <span className="muted small">{count ? `${count} DWG/DXF neste pavimento` : "Nenhum DWG neste pavimento"}</span>
        <button className="btn small" onClick={onOpen} title="Abre Modelo › Fundos DWG no painel da direita">
          {count ? "Ajustar DWG…" : "Inserir DWG…"}
        </button>
      </div>
    </>
  );
}

/** O que cada faixa mostra, por tipo de planta. */
function rangeHint(type: PlanType, k: "below" | "above"): string {
  if (type === "geral")
    return k === "below"
      ? "Base no piso da arquitetura. Abaixo dela: só as instalações, até esta altura."
      : "Do piso até a face inferior da laje de teto (mais esta folga): instalações; arquitetura cortada a 1,5 m; forro em hachura cinza.";
  if (type === "piso") return k === "below" ? "Base no piso da arquitetura. Abaixo dela: só as instalações, até esta altura (padrão: face inferior da laje de piso)." : "Acima do piso: todos os elementos, até esta altura (plano de corte; padrão 2,3 m).";
  return k === "below" ? "Base na face inferior da laje de teto. Abaixo dela: todos os elementos e as instalações, até esta altura (plano de corte; padrão: 20 cm acima do piso)." : "Acima da face inferior da laje: só as instalações, até esta altura (padrão 0: colado na laje).";
}

/**
 * Nome da vista: grava ao sair do campo ou com Enter (Esc desfaz). Gravar a cada tecla redesenhava
 * a planta inteira por letra digitada — na planta real, o programa parecia travar.
 */
function NameInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const v = draft.trim();
    if (v && v !== value) onCommit(v);
    else setDraft(value);
  };
  return (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(value);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

/** Recorte de 4 vértices com lados nos eixos. */
const isRect = (q: P2[]) => q.every((p, i) => {
  const n = q[(i + 1) % 4];
  return Math.abs(p[0] - n[0]) < 1e-9 || Math.abs(p[1] - n[1]) < 1e-9;
});

export function VistaPanel({ view, shownRange, storey, projectDisciplines, available, sheets, onChange, onAddToSheet, onShow3D, onSaveCamera, onAmpliacao3D, models3d, workDisplay, onWorkDisplay, underlayCount = 0, onUnderlays }: Props) {
  if (!view)
    return (
      <div className="vista-panel">
        <div className="vp-title">
          <span className="vp-sec trabalho">Trabalho</span> Planta — {storey}
        </div>
        <p className="muted small">
          Vista de trabalho: tudo visível (modelo, vínculos e todas as disciplinas). Para as folhas, use a planta deste pavimento em Documentação.
        </p>
        <BeamControls value={workDisplay} onChange={(v) => onWorkDisplay({ ...v, planType: workDisplay.planType })} fixedType />
        <UnderlayRow count={underlayCount} onOpen={onUnderlays} />
      </div>
    );
  const set = (patch: Partial<ViewDef>) => onChange({ ...view, ...patch });
  const floor = parseFloorPlanId(view.id);
  const doc = view.section === "documentacao";
  const primary = new Set(primaryDisciplines(projectDisciplines));
  const refs = view.refDisciplines ?? [];
  const labels = view.labels ?? DEFAULT_LABELS;
  const onSheets = sheets.filter((s) => s.viewports.some((vp) => vp.viewId === view.id));
  return (
    <div className="vista-panel">
      <div className="vp-title">
        <span className={`vp-sec ${view.section}`}>{SECTION_LABEL[view.section]}</span> {view.name}
      </div>
      <table className="props">
        <tbody>
          <tr>
            <th>Nome</th>
            <td>
              <NameInput key={view.id} value={view.name} onCommit={(name) => set({ name })} />
            </td>
          </tr>
          <tr>
            <th>Seção</th>
            <td>
              <select value={view.section} onChange={(e) => set({ section: e.target.value as ViewDef["section"] })} disabled={isFloorPlanId(view.id)}>
                <option value="trabalho">Trabalho (tudo visível)</option>
                <option value="documentacao">Documentação (folhas)</option>
              </select>
            </td>
          </tr>
          {view.kind === "3d" && (
            <tr title="Perspectiva: como a câmera vê (sem escala). Axonométrica: sem perspectiva, com escala na folha.">
              <th>Projeção</th>
              <td>
                <select value={view.projection ?? "perspectiva"} onChange={(e) => set({ projection: e.target.value === "axonometrica" ? "axonometrica" : undefined })}>
                  <option value="perspectiva">Perspectiva (sem escala)</option>
                  <option value="axonometrica">Axonométrica (com escala)</option>
                </select>
              </td>
            </tr>
          )}
          {(view.kind !== "3d" || view.projection === "axonometrica") && (
            <tr>
              <th>Escala</th>
              <td>
                <select value={view.scale} onChange={(e) => set({ scale: Number(e.target.value) })}>
                  {SCALES.map((s) => (
                    <option key={s} value={s}>
                      1:{s}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          )}
          {(view.kind === "planta" || view.kind === "ampliacao") && (
            <tr title="Simbólica: símbolos e linhas. Real: tubulações, equipamentos e caixas nas dimensões reais, preenchidos a 50% com linha de centro traço-ponto">
              <th>Instalações</th>
              <td>
                <select value={view.mepStyle ?? "simbolica"} onChange={(e) => set({ mepStyle: e.target.value as "simbolica" | "real" })}>
                  <option value="simbolica">Simbólica</option>
                  <option value="real">Real (dimensões reais)</option>
                </select>
                {view.mepStyle === "real" && (
                  <label className="inline-check small" title="Mostrar também os símbolos de tomadas, interruptores e demais pontos">
                    <input type="checkbox" checked={!!view.realSymbols} onChange={(e) => set({ realSymbols: e.target.checked })} /> com símbolos dos pontos
                  </label>
                )}
              </td>
            </tr>
          )}
          {(view.kind === "planta" || view.kind === "ampliacao") && (
            <tr title="Gira o desenho na tela e na folha; o modelo e as anotações não mudam">
              <th>Rotação</th>
              <td>
                <select
                  value={view.rotation == null || view.rotation === "auto" ? "auto" : view.rotation === 0 ? "0" : "custom"}
                  onChange={(e) => set({ rotation: e.target.value === "auto" ? "auto" : e.target.value === "0" ? 0 : typeof view.rotation === "number" && view.rotation ? view.rotation : 90 })}
                >
                  <option value="auto">Automática (maior eixo na horizontal)</option>
                  <option value="0">Norte do projeto (0°)</option>
                  <option value="custom">Ângulo escolhido</option>
                </select>
                <span className="btn-row">
                  <button className="btn small-btn" title="Girar 90° no sentido anti-horário (na tela e na folha)" onClick={() => set({ rotationTurns: (((view.rotationTurns ?? 0) + 1) % 4) || undefined })}>
                    ⟲ 90°
                  </button>
                  <button className="btn small-btn" title="Girar 90° no sentido horário (na tela e na folha)" onClick={() => set({ rotationTurns: (((view.rotationTurns ?? 0) + 3) % 4) || undefined })}>
                    ⟳ 90°
                  </button>
                </span>
                {typeof view.rotation === "number" && view.rotation !== 0 && (
                  <input
                    type="number"
                    step={1}
                    value={view.rotation}
                    title="Graus, anti-horário"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) set({ rotation: v });
                    }}
                  />
                )}
              </td>
            </tr>
          )}
          {floor &&
            (["below", "above"] as const).map((k) => (
              <tr key={k} title={rangeHint(floor.type, k)}>
                <th>{k === "below" ? "Corte inferior (m)" : "Corte superior (m)"}</th>
                <td>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={shownRange?.[k] ?? rangeOf(view, floor.type)[k]}
                    onChange={(e) => set({ range: { ...rangeOf(view, floor.type), [k]: Math.max(0, Number(e.target.value) || 0) } })}
                  />
                </td>
              </tr>
            ))}
          {!floor && (view.kind === "planta" || view.kind === "ampliacao") && (
            <tr>
              <th>Altura de corte (m)</th>
              <td>
                <input type="number" step={0.05} min={0.1} value={view.cutHeight ?? 1.2} onChange={(e) => set({ cutHeight: Math.max(0.1, Number(e.target.value) || 1.2) })} />
              </td>
            </tr>
          )}
          {!floor && (view.kind === "planta" || view.kind === "ampliacao") && (
            <tr title="Quanto a vista enxerga abaixo do plano de corte. Igual à altura de corte: até o piso; maior: instalações sob o piso; menor: para antes do piso.">
              <th>Profundidade da vista (m)</th>
              <td>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  value={Math.round(detailDepthOf(view) * 100) / 100}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) set({ viewDepth: Math.max(0, v) });
                  }}
                />
              </td>
            </tr>
          )}
          {!floor && (view.kind === "planta" || view.kind === "ampliacao") && (
            <tr title="Altura acima do piso até onde aparecem instalações (luminárias, tubulações no forro). Vazio: até o pavimento de cima.">
              <th>Limite superior (m)</th>
              <td>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  placeholder="pav. de cima"
                  value={view.viewTop ?? ""}
                  onChange={(e) => {
                    const t = e.target.value.trim();
                    const v = Number(t);
                    set({ viewTop: t === "" || !Number.isFinite(v) ? undefined : Math.max(0, v) });
                  }}
                />
              </td>
            </tr>
          )}
          {view.kind === "isometrico" && view.iso && (
            <tr>
              <th>Sistemas</th>
              <td>
                <div className="iso-systems">
                  {ISO_SYSTEMS.map((sys) => (
                    <label key={sys}>
                      <input
                        type="checkbox"
                        checked={view.iso!.systems.includes(sys)}
                        onChange={(e) => {
                          const systems = e.target.checked ? [...view.iso!.systems, sys] : view.iso!.systems.filter((x) => x !== sys);
                          if (systems.length) set({ iso: { ...view.iso!, systems: ISO_SYSTEMS.filter((x) => systems.includes(x)) } });
                        }}
                      />
                      {sys}
                    </label>
                  ))}
                </div>
              </td>
            </tr>
          )}
          {view.kind === "isometrico" && view.iso && (
            <tr title="Lado de onde se olha as tubulações (norte do projeto)">
              <th>Vista de</th>
              <td>
                <select value={view.iso.dir} onChange={(e) => set({ iso: { ...view.iso!, dir: Number(e.target.value) as IsoDir } })}>
                  {([0, 1, 2, 3] as IsoDir[]).map((d) => (
                    <option key={d} value={d}>
                      {ISO_DIR_LABEL[d][0].toUpperCase() + ISO_DIR_LABEL[d].slice(1)}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          )}
          {view.kind === "corte" && view.cut && (
            <tr>
              <th>Profundidade (m)</th>
              <td>
                <input type="number" step={0.5} min={0} value={view.cut.depth} onChange={(e) => set({ cut: { ...view.cut!, depth: Math.max(0, Number(e.target.value) || 0) } })} />
              </td>
            </tr>
          )}
          {view.kind === "corte" && view.cut && (
            <tr>
              <th>Sentido</th>
              <td>
                <button className="btn small" onClick={() => set({ cut: { ...view.cut!, side: view.cut!.side === 1 ? -1 : 1 } })}>
                  Inverter direção
                </button>
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {doc && (
        <>
          <div className="field-label">Disciplinas do projeto</div>
          <div className="muted small">
            {[...primary].map((d) => DISCIPLINES.find((x) => x.id === d)?.label).join(", ")} — definidas no topo do navegador de vistas.
          </div>
          <div className="field-label">Informação de outras disciplinas (meio-tom)</div>
          <div className="chips">
            {DISCIPLINES.filter((d) => d.isMep && !primary.has(d.id) && available.includes(d.id)).map((d) => {
              const on = refs.includes(d.id);
              return (
                <button key={d.id} className={`chip small ${on ? "on" : ""}`} onClick={() => set({ refDisciplines: on ? refs.filter((x) => x !== d.id) : [...refs, d.id] })}>
                  {d.label}
                </button>
              );
            })}
            {!DISCIPLINES.some((d) => d.isMep && !primary.has(d.id) && available.includes(d.id)) && <span className="muted small">Nenhuma outra disciplina no modelo.</span>}
          </div>
          {view.kind !== "3d" && (
            <div className="options">
              <label>
                <input type="checkbox" checked={view.background !== false} onChange={(e) => set({ background: e.target.checked })} /> Arquitetura/estrutura como fundo
              </label>
              <label>
                <input type="checkbox" checked={view.halftoneBackground !== false} disabled={view.background === false} onChange={(e) => set({ halftoneBackground: e.target.checked })} /> Fundo em meio-tom
              </label>
              {view.kind === "planta" && (
                <label>
                  <input type="checkbox" checked={!!view.workNotes} onChange={(e) => set({ workNotes: e.target.checked })} /> Incluir anotações da planta de trabalho
                </label>
              )}
            </div>
          )}
        </>
      )}

      {(view.kind === "planta" || view.kind === "ampliacao") && <UnderlayRow count={underlayCount} onOpen={onUnderlays} />}
      {view.kind !== "3d" && view.kind !== "fluxograma" && (
        <>
          <div className="field-label">Recorte</div>
          {view.crop?.length ? (
            <div className="btn-row" title="Só o interior do recorte aparece no editor, na folha, no PDF e no DXF">
              <span className="muted small">{view.crop.length === 4 && isRect(view.crop) ? "Retangular" : `Poligonal (${view.crop.length} vértices)`}</span>
              <button className="btn small" onClick={() => set({ crop: undefined })}>
                Remover recorte
              </button>
            </div>
          ) : (
            <p className="muted small">Sem recorte. Use Geral › Vistas › Recorte retangular ou Recorte poligonal para mostrar só uma parte da vista.</p>
          )}
        </>
      )}
      {(view.kind === "planta" || view.kind === "ampliacao") && <BeamControls value={view} onChange={(v) => set(v)} fixedType={isFloorPlanId(view.id)} />}
      {view.kind !== "3d" && (
        <>
          <div className="field-label">Textos</div>
          <div className="options">
            {(
              [
                ["tags", "Etiquetas"],
                ["circuits", "Circuitos"],
                ["power", "Potências"],
                ["sizes", "Bitolas"],
              ] as [keyof PlanLabels, string][]
            ).map(([k, label]) => (
              <label key={k}>
                <input type="checkbox" checked={labels[k]} onChange={(e) => set({ labels: { ...labels, [k]: e.target.checked } })} /> {label}
              </label>
            ))}
          </div>
        </>
      )}

      {view.textOffsets && (
        <div className="inline-row small">
          <span className="muted">
            {Object.keys(view.textOffsets).length} texto(s) movido(s) nesta vista (arraste um texto para movê-lo).
          </span>
          <button className="link" onClick={() => set({ textOffsets: undefined })} title="Volta todos os textos desta vista à posição automática">
            Restaurar posições
          </button>
        </div>
      )}

      <div className="btn-row wrap tight">
        {view.kind === "corte" && onShow3D && (
          <button className="btn small" onClick={onShow3D}>
            Ver o corte no 3D
          </button>
        )}
        {view.kind === "ampliacao" && onAmpliacao3D && (
          <button className="btn small" onClick={onAmpliacao3D} title="Nova vista 3D recortada pela região desta ampliação">
            Criar vista 3D da ampliação
          </button>
        )}
        {view.kind === "3d" && onSaveCamera && (
          <button className="btn small" onClick={onSaveCamera} title="Grava a posição atual da câmera nesta vista">
            Salvar câmera atual
          </button>
        )}
      </div>

      {view.kind === "3d" && models3d && models3d.length > 0 && <ModelsDisplay view={view} models={models3d} onChange={onChange} />}

      {
        <>
          <div className="field-label">Folhas</div>
          {onSheets.length ? <div className="small">Nesta(s) folha(s): {onSheets.map((s) => s.name).join(", ")}</div> : <div className="muted small">Ainda não está em nenhuma folha.</div>}
          <div className="btn-row wrap tight">
            <select value="" onChange={(e) => e.target.value && onAddToSheet(e.target.value === "nova" ? null : e.target.value)}>
              <option value="">Colocar na folha…</option>
              {sheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="nova">+ Nova folha</option>
            </select>
          </div>
          {!doc && <p className="muted small">Vista de Trabalho: entra na folha com tudo visível. Em Documentação, só as disciplinas do projeto.</p>}
        </>
      }
    </div>
  );
}
