// Pré-cálculo LBM fora da tela: avança em blocos, manda o progresso a cada bloco e o campo
// parcial a cada ~1,5 s (para os cortes irem se formando), e o campo final.
import {
  LbmCfd,
  type OpcoesLbm,
  type ProgressoLbm,
} from "../../../core/cfd/lbm";
import type { CasoCfd } from "../../../core/cfd/openfoam";
import type { CampoCfd } from "../../../core/cfd/resultado";

export interface PedidoLbm {
  caso: CasoCfd;
  opcoes: Partial<OpcoesLbm>;
}
export type RespostaLbm =
  | { tipo: "inicio"; celulas: number; passos: number; avisos: string[] }
  | { tipo: "progresso"; p: ProgressoLbm; campo?: CampoCfd; fim?: boolean }
  | { tipo: "erro"; msg: string };

const ctx = self as unknown as {
  postMessage(m: RespostaLbm, t?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<PedidoLbm>) => void) | null;
};

const transferiveis = (c: CampoCfd) => [
  c.vel.buffer,
  c.ux.buffer,
  c.uy.buffer,
  c.uz.buffer,
  c.temp.buffer,
];

ctx.onmessage = (ev) => {
  try {
    const s = new LbmCfd(ev.data.caso, ev.data.opcoes);
    ctx.postMessage({
      tipo: "inicio",
      celulas: s.dom.N,
      passos: s.passos,
      avisos: s.dom.avisos,
    });
    let bloco = 20;
    let ultimoCampo = performance.now();
    for (;;) {
      const t0 = performance.now();
      const segue = s.avancar(bloco);
      // Blocos de ~250 ms.
      const ms = performance.now() - t0;
      bloco = Math.max(
        5,
        Math.min(2000, Math.round((bloco * 250) / Math.max(1, ms))),
      );
      const agora = performance.now();
      if (!segue || agora - ultimoCampo > 1500) {
        ultimoCampo = agora;
        const campo = s.campo();
        ctx.postMessage(
          { tipo: "progresso", p: s.progresso(), campo, fim: !segue },
          transferiveis(campo),
        );
      } else ctx.postMessage({ tipo: "progresso", p: s.progresso() });
      if (!segue) break;
    }
  } catch (e) {
    ctx.postMessage({
      tipo: "erro",
      msg: (e as Error).message || "Falha no pré-cálculo.",
    });
  }
};
