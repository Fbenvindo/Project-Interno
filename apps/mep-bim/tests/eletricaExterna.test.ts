import { describe, expect, it } from "vitest";
import { readDxf } from "../src/core/dxf/readDxf";
import {
  underlayFromDxf,
  underlayPrims,
  type Underlay,
} from "../src/core/dxf/underlay";
import {
  acharSimbolo,
  alturaDosAtributos,
  blocoEm,
  criarPontosExternos,
  ehPontoEletricoIfc,
  faceMaisProxima,
  gruposComContagem,
  ocorrenciasBlocos,
  ocultarNosFundos,
  paredesDaPlanta,
  planejarExternos,
  recortarSimbolo,
  sugerirElemento,
  todasOcorrencias,
  type EletricaExterna,
} from "../src/core/eletricaExterna";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";

const line = (a: number[], b: number[], layer = "SIMB") =>
  `0\nLINE\n8\n${layer}\n10\n${a[0]}\n20\n${a[1]}\n30\n0\n11\n${b[0]}\n21\n${b[1]}\n31\n0\n`;
// Símbolo de tomada (em m): triângulo com haste.
const SYM: [number[], number[]][] = [
  [
    [-0.1, 0],
    [0.1, 0],
  ],
  [
    [0.1, 0],
    [0, 0.15],
  ],
  [
    [0, 0.15],
    [-0.1, 0],
  ],
  [
    [0, 0.15],
    [0, 0.25],
  ],
  [
    [0, 0.25],
    [0.06, 0.25],
  ],
];
const place = (
  seg: [number[], number[]][],
  at: number[],
  ang: number,
  mirror = 1,
) =>
  seg
    .map(([a, b]) => {
      const t = (p: number[]) => {
        const x = p[0] * mirror;
        return [
          Math.cos(ang) * x - Math.sin(ang) * p[1] + at[0],
          Math.sin(ang) * x + Math.cos(ang) * p[1] + at[1],
        ];
      };
      return line(t(a), t(b));
    })
    .join("");

function dxf(): string {
  // Paredes: retângulo 10×6 m na camada PAREDE.
  const walls = [
    [
      [0, 0],
      [10, 0],
    ],
    [
      [10, 0],
      [10, 6],
    ],
    [
      [10, 6],
      [0, 6],
    ],
    [
      [0, 6],
      [0, 0],
    ],
  ]
    .map(([a, b]) => line(a, b, "PAREDE"))
    .join("");
  // Símbolos explodidos: 3 encostados nas paredes (rotações diferentes, um espelhado) e um quadrado que não é tomada.
  const syms =
    place(SYM, [2, 0.05], 0) +
    place(SYM, [9.95, 3], Math.PI / 2) +
    place(SYM, [5, 5.95], Math.PI, -1);
  const square = [
    [
      [4, 3],
      [4.2, 3],
    ],
    [
      [4.2, 3],
      [4.2, 3.2],
    ],
    [
      [4.2, 3.2],
      [4, 3.2],
    ],
    [
      [4, 3.2],
      [4, 3],
    ],
  ]
    .map(([a, b]) => line(a, b))
    .join("");
  // Bloco de interruptor com atributo de altura.
  const block = `0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n8\n0\n2\nINT_1S\n70\n0\n10\n0\n20\n0\n30\n0\n3\nINT_1S\n${line([-0.05, 0], [0.05, 0], "0")}${line([0.05, 0], [0.05, 0.1], "0")}${line([0.05, 0.1], [-0.05, 0.1], "0")}0\nENDBLK\n8\n0\n0\nENDSEC\n`;
  const ins = (x: number, y: number, ang: number) =>
    `0\nINSERT\n8\nELE\n66\n1\n2\nINT_1S\n10\n${x}\n20\n${y}\n30\n0\n50\n${ang}\n0\nATTRIB\n8\nELE\n10\n${x}\n20\n${y}\n30\n0\n40\n0.05\n1\n1,10\n2\nALTURA\n70\n1\n0\nSEQEND\n`;
  return `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n${block}0\nSECTION\n2\nENTITIES\n${walls}${syms}${square}${ins(0.05, 2, -90)}${ins(7, 0.05, 0)}0\nENDSEC\n0\nEOF\n`;
}

const fundo = (): Underlay => ({
  ...underlayFromDxf(readDxf(dxf()), {
    name: "ele.dxf",
    storey: "Térreo",
    unitToM: 1,
  }),
  id: "u1",
});
const cs = new CoordinateSystem();
const levels = [{ name: "Térreo", level: 0 }];

