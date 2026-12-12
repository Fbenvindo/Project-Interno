import { describe, expect, it } from "vitest";
import {
  ARRANJOS,
  ARRANJO_LABEL,
  BERMAD_DN,
  CONJ_HIDRAULICO,
  CONJ_LABEL,
  CONJ_SOLENOIDE,
  HIDR_FAMILIES,
  HIDR_PARAM,
  cachedHidrMesh,
  hidrPontos,
  hidrSize,
  opcoesConjunto,
} from "../src/core/hidr/catalogo";
import {
  MAPA_PADRAO,
  PECAS_ARQ_VAZIO,
  criarPecas,
  familiaPara,
  idsSubstituidos,
  lerPecasArquitetura,
  paredeMaisProxima,
  planejarSubstituicao,
  reconhecerPeca,
  rotacaoPara,
} from "../src/core/hidr/substituicao";
import { isCircuitable } from "../src/core/circuits";
import { COMPONENT_BY_ID } from "../src/core/library";
import { defaultParams, type PlacedPoint } from "../src/core/points";
import { deserializeProject, serializeProject } from "../src/core/project";
import { RUN_TYPE_BY_ID } from "../src/core/runs";
import type { ElementInfo } from "../src/core/types";

const finite = (a: ArrayLike<number>) => Array.from(a).every(Number.isFinite);

describe("catálogo hidráulico", () => {
  it("toda família está na biblioteca com tamanho e malha finitos", () => {
    for (const f of HIDR_FAMILIES) {
      const def = COMPONENT_BY_ID[f.id];
      expect(def, f.id).toBeDefined();
      const s = hidrSize(f.id)!;
      expect(
        s.every((v) => Number.isFinite(v) && v > 0),
        f.id,
      ).toBe(true);
      const m = cachedHidrMesh(f.id)!;
      expect(m.positions.length, f.id).toBeGreaterThan(0);
      expect(finite(m.positions), f.id).toBe(true);
    }
  });

  it("cada opção dos parâmetros de forma gera malha válida", () => {
    for (const f of HIDR_FAMILIES) {
      const def = COMPONENT_BY_ID[f.id];
      for (const p of def.params.filter(
        (x) => x.options && f.shapeKeys.includes(x.name),
      ))
        for (const o of p.options!) {
          const m = cachedHidrMesh(f.id, {
            ...defaultParams(def),
            [p.name]: o,
          })!;
          expect(finite(m.positions), `${f.id} ${p.name}=${o}`).toBe(true);
          expect(
            finite(hidrSize(f.id, { ...defaultParams(def), [p.name]: o })!),
          ).toBe(true);
        }
    }
  });

  it("conjuntos Bermad: todos os arranjos, conjuntos e DN, com e sem filtro", () => {
    for (const [id, lista] of [
      ["conjunto-redutor-bermad", CONJ_HIDRAULICO],
      ["conjunto-redutor-bermad-solenoide", CONJ_SOLENOIDE],
    ] as const)
      for (const a of ARRANJOS)
        for (const c of lista)
          for (const filtro of ["Sim", "Não"]) {
            const def = COMPONENT_BY_ID[id];
            const arr = ARRANJO_LABEL[a];
            expect(
              def.params.find((p) => p.name === HIDR_PARAM.arranjo)!.options,
            ).toContain(arr);
            const params = {
              ...defaultParams(def),
              [HIDR_PARAM.arranjo]: arr,
              [HIDR_PARAM.conjunto]: CONJ_LABEL[c],
              [HIDR_PARAM.filtro]: filtro,
              [HIDR_PARAM.dn]: `DN ${BERMAD_DN[0]}`,
            };
            const o = opcoesConjunto(params, id.endsWith("solenoide"));
            expect(o.arranjo).toBe(a);
            expect(o.conj).toBe(c);
            expect(o.filtro).toBe(filtro === "Sim");
            expect(finite(hidrSize(id, params)!)).toBe(true);
          }
  });

  it("o conjunto com solenoide é circuitável (potência e tensão)", () => {
    const pt = {
      componentId: "conjunto-redutor-bermad-solenoide",
    } as PlacedPoint;
    expect(isCircuitable(pt)).toBe(true);
    expect(
      isCircuitable({ componentId: "conjunto-redutor-bermad" } as PlacedPoint),
    ).toBe(false);
  });

  it("peças com pontos têm água fria e esgoto", () => {
    for (const id of Object.values(MAPA_PADRAO)) {
      const pts = hidrPontos(id);
      expect(
        pts.some((p) => p.tipo === "AF"),
        id,
      ).toBe(true);
      if (!id.includes("chuveiro") && !id.includes("ducha"))
        expect(
          pts.some((p) => p.tipo === "ES"),
          id,
        ).toBe(true);
    }
  });

  it("linhas Tigre como tipos de trecho", () => {
    for (const id of [
      "agua-fria-roscavel",
      "agua-quente-aquatherm",
      "agua-fria-ppr",
      "agua-quente-pex",
      "esgoto-reforcado",
      "ventilacao",
      "incendio-cpvc",
    ])
      expect(RUN_TYPE_BY_ID[id], id).toBeDefined();
  });
});

