// Cálculo luminotécnico: leitura de IES e EULUMDAT sintéticos, interpolação com simetria,
// fluxo integrado, iluminância ponto a ponto e resultado por ambiente.
import { describe, expect, it } from "vitest";
import {
  calcularAmbiente,
  fontesDeLuz,
  iluminanciaDireta,
  LUMINOTECNICA_PADRAO,
  lerLuminotecnica,
  luminotecnicaVazia,
  PARAM_FOTOMETRIA,
  passoMalha,
  requisitoDoAmbiente,
} from "../src/core/luz/calculo";
import {
  intensidade,
  lerFotometria,
  lerIes,
  lerLdt,
} from "../src/core/luz/fotometria";
import { CoordinateSystem } from "../src/core/math";
import type { PlacedPoint } from "../src/core/points";
import type { Space } from "../src/core/spaces";

const GAMAS = Array.from({ length: 19 }, (_, i) => i * 10); // 0…180
const lambert = (i0: number) =>
  GAMAS.map((g) =>
    g <= 90 ? Math.max(0, i0 * Math.cos((g * Math.PI) / 180)) : 0,
  );

/** IES tipo C com simetria rotacional, intensidade lambertiana I0 = 1000 cd (fluxo π·1000). */
function iesLambert(i0 = 1000, watts = 30) {
  return [
    "IESNA:LM-63-2002",
    "[MANUFAC] Fabricante Exemplo",
    "[LUMINAIRE] Downlight teste",
    "TILT=NONE",
    `1 -1 1 ${GAMAS.length} 1 1 2 0.15 0.15 0.05`,
    `1.0 1.0 ${watts}`,
    GAMAS.join(" "),
    "0",
    lambert(i0)
      .map((v) => v.toFixed(3))
      .join(" "),
  ].join("\n");
}

/** IES com dois planos (C0 e C90) diferentes, simetria nos quadrantes. */
function iesQuad() {
  return [
    "IESNA:LM-63-1995",
    "TILT=NONE",
    `1 -1 1 3 2 1 2 1.2 0.1 0.05`,
    "1.0 1.0 36",
    "0 45 90",
    "0 90",
    "800 400 0",
    "800 600 0",
  ].join("\n");
}

/** EULUMDAT rotacional (Isym = 1), 1000 lm, cd/klm lambertiano (I0 = 318,3). */
function ldtLambert() {
  const l: string[] = [
    "Fabricante LDT",
    "1",
    "1", // Isym
    "24", // Mc
    "15", // Dc
    String(GAMAS.length), // Ng
    "10", // Dg
    "rel",
    "Plafon teste",
    "PL-01",
    "arquivo.ldt",
    "2026-12-22",
    "300",
    "0",
    "50",
    "300",
    "0",
    "0",
    "0",
    "0",
    "0",
    "100",
    "100",
    "1.0",
    "0",
    "1", // n conjuntos
    "1", // lâmpadas
    "LED",
    "1000",
    "3000",
    "80",
    "12",
  ];
  for (let i = 0; i < 10; i++) l.push("0.5");
  for (let c = 0; c < 24; c++) l.push(String(c * 15));
  for (const g of GAMAS) l.push(String(g));
  for (const v of lambert(1000 / Math.PI)) l.push(v.toFixed(4));
  return l.join("\r\n");
}

const espaco = (nome: string, w: number, d: number): Space => ({
  expressID: 1,
  globalId: "esp-1",
  number: "101",
  name: nome,
  storey: null,
  polygon: [
    [0, 0],
    [w, 0],
    [w, d],
    [0, d],
  ],
  floorY: 0,
  topY: 2.8,
  area: w * d,
});

const ponto = (
  id: number,
  x: number,
  y: number,
  z: number,
  fot: string,
  rot = 0,
): PlacedPoint =>
  ({
    id,
    guid: `g${id}`,
    componentId: "lum-sobrepor-300",
    tag: `L${-id}`,
    position: [x, z, -y],
    rotation: rot,
    height: 0,
    refLevel: z,
    params: { [PARAM_FOTOMETRIA]: fot },
  }) as unknown as PlacedPoint;

