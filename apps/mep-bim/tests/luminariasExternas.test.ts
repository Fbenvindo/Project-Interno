// Luminárias de arquivos externos (IFC e blocos de DWG): reconhecimento, tipo do app sugerido,
// potência (tabela, atributo, nome), teto no forro do modelo e rotação das lineares.
import { describe, expect, it } from "vitest";
import { readDxf } from "../src/core/dxf/readDxf";
import { underlayFromDxf, type Underlay } from "../src/core/dxf/underlay";
import {
  criarPontosExternos,
  ehPontoEletricoIfc,
  ELETRICA_EXTERNA_VAZIA,
  gruposComContagem,
  ocorrenciasIfc,
  planejarExternos,
  potenciaDoNome,
  potenciaDosAtributos,
  sugerirElemento,
  todasOcorrencias,
  type EletricaExterna,
} from "../src/core/eletricaExterna";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";
import type { ElementInfo } from "../src/core/types";

const line = (a: number[], b: number[]) =>
  `0\nLINE\n8\n0\n10\n${a[0]}\n20\n${a[1]}\n30\n0\n11\n${b[0]}\n21\n${b[1]}\n31\n0\n`;
const block = (name: string, body: string) =>
  `0\nBLOCK\n8\n0\n2\n${name}\n70\n0\n10\n0\n20\n0\n30\n0\n3\n${name}\n${body}0\nENDBLK\n8\n0\n`;
const insert = (
  name: string,
  x: number,
  y: number,
  ang = 0,
  attribs: Record<string, string> = {},
) => {
  const a = Object.entries(attribs);
  return (
    `0\nINSERT\n8\nILUM\n${a.length ? "66\n1\n" : ""}2\n${name}\n10\n${x}\n20\n${y}\n30\n0\n50\n${ang}\n` +
    a
      .map(
        ([k, v]) =>
          `0\nATTRIB\n8\nILUM\n10\n${x}\n20\n${y}\n30\n0\n40\n0.05\n1\n${v}\n2\n${k}\n70\n1\n`,
      )
      .join("") +
    (a.length ? "0\nSEQEND\n" : "")
  );
};

function dxf(): string {
  // Downlight (quadrado de 0,2 m) e linear (1,2 × 0,1 m).
  const down =
    line([-0.1, -0.1], [0.1, -0.1]) +
    line([0.1, -0.1], [0.1, 0.1]) +
    line([0.1, 0.1], [-0.1, 0.1]) +
    line([-0.1, 0.1], [-0.1, -0.1]);
  const lin =
    line([-0.6, -0.05], [0.6, -0.05]) +
    line([0.6, -0.05], [0.6, 0.05]) +
    line([0.6, 0.05], [-0.6, 0.05]) +
    line([-0.6, 0.05], [-0.6, -0.05]);
  const blocks =
    block("LUM_DOWNLIGHT_12W", down) + block("LUM_PERFIL_LINEAR", lin);
  const ents =
    insert("LUM_DOWNLIGHT_12W", 2, 2) +
    insert("LUM_DOWNLIGHT_12W", 4, 2, 0, { POT: "15" }) +
    insert("LUM_PERFIL_LINEAR", 6, 3, 90);
  return (
    `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n` +
    `0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n` +
    `0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`
  );
}

const fundo = (): Underlay => ({
  ...underlayFromDxf(readDxf(dxf()), {
    name: "luminotecnica.dxf",
    storey: "Térreo",
    unitToM: 1,
  }),
  id: "u1",
});
const cs = new CoordinateSystem();
const levels = [{ name: "Térreo", level: 0 }];
/** Forro a 2,70 m em todo o pavimento. */
const teto = () => 2.7;

