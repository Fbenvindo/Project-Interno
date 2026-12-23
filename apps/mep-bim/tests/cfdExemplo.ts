// Ambiente de exemplo dos testes de CFD: sala 6 × 5 m com vizinho a leste, janela, porta,
// mesa, difusor, grelha e hi-wall (e um difusor fora do ambiente).
import type { EntradaCfd, TerminalAr } from "../src/core/cfd/openfoam";
import type { Space } from "../src/core/spaces";

export const sala = (
  id: string,
  x0: number,
  y0: number,
  w: number,
  d: number,
): Space => ({
  expressID: 1,
  globalId: id,
  number: id,
  name: "Escritório",
  storey: null,
  polygon: [
    [x0, y0],
    [x0 + w, y0],
    [x0 + w, y0 + d],
    [x0, y0 + d],
  ],
  floorY: 0,
  topY: 2.8,
  area: w * d,
});

const term = (
  t: Partial<TerminalAr> & Pick<TerminalAr, "tipo" | "c" | "tam">,
): TerminalAr => ({
  id: -1,
  tag: "T",
  rotulo: t.tipo,
  vias: 4,
  ex: [1, 0],
  fr: [0, 1],
  vazao: null,
  ...t,
});

export function entradaExemplo(): EntradaCfd {
  return {
    space: sala("A", 0, 0, 6, 5),
    piso: 0,
    alto: 2.8,
    vizinhos: [sala("B", 6.15, 0, 4, 5)],
    // Janela na parede sul (y = 0) e porta na parede leste (interna).
    janelas: [{ min: [2, -0.15, 1.0], max: [4, 0, 2.2] }],
    portas: [{ min: [6, 3.5, 0], max: [6.15, 4.3, 2.1] }],
    obstaculos: [{ min: [1, 3, 0], max: [2.4, 3.8, 0.75] }],
    terminais: [
      term({
        tipo: "difusor",
        c: [3, 2.5, 2.8],
        tam: [0.6, 0.6, 0.05],
        vazao: 500,
      }),
      term({ tipo: "retorno", c: [1, 1, 2.8], tam: [0.6, 0.3, 0.05], vias: 1 }),
      term({
        tipo: "hiwall",
        c: [4.5, 4.85, 2.2],
        tam: [0.9, 0.25, 0.3],
        fr: [0, -1],
        ex: [-1, 0],
        vias: 1,
        vazao: 600,
      }),
      // Fora do ambiente: não entra.
      term({
        tipo: "difusor",
        c: [8, 2.5, 2.8],
        tam: [0.6, 0.6, 0.05],
        vazao: 500,
      }),
    ],
    teto: "interno",
    pisoTipo: "solo",
    norteDeg: 0,
  };
}
