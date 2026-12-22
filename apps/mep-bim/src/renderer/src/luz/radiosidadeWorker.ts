// Cálculo por radiosidade (luminárias ou luz natural) fora da tela (não trava o app): um ambiente por vez, cada resultado
// enviado assim que fica pronto.
import type {
  FonteLuz,
  Luminotecnica,
  ResultadoAmbiente,
} from "../../../core/luz/calculo";
import {
  calcularLuzNatural,
  calcularRadiosidade,
  type Caixa,
  type ResultadoNatural,
} from "../../../core/luz/radiosidade";
import type { Space } from "../../../core/spaces";

export interface PedidoRadiosidade {
  id: number;
  tarefas: { space: Space; piso: number }[];
  fontes: FonteLuz[];
  cfg: Luminotecnica;
  obstaculos: Caixa[];
  /** Com as janelas: luz natural (FLD) em vez das luminárias. */
  janelas?: Caixa[];
}
export type RespostaRadiosidade =
  | { id: number; tipo: "ambiente"; r: ResultadoAmbiente }
  | { id: number; tipo: "natural"; r: ResultadoNatural }
  | { id: number; tipo: "fim" }
  | { id: number; tipo: "erro"; msg: string };

let atual = 0;
self.onmessage = async (ev: MessageEvent<PedidoRadiosidade>) => {
  const { id, tarefas, fontes, cfg, obstaculos, janelas } = ev.data;
  atual = id;
  try {
    for (const t of tarefas) {
      // Um pedido novo cancela este (as mensagens entram entre um ambiente e outro).
      await new Promise((r) => setTimeout(r, 0));
      if (atual !== id) return;
      (self as unknown as Worker).postMessage(
        janelas
          ? ({
              id,
              tipo: "natural",
              r: calcularLuzNatural(t.space, cfg, janelas, t.piso, obstaculos),
            } satisfies RespostaRadiosidade)
          : ({
              id,
              tipo: "ambiente",
              r: calcularRadiosidade(t.space, fontes, cfg, t.piso, obstaculos),
            } satisfies RespostaRadiosidade),
      );
    }
    (self as unknown as Worker).postMessage({
      id,
      tipo: "fim",
    } satisfies RespostaRadiosidade);
  } catch (e) {
    (self as unknown as Worker).postMessage({
      id,
      tipo: "erro",
      msg: e instanceof Error ? e.message : String(e),
    } satisfies RespostaRadiosidade);
  }
};
