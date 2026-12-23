// CFD: caso OpenFOAM gerado a partir do ambiente (paredes internas/externas, aberturas, terminais e obstáculos).
import { describe, expect, it } from "vitest";
import {
  gerarCasoOpenFOAM,
  setorDaNormal,
  trechosInternos,
  zipArquivos,
  type EntradaCfd,
  type TerminalAr,
} from "../src/core/cfd/openfoam";
import type { Space } from "../src/core/spaces";

const sala = (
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

function entradaExemplo(): EntradaCfd {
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

describe("CFD / OpenFOAM", () => {
  it("separa paredes internas pelos vizinhos e orienta as externas", () => {
    expect(trechosInternos([6, 0], [6, 5], [sala("B", 6.15, 0, 4, 5)])).toEqual(
      [[0, 5]],
    );
    expect(trechosInternos([6, 0], [6, 5], [sala("B", 6.15, 2, 4, 1)])).toEqual(
      [[2, 3]],
    );
    expect(trechosInternos([0, 0], [6, 0], [sala("B", 6.15, 0, 4, 5)])).toEqual(
      [],
    );
    expect(setorDaNormal([0, 1], 0)).toBe("N");
    expect(setorDaNormal([1, 0], 0)).toBe("L");
    expect(setorDaNormal([0, -1], 0)).toBe("S");
    // Norte verdadeiro girado 90° no sentido anti-horário: aponta para −X do projeto.
    expect(setorDaNormal([-1, 0], 90)).toBe("N");
    expect(setorDaNormal([0, 1], 90)).toBe("L");
  });

  it("gera os patches com as vazões e condições do projeto", () => {
    const { arquivos, resumo } = gerarCasoOpenFOAM(entradaExemplo(), {
      pessoas: 4,
      equipamentos: 300,
    });
    const nomes = resumo.patches.map((p) => p.nome);
    expect(nomes).toContain("parede_interna");
    expect(nomes).toContain("parede_externa_S");
    expect(nomes).toContain("parede_externa_N");
    expect(nomes).toContain("parede_externa_O");
    expect(nomes).not.toContain("parede_externa_L");
    expect(nomes).toContain("piso_solo");
    expect(nomes).toContain("teto_interno");
    expect(nomes).toContain("janela_1_S");
    expect(nomes).toContain("porta_1_interna");
    expect(nomes).toContain("obstaculos");
    // Difusor 4 vias = 4 faixas; grelha; hi-wall com insuflamento, retorno e gabinete.
    expect(nomes.filter((n) => /^insuflamento_1[a-d]$/.test(n))).toHaveLength(
      4,
    );
    expect(nomes).toContain("retorno_2");
    expect(nomes).toEqual(
      expect.arrayContaining(["insuflamento_3", "retorno_3", "evaporadora_3"]),
    );
    expect(resumo.terminais).toHaveLength(3);
    expect(resumo.vazao_insuflamento_m3h).toBeCloseTo(1100, 6);
    expect(resumo.carga_w).toBe(580);
    // Dados para trazer o resultado de volta ao projeto.
    const meta = JSON.parse(arquivos["smarteasybim.json"]);
    expect(meta.versao).toBe(1);
    expect(meta.tamanho[2]).toBeCloseTo(2.8);
    expect(arquivos.Allrun).toContain("writeCellCentres writeCellVolumes");
    // Arquivos do caso.
    for (const f of [
      "Allrun",
      "system/snappyHexMeshDict",
      "system/topoSetDict",
      "0.orig/U",
      "0.orig/T",
      "constant/fvOptions",
      "constant/triSurface/ambiente.stl",
      "smarteasybim.json",
    ])
      expect(arquivos[f]).toBeTruthy();
    expect(arquivos["constant/fvOptions"]).toContain("h           (580 0)");
    expect(arquivos["0.orig/T"]).toContain("externalWallHeatFluxTemperature");
    // Faixa do difusor: a vazão (componente normal × área) bate com 500/4 m³/h.
    const u =
      /insuflamento_1a\s*\{[^}]*uniform \(([-\d.e]+) ([-\d.e]+) ([-\d.e]+)\)/.exec(
        arquivos["0.orig/U"],
      )!;
    const area = resumo.patches.find(
      (p) => p.nome === "insuflamento_1a",
    )!.area_m2;
    expect(-Number(u[3]) * area * 3600).toBeCloseTo(125, 3);
    // Região do STL para cada parede/obstáculo/evaporadora.
    expect(arquivos["constant/triSurface/ambiente.stl"]).toContain(
      "solid evaporadora_3",
    );
  });

  it("sem saída de ar usa a porta interna; sem porta, desliga o insuflamento", () => {
    const e = entradaExemplo();
    e.terminais = [e.terminais[0]];
    let r = gerarCasoOpenFOAM(e).resumo;
    expect(r.patches.find((p) => p.nome === "porta_1_interna")!.tipo).toBe(
      "saida",
    );
    e.portas = [];
    r = gerarCasoOpenFOAM(e).resumo;
    expect(r.vazao_insuflamento_m3h).toBe(0);
    expect(r.avisos.join(" ")).toMatch(/nenhuma saída/);
  });

  it("terminal sem vazão usa as renovações de ar", () => {
    const e = entradaExemplo();
    e.terminais = [{ ...e.terminais[0], vazao: null }, e.terminais[1]];
    const r = gerarCasoOpenFOAM(e, { trocasHora: 6 }).resumo;
    expect(r.vazao_insuflamento_m3h).toBeCloseTo(6 * 6 * 5 * 2.8, 6);
  });

  it("zip com Allrun executável", () => {
    const z = zipArquivos(
      { Allrun: "#!/bin/sh\n", "README.md": "ç" },
      "caso_x",
    );
    expect(z[0]).toBe(0x50);
    expect(z[1]).toBe(0x4b);
    const txt = new TextDecoder().decode(z);
    expect(txt).toContain("caso_x/Allrun");
  });
});