describe("pontos elétricos externos", () => {
  it("lê os blocos com nome, posição e atributos", () => {
    const u = fundo();
    expect(u.inserts?.map((i) => i.name)).toEqual(["INT_1S", "INT_1S"]);
    expect(u.inserts?.[0].attribs).toEqual({ ALTURA: "1,10" });
    const occ = ocorrenciasBlocos([u]);
    expect(occ).toHaveLength(2);
    expect(occ[0].grupo).toBe("blk:INT_1S");
    expect(alturaDosAtributos(occ[0].attribs)).toBe(1100);
    expect(blocoEm([u], "Térreo", [7, 0.1])).toBe("INT_1S");
    expect(blocoEm([u], "Térreo", [5, 3])).toBeNull();
  });

  it("acha o símbolo recortado em qualquer rotação e espelhado, sem confundir com outros", () => {
    const u = fundo();
    const cut = recortarSimbolo(u, [1.8, 0], [2.2, 0.35]);
    expect(cut).not.toBeNull();
    expect(cut!.simbolo.segs.length).toBe(5 * 4);
    const occ = acharSimbolo(u, cut!.simbolo, "sym:tomada");
    expect(occ).toHaveLength(3);
    const cs3 = occ.map((o) => o.centro).sort((a, b) => a[0] - b[0]);
    expect(cs3[0][0]).toBeCloseTo(2, 1);
    expect(cs3[1][0]).toBeCloseTo(5, 1);
    expect(cs3[2][0]).toBeGreaterThan(9.5);
  });

  it("planeja os pontos encostados na parede e cria com vínculo; os originais somem do fundo", () => {
    const u = fundo();
    const cut = recortarSimbolo(u, [1.8, 0], [2.2, 0.35])!;
    const estado: EletricaExterna = {
      grupos: [
        {
          key: "sym:tomada",
          origem: "simbolo",
          nome: "Tomada (recorte)",
          componentId: "tomada-baixa",
          altura: null,
          simbolo: cut.simbolo,
        },
        {
          key: "blk:INT_1S",
          origem: "bloco",
          nome: "Bloco INT_1S",
          componentId: "interruptor-simples",
          altura: null,
        },
      ],
      vinculos: {},
    };
    const occ = todasOcorrencias([], [u], estado, cs, levels);
    expect(occ.filter((o) => o.grupo === "sym:tomada")).toHaveLength(3);
    const grupos = gruposComContagem(occ, estado, (n) => sugerirElemento(n));
    expect(grupos.find((g) => g.key === "blk:INT_1S")?.n).toBe(2);
    const { planos } = planejarExternos(
      occ,
      estado,
      estado.grupos,
      (id) => COMPONENT_BY_ID[id],
      levels,
      cs,
      (s) => paredesDaPlanta([u], s),
    );
    expect(planos).toHaveLength(5);
    expect(planos.every((p) => p.naParede)).toBe(true);
    const tom = planos.find((p) => p.def.id === "tomada-baixa")!;
    expect(tom.height).toBe(300);
    expect(tom.position[1]).toBeCloseTo(0.3, 3);
    const int = planos.filter((p) => p.def.id === "interruptor-simples");
    expect(int.every((p) => p.height === 1100)).toBe(true);
    const { pontos, vinculos } = criarPontosExternos(planos, []);
    expect(pontos).toHaveLength(5);
    expect(pontos[0].assembly?.modules.length).toBe(1);
    const novo = { ...estado, vinculos };
    const [hid] = ocultarNosFundos([u], occ, novo, pontos);
    expect(hid.hiddenLines?.length).toBe(3 * 5 + 2 * 3);
    // Apagar um ponto faz o símbolo dele voltar.
    const [hid2] = ocultarNosFundos([u], occ, novo, pontos.slice(1));
    expect(hid2.hiddenLines!.length).toBeLessThan(hid.hiddenLines!.length);
    const drawn = underlayPrims([hid], "Térreo").length;
    expect(drawn).toBe(
      u.lines.length -
        hid.hiddenLines!.length +
        u.texts.length -
        (hid.hiddenTexts?.length ?? 0),
    );
    // Revisão: nada mudou → mantidas.
    const rev = planejarExternos(
      occ,
      novo,
      estado.grupos,
      (id) => COMPONENT_BY_ID[id],
      levels,
      cs,
      (s) => paredesDaPlanta([u], s),
    );
    expect(rev.planos.every((p) => p.situacao === "mantida")).toBe(true);
    expect(rev.removidas).toHaveLength(0);
  });

  it("face de parede mais próxima e reconhecimento no IFC", () => {
    const f = faceMaisProxima(
      [2, 0.1],
      [
        [
          [0, 0],
          [10, 0],
        ],
      ],
    );
    expect(f?.dir).toEqual([-0, 1]);
    expect(
      ehPontoEletricoIfc({
        ifcType: "IFCOUTLET",
        name: "x",
        objectType: null,
        typeObjectName: null,
      }),
    ).toBe(true);
    expect(
      ehPontoEletricoIfc({
        ifcType: "IFCBUILDINGELEMENTPROXY",
        name: "Tomada 2P+T",
        objectType: null,
        typeObjectName: null,
      }),
    ).toBe(true);
    expect(
      ehPontoEletricoIfc({
        ifcType: "IFCBUILDINGELEMENTPROXY",
        name: "Mesa",
        objectType: null,
        typeObjectName: null,
      }),
    ).toBe(false);
    expect(sugerirElemento("Bloco INT_1S")).toBe("interruptor-simples");
    expect(sugerirElemento("Tomada · TUG 2P+T alta")).toBe("tomada-alta");
    expect(sugerirElemento("Bloco TUE-AR")).toBe("ponto-forca");
  });
});