describe("arquivos fotométricos", () => {
  it("lê IES rotacional e integra o fluxo", () => {
    const f = lerIes(iesLambert(), "dl.ies");
    expect(f.nome).toBe("Downlight teste");
    expect(f.fabricante).toBe("Fabricante Exemplo");
    expect(f.potencia).toBe(30);
    expect(f.simetria).toBe("rot");
    expect(intensidade(f, 0, 0)).toBeCloseTo(1000, 3);
    expect(intensidade(f, 123, 60)).toBeCloseTo(500, 0);
    expect(intensidade(f, 0, 120)).toBe(0);
    expect(f.fluxo / (Math.PI * 1000)).toBeGreaterThan(0.97);
    expect(f.fluxo / (Math.PI * 1000)).toBeLessThan(1.03);
    expect(f.id).toMatch(/^fot-/);
  });

  it("IES com simetria nos quadrantes espelha os planos", () => {
    const f = lerFotometria(iesQuad(), "lin.ies");
    expect(f.simetria).toBe("quad");
    expect(intensidade(f, 0, 45)).toBeCloseTo(400);
    expect(intensidade(f, 90, 45)).toBeCloseTo(600);
    expect(intensidade(f, 270, 45)).toBeCloseTo(600);
    expect(intensidade(f, 180, 45)).toBeCloseTo(400);
    expect(intensidade(f, 45, 45)).toBeCloseTo(500);
  });

  it("rejeita fotometria tipo B", () => {
    expect(() =>
      lerIes(iesQuad().replace("1 -1 1 3 2 1 2", "1 -1 1 3 2 2 2")),
    ).toThrow(/tipo B/);
  });

  it("lê EULUMDAT em cd/klm convertendo para candelas", () => {
    const f = lerLdt(ldtLambert(), "pl.ldt");
    expect(f.nome).toBe("Plafon teste");
    expect(f.simetria).toBe("rot");
    expect(f.potencia).toBe(12);
    expect(intensidade(f, 0, 0)).toBeCloseTo(318.3, 0);
    expect(Math.abs(f.fluxo - 1000)).toBeLessThan(30);
  });
});

describe("cálculo por ambiente", () => {
  const cs = new CoordinateSystem();
  const f = lerIes(iesLambert(), "dl.ies");

  it("iluminância direta embaixo da luminária = I/h²", () => {
    const fontes = fontesDeLuz([ponto(-1, 2, 2, 2.75, f.id)], [f], cs);
    expect(fontes).toHaveLength(1);
    expect(fontes[0].p).toEqual([2, 2, 2.75]);
    expect(iluminanciaDireta(fontes, 2, 2, 0.75)).toBeCloseTo(1000 / 4, 1);
    // A 2 m de lado (lambertiana): I0·cos⁴γ / h².
    const c = 2 / Math.hypot(2, 2);
    expect(iluminanciaDireta(fontes, 4, 2, 0.75)).toBeCloseTo(
      (1000 * c ** 4) / 4,
      0,
    );
  });

  it("calcula Emédia, U0, W/m² e sugere a quantidade", () => {
    const pts = [1, 3].flatMap((x) =>
      [1, 3].map((y, i) => ponto(-10 - x - i, x, y, 2.75, f.id)),
    );
    // Luminária fora do ambiente não conta.
    pts.push(ponto(-99, 9, 9, 2.75, f.id));
    const fontes = fontesDeLuz(pts, [f], cs);
    const r = calcularAmbiente(
      espaco("Escritório", 4, 4),
      fontes,
      LUMINOTECNICA_PADRAO,
    );
    expect(r.luminarias).toBe(4);
    expect(r.potencia).toBe(120);
    expect(r.wm2).toBeCloseTo(7.5);
    expect(r.req.lux).toBe(500);
    expect(r.malha.length).toBeGreaterThan(10);
    expect(r.eMed).toBeGreaterThan(200);
    expect(r.eMin).toBeLessThanOrEqual(r.eMed);
    expect(r.eRefletida).toBeGreaterThan(0);
    expect(r.u0).toBeGreaterThan(0.3);
    expect(r.sugeridas).toBe(Math.ceil((4 * 500) / r.eMed));
    expect(r.atende).toBe(r.eMed >= 500 && r.u0 >= 0.6);
    // Iluminância pedida pelo usuário.
    const r2 = calcularAmbiente(espaco("Escritório", 4, 4), fontes, {
      ...LUMINOTECNICA_PADRAO,
      ambientes: { "esp-1": { lux: 100, u0: 0.2 } },
    });
    expect(r2.req).toMatchObject({ lux: 100, fonte: "Informada" });
    expect(r2.atende).toBe(true);
  });

  it("ambiente sem luminárias", () => {
    const r = calcularAmbiente(
      espaco("Dormitório", 3, 3),
      [],
      LUMINOTECNICA_PADRAO,
    );
    expect(r.luminarias).toBe(0);
    expect(r.eMed).toBe(0);
    expect(r.atende).toBe(false);
    expect(r.sugeridas).toBeNull();
  });

  it("requisitos pelo nome, passo da malha e gravação", () => {
    expect(requisitoDoAmbiente("Sala de reunião").lux).toBe(500);
    expect(requisitoDoAmbiente("Circulação").lux).toBe(100);
    expect(requisitoDoAmbiente("Banheiro suíte").lux).toBe(200);
    expect(requisitoDoAmbiente("Garagem").lux).toBe(75);
    expect(passoMalha(1)).toBeCloseTo(0.2);
    expect(passoMalha(10)).toBeCloseTo(1);
    expect(luminotecnicaVazia(LUMINOTECNICA_PADRAO)).toBe(true);
    const l = lerLuminotecnica(
      JSON.parse(
        JSON.stringify({ ...LUMINOTECNICA_PADRAO, fotometrias: [f], fm: 0.7 }),
      ),
    );
    expect(l.fotometrias[0].id).toBe(f.id);
    expect(l.fm).toBe(0.7);
    expect(luminotecnicaVazia(l)).toBe(false);
    expect(lerLuminotecnica(null)).toEqual(LUMINOTECNICA_PADRAO);
  });
});
