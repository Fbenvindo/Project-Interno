// Cálculo por radiosidade fora da tela (não trava o app): um ambiente por vez, cada resultado
// enviado assim que fica pronto.
import type {
  FonteLuz,
  Luminotecnica,
  ResultadoAmbiente,
} from "../../../core/luz/calculo";
import { calcularRadiosidade, type Caixa } from "../../../core/luz/radiosidade";
import type { Space } from "../../../core/spaces";

export interface PedidoRadiosidade {
  id: number;
  tarefas: { space: Space; piso: number }[];
  fontes: FonteLuz[];
  cfg: Luminotecnica;
  obstaculos: Caixa[];
}
export type RespostaRadiosidade =
  | { id: number; tipo: "ambiente"; r: ResultadoAmbiente }
  | { id: number; tipo: "fim" }
  | { id: number; tipo: "erro"; msg: string };

let atual = 0;
self.onmessage = async (ev: MessageEvent<PedidoRadiosidade>) => {
  const { id, tarefas, fontes, cfg, obstaculos } = ev.data;
  atual = id;
  try {
    for (const t of tarefas) {
      // Um pedido novo cancela este (as mensagens entram entre um ambiente e outro).
      await new Promise((r) => setTimeout(r, 0));
      if (atual !== id) return;
      const r = calcularRadiosidade(t.space, fontes, cfg, t.piso, obstaculos);
      (self as unknown as Worker).postMessage({
        id,
        tipo: "ambiente",
        r,
      } satisfies RespostaRadiosidade);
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
