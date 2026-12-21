// Pontos externos num DWG exportado do Revit: nomes de bloco com id e vista, blocos que não são
// pontos (mobiliário, base de cozinha por xref), camadas todas "desligadas" na conversão e notas
// de cozinha ligadas ao símbolo por chamada ("Elétrica P=9KW / h=0,50m / 380V - TRIFÁSICO").
import { describe, expect, it } from "vitest";
import { readDxf } from "../src/core/dxf/readDxf";
import { underlayFromDxf, type Underlay } from "../src/core/dxf/underlay";
import {
  blocoEletrico,
  blocosNaoEletricos,
  criarPontosExternos,
  ELETRICA_EXTERNA_VAZIA,
  gruposComContagem,
  lerNota,
  nomeBloco,
  planejarExternos,
  sugerirElemento,
  todasOcorrencias,
  type EletricaExterna,
} from "../src/core/eletricaExterna";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";

const VISTA = "Planta de pontos - Térreo";
const TRI = `Tomada de força - Trifásica`;
const MESA = `Mesa - Mesa 4 lugares`;

const line = (a: number[], b: number[], layer: string) =>
  `0\nLINE\n8\n${layer}\n10\n${a[0]}\n20\n${a[1]}\n30\n0\n11\n${b[0]}\n21\n${b[1]}\n31\n0\n`;
const text = (p: number[], t: string, layer = "NOTA") =>
  `0\nTEXT\n8\n${layer}\n10\n${p[0]}\n20\n${p[1]}\n30\n0\n40\n0.05\n1\n${t}\n`;
const poly = (pts: number[][], layer: string, closed = false) =>
  `0\nLWPOLYLINE\n8\n${layer}\n90\n${pts.length}\n70\n${closed ? 1 : 0}\n${pts.map(([x, y]) => `10\n${x}\n20\n${y}\n`).join("")}`;
const layer = (name: string) =>
  `0\nLAYER\n2\n${name}\n70\n0\n62\n-7\n6\nContinuous\n`;
const block = (name: string, body: string) =>
  `0\nBLOCK\n8\n0\n2\n${name}\n70\n0\n10\n0\n20\n0\n30\n0\n3\n${name}\n${body}0\nENDBLK\n8\n0\n`;
const insert = (name: string, x: number, y: number, l = "ANOT") =>
  `0\nINSERT\n8\n${l}\n2\n${name}\n10\n${x}\n20\n${y}\n30\n0\n`;

function dxf(): string {
  // Triângulo de 0,17 m, como os símbolos do Revit.
  const tri =
    line([-0.085, 0], [0.085, 0], "ANOT") +
    line([0.085, 0], [0, -0.15], "ANOT") +
    line([0, -0.15], [-0.085, 0], "ANOT");
  const mesa = poly(
    [
      [0, 0],
      [0.8, 0],
      [0.8, 0.8],
      [0, 0.8],
    ],
    "MOB",
    true,
  );
  // Base da cozinha (bloco grande, vindo de xref): paredes, a caixa da nota, a chamada e os textos.
  const base =
    line([0, 0], [10, 0], "PAREDES") +
    line([0, 3], [10, 3], "PAREDES") +
    poly(
      [
        [1.8, 1.4],
        [2.7, 1.4],
        [2.7, 0.9],
        [1.8, 0.9],
      ],
      "NOTA",
      true,
    ) +
    line([2, 2.84], [2, 1.4], "NOTA") +
    text([1.85, 1.3], "Elétrica P=9KW") +
    text([1.85, 1.22], "h=0,50m") +
    text([1.85, 1.14], "380V - TRIFÁSICO") +
    // Nota de água: não é elétrica.
    text([5, 1.3], "Água h=0,40m");
  const blocks =
    block(`${TRI}-1000001-${VISTA}`, tri) +
    block(`${TRI}-1000002-${VISTA}`, tri) +
    block(`${MESA}-V55-${VISTA}`, mesa) +
    block(`Base cozinha-1000003-${VISTA}`, base);
  const layers = ["0", "ANOT", "MOB", "PAREDES", "NOTA", "BASE"]
    .map(layer)
    .join("");
  const ents =
    insert(`Base cozinha-1000003-${VISTA}`, 0, 0, "BASE") +
    // Ponto com nota (a chamada termina na ponta do triângulo) e outro sem.
    insert(`${TRI}-1000001-${VISTA}`, 2, 2.99) +
    insert(`${TRI}-1000002-${VISTA}`, 6, 2.99) +
    insert(`${MESA}-V55-${VISTA}`, 4, 1);
  return (
    `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n` +
    `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n${layers}0\nENDTAB\n0\nENDSEC\n` +
    `0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n` +
    `0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`
  );
}

