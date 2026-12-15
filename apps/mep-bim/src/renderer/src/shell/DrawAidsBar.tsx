// Botão ORTO (movimentos livres ou só em X, Y e Z) e menu de encaixe a objetos, na barra de
// status e no editor de elementos. F8 liga/desliga o ortogonal; F3, o encaixe; F9, o passo;
// F10, o rastreamento polar; F11, o rastreamento de objeto.
import { useEffect, useRef, useState } from "react";
import { SNAP_LABEL, SNAP_MODES, type SnapMode } from "../../../core/osnap";
import { POLAR_PRESETS, STEP_PRESETS, setDrawAids, useDrawAids } from "../desenho/drawAids";

const SNAP_ICON: Record<SnapMode, string> = {
  fim: "□",
  meio: "△",
  centro: "○",
  quadrante: "◇",
  intersecao: "✕",
  perpendicular: "⊥",
  tangente: "⌒",
  proximo: "⧗",
  insercao: "⊞",
};

/** Atalhos F8/F3/F9/F10/F11 (uma vez no app). Ortogonal e polar se excluem, como no CAD. */
export function useDrawAidsKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F8") {
        e.preventDefault();
        setDrawAids((s) => ({ ...s, ortho: !s.ortho, polar: s.ortho ? s.polar : false }));
      } else if (e.key === "F3") {
        e.preventDefault();
        setDrawAids((s) => ({ ...s, snapOn: !s.snapOn }));
      } else if (e.key === "F9") {
        e.preventDefault();
        setDrawAids((s) => ({ ...s, stepOn: !s.stepOn }));
      } else if (e.key === "F10") {
        e.preventDefault();
        setDrawAids((s) => ({ ...s, polar: !s.polar, ortho: s.polar ? s.ortho : false }));
      } else if (e.key === "F11") {
        e.preventDefault();
        setDrawAids((s) => ({ ...s, track: !s.track }));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

/** Pedido para abrir a escolha do passo (comando Modificar › Passo). */
export const STEP_EVENT = "smarteasybim:passo";

export function DrawAidsBar({ up = true }: { up?: boolean }) {
  const a = useDrawAids();
  const [open, setOpen] = useState<null | "snap" | "step" | "polar">(null);
  // Posição fixa (a barra de status corta o que transborda), calculada a partir do botão.
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(null);
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [open]);
  const on = SNAP_MODES.filter((m) => a.snaps[m]);
  // Comando Passo: abre a escolha junto ao botão PASSO (só na barra visível).
  const stepBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const show = () => {
      const el = stepBtn.current;
      if (!el || !el.offsetParent) return;
      const r = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 272));
      setAt(up ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
      setOpen("step");
    };
    window.addEventListener(STEP_EVENT, show);
    return () => window.removeEventListener(STEP_EVENT, show);
  }, [up]);
  const openMenu = (which: "snap" | "step" | "polar", el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 272));
    setAt(up ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
    setOpen(open === which ? null : which);
  };
  const fmt = (v: number) => String(Math.round(v * 1000) / 1000).replace(".", ",");
  return (
    <div className="draw-aids" ref={ref}>
      <button
        className={`aid-btn ${a.ortho ? "on" : ""}`}
        title="Ortogonal (F8): criar e modificar só na horizontal ou vertical (X/Y na planta; no 3D, X, Y ou Z). Desligado: movimentos livres. Shift inverte enquanto pressionado."
        onClick={() => setDrawAids((s) => ({ ...s, ortho: !s.ortho, polar: s.ortho ? s.polar : false }))}
      >
        {a.ortho ? "ORTO X·Y·Z" : "LIVRE"}
      </button>
      <button className={`aid-btn ${a.snapOn ? "on" : ""}`} title="Encaixe a objetos (F3)" onClick={() => setDrawAids((s) => ({ ...s, snapOn: !s.snapOn }))}>
        ENCAIXE
      </button>
      <button
        className="aid-btn caret"
        title="Escolher os encaixes"
        aria-haspopup="menu"
        aria-expanded={open === "snap"}
        onClick={(e) => openMenu("snap", e.currentTarget)}
      >
        {on.length ? on.map((m) => SNAP_ICON[m]).join("") : "—"} ▾
      </button>
      <button
        ref={stepBtn}
        className={`aid-btn ${a.stepOn ? "on" : ""}`}
        title="Passo (F9): copiar, mover e desenhar em múltiplos da distância escolhida a partir do ponto anterior. Desligado: distância livre."
        onClick={() => setDrawAids((s) => ({ ...s, stepOn: !s.stepOn }))}
      >
        PASSO {a.stepOn ? `${fmt(a.step)} mm` : "OFF"}
      </button>
      <button className="aid-btn caret" title="Distância do passo" aria-haspopup="menu" aria-expanded={open === "step"} onClick={(e) => openMenu("step", e.currentTarget)}>
        ▾
      </button>
      <button
        className={`aid-btn ${a.polar ? "on" : ""}`}
        title="Rastreamento polar (F10): guias do ponto anterior a cada ângulo escolhido, com a distância e o ângulo. Desliga o ortogonal."
        onClick={() => setDrawAids((s) => ({ ...s, polar: !s.polar, ortho: s.polar ? s.ortho : false }))}
      >
        POLAR {fmt(a.polarAngle)}°
      </button>
      <button className="aid-btn caret" title="Ângulo do rastreamento polar" aria-haspopup="menu" aria-expanded={open === "polar"} onClick={(e) => openMenu("polar", e.currentTarget)}>
        ▾
      </button>
      <button
        className={`aid-btn ${a.track ? "on" : ""}`}
        title="Rastreamento de objeto (F11): pare o cursor sobre um ponto de encaixe para adquiri-lo (marca +); aparecem guias horizontais e verticais (e polares) a partir dele. Pare de novo para soltar."
        onClick={() => setDrawAids((s) => ({ ...s, track: !s.track }))}
      >
        RASTR.
      </button>
      {open === "step" && (
        <div className="aid-menu" role="menu" style={at}>
          <div className="aid-menu-head">Passo (mm)</div>
          <label className="aid-item">
            <input
              type="number"
              min={0.1}
              step="any"
              autoFocus
              defaultValue={a.step}
              onChange={(e) => {
                const v = Number(e.target.value.replace(",", "."));
                if (v > 0) setDrawAids((s) => ({ ...s, step: v, stepOn: true }));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setOpen(null));
              }}
            />
            mm
          </label>
          {STEP_PRESETS.map((v) => (
            <label key={v} className="aid-item">
              <input type="radio" checked={a.step === v} onChange={() => setDrawAids((s) => ({ ...s, step: v, stepOn: true }))} />
              {fmt(v)} mm
            </label>
          ))}
          <p className="muted small">Vale para a distância a partir do ponto anterior (copiar, mover, arrastar, linhas…) e para as setas do teclado (Shift: 1/5 do passo; Ctrl: 10×). O encaixe a objetos tem prioridade quando o cursor está sobre um ponto.</p>
        </div>
      )}
      {open === "polar" && (
        <div className="aid-menu" role="menu" style={at}>
          <div className="aid-menu-head">Incremento polar</div>
          {POLAR_PRESETS.map((v) => (
            <label key={v} className="aid-item">
              <input type="radio" checked={a.polarAngle === v} onChange={() => setDrawAids((s) => ({ ...s, polarAngle: v, polar: true, ortho: false }))} />
              {fmt(v)}°
            </label>
          ))}
          <label className="aid-item">
            <input
              type="number"
              min={1}
              max={180}
              step="any"
              defaultValue={a.polarAngle}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v > 0 && v <= 180) setDrawAids((s) => ({ ...s, polarAngle: v, polar: true, ortho: false }));
              }}
            />
            °
          </label>
        </div>
      )}
      {open === "snap" && (
        <div className="aid-menu" role="menu" style={at}>
          <div className="aid-menu-head">Encaixe a objetos</div>
          {SNAP_MODES.map((m) => (
            <label key={m} className="aid-item">
              <input type="checkbox" checked={a.snaps[m]} onChange={(e) => setDrawAids((s) => ({ ...s, snapOn: true, snaps: { ...s.snaps, [m]: e.target.checked } }))} />
              <span className="aid-ico">{SNAP_ICON[m]}</span>
              {SNAP_LABEL[m]}
            </label>
          ))}
          <div className="aid-menu-foot">
            <button className="link" onClick={() => setDrawAids((s) => ({ ...s, snapOn: true, snaps: Object.fromEntries(SNAP_MODES.map((m) => [m, true])) as Record<SnapMode, boolean> }))}>
              todos
            </button>
            <button className="link" onClick={() => setDrawAids((s) => ({ ...s, snaps: Object.fromEntries(SNAP_MODES.map((m) => [m, false])) as Record<SnapMode, boolean> }))}>
              nenhum
            </button>
          </div>
          <p className="muted small">Perpendicular e tangente partem do ponto anterior do comando. "Ao longo" só vale quando nenhum outro encaixe está perto.</p>
        </div>
      )}
    </div>
  );
}