describe("luminárias externas", () => {
  it("reconhece luminárias e sugere o elemento do app", () => {
    const e = (ifcType: string, name: string) => ({
      ifcType,
      name,
      objectType: null,
      typeObjectName: name,
    });
    expect(ehPontoEletricoIfc(e("IFCLIGHTFIXTURE", "Spot"))).toBe(true);
    expect(
      ehPontoEletricoIfc(e("IFCBUILDINGELEMENTPROXY", "Luminária pendente")),
    ).toBe(true);
    expect(ehPontoEletricoIfc(e("IFCBUILDINGELEMENTPROXY", "Pilar"))).toBe(
      false,
    );
    expect(sugerirElemento("Luminária · Painel LED 600x600 40W")).toBe(
      "lum-embutir-6060",
    );
    expect(sugerirElemento("LUM_PERFIL_LINEAR")).toBe("lum-linear-1200");
    expect(sugerirElemento("Arandela externa")).toBe("arandela");
    expect(sugerirElemento("Bloco autônomo de emergência")).toBe("emergencia");
    expect(sugerirElemento("Downlight 12W")).toBe("lum-sobrepor-300");
    expect(sugerirElemento("ifc:IFCLIGHTFIXTURE|Tipo A")).toBe(
      "lum-sobrepor-300",
    );
    // Interruptor e quadro continuam como antes.
    expect(sugerirElemento("Interruptor de luz")).toBe("interruptor-simples");
    expect(sugerirElemento("Quadro de distribuição QDL")).toBe(
      "quadro-distribuicao",
    );
  });

  it("lê a potência do nome e dos atributos", () => {
    expect(potenciaDoNome("Downlight LED 12W")).toBe(12);
    expect(potenciaDoNome("Painel 40 W")).toBe(40);
    expect(potenciaDoNome("Refletor 1,5kW")).toBe(1500);
    expect(potenciaDoNome("Spot")).toBeNull();
    expect(potenciaDosAtributos({ POT: "15" })).toBe(15);
    expect(potenciaDosAtributos({ POTENCIA: "18 W" })).toBe(18);
    expect(potenciaDosAtributos({ ALTURA: "2,20" })).toBeNull();
  });

  it("põe as luminárias de bloco no forro, com potência e rotação", () => {
    const u = fundo();
    const occ = todasOcorrencias([], [u], ELETRICA_EXTERNA_VAZIA, cs, levels);
    expect(occ).toHaveLength(3);
    const grupos = gruposComContagem(occ, ELETRICA_EXTERNA_VAZIA, (n) =>
      sugerirElemento(n),
    );
    expect(
      Object.fromEntries(grupos.map((g) => [g.key, g.componentId])),
    ).toEqual({
      "blk:LUM_DOWNLIGHT_12W": "lum-sobrepor-300",
      "blk:LUM_PERFIL_LINEAR": "lum-linear-1200",
    });
    const estado: EletricaExterna = { grupos, vinculos: {} };
    const plano = (g = grupos) =>
      planejarExternos(
        occ,
        { ...estado, grupos: g },
        g,
        (id) => COMPONENT_BY_ID[id],
        levels,
        cs,
        () => [],
        teto,
      ).planos;
    const planos = plano();
    const down = COMPONENT_BY_ID["lum-sobrepor-300"];
    for (const p of planos) {
      expect(p.refLevel).toBe(2.7);
      expect(p.ceiling?.ref).toBe("forro");
    }
    const sorted = [...planos].sort(
      (a, b) => a.ocorrencia.centro[0] - b.ocorrencia.centro[0],
    );
    expect(sorted[0].position[1]).toBeCloseTo(2.7 - down.size[2] / 2000, 6);
    // Potência: do nome (12 W) e do atributo POT (15 W).
    expect(sorted.map((p) => p.potencia)).toEqual([12, 15, undefined]);
    // A linear girada 90° no DWG fica girada em relação às outras.
    expect(
      Math.abs(Math.sin(sorted[2].rotation - sorted[0].rotation)),
    ).toBeCloseTo(1, 3);
    const { pontos } = criarPontosExternos(planos, []);
    const byKey = new Map(pontos.map((p) => [p.params["Origem externa"], p]));
    expect(byKey.get(sorted[0].ocorrencia.key)?.params["Potência"]).toBe(12);
    expect(byKey.get(sorted[0].ocorrencia.key)?.ceiling?.ref).toBe("forro");

    // Potência e afastamento da tabela valem para o grupo todo.
    const g2 = grupos.map((g) =>
      g.key === "blk:LUM_DOWNLIGHT_12W"
        ? { ...g, potencia: 9, altura: 300 }
        : g,
    );
    const p2 = plano(g2).filter(
      (p) => p.ocorrencia.grupo === "blk:LUM_DOWNLIGHT_12W",
    );
    expect(p2.map((p) => p.potencia)).toEqual([9, 9]);
    expect(p2[0].height).toBe(300);
    expect(p2[0].position[1]).toBeCloseTo(2.7 - 0.3 - down.size[2] / 2000, 6);
  });

  it("luminária do IFC: altura abaixo do forro e eixo das lineares", () => {
    const el = {
      expressID: 7,
      globalId: "L-IFC-1",
      ifcType: "IFCLIGHTFIXTURE",
      name: "Linear 36W",
      objectType: null,
      predefinedType: null,
      typeObjectName: "Linear 36W",
      storey: "Térreo",
      systems: [],
      discipline: "eletrica",
      category: "terminal",
      // 1,2 m ao longo de z (cena), pendurada 0,5 m abaixo do forro de 2,70 m.
      bbox: { min: [1.9, 2.14, -3.6], max: [2.1, 2.2, -2.4] },
      length: null,
      size: null,
    } as unknown as ElementInfo;
    const occ = ocorrenciasIfc([el], cs, levels);
    expect(occ).toHaveLength(1);
    expect(Math.abs(Math.sin(occ[0].rot))).toBeCloseTo(1, 3);
    const grupos = gruposComContagem(occ, ELETRICA_EXTERNA_VAZIA, (n) =>
      sugerirElemento(n),
    );
    expect(grupos[0].componentId).toBe("lum-linear-1200");
    const [p] = planejarExternos(
      occ,
      { grupos, vinculos: {} },
      grupos,
      (id) => COMPONENT_BY_ID[id],
      levels,
      cs,
      () => [],
      teto,
    ).planos;
    expect(p.height).toBe(500);
    expect(p.potencia).toBe(36);
  });
});
