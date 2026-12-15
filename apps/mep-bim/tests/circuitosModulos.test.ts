import { describe, expect, it } from "vitest";
import {
  assemblyCircuitLabels,
  hasModuleWiring,
  moduleCircuitLabel,
  nextSwitchOrder,
  normalizeAssembly,
  type DeviceAssembly,
} from "../src/core/devices";
import { DISCIPLINES } from "../src/core/disciplines";
import { COMPONENT_BY_ID } from "../src/core/library";
import { CoordinateSystem } from "../src/core/math";
import { buildPlan } from "../src/core/plan/build";
import {
  defaultParams,
  deserializePoints,
  serializePoints,
  type PlacedPoint,
} from "../src/core/points";

const cs = new CoordinateSystem();

function point(
  componentId: string,
  position: [number, number, number],
  params: Record<string, string | number>,
  assembly?: DeviceAssembly,
): PlacedPoint {
  const def = COMPONENT_BY_ID[componentId];
  return {
    id: Math.floor(Math.random() * -1e9),
    guid: "g" + componentId,
    componentId,
    tag: def.tagPrefix + "1",
    position,
    rotation: 0,
    height: def.defaultHeight,
    refLevel: 0,
    storey: "Térreo",
    system: def.system,
    params: { ...defaultParams(def), ...params },
    ...(assembly ? { assembly } : {}),
  };
}

/** Caixa 4×2 com interruptor simples e paralelo da luminária do circuito 1 (comandos a e b). */
const conjunto: DeviceAssembly = {
  install: "embutida",
  box: "4x2",
  modules: ["int-simples", "int-paralelo"],
  wiring: [
    { circuit: "1", command: "a" },
    { circuit: "1", command: "b", order: 1 },
  ],
};

describe("circuito por módulo", () => {
  it("identifica tomadas pelo circuito e interruptores pelo circuito, comando e ordem", () => {
    expect(moduleCircuitLabel("tomada-10a", { circuit: "3" })).toBe("3");
    expect(moduleCircuitLabel("tomada-10a", null, "4")).toBe("4"); // sem circuito próprio: o do ponto
    expect(
      moduleCircuitLabel("int-simples", { circuit: "1", command: "a" }),
    ).toBe("1a");
    expect(
      moduleCircuitLabel("int-paralelo", {
        circuit: "1",
        command: "b",
        order: 1,
      }),
    ).toBe("1b1");
    expect(
      moduleCircuitLabel("int-intermediario", { command: "b", order: 2 }, "1"),
    ).toBe("1b2");
    // A ordem só vale para paralelo e intermediário
    expect(
      moduleCircuitLabel("int-simples", {
        circuit: "1",
        command: "a",
        order: 3,
      }),
    ).toBe("1a");
    expect(assemblyCircuitLabels(conjunto)).toEqual(["1a", "1b1"]);
    expect(hasModuleWiring(conjunto)).toBe(true);
    expect(hasModuleWiring({ ...conjunto, wiring: undefined })).toBe(false);
  });

  it("junta as caixas adicionais sem repetir", () => {
    const a: DeviceAssembly = {
      install: "embutida",
      box: "4x2",
      modules: ["tomada-10a", "tomada-10a"],
      wiring: [{ circuit: "3" }, { circuit: "3" }],
      extra: [
        {
          box: "4x2",
          modules: ["int-simples"],
          height: 1100,
          wiring: [{ circuit: "1", command: "a" }],
        },
      ],
    };
    expect(assemblyCircuitLabels(a)).toEqual(["3", "1a"]);
  });

  it("sugere a próxima ordem do comando entre os pontos", () => {
    const outro: DeviceAssembly = {
      install: "embutida",
      box: "4x2",
      modules: ["int-intermediario"],
      wiring: [{ command: "b", order: 2 }],
    };
    const items = [
      { assembly: conjunto },
      { assembly: outro, pointCircuit: "1" },
    ];
    expect(nextSwitchOrder(items, "1", "b")).toBe(3);
    expect(nextSwitchOrder(items, "1", "c")).toBe(1);
    expect(nextSwitchOrder(items, "2", "b")).toBe(1);
  });

  it("mantém os circuitos alinhados aos módulos", () => {
    const n = normalizeAssembly({ ...conjunto, modules: ["int-simples"] });
    expect(n.wiring).toEqual([{ circuit: "1", command: "a" }]);
  });

  it("grava e lê os circuitos dos módulos", () => {
    const a: DeviceAssembly = {
      ...conjunto,
      extra: [
        {
          box: "4x2",
          modules: ["tomada-10a"],
          height: 300,
          wiring: [{ circuit: "3" }],
        },
      ],
    };
    const p = point("interruptor-simples", [0, 1.1, 0], { Circuito: "1" }, a);
    const json = JSON.parse(JSON.stringify(serializePoints([p], cs, null)));
    expect(json.pontos[0].montagem.circuitos).toEqual([
      { circuito: "1", comando: "a" },
      { circuito: "1", comando: "b", ordem: 1 },
    ]);
    const back = deserializePoints(json, cs)[0];
    expect(back.assembly?.wiring).toEqual(conjunto.wiring);
    expect(back.assembly?.extra?.[0].wiring).toEqual([{ circuit: "3" }]);
    // Módulo desconhecido sai do arquivo e o circuito dele também
    json.pontos[0].montagem.modulos = ["modulo-que-nao-existe", "int-paralelo"];
    const filtrado = deserializePoints(json, cs)[0];
    expect(filtrado.assembly?.modules).toEqual(["int-paralelo"]);
    expect(filtrado.assembly?.wiring).toEqual([
      { circuit: "1", command: "b", order: 1 },
    ]);
  });

  it("mostra os circuitos dos módulos e o comando da luminária na planta", () => {
    const sw = point(
      "interruptor-simples",
      [1, 1.1, 1],
      { Circuito: "9" },
      conjunto,
    );
    const lum = point("lum-embutir-6060", [2, 2.8, 2], {
      Circuito: "1",
      Comando: "a",
    });
    const d = buildPlan({
      elements: [],
      meshes: new Map(),
      cs,
      storeyLevels: [{ name: "Térreo", level: 0 }],
      storey: "Térreo",
      cutHeight: 1.2,
      points: [sw, lum],
      runs: [],
      scale: 50,
      disciplines: new Set(DISCIPLINES.map((x) => x.id)),
      labels: { tags: true, circuits: true, power: false, sizes: false },
    });
    const texts = d.prims.flatMap((p) => (p.t === "text" ? [p.text] : []));
    expect(texts.some((t) => t.includes("1a, 1b1"))).toBe(true);
    expect(texts.some((t) => t.includes("9"))).toBe(false); // o circuito geral do ponto não aparece
    expect(texts.some((t) => /L1.*1a/.test(t))).toBe(true);
  });
});
