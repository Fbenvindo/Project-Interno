import { describe, expect, it } from "vitest";
import {
  trayBars,
  trayBendRadius,
  trayDescription,
  trayGauge,
  trayModelOf,
  TRAY_PARAM,
} from "../src/core/bandejamento";
import { newGuid } from "../src/core/points";
import {
  newRunId,
  runElements,
  runFittings,
  RUN_TYPE_BY_ID,
  type Run,
} from "../src/core/runs";
import { isTrayRun, trayModels } from "../src/core/tray3d";
import type { Vec3 } from "../src/core/types";

const tray = (
  typeId: string,
  params: Record<string, string> = {},
  w = 200,
  vertices: Vec3[] = [
    [0, 3, 0],
    [4, 3, 0],
    [4, 3, 4],
  ],
): Run => ({
  id: newRunId(),
  guid: newGuid(),
  typeId,
  tag: "T",
  size: { label: `${w}x100`, width: w, height: 100 },
  system: "",
  slope: 0,
  vertices,
  params,
});

describe("bandejamento (catálogo)", () => {
  it("padrões de mercado quando nada foi escolhido", () => {
    const m = trayModelOf(tray("eletrocalha"));
    expect(m).toMatchObject({
      line: "u",
      floor: "perfurada",
      finish: "pre-zincado",
      weight: "leve",
      bar: 3,
    });
    expect(trayModelOf(tray("perfilado")).bar).toBe(6);
    expect(trayModelOf(tray("leito")).flange).toBe("externa");
  });

  it("aceita o valor ou o texto exibido e ignora barras inexistentes", () => {
    const m = trayModelOf(
      tray("eletrocalha", {
        [TRAY_PARAM.line]: "Tipo C (com aba)",
        [TRAY_PARAM.floor]: "lisa",
        [TRAY_PARAM.bar]: "6",
      }),
    );
    expect(m.line).toBe("c");
    expect(m.floor).toBe("lisa");
    expect(m.bar).toBe(3);
    expect(trayModelOf(tray("perfilado", { [TRAY_PARAM.bar]: "3" })).bar).toBe(
      3,
    );
  });

  it("chapa pela série e largura", () => {
    const leve = trayModelOf(tray("eletrocalha"));
    expect(trayGauge(leve, 300)).toBe("#20");
    expect(trayGauge(leve, 400)).toBe("#18");
    expect(trayGauge({ ...leve, weight: "pesada" }, 100)).toBe("#16");
    expect(trayGauge(trayModelOf(tray("perfilado")), 38)).toBe("#18");
    expect(
      trayGauge(
        trayModelOf(tray("leito", { [TRAY_PARAM.weight]: "pesada" })),
        300,
      ),
    ).toBe("#14/16");
  });

  it("raio das curvas pela largura e direção", () => {
    expect(trayBendRadius("eletrocalha", 50)).toBe(120);
    expect(trayBendRadius("eletrocalha", 100)).toBe(135);
    expect(trayBendRadius("eletrocalha", 150)).toBe(125);
    expect(trayBendRadius("eletrocalha", 300)).toBe(195);
    expect(trayBendRadius("eletrocalha", 100, true)).toBe(125);
    expect(trayBendRadius("leito", 300)).toBe(300);
    expect(trayBendRadius("perfilado", 38)).toBeNull();
  });

  it("descrição para a lista de materiais", () => {
    expect(
      trayDescription(tray("eletrocalha", { [TRAY_PARAM.line]: "estrutural" })),
    ).toBe(
      "Eletrocalha estrutural virola 360° perfurada 200x100 mm, chapa #20, pré-zincado, barra 3 m",
    );
    expect(trayDescription(tray("leito"))).toContain(
      "Leito para cabos 200x100 mm, aba externa",
    );
  });

  it("leito é um tipo de bandeja", () => {
    expect(RUN_TYPE_BY_ID.leito).toBeTruthy();
    expect(isTrayRun(tray("leito"))).toBe(true);
  });

  it("3D de todas as linhas: fundo liso sem furos e leito sem fundo", () => {
    const tris = (r: Run) => {
      const pcs = trayModels([r]).pieces.get(r.id) ?? [];
      expect(pcs.length).toBeGreaterThan(0);
      return pcs.reduce((s, p) => s + p.mesh.indices.length / 3, 0);
    };
    const u = tris(tray("eletrocalha"));
    const lisa = tris(tray("eletrocalha", { [TRAY_PARAM.floor]: "lisa" }));
    const c = tris(tray("eletrocalha", { [TRAY_PARAM.line]: "c" }));
    const est = tris(tray("eletrocalha", { [TRAY_PARAM.line]: "estrutural" }));
    const leito = tris(tray("leito"));
    expect(lisa).toBeLessThan(u);
    expect(c).toBeGreaterThan(u);
    expect(est).toBeGreaterThan(c);
    expect(leito).toBeGreaterThan(0);
    expect(tris(tray("perfilado", {}, 38))).toBeGreaterThan(0);
  });

  describe("conexões com os nomes do catálogo", () => {
    const labels = (runs: Run[]) =>
      runFittings(runs)
        .filter((f) => !f.secondary)
        .map((f) => f.label);
    const at = (
      typeId: string,
      v: Vec3[],
      size = "200x100",
      params: Record<string, string> = {},
    ) => {
      const r = tray(typeId, params, 200, v);
      r.size = RUN_TYPE_BY_ID[typeId].sizes.find((s) => s.label === size)!;
      return r;
    };

    it("curvas horizontais e verticais (interna na subida, externa na descida)", () => {
      expect(
        labels([
          at("eletrocalha", [
            [0, 3, 0],
            [2, 3, 0],
            [2, 3, 2],
          ]),
        ]),
      ).toContain("Curva horizontal 90° perfurada");
      expect(
        labels([
          at(
            "eletrocalha",
            [
              [0, 3, 0],
              [2, 3, 0],
              [3, 3, 1],
            ],
            "200x100",
            { [TRAY_PARAM.floor]: "lisa" },
          ),
        ]),
      ).toContain("Curva horizontal 45° lisa");
      expect(
        labels([
          at("eletrocalha", [
            [0, 3, 0],
            [2, 3, 0],
            [2, 5, 0],
          ]),
        ]),
      ).toContain("Curva vertical interna 90° perfurada");
      expect(
        labels([
          at("eletrocalha", [
            [0, 3, 0],
            [2, 3, 0],
            [2, 1, 0],
          ]),
        ]),
      ).toContain("Curva vertical externa 90° perfurada");
      expect(
        labels([
          at("eletrocalha", [
            [0, 5, 0],
            [0, 3, 0],
            [2, 3, 0],
          ]),
        ]),
      ).toContain("Curva vertical interna 90° perfurada");
    });

    it("tês, cruzeta contada uma vez e junções do perfilado", () => {
      const host = at("eletrocalha", [
        [0, 3, 0],
        [4, 3, 0],
      ]);
      expect(
        labels([
          host,
          at("eletrocalha", [
            [2, 3, 0],
            [2, 3, 2],
          ]),
        ]),
      ).toContain("Tê horizontal 90° perfurado");
      expect(
        labels([
          host,
          at("eletrocalha", [
            [2, 3, 0],
            [2, 5, 0],
          ]),
        ]),
      ).toContain("Tê vertical de subida perfurado");
      expect(
        labels([
          host,
          at("eletrocalha", [
            [2, 3, 0],
            [2, 1, 0],
          ]),
        ]),
      ).toContain("Tê vertical de descida perfurado");
      const riser = at("eletrocalha", [
        [0, 0, 0],
        [0, 4, 0],
      ]);
      expect(
        labels([
          riser,
          at("eletrocalha", [
            [0, 2, 0],
            [2, 2, 0],
          ]),
        ]),
      ).toContain("Tê vertical de derivação perfurado");
      const cross = [
        host,
        at("eletrocalha", [
          [2, 3, 0],
          [2, 3, 2],
        ]),
        at("eletrocalha", [
          [2, 3, 0],
          [2, 3, -2],
        ]),
      ];
      const l = labels(cross);
      expect(l.filter((x) => x.startsWith("Cruzeta"))).toEqual([
        "Cruzeta horizontal 90° perfurada",
      ]);
      expect(
        runElements(cross, []).filter((e) =>
          e.objectType?.startsWith("Cruzeta"),
        ),
      ).toHaveLength(1);
      const ph = at(
        "perfilado",
        [
          [0, 3, 0],
          [4, 3, 0],
        ],
        "38x38",
      );
      expect(
        labels([
          ph,
          at(
            "perfilado",
            [
              [2, 3, 0],
              [2, 3, 2],
            ],
            "38x38",
          ),
        ]),
      ).toContain("Junção em T");
    });

    it("redução entre larguras diferentes e terminal na ponta livre", () => {
      const a = at(
        "eletrocalha",
        [
          [0, 3, 0],
          [3, 3, 0],
        ],
        "300x100",
      );
      const b = at(
        "eletrocalha",
        [
          [3, 3, 0],
          [6, 3, 0],
        ],
        "100x100",
      );
      const fs = runFittings([a, b]);
      const red = fs.find((f) => f.kind === "reducao")!;
      expect(red.runId).toBe(b.id);
      expect(red.label).toBe("Redução concêntrica perfurada");
      expect(red.size.label).toBe("300x100 → 100x100");
      expect(fs.filter((f) => f.kind === "terminal")).toHaveLength(2);
      expect(fs.find((f) => f.kind === "terminal")!.label).toBe(
        "Terminal de fechamento",
      );
      // Mesma largura: emenda simples, sem peça.
      expect(
        runFittings([
          a,
          at(
            "eletrocalha",
            [
              [3, 3, 0],
              [6, 3, 0],
            ],
            "300x100",
          ),
        ]).some((f) => f.kind === "reducao"),
      ).toBe(false);
      // 3D: redução e terminais desenhados (nenhuma conexão sobra como caixa genérica).
      const m = trayModels([a, b]);
      for (const f of fs)
        expect(m.handled.has(`${f.runId}:${f.index}`)).toBe(true);
    });

    it("barras e junções simples pelo comprimento", () => {
      expect(trayBars(tray("eletrocalha"), 7)).toEqual({ bars: 3, joints: 2 });
      expect(trayBars(tray("perfilado"), 7)).toEqual({ bars: 2, joints: 1 });
      expect(trayBars(tray("eletrocalha"), 3)).toEqual({ bars: 1, joints: 0 });
    });
  });
});
