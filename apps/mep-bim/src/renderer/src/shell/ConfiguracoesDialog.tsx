// Configurações: todos os pontos de configuração de operação e visualização do app neste
// computador, numa janela só (unidades, exibição, auxílios de desenho, mouse, impressão,
// desempenho e atalhos do teclado). As mudanças valem na hora.
import { useEffect, useState } from "react";
import { SNAP_LABEL, SNAP_MODES } from "../../../core/osnap";
import {
  fmtDim,
  UNIT_LABEL,
  type LengthUnit,
} from "../../../core/lengthFormat";
import {
  POLAR_PRESETS,
  STEP_PRESETS,
  setDrawAids,
  useDrawAids,
} from "../desenho/drawAids";
import { modelCacheEnabled, setModelCacheEnabled } from "../ifc/ifcLoader";
import { listPrinters } from "../platform";
import type { PrinterInfo } from "../../../shared/ipc";
import { setPrefs, usePrefs } from "./prefs";

export type ConfigSection =
  | "unidades"
  | "exibicao"
  | "desenho"
  | "mouse"
  | "impressao"
  | "desempenho"
  | "atalhos";

export const CONFIG_SECTIONS: { id: ConfigSection; label: string }[] = [
  { id: "unidades", label: "Unidades" },
  { id: "exibicao", label: "Exibição" },
  { id: "desenho", label: "Auxílios de desenho" },
  { id: "mouse", label: "Mouse" },
  { id: "impressao", label: "Impressão" },
  { id: "desempenho", label: "Desempenho" },
  { id: "atalhos", label: "Atalhos do teclado" },
];

interface Props {
  section: ConfigSection;
  onSection: (s: ConfigSection) => void;
  onClose: () => void;
  theme: "claro" | "escuro";
  onTheme: (t: "claro" | "escuro") => void;
  colorByDiscipline: boolean;
  onColorByDiscipline: (on: boolean) => void;
  onChangeWorkspace: () => void;
  onClearCache: () => void;
  onShortcuts: () => void;
}

