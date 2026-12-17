import { describe, expect, it } from "vitest";
import {
  trayBendRadius,
  trayDescription,
  trayGauge,
  trayModelOf,
  TRAY_PARAM,
} from "../src/core/bandejamento";
import { newGuid } from "../src/core/points";
import { newRunId, RUN_TYPE_BY_ID, type Run } from "../src/core/runs";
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
});
