import { describe, expect, it } from "vitest";
import { DEFAULT_INSTALL_SETTINGS } from "../src/core/conduits";
import { newGuid } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
import { trayModels } from "../src/core/tray3d";
import {
  codeKey,
  parseCodeTable,
  trayBom,
  withCodes,
} from "../src/core/trayBom";
import {
  SUPPORT_PARAM,
  supportStations,
  traySupports,
} from "../src/core/traySupports";
import type { Vec3 } from "../src/core/types";

const tray = (
  typeId: string,
  vertices: Vec3[],
  size?: string,
  params: Record<string, string> = {},
  install?: Run["install"],
): Run => {
  const t = RUN_TYPE_BY_ID[typeId];
  return {
    id: newRunId(),
    guid: newGuid(),
    typeId,
    tag: "T",
    size: t.sizes.find((s) => s.label === (size ?? t.defaultSize))!,
    system: "",
    slope: 0,
    vertices,
    params,
    install,
  };
};

describe("suportes automáticos", () => {
  it("estações: a 0,3 m das pontas e vão máximo", () => {
    expect(
      supportStations(6, 1.5).map((x) => Math.round(x * 100) / 100),
    ).toEqual([0.3, 1.65, 3, 4.35, 5.7]);
    expect(supportStations(0.5, 1.5)).toEqual([0.25]);
  });

  it("suspenso no teto: dois tirantes até a laje pelo afastamento; perfilado com um", () => {
    const r = tray(
      "eletrocalha",
      [
        [0, 2.8, 0],
        [6, 2.8, 0],
      ],
      "300x100",
      {},
      { mode: "laje-aparente" },
    );
    const s = traySupports([r]);
    expect(s).toHaveLength(5);
    expect(
      s.every(
        (x) => x.kind === "suspenso" && x.rods === 2 && x.rodSize === '3/8"',
      ),
    ).toBe(true);
    expect(s[0].rod).toBeCloseTo(
      DEFAULT_INSTALL_SETTINGS.lajeAparente.afastamento / 1000 + 0.05,
      3,
    );
    const p = tray("perfilado", [
      [0, 2.8, 0],
      [3, 2.8, 0],
    ]);
    expect(
      traySupports([p]).every(
        (x) => x.rods === 1 && x.rodSize === '1/4"' && x.estimated,
      ),
    ).toBe(true);
    // Laje conhecida: tirante da face de cima da bandeja até ela.
    const lj = traySupports([r], { ceilingAt: () => 3.5 });
    expect(lj[0].rod).toBeCloseTo(3.5 - 2.85 + 0.05, 3);
  });

  it("mão-francesa, vertical, vão escolhido e sem suportes", () => {
    const r = tray(
      "leito",
      [
        [0, 3, 0],
        [4, 3, 0],
        [4, 0, 0],
      ],
      "300x100",
      { [SUPPORT_PARAM.fixing]: "mao-francesa" },
    );
    const s = traySupports([r]);
    expect(s.filter((x) => x.kind === "mao-francesa")).toHaveLength(3); // leito: vão de 2 m
    expect(s.filter((x) => x.kind === "vertical").length).toBeGreaterThan(0);
    const v = tray(
      "eletrocalha",
      [
        [0, 3, 0],
        [6, 3, 0],
      ],
      undefined,
      { [SUPPORT_PARAM.spacing]: "1" },
    );
    expect(traySupports([v])).toHaveLength(7);
    expect(
      traySupports([
        tray(
          "eletrocalha",
          [
            [0, 3, 0],
            [6, 3, 0],
          ],
          undefined,
          { [SUPPORT_PARAM.fixing]: "nenhuma" },
        ),
      ]),
    ).toHaveLength(0);
  });

  it("3D: os suportes entram na peça reta", () => {
    const a = tray("eletrocalha", [
      [0, 3, 0],
      [6, 3, 0],
    ]);
    const b = {
      ...a,
      id: newRunId(),
      params: { [SUPPORT_PARAM.fixing]: "nenhuma" },
    };
    const tri = (r: Run) =>
      trayModels([r])
        .pieces.get(r.id)!
        .find((p) => p.kind === "reta")!.mesh.indices.length;
    expect(tri(a)).toBeGreaterThan(tri(b));
  });
});

describe("lista de materiais do bandejamento", () => {
  const a = tray(
    "eletrocalha",
    [
      [0, 3, 0],
      [7, 3, 0],
      [7, 3, 3],
    ],
    "200x100",
    {},
    { mode: "laje-aparente" },
  );
  const b = tray(
    "eletrocalha",
    [
      [3, 3, 0],
      [3, 3, -2],
    ],
    "100x100",
    {},
    { mode: "laje-aparente" },
  );
  const bom = trayBom([a, b]);
  const q = (re: RegExp) =>
    bom.filter((l) => re.test(l.description)).reduce((s, l) => s + l.qty, 0);

  it("barras, conexões, junções, suportes e fixação", () => {
    // 7 m (3 barras) + 3 m (1 barra) na 200x100; 2 m (1 barra) na 100x100.
    expect(
      bom.find(
        (l) => l.group === "Bandejas" && l.description.includes("200x100"),
      )!.qty,
    ).toBe(4);
    expect(q(/^Curva horizontal 90° perfurada 200x100/)).toBe(1);
    expect(q(/^Tê horizontal 90° perfurado 200x100/)).toBe(1);
    expect(q(/^Terminal de fechamento/)).toBe(3);
    // Emendas: 2 entre barras dos 7 m + bocas (curva 2 + tê 3) = 7 emendas × 2 junções.
    expect(q(/^Junção simples 8 furos/)).toBe(14);
    expect(q(/^Parafuso lentilha/)).toBe(7 * 16 + 3 * 4);
    expect(q(/^Suporte para suspensão tipo U 200/)).toBeGreaterThan(0);
    const rods = bom.find((l) =>
      l.description.startsWith('Vergalhão rosca total 1/4"'),
    )!;
    expect(rods.unit).toBe("m");
    expect(q(/^Chumbador CB 1\/4"/)).toBe(q(/^Suporte para suspensão/) * 2);
  });

  it("tabela de códigos: CSV com ; ou , e chave sem acentos/caixa", () => {
    const desc = bom.find((l) => l.group === "Conexões")!.description;
    const csv = `\uFEFFDescrição;Código;Preço\n"${desc.toUpperCase()}";EX-001;"1.234,50"\nItem sem uso;X;1\n`;
    const t = parseCodeTable(csv);
    expect(t.count).toBe(2);
    const coded = withCodes(bom, t.table).find((l) => l.description === desc)!;
    expect(coded.code).toBe("EX-001");
    expect(coded.price).toBeCloseTo(1234.5, 2);
    expect(parseCodeTable("Nome,Valor\nx,1").error).toBeTruthy();
    expect(codeKey("Curva  Horizontal 90° PERFURADA")).toBe(
      "curva horizontal 90° perfurada",
    );
  });
});
