// Painel do comando ativo dos menus Criar, Modificar e Geral.
import { usePrefs } from "../shell/prefs";
import { parseLength, toUnit } from "../../../core/lengthFormat";
import { useState } from "react";
import { DRAFT_LABEL } from "../../../core/draft";
import { runIdOfElement } from "../../../core/runs";
import type { PointsStore } from "../locacao/usePointsStore";
import { CMD_LABEL, isCreateCmd, isMeasureCmd, NEEDS_SELECTION, type DraftCmd, type DraftController } from "./useDraftTool";
import { measure3Text, measureText } from "../../../core/measure";

interface Props {
  cmd: DraftCmd;
  ctl: DraftController;
  store: PointsStore;
  selection: number[];
  setSelection: (ids: number[]) => void;
  hasClip: boolean;
  onClearClip: () => void;
  /** Nome de um elemento do modelo (IFC) para a lista da seleção. */
  elementLabel: (id: number) => string;
}

const STEPS = ["Selecionar", "Confirmar", "Executar"];

export function DesenhoPanel({ cmd, ctl, store, selection, setSelection, hasClip, onClearClip, elementLabel }: Props) {
  const { phase, opts, setOpts, tool } = ctl;
  const [floors, setFloors] = useState<string[]>([]);
  const withSel = NEEDS_SELECTION.has(cmd);
  const step = phase === "selecionar" ? 0 : phase === "executar" ? 2 : 1;
  const unit = usePrefs().unit;
  const unitStep = unit === "mm" ? 10 : unit === "cm" ? 1 : 0.01;
  const setNum = (k: "arrNx" | "arrNy" | "arrDx" | "arrDy" | "offsetDist", v: string, min: number, int = false) => {
    // Distâncias na unidade de desenho (Configurações › Unidades); quantidades como digitadas.
    const n = int ? Number(v.replace(",", ".")) : parseLength(v);
    if (!Number.isFinite(n)) return;
    setOpts({ ...opts, [k]: Math.max(min, int ? Math.round(n) : n) });
  };

  // Itens da seleção com rótulo (um por trecho, não por segmento).
  const items: { key: string; label: string; ids: number[] }[] = [];
  const seenRuns = new Set<number>();
  for (const id of selection) {
    const runId = runIdOfElement(id);
    if (runId != null) {
      if (seenRuns.has(runId)) continue;
      seenRuns.add(runId);
      const r = store.runs.find((x) => x.id === runId);
      items.push({ key: `r${runId}`, label: r ? `Trecho ${r.tag}` : `Trecho ${runId}`, ids: selection.filter((x) => runIdOfElement(x) === runId) });
      continue;
    }
    const d = store.drafts.find((x) => x.id === id);
    if (d) {
      items.push({ key: `d${id}`, label: d.kind === "texto" ? `Texto “${d.text}”` : DRAFT_LABEL[d.kind], ids: [id] });
      continue;
    }
    const p = store.points.find((x) => x.id === id);
    items.push({ key: `e${id}`, label: p ? `Ponto ${p.tag}` : elementLabel(id), ids: [id] });
  }
  const removeItem = (ids: number[]) => setSelection(selection.filter((x) => !ids.includes(x)));

  return (
    <div className="panel-body desenho">
      <h2>{CMD_LABEL[cmd]}</h2>
      <p className="draft-prompt">{tool.prompt}</p>

      {withSel && (
        <>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>
                {i + 1}. {s}
              </li>
            ))}
          </ol>
          {phase === "confirmar" && tool.question && (
            <section className="card question-card">
              <p>
                <b>{tool.question.text}</b>
              </p>
              <div className="btn-row">
                {tool.question.options.map((o) => (
                  <button key={o.label} className={`btn ${o.primary ? "primary" : ""}`} onClick={o.run}>
                    {o.label}
                  </button>
                ))}
              </div>
            </section>
          )}
          {phase !== "executar" && (
            <section className="card">
              <div className="panel-head">
                <h3>
                  Seleção · {items.length} elemento{items.length === 1 ? "" : "s"}
                </h3>
                {items.length > 0 && phase !== "confirmar" && (
                  <button className="link" onClick={() => setSelection([])}>
                    limpar
                  </button>
                )}
              </div>
              {phase === "remover" && <p className="muted small">Clique (ou faça uma janela) nos elementos a tirar da seleção, ou use o ✕ da lista.</p>}
              {items.length === 0 ? (
                <p className="muted small">
                  Clique nos elementos na planta (ou no 3D). Arraste da esquerda para a direita para selecionar o que fica inteiro dentro da janela; da direita para a
                  esquerda, o que a janela cruza. Shift ou Ctrl+clique tira da seleção.
                </p>
              ) : (
                <ul className="sel-list">
                  {items.map((it) => (
                    <li key={it.key}>
                      <span className="grow">{it.label}</span>
                      {phase !== "confirmar" && (
                        <button className="link danger-link" title="Remover da seleção" onClick={() => removeItem(it.ids)}>
                          ✕
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="btn-row">
                {phase === "selecionar" && (
                  <button className="btn primary" disabled={!ctl.count} onClick={ctl.finishSelection}>
                    Concluir seleção
                  </button>
                )}
                {phase === "remover" && (
                  <button className="btn primary" disabled={!ctl.count} onClick={ctl.execute}>
                    Concluir remoção e continuar
                  </button>
                )}
              </div>
            </section>
          )}
          {phase === "executar" && (
            <div className="btn-row">
              <button className="btn" onClick={() => ctl.setPhase("selecionar")}>
                Voltar à seleção
              </button>
            </div>
          )}
        </>
      )}

      {cmd === "texto" && (
        <div className="form-grid">
          <p className="muted small span2">Clique na planta onde o texto começa, digite no próprio local e tecle Enter (Esc desiste). Para editar um texto depois, dê duplo clique nele.</p>
          <label>
            Altura no papel (mm)
            <input type="number" step={0.5} min={1} value={opts.textSize} onChange={(e) => setOpts({ ...opts, textSize: Math.max(0.5, Number(e.target.value) || 2.5) })} />
          </label>
          <label>
            Rotação (°)
            <input type="number" step={15} value={opts.textRot} onChange={(e) => setOpts({ ...opts, textRot: Number(e.target.value) || 0 })} />
          </label>
        </div>
      )}
      {cmd === "desvio" && (
        <>
          <div className="form-grid">
            <label>
              Altura do desvio (mm)
              <input type="number" step={10} min={10} value={opts.desvioAltura} onChange={(e) => setOpts({ ...opts, desvioAltura: Math.max(10, Number(e.target.value) || 300) })} />
            </label>
            <label>
              Curvas
              <select value={opts.desvioAngulo} onChange={(e) => setOpts({ ...opts, desvioAngulo: Number(e.target.value) as 90 | 45 })}>
                <option value={90}>90° (sobe/desce na vertical)</option>
                <option value={45}>45° (em diagonal)</option>
              </select>
            </label>
          </div>
          <div className="segmented small">
            <button className={opts.desvioSobe ? "on" : ""} onClick={() => setOpts({ ...opts, desvioSobe: true })}>
              ↑ Sobe (passa por cima)
            </button>
            <button className={!opts.desvioSobe ? "on" : ""} onClick={() => setOpts({ ...opts, desvioSobe: false })}>
              ↓ Desce (passa por baixo)
            </button>
          </div>
          <p className="muted small">
            Na planta, clique no início e no fim do desvio sobre o mesmo segmento da tubulação, eletroduto rígido, eletrocalha ou duto. O trecho sai da
            linha, sobe ou desce a altura informada e volta; as curvas aparecem nos quantitativos e no IFC. Eletroduto flexível não precisa de desvio.
          </p>
        </>
      )}
      {cmd === "alinhar" && (
        <p className="muted small">
          1º clique: a face de referência (face de parede, de caixa, linha desenhada ou rede). 2º clique: a face do elemento a mover (caixa, ponto, rede ou desenho) — ele se desloca na perpendicular até a referência. Continue clicando em outros elementos para alinhá-los à mesma face; Esc troca a referência.
        </p>
      )}
      {cmd === "offset" && (
        <>
          <div className="form-grid">
            <label>
              Distância ({unit})
              <input type="number" step={unitStep} min={0} value={toUnit(opts.offsetDist)} onChange={(e) => setNum("offsetDist", e.target.value, 0.001)} />
            </label>
          </div>
          <p className="muted small">Clique na linha, arco, círculo, elipse ou poligonal e depois do lado onde a cópia deslocada deve ficar.</p>
        </>
      )}
      {cmd === "matriz" && (
        <>
          <div className="form-grid">
            <label>
              Quantidade em X
              <input type="number" step={1} min={1} value={opts.arrNx} onChange={(e) => setNum("arrNx", e.target.value, 1, true)} />
            </label>
            <label>
              Distância em X ({unit})
              <input type="number" step={unitStep} value={toUnit(opts.arrDx)} onChange={(e) => setNum("arrDx", e.target.value, -1000)} />
            </label>
            <label>
              Quantidade em Y
              <input type="number" step={1} min={1} value={opts.arrNy} onChange={(e) => setNum("arrNy", e.target.value, 1, true)} />
            </label>
            <label>
              Distância em Y ({unit})
              <input type="number" step={unitStep} value={toUnit(opts.arrDy)} onChange={(e) => setNum("arrDy", e.target.value, -1000)} />
            </label>
          </div>
          <p className="muted small">Quantidades incluem o original (3 em X = original + 2 cópias). Distância negativa copia para a esquerda/baixo. Vale para desenhos, pontos (caixas, tomadas…) e redes.</p>
          {phase === "executar" && (
            <button className="primary" onClick={() => ctl.runArray()}>
              Criar matriz
            </button>
          )}
        </>
      )}
      {cmd === "espelhar" && (
        <>
          <div>
            <div className="field-label">Eixo</div>
            <div className="segmented">
              <button className={opts.mirrorAxis === "desenhar" ? "on" : ""} onClick={() => setOpts({ ...opts, mirrorAxis: "desenhar" })}>
                Desenhar (2 pontos)
              </button>
              <button className={opts.mirrorAxis === "escolher" ? "on" : ""} onClick={() => setOpts({ ...opts, mirrorAxis: "escolher" })}>
                Escolher linha existente
              </button>
            </div>
          </div>
          <label className="inline-check">
            <input type="checkbox" checked={opts.mirrorCopy} onChange={(e) => setOpts({ ...opts, mirrorCopy: e.target.checked })} /> Manter os originais (espelhar cópias)
          </label>
          <p className="muted small">
            {opts.mirrorAxis === "desenhar"
              ? "Clique dois pontos para criar o eixo (use os encaixes: meio de parede, eixo de pilar…)."
              : "Clique numa linha que já existe: linha desenhada, face de parede, eixo de rede ou face de caixa."}{" "}
            Vale para desenhos, pontos (caixas, tomadas…), redes e arquitetura; as paredes levam junto as portas e janelas. Textos continuam legíveis.
          </p>
        </>
      )}
      {cmd === "rotacionar" && (
        <>
          <label>
            Ângulo (graus, anti-horário)
            <input type="number" step={1} value={opts.rotAngle} onChange={(e) => setOpts({ ...opts, rotAngle: Number(e.target.value) || 0 })} />
          </label>
          <label className="inline-check">
            <input type="checkbox" checked={opts.rotCopy} onChange={(e) => setOpts({ ...opts, rotCopy: e.target.checked })} /> Manter os originais (girar cópias)
          </label>
          {phase === "executar" && ctl.rotCenter && (
            <button className="primary" onClick={() => ctl.runRotate(opts.rotAngle)}>
              Girar {opts.rotAngle}°
            </button>
          )}
          <p className="muted small">
            Clique o centro de rotação e depois a nova direção (o ângulo é medido a partir do eixo horizontal), ou digite o ângulo e tecle Enter. Vale para desenhos, pontos, redes e arquitetura; as
            paredes levam junto as portas e janelas.
          </p>
        </>
      )}
      {cmd === "poligonal" && (
        <label className="inline-check">
          <input type="checkbox" checked={opts.closed} onChange={(e) => setOpts({ ...opts, closed: e.target.checked })} /> Fechar ao terminar (Enter)
        </label>
      )}
      {cmd === "copiar" && (
        <label className="inline-check">
          <input type="checkbox" checked={opts.repeat} onChange={(e) => setOpts({ ...opts, repeat: e.target.checked })} /> Cópias múltiplas (vários destinos)
        </label>
      )}
      {(cmd === "copiar" || cmd === "mover") && phase === "executar" && ctl.otherStoreys.length > 0 && (
        <div className="draft-storeys">
          <div className="field-label">{cmd === "copiar" ? "Copiar para outros pavimentos" : "Mover para outro pavimento"} (mesma posição)</div>
          {ctl.otherStoreys.map((n) => (
            <label key={n} className="inline-check">
              <input
                type={cmd === "copiar" ? "checkbox" : "radio"}
                name="draft-storey"
                checked={floors.includes(n)}
                onChange={(e) => setFloors((f) => (cmd === "copiar" ? (e.target.checked ? [...f, n] : f.filter((x) => x !== n)) : [n]))}
              />{" "}
              {n}
            </label>
          ))}
          <button className="primary" disabled={!floors.length} onClick={() => (ctl.toStoreys(floors), setFloors([]))}>
            {cmd === "copiar" ? `Copiar para ${floors.length} pavimento(s)` : "Mover para o pavimento"}
          </button>
          <p className="muted small">Sem ponto base: os elementos vão para a mesma posição em planta, na altura equivalente do outro pavimento.</p>
        </div>
      )}
      {cmd === "colar" && (
        <p className="muted small">
          {ctl.clipboard
            ? `Na área de transferência: ${ctl.clipboard.drafts.length} desenho(s), ${ctl.clipboard.points.length} ponto(s), ${ctl.clipboard.runs.length} trecho(s) — de ${ctl.clipboard.storey}. Ao colar em outro pavimento, a cota acompanha o piso.`
            : "Área de transferência vazia: use Copiar ou Recortar primeiro."}
        </p>
      )}
      {(cmd === "recorte-retangulo" || cmd === "recorte-poligonal") && (
        <p className="muted small">
          O recorte vale para a vista aberta (planta, ampliação, corte ou isométrico): só o que está dentro aparece no editor, na folha, no PDF e no DXF. Linhas são cortadas na borda; textos e símbolos ficam se o ponto de inserção estiver dentro. Para desfazer,
          use “Remover recorte” no painel da vista.
        </p>
      )}
      {(cmd === "corte-linha" || cmd === "ampliacao") && (
        <p className="muted small">
          {cmd === "corte-linha"
            ? "O corte vira uma vista 2D (elementos cortados hachurados e o que está além, até a profundidade de vista), com níveis dos pavimentos. Ao terminar, escolha se é de Trabalho ou de Documentação."
            : "A ampliação mostra a área escolhida da planta em escala maior (1:25 por padrão). Ao terminar, escolha se é de Trabalho ou de Documentação."}
        </p>
      )}
      {cmd === "corte-selecao" && (
        <div className="btn-row">
          <button className="btn" disabled={!hasClip} onClick={onClearClip}>
            Remover cortes
          </button>
        </div>
      )}
      {cmd === "vista-3d" && (
        <>
          <div className="form-grid">
            <label title="Altura dos olhos acima do piso do pavimento">
              Altura do observador (m)
              <input type="number" step={0.1} min={0.2} value={opts.eyeHeight} onChange={(e) => setOpts({ ...opts, eyeHeight: Math.max(0.2, Number(e.target.value) || 1.6) })} />
            </label>
          </div>
          <p className="muted small">A vista criada fica no navegador de vistas (Trabalho ou Documentação, à sua escolha) e pode ser reaberta, renomeada ou colocada numa folha.</p>
        </>
      )}

      {isMeasureCmd(cmd) && (
        <section className="card">
          <div className="panel-head">
            <h3>Medições ({ctl.measures.length + ctl.measures3d.length})</h3>
            {ctl.measures.length + ctl.measures3d.length > 0 && (
              <button className="link" onClick={() => (ctl.setMeasures([]), ctl.setMeasures3d([]))}>
                limpar
              </button>
            )}
          </div>
          {ctl.measures3d.length > 0 && (
            <ul className="sel-list">
              {ctl.measures3d.map((m, i) => (
                <li key={`3d${i}`}>
                  <span className="grow">
                    <b>3D · {m.kind === "distancia" ? "Distância" : m.kind === "area" ? "Área" : "Ângulo"}:</b> {measure3Text(m)}
                  </span>
                  <button className="link danger-link" title="Apagar esta medição" onClick={() => ctl.setMeasures3d((l) => l.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {ctl.measures.length === 0 ? (
            ctl.measures3d.length === 0 && (
              <p className="muted small">
                Clique nos pontos na planta, no corte ou no 3D. No 3D, o clique pega a superfície do modelo e encaixa em vértices e meios de arestas (marcador
                laranja); arrastar gira a vista. As medidas ficam na tela até você sair do comando (Esc).
              </p>
            )
          ) : (
            <ul className="sel-list">
              {ctl.measures.map((m, i) => (
                <li key={i}>
                  <span className="grow">
                    <b>{m.kind === "distancia" ? "Distância" : m.kind === "area" ? "Área" : "Ângulo"}:</b> {measureText(m)}
                  </span>
                  <button className="link" title="Gravar o valor como texto na vista" onClick={() => ctl.measureToText(m)}>
                    texto
                  </button>
                  <button className="link danger-link" title="Apagar esta medição" onClick={() => ctl.setMeasures((l) => l.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">Troque entre distância, área e ângulo sem perder as medidas. ORTO (F8, na barra de status) trava na horizontal/vertical, e Shift inverte enquanto pressionado. Os encaixes (F3) escolhem-se no menu ao lado.</p>
        </section>
      )}
      {ctl.message && <div className="info-text small">{ctl.message}</div>}

      {(isCreateCmd(cmd) || phase === "executar" || cmd === "colar" || cmd === "corte-linha" || cmd === "vista-3d") && !isMeasureCmd(cmd) && (
        <p className="muted small">
          Encaixe a objetos (F3): ponto final, médio, centro, quadrante, interseção, perpendicular, tangente, ao longo e inserção, com marcador e nome em laranja; escolha-os no menu da barra de status. ORTO (F8): só na horizontal/vertical a partir do último ponto; Shift inverte. Enter, duplo clique ou botão direito
          termina; Esc cancela. Os desenhos ficam no pavimento atual, entram na prancha e no DXF (camadas ANOT-*).
        </p>
      )}
    </div>
  );
}