export function ConfiguracoesDialog(p: Props) {
  return (
    <div
      className="dlg-backdrop fixed"
      role="dialog"
      aria-modal="true"
      aria-label="Configurações"
      onClick={(e) => e.target === e.currentTarget && p.onClose()}
    >
      <div className="dlg cfg-dlg">
        <div className="panel-head">
          <strong>Configurações</strong>
        </div>
        <div className="cfg-body">
          <nav className="cfg-nav" aria-label="Seções">
            {CONFIG_SECTIONS.map((s) => (
              <button
                key={s.id}
                className={`cfg-nav-btn ${p.section === s.id ? "on" : ""}`}
                onClick={() =>
                  s.id === "atalhos" ? p.onShortcuts() : p.onSection(s.id)
                }
              >
                {s.label}
              </button>
            ))}
          </nav>
          <div className="cfg-content">
            {p.section === "unidades" && <Unidades />}
            {p.section === "exibicao" && <Exibicao {...p} />}
            {p.section === "desenho" && <Desenho />}
            {p.section === "mouse" && <Mouse />}
            {p.section === "impressao" && <Impressao />}
            {p.section === "desempenho" && (
              <Desempenho onClearCache={p.onClearCache} />
            )}
          </div>
        </div>
        <div className="dlg-actions">
          <span className="muted small">
            As configurações ficam salvas neste computador e valem na hora.
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={p.onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

function Unidades() {
  const pr = usePrefs();
  const f = { unit: pr.unit, dimDecimals: pr.dimDecimals };
  return (
    <>
      <h4>Unidade de desenho</h4>
      <p className="muted small">
        Texto das cotas, medições e valores digitados (distância no cursor,
        offset, matriz). O modelo continua o mesmo.
      </p>
      <div className="cfg-radios">
        {(["mm", "cm", "m"] as LengthUnit[]).map((u) => (
          <label key={u}>
            <input
              type="radio"
              name="cfg-unit"
              checked={pr.unit === u}
              onChange={() => setPrefs((s) => ({ ...s, unit: u }))}
            />
            {UNIT_LABEL[u]}
          </label>
        ))}
      </div>
      <label className="cfg-row">
        Casas decimais das cotas
        <select
          value={pr.dimDecimals ?? "auto"}
          onChange={(e) =>
            setPrefs((s) => ({
              ...s,
              dimDecimals:
                e.target.value === "auto" ? null : Number(e.target.value),
            }))
          }
        >
          <option value="auto">Padrão da unidade</option>
          {[0, 1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">
        Exemplo: uma cota de 2,35 m fica <b>{fmtDim(2.35, f)}</b>.
      </p>
    </>
  );
}

function Exibicao(p: Props) {
  return (
    <>
      <h4>Fundo</h4>
      <div className="cfg-radios">
        <label>
          <input
            type="radio"
            name="cfg-tema"
            checked={p.theme === "claro"}
            onChange={() => p.onTheme("claro")}
          />
          Branco
        </label>
        <label>
          <input
            type="radio"
            name="cfg-tema"
            checked={p.theme === "escuro"}
            onChange={() => p.onTheme("escuro")}
          />
          Preto
        </label>
      </div>
      <h4>Cores dos elementos</h4>
      <div className="cfg-radios">
        <label>
          <input
            type="radio"
            name="cfg-cores"
            checked={!p.colorByDiscipline}
            onChange={() => p.onColorByDiscipline(false)}
          />
          Do IFC
        </label>
        <label>
          <input
            type="radio"
            name="cfg-cores"
            checked={p.colorByDiscipline}
            onChange={() => p.onColorByDiscipline(true)}
          />
          Por disciplina
        </label>
      </div>
      <h4>Disciplina de trabalho</h4>
      <p className="muted small">
        Define os menus mostrados (Elétrica, Hidráulica… ou Geral, com todos).
      </p>
      <button className="btn" onClick={p.onChangeWorkspace}>
        Trocar disciplina de trabalho
      </button>
    </>
  );
}

function Desenho() {
  const a = useDrawAids();
  return (
    <>
      <h4>Auxílios</h4>
      <div className="cfg-checks">
        <label>
          <input
            type="checkbox"
            checked={a.ortho}
            onChange={(e) =>
              setDrawAids((s) => ({
                ...s,
                ortho: e.target.checked,
                polar: e.target.checked ? false : s.polar,
              }))
            }
          />
          Ortogonal (F8)
        </label>
        <label>
          <input
            type="checkbox"
            checked={a.snapOn}
            onChange={(e) =>
              setDrawAids((s) => ({ ...s, snapOn: e.target.checked }))
            }
          />
          Encaixe a objetos (F3)
        </label>
        <label>
          <input
            type="checkbox"
            checked={a.stepOn}
            onChange={(e) =>
              setDrawAids((s) => ({ ...s, stepOn: e.target.checked }))
            }
          />
          Passo (F9)
        </label>
        <label>
          <input
            type="checkbox"
            checked={a.polar}
            onChange={(e) =>
              setDrawAids((s) => ({
                ...s,
                polar: e.target.checked,
                ortho: e.target.checked ? false : s.ortho,
              }))
            }
          />
          Rastreamento polar (F10)
        </label>
        <label>
          <input
            type="checkbox"
            checked={a.track}
            onChange={(e) =>
              setDrawAids((s) => ({ ...s, track: e.target.checked }))
            }
          />
          Rastreamento de objeto (F11)
        </label>
      </div>
      <label className="cfg-row">
        Passo (mm)
        <select
          value={a.step}
          onChange={(e) =>
            setDrawAids((s) => ({ ...s, step: Number(e.target.value) }))
          }
        >
          {[...new Set([...STEP_PRESETS, a.step])]
            .sort((x, y) => x - y)
            .map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
        </select>
      </label>
      <label className="cfg-row">
        Ângulo polar (°)
        <select
          value={a.polarAngle}
          onChange={(e) =>
            setDrawAids((s) => ({ ...s, polarAngle: Number(e.target.value) }))
          }
        >
          {[...new Set([...POLAR_PRESETS, a.polarAngle])]
            .sort((x, y) => y - x)
            .map((v) => (
              <option key={v} value={v}>
                {String(v).replace(".", ",")}
              </option>
            ))}
        </select>
      </label>
      <h4>Modos de encaixe</h4>
      <div className="cfg-checks cols">
        {SNAP_MODES.map((m) => (
          <label key={m}>
            <input
              type="checkbox"
              checked={a.snaps[m]}
              onChange={(e) =>
                setDrawAids((s) => ({
                  ...s,
                  snaps: { ...s.snaps, [m]: e.target.checked },
                }))
              }
            />
            {SNAP_LABEL[m]}
          </label>
        ))}
      </div>
    </>
  );
}

function Mouse() {
  const m = usePrefs().mouse;
  const set = (patch: Partial<typeof m>) =>
    setPrefs((s) => ({ ...s, mouse: { ...s.mouse, ...patch } }));
  return (
    <>
      <h4>Vista 3D</h4>
      <label className="cfg-row">
        Girar a vista com
        <select
          value={m.orbit}
          onChange={(e) => set({ orbit: e.target.value as "direito" | "meio" })}
        >
          <option value="direito">Botão direito (o do meio desloca)</option>
          <option value="meio">Botão do meio (o direito desloca)</option>
        </select>
      </label>
      <h4>Rolagem (zoom)</h4>
      <label className="cfg-row">
        Velocidade
        <select
          value={m.zoomSpeed}
          onChange={(e) => set({ zoomSpeed: Number(e.target.value) })}
        >
          <option value={0.5}>Lenta</option>
          <option value={1}>Normal</option>
          <option value={1.6}>Rápida</option>
          <option value={2.5}>Muito rápida</option>
        </select>
      </label>
      <div className="cfg-checks">
        <label>
          <input
            type="checkbox"
            checked={m.invertWheel}
            onChange={(e) => set({ invertWheel: e.target.checked })}
          />
          Inverter a direção (para a frente afasta)
        </label>
        <label>
          <input
            type="checkbox"
            checked={m.dblMiddleFit}
            onChange={(e) => set({ dblMiddleFit: e.target.checked })}
          />
          Duplo clique no botão do meio enquadra tudo
        </label>
      </div>
      <h4>Botões (fixos)</h4>
      <ul className="muted small cfg-list">
        <li>
          Esquerdo: seleciona; arrastar faz a janela de seleção (da esquerda
          para a direita, só o que está dentro; ao contrário, o que toca).
        </li>
        <li>
          Direito sem arrastar: menu de ocultar/isolar; durante um comando,
          encerra.
        </li>
        <li>
          Direito arrastando sobre um ponto ou trecho selecionado: move junto
          com o que está ligado.
        </li>
        <li>
          Botão do meio arrastando: desloca a planta; no 3D, conforme a opção
          acima.
        </li>
      </ul>
    </>
  );
}

function Impressao() {
  const pr = usePrefs().print;
  const set = (patch: Partial<typeof pr>) =>
    setPrefs((s) => ({ ...s, print: { ...s.print, ...patch } }));
  const [printers, setPrinters] = useState<PrinterInfo[] | null | undefined>(
    undefined,
  );
  useEffect(() => {
    let live = true;
    listPrinters()
      .then((l) => live && setPrinters(l))
      .catch(() => live && setPrinters([]));
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <h4>Impressora</h4>
      {printers === null ? (
        <p className="muted small">
          No navegador, a impressora é escolhida na janela de impressão. No app
          instalado, as impressoras do Windows aparecem aqui.
        </p>
      ) : (
        <label className="cfg-row">
          Impressora padrão do app
          <select
            value={pr.printer ?? ""}
            onChange={(e) => set({ printer: e.target.value || null })}
          >
            <option value="">A padrão do sistema</option>
            {pr.printer &&
              printers &&
              !printers.some((x) => x.name === pr.printer) && (
                <option value={pr.printer}>
                  {pr.printer} (não encontrada)
                </option>
              )}
            {(printers ?? []).map((x) => (
              <option key={x.name} value={x.name}>
                {x.displayName}
                {x.isDefault ? " (padrão do sistema)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {printers === undefined && (
        <p className="muted small">Procurando impressoras…</p>
      )}
      <div className="cfg-radios">
        <label>
          <input
            type="radio"
            name="cfg-cor"
            checked={pr.color}
            onChange={() => set({ color: true })}
          />
          Colorida
        </label>
        <label>
          <input
            type="radio"
            name="cfg-cor"
            checked={!pr.color}
            onChange={() => set({ color: false })}
          />
          Preto e branco
        </label>
      </div>
      <label className="cfg-row">
        Cópias
        <input
          type="number"
          min={1}
          max={99}
          value={pr.copies}
          onChange={(e) =>
            set({
              copies: Math.min(
                99,
                Math.max(1, Math.round(Number(e.target.value) || 1)),
              ),
            })
          }
        />
      </label>
      <div className="cfg-checks">
        <label>
          <input
            type="checkbox"
            checked={pr.dialog}
            onChange={(e) => set({ dialog: e.target.checked })}
          />
          Mostrar a janela de impressão do sistema antes de imprimir
        </label>
      </div>
      <p className="muted small">
        O papel é o formato da folha (A0–A4). Para imprimir: Pranchas › Folhas ›
        Imprimir.
      </p>
    </>
  );
}

function Desempenho({ onClearCache }: { onClearCache: () => void }) {
  const [cache, setCache] = useState(modelCacheEnabled);
  return (
    <>
      <h4>Cache de modelos</h4>
      <p className="muted small">
        Guarda os IFCs já processados e as plantas neste computador: o modelo
        abre em segundos na próxima vez.
      </p>
      <div className="cfg-checks">
        <label>
          <input
            type="checkbox"
            checked={cache}
            onChange={(e) => {
              setModelCacheEnabled(e.target.checked);
              setCache(e.target.checked);
            }}
          />
          Usar o cache de modelos (vale ao abrir o próximo modelo)
        </label>
      </div>
      <button className="btn" onClick={onClearCache}>
        Limpar cache de modelos
      </button>
    </>
  );
}