const fundo = (): Underlay => ({
  ...underlayFromDxf(readDxf(dxf()), {
    name: "pontos.dxf",
    storey: "Térreo",
    unitToM: 1,
  }),
  id: "u1",
});
const cs = new CoordinateSystem();
const levels = [{ name: "Térreo", level: 0 }];

describe("pontos externos de DWG exportado do Revit", () => {
  it("limpa o nome do bloco e separa os elétricos", () => {
    expect(nomeBloco(`${TRI}-1000001-${VISTA}`)).toBe(TRI);
    expect(nomeBloco(`${MESA}-V55-${VISTA}`)).toBe(MESA);
    expect(nomeBloco("TOMADA-300")).toBe("TOMADA-300");
    expect(blocoEletrico(TRI)).toBe(true);
    expect(blocoEletrico("Ponto água fria - AF")).toBe(false);
    expect(blocoEletrico(MESA)).toBe(false);
    expect(sugerirElemento(TRI)).toBe("tomada-industrial");
  });

  it("lê altura, potência e tensão da nota", () => {
    expect(lerNota("Elétrica P=12,5KW h=1,20m 380V - TRIFÁSICO")).toEqual({
      texto: "Elétrica P=12,5KW h=1,20m 380V - TRIFÁSICO",
      altura: 1200,
      potencia: 12500,
      tensao: 380,
      trifasico: true,
    });
    expect(lerNota("Elétrica P=0,7KW h=0,50m 220V - mono")).toMatchObject({
      altura: 500,
      potencia: 700,
      tensao: 220,
    });
    expect(lerNota("h=30cm").altura).toBe(300);
  });

  it("acha os pontos, liga a nota pela chamada e usa os dados nos pontos", () => {
    const u = fundo();
    // Camadas todas "desligadas" na conversão: o fundo mostra tudo (menos as de cota).
    expect(u.layers.every((l) => l.visible)).toBe(true);
    const occ = todasOcorrencias([], [u], ELETRICA_EXTERNA_VAZIA, cs, levels);
    expect(occ.map((o) => o.grupo)).toEqual([`blk:${TRI}`, `blk:${TRI}`]);
    expect(blocosNaoEletricos([u])).toBe(1); // a mesa; a base da cozinha é grande e não conta
    const [comNota, semNota] = occ;
    expect(comNota.nota).toMatchObject({
      altura: 500,
      potencia: 9000,
      tensao: 380,
      trifasico: true,
    });
    expect(semNota.nota).toBeUndefined();

    const grupos = gruposComContagem(occ, ELETRICA_EXTERNA_VAZIA, (n) =>
      sugerirElemento(n),
    );
    expect(grupos).toHaveLength(1);
    expect(grupos[0]).toMatchObject({
      nome: TRI,
      n: 2,
      componentId: "tomada-industrial",
    });
    const estado: EletricaExterna = { grupos, vinculos: {} };
    const plano = planejarExternos(
      occ,
      estado,
      grupos,
      (id) => COMPONENT_BY_ID[id],
      levels,
      cs,
      () => [],
    );
    const h = new Map(plano.planos.map((p) => [p.ocorrencia.key, p.height]));
    expect(h.get(comNota.key)).toBe(500);
    expect(h.get(semNota.key)).toBe(
      COMPONENT_BY_ID["tomada-industrial"].defaultHeight,
    );
    const { pontos } = criarPontosExternos(plano.planos, []);
    const p = pontos.find((x) => x.params["Origem externa"] === comNota.key)!;
    expect(p.params["Potência"]).toBe(9000);
    expect(p.params["Tensão"]).toBe(380);
    expect(p.params["Polos"]).toBe("3P+N+T");
  });

  it("mostra os blocos não elétricos quando pedido", () => {
    const u = fundo();
    const occ = todasOcorrencias([], [u], ELETRICA_EXTERNA_VAZIA, cs, levels, {
      todosBlocos: true,
    });
    expect(new Set(occ.map((o) => o.grupo))).toEqual(
      new Set([`blk:${TRI}`, `blk:${MESA}`]),
    );
  });
});
