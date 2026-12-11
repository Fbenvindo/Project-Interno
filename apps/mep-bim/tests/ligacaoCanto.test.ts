import { describe, expect, it } from "vitest";
import { cornerWallLink, routePoints } from "../src/core/conduits";
import { defaultAssembly } from "../src/core/devices";
import { COMPONENT_BY_ID } from "../src/core/library";
import { newGuid, newPointId, type PlacedPoint } from "../src/core/points";
import type { Vec3 } from "../src/core/types";

const tomada = (position: Vec3, rotation: number): PlacedPoint =>
  ({ id: newPointId(), guid: newGuid(), componentId: "tomada-baixa", tag: "T", position, rotation, height: 300, refLevel: 0, storey: "T", system: "", params: {}, assembly: defaultAssembly(COMPONENT_BY_ID["tomada-baixa"])! }) as PlacedPoint;

describe("tomadas na mesma altura em paredes de canto", () => {
  // Parede x = 0 (normal +x) e parede z = 0 (normal +z), canto na origem.
  const a = tomada([0.005, 0.3, 2], Math.PI / 2);
  const b = tomada([2, 0.3, 0.005], 0);

  it("liga pela parede até o canto, sem subir ao teto", () => {
    const link = cornerWallLink(a, b)!;
    expect(link).not.toBeNull();
    expect(link.mode).toBe("alvenaria");
    expect(link.vertices).toHaveLength(3);
    for (const v of link.vertices) expect(v[1]).toBeCloseTo(0.3, 6);
    const corner = link.vertices[1];
    expect(Math.abs(corner[0])).toBeLessThan(0.1);
    expect(Math.abs(corner[2])).toBeLessThan(0.1);
  });

  it("no traçado em cadeia, a segunda tomada é ligada pelo canto", () => {
    const routes = routePoints([a, b], [0, 2.8, 5], 2.8, "cadeia");
    const toB = routes[1];
    expect(Math.max(...toB.vertices.map((v) => v[1]))).toBeLessThan(0.31);
  });

  it("alturas diferentes ou paredes paralelas: não liga", () => {
    expect(cornerWallLink(a, tomada([2, 1.1, 0.005], 0))).toBeNull();
    expect(cornerWallLink(a, tomada([0.005, 0.3, 4], Math.PI / 2))).toBeNull();
  });
});
