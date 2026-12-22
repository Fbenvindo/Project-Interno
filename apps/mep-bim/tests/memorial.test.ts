// Memorial luminotécnico: páginas A4 em SVG com parâmetros, luminárias, resumo e mapa por ambiente.
import { describe, expect, it } from "vitest";
import {
  LUMINOTECNICA_PADRAO,
  prepararAmbiente,
  type FonteLuz,
} from "../src/core/luz/calculo";
import { lerIes } from "../src/core/luz/fotometria";
import { memorialSvg } from "../src/core/luz/memorial";
import {
  calcularLuzNatural,
  calcularRadiosidade,
} from "../src/core/luz/radiosidade";
import { calcularUgr } from "../src/core/luz/ugr";
import type { Space } from "../src/core/spaces";

const G = Array.from({ length: 37 }, (_, i) => i * 5);
const fot = lerIes(
  [
    "[LUMINAIRE] Painel <teste> & cia",
    "TILT=NONE",
    `1 -1 1 ${G.length} 1 1 2 0.6 0.6 0.05`,
    "1.0 1.0 36",
    G.join(" "),
    "0",
    G.map((g) =>
      (g < 90 ? 1200 * Math.cos((g * Math.PI) / 180) : 0).toFixed(3),
    ).join(" "),
  ].join("\n"),
  "painel.ies",
);
const sala = (id: string, nome: string, x0: number): Space => ({
  expressID: 1,
  globalId: id,
  number: id,
  name: nome,
  storey: null,
  polygon: [
    [x0, 0],
    [x0 + 6, 0],
    [x0 + 6, 5],
    [x0, 5],
  ],
  floorY: 0,
  topY: 2.8,
  area: 30,
});

describe("memorial", () => {
  it("gera capa com resumo e uma página por ambiente com luminárias", () => {
    const fontes: FonteLuz[] = [];
    for (const x of [1.5, 4.5])
      for (const y of [1.25, 3.75])
        fontes.push({
          id: -1,
          p: [x, y, 2.75],
          eixo: [1, 0],
          fot,
          storey: null,
        });
    const espacos = [sala("A", "Escritório", 0), sala("B", "Depósito", 6)];
    const ambientes = espacos.map((s) => {
      const r = calcularRadiosidade(s, fontes, LUMINOTECNICA_PADRAO, 0, [], {
        maxPatches: 200,
      });
      const dentro = prepararAmbiente(s, fontes, LUMINOTECNICA_PADRAO).dentro;
      return {
        r,
        fontes: dentro,
        ugr: r.luminarias ? calcularUgr(r, dentro, LUMINOTECNICA_PADRAO) : null,
      };
    });
    const pages = memorialSvg({
      projeto: "Edifício Exemplo",
      pavimento: "Térreo",
      data: "22/12/2026",
      cfg: LUMINOTECNICA_PADRAO,
      ambientes,
      tipos: [
        { label: "Painel 600×600", qtd: 4, fot },
        { label: "Arandela", qtd: 2, fot: null },
      ],
    });
    // Capa + só o escritório (o depósito não tem luminárias).
    expect(pages).toHaveLength(2);
    expect(
      pages.every((p) => p.startsWith("<svg") && p.includes('width="210mm"')),
    ).toBe(true);
    const capa = pages[0];
    expect(capa).toContain("Edifício Exemplo · Térreo");
    expect(capa).toContain("Painel &lt;teste&gt; &amp; cia");
    expect(capa).toContain("Sem arquivo fotométrico");
    expect(capa).toContain("A Escritório");
    expect(capa).toContain("B Depósito");
    expect(capa).toContain("Sem luminárias");
    const pag = pages[1];
    expect(pag).toContain("Escala 1:");
    expect(pag).toContain("UGR (máximo entre os observadores)");
    // Luminárias e observadores desenhados.
    expect((pag.match(/<circle/g) ?? []).length).toBeGreaterThanOrEqual(4);
    // SVG bem formado (tags balanceadas).
    const abre = (pag.match(/<svg/g) ?? []).length;
    expect(abre).toBe(1);
    expect(pag.endsWith("</svg>")).toBe(true);
  });
});

describe("memorial com luz natural", () => {
  it("acrescenta o resumo do FLD e o mapa dos ambientes com janela", () => {
    const espacos = [sala("A", "Dormitório", 0), sala("B", "Depósito", 6)];
    const janela = { min: [2, -0.15, 1], max: [4, -0.05, 2.2] } as const;
    const natural = espacos.map((s) =>
      calcularLuzNatural(
        s,
        LUMINOTECNICA_PADRAO,
        [{ min: [...janela.min], max: [...janela.max] }],
        0,
        [],
        { maxPatches: 150 },
      ),
    );
    const pages = memorialSvg({
      projeto: "Casa",
      pavimento: "Térreo",
      data: "22/12/2026",
      cfg: LUMINOTECNICA_PADRAO,
      ambientes: espacos.map((s) => ({
        r: calcularRadiosidade(s, [], LUMINOTECNICA_PADRAO, 0, [], {
          maxPatches: 100,
        }),
        ugr: null,
        fontes: [],
      })),
      tipos: [],
      natural,
    });
    // Capa + resumo da luz natural + mapa do dormitório (o depósito não tem janela).
    expect(pages).toHaveLength(3);
    expect(pages[1]).toContain("Luz natural");
    expect(pages[1]).toContain("NBR 15575");
    expect(pages[1]).toContain("não se aplica");
    expect(pages[2]).toContain("A Dormitório — luz natural");
    expect(pages[2]).toContain("FLD em %");
    expect(pages[2]).toContain("3/3");
  });
});