let nextId = 1;
const el = (o: Partial<ElementInfo>): ElementInfo => ({
  expressID: nextId++,
  globalId: `g${nextId}`,
  ifcType: "IFCSANITARYTERMINAL",
  name: "",
  objectType: null,
  predefinedType: null,
  storey: "Térreo",
  systems: [],
  discipline: "hidraulica",
  category: "terminal",
  bbox: null,
  length: null,
  size: null,
  ...o,
});

describe("substituição das peças da arquitetura", () => {
  it("reconhece pelo nome, tipo e PredefinedType", () => {
    expect(
      reconhecerPeca(el({ name: "Bacia Sanitária com caixa acoplada" })),
    ).toBe("bacia");
    expect(
      reconhecerPeca(
        el({
          name: "Vaso",
          typeObjectName: "Bacia c/ válvula de descarga Hydra",
        }),
      ),
    ).toBe("bacia-valvula");
    expect(reconhecerPeca(el({ name: "Cuba de apoio" }))).toBe("lavatorio");
    expect(
      reconhecerPeca(
        el({ ifcType: "IFCFURNISHINGELEMENT", name: "Máquina de lavar roupa" }),
      ),
    ).toBe("mlr");
    expect(reconhecerPeca(el({ name: "Ducha higiênica" }))).toBe("ducha");
    expect(reconhecerPeca(el({ name: "Mictório" }))).toBe("mictorio");
    expect(
      reconhecerPeca(el({ name: "Peça 01", predefinedType: "SHOWER" })),
    ).toBe("chuveiro");
    expect(
      reconhecerPeca(el({ ifcType: "IFCWALL", name: "Bacia" })),
    ).toBeNull();
    expect(
      reconhecerPeca(el({ ifcType: "IFCFURNISHINGELEMENT", name: "Sofá" })),
    ).toBeNull();
  });

  it("correspondência por tipo do IFC sobrepõe a por tipo; vazio = não substituir", () => {
    const e = {
      ...PECAS_ARQ_VAZIO,
      mapa: { bacia: "peca-bacia-valvula-descarga" },
      porTipoIfc: { "Bacia X": "", "Bacia Y": "peca-mictorio" },
    };
    expect(familiaPara(e, "bacia", "Bacia Z")).toBe(
      "peca-bacia-valvula-descarga",
    );
    expect(familiaPara(e, "bacia", "Bacia X")).toBeNull();
    expect(familiaPara(e, "bacia", "Bacia Y")).toBe("peca-mictorio");
    expect(familiaPara(PECAS_ARQ_VAZIO, "pia", "")).toBe(MAPA_PADRAO.pia);
  });

  it("encosta na parede mais próxima, com o +Z para fora da parede", () => {
    // Parede ao longo de Z, face em x = 0,1; peça em x = 0,4.
    const parede = el({
      ifcType: "IFCWALL",
      bbox: { min: [-0.05, 0, -2], max: [0.1, 2.8, 2] },
    });
    const f = paredeMaisProxima([0.4, 0.3, 0.5], [parede])!;
    expect(f.dir).toEqual([1, 0]);
    expect(f.ponto[0]).toBeCloseTo(0.1);
    expect(Math.sin(rotacaoPara(f.dir))).toBeCloseTo(1);
    expect(paredeMaisProxima([3, 0.3, 0.5], [parede])).toBeNull();
  });

  it("planeja, cria, vincula, oculta e acompanha a revisão do IFC", () => {
    const defs = (id: string) => COMPONENT_BY_ID[id];
    const parede = el({
      ifcType: "IFCWALL",
      bbox: { min: [-0.05, 0, -2], max: [0.1, 2.8, 2] },
    });
    const bacia = el({
      name: "Bacia sanitária",
      bbox: { min: [0.1, 0, 0.2], max: [0.8, 0.4, 0.6] },
    });
    const levels = [{ name: "Térreo", level: 0 }];
    const r = planejarSubstituicao(
      [parede, bacia],
      PECAS_ARQ_VAZIO,
      defs,
      levels,
    );
    expect(r.planos).toHaveLength(1);
    const pl = r.planos[0];
    expect(pl.situacao).toBe("nova");
    expect(pl.naParede).toBe(true);
    expect(pl.familia).toBe(MAPA_PADRAO.bacia);
    const prof = defs(pl.familia!).size[1] / 1000;
    expect(pl.position[0]).toBeCloseTo(0.1 + prof / 2);

    const { pontos, vinculos } = criarPecas(r.planos, [], defs, defaultParams);
    expect(pontos).toHaveLength(1);
    expect(pontos[0].params["Peça da arquitetura"]).toBe(bacia.globalId);
    const estado = { ...PECAS_ARQ_VAZIO, vinculos };
    expect(idsSubstituidos([parede, bacia], estado, pontos)).toEqual([
      bacia.expressID,
    ]);
    // Apagar a peça do app faz a original reaparecer.
    expect(idsSubstituidos([parede, bacia], estado, [])).toEqual([]);

    // Revisão: a bacia mudou de lugar; sem mudança fica "mantida".
    expect(
      planejarSubstituicao([parede, bacia], estado, defs, levels).planos[0]
        .situacao,
    ).toBe("mantida");
    const movida = {
      ...bacia,
      expressID: 999,
      bbox: { min: [0.1, 0, 1.2], max: [0.8, 0.4, 1.6] } as ElementInfo["bbox"],
    };
    expect(
      planejarSubstituicao([parede, movida], estado, defs, levels).planos[0]
        .situacao,
    ).toBe("movida");
    // Revisão: a bacia saiu do IFC.
    const sem = planejarSubstituicao([parede], estado, defs, levels);
    expect(sem.planos).toHaveLength(0);
    expect(sem.removidas.map((x) => x.guid)).toEqual([bacia.globalId]);
  });

  it("grava e lê a correspondência e os vínculos no projeto", () => {
    const estado = {
      mapa: { pia: "peca-tanque-coluna" },
      porTipoIfc: { "Lavatório X": "" },
      vinculos: {
        abc: {
          ponto: "p1",
          tipo: "pia" as const,
          tipoIfc: "Pia",
          centro: [1, 2, 3] as [number, number, number],
        },
      },
    };
    const cs = {
      worldToIfc: (v: number[]) => v,
      ifcToWorld: (v: number[]) => v,
    } as never;
    const file = serializeProject(
      { points: [], runs: [], circuits: [], archFixtures: estado } as never,
      cs,
      "x.ifc",
    );
    expect((file as { pecasArquitetura?: unknown }).pecasArquitetura).toEqual(
      estado,
    );
    expect(
      deserializeProject(JSON.parse(JSON.stringify(file)), cs).archFixtures,
    ).toEqual(estado);
    expect(
      lerPecasArquitetura({ mapa: { xx: "y" }, vinculos: { a: { ponto: 1 } } }),
    ).toEqual(PECAS_ARQ_VAZIO);
  });
});
