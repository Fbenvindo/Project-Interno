import { describe, expect, it } from "vitest";
import {
  HVAC_FAMILIES,
  HVAC_PARAM,
  hvacModel,
  hvacSize,
} from "../src/core/hvac";
import { hvacMesh } from "../src/core/hvac3d";
import { COMPONENT_BY_ID } from "../src/core/library";
import {
  pointSize,
  resizedPosition,
  sizedDef,
  type PlacedPoint,
} from "../src/core/points";
import { elevationFor } from "../src/core/placement";

/** Caixa envolvente da malha (mm). */
function bounds(p: Float32Array) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[i + k]);
      max[k] = Math.max(max[k], p[i + k]);
    }
  return { min, max };
}

describe("equipamentos de climatização", () => {
  it("toda família está na biblioteca com o modelo como lista de escolha", () => {
    for (const f of HVAC_FAMILIES) {
      const def = COMPONENT_BY_ID[f.id];
      expect(def, f.id).toBeDefined();
      const p = def.params.find((x) => x.name === HVAC_PARAM.modelo)!;
      expect(p.options).toEqual(f.models.map((m) => m.label));
      expect(new Set(p.options).size).toBe(p.options!.length);
      expect(def.size).toEqual(hvacSize(f.id));
    }
  });

  it("tamanho do ponto segue o modelo escolhido (L × P × A do catálogo)", () => {
    const def = COMPONENT_BY_ID["chiller-agua"];
    const label = def.params[0].options!.find((o) =>
      o.startsWith("Carrier 30XW 1252"),
    )!;
    expect(pointSize({ params: { [HVAC_PARAM.modelo]: label } }, def)).toEqual([
      4730, 1156, 2051,
    ]);
    // Modelo desconhecido (arquivo antigo): o primeiro da família.
    expect(pointSize({ params: { [HVAC_PARAM.modelo]: "x" } }, def)).toEqual(
      def.size,
    );
    // Cassete: a caixa do ponto é o painel rente ao forro.
    expect(hvacSize("evaporadora-cassete")).toEqual([950, 950, 50]);
  });

  it("malha centrada na caixa do ponto (y) e com a largura do catálogo", () => {
    for (const f of HVAC_FAMILIES)
      for (const md of f.models) {
        const mesh = hvacMesh(f.id, { [HVAC_PARAM.modelo]: md.label })!;
        expect(mesh.indices.length, md.label).toBeGreaterThan(0);
        const b = bounds(mesh.positions);
        const [w, , h] = hvacSize(f.id, { [HVAC_PARAM.modelo]: md.label })!;
        if (md.panel) {
          // Painel: de −t/2 a t/2 (com as grelhas logo abaixo); o corpo sobe acima do forro.
          expect(b.min[1]).toBeGreaterThanOrEqual(-h / 2 - 5);
          expect(b.max[1]).toBeGreaterThan(h / 2 + md.a - 1);
        } else {
          expect(b.min[1], md.label).toBeGreaterThanOrEqual(-h / 2 - 5);
          expect(b.min[1], md.label).toBeLessThanOrEqual(-h / 2 + 5);
        }
        // Largura: o gabinete ocupa a largura do catálogo (bocais e tubos podem passar).
        expect(b.max[0] - b.min[0], md.label).toBeGreaterThanOrEqual(w - 1);
      }
  });

  it("trocar o modelo mantém o equipamento apoiado na face", () => {
    const def = COMPONENT_BY_ID["torre-resfriamento"];
    const [small, big] = [def.params[0].options![0], def.params[0].options![2]];
    const a = hvacModel(def.id, { [HVAC_PARAM.modelo]: small })!;
    const b = hvacModel(def.id, { [HVAC_PARAM.modelo]: big })!;
    const p = { position: [0, a.a / 2000, 0], rotation: 0 } as Pick<
      PlacedPoint,
      "position" | "rotation"
    >;
    const q = resizedPosition(p, def, [a.l, a.p, a.a], [b.l, b.p, b.a]);
    expect(q[1] - b.a / 2000).toBeCloseTo(0); // base continua no piso
    // Cota recalculada pelo tamanho real do ponto, não pelo padrão da família.
    const pt = { params: { [HVAC_PARAM.modelo]: big } };
    expect(elevationFor(sizedDef(pt, def), 0, 0)).toBeCloseTo(b.a / 2000);
    // Teto: o topo fica no forro.
    const ev = COMPONENT_BY_ID["evaporadora-dutada"];
    const r = resizedPosition(
      { position: [0, 2.6 - 0.1225, 0], rotation: 0 },
      ev,
      [550, 800, 245],
      [1490, 1100, 470],
    );
    expect(r[1] + 0.235).toBeCloseTo(2.6);
  });
});
