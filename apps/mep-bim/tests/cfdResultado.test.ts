import { describe, expect, it } from "vitest";
import {
  campoDosArquivos,
  corte,
  escolherArquivos,
  indicadores,
  lerCampoOpenFOAM,
  volumeNormalizado,
  type MetaCaso,
} from "../src/core/cfd/resultado";
import { caminhoWsl, comandoCfd, iteracaoDoLog } from "../src/main/cfdRunner";

const cab = (cls: string, obj: string) =>
  `FoamFile\n{\n    format      ascii;\n    class       ${cls};\n    object      ${obj};\n}\n\ndimensions      [0 0 0 0 0 0 0];\n\n`;
const lista = (cls: string, obj: string, tipo: string, itens: string[]) =>
  `${cab(cls, obj)}internalField   nonuniform List<${tipo}> \n${itens.length}\n(\n${itens.join("\n")}\n)\n;\n\nboundaryField\n{\n}\n`;

/** Sala 2 × 2 × 2 m em células de 0,5 m: ar subindo, mais quente em cima. */
function casoSintetico() {
  const meta: MetaCaso = {
    versao: 1,
    ambiente: "sala",
    rotulo: "01 Sala",
    storey: "Térreo",
    origem: [10, 20, 0],
    tamanho: [2, 2, 2],
    tamanhoCelula: 0.5,
    tInsuflamento: 14,
    tExterna: 35,
  };
  const C: string[] = [];
  const U: string[] = [];
  const T: string[] = [];
  const V: string[] = [];
  for (let z = 0; z < 4; z++)
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        C.push(`(${0.25 + x * 0.5} ${0.25 + y * 0.5} ${0.25 + z * 0.5})`);
        U.push(`(0.1 0 ${x === 0 ? 0.5 : 0.05})`);
        T.push(String(273.15 + 22 + z));
        V.push("0.125");
      }
  return {
    meta: JSON.stringify(meta),
    txt: {
      C: lista("volVectorField", "C", "vector", C),
      U: lista("volVectorField", "U", "vector", U),
      T: lista("volScalarField", "T", "scalar", T),
      V: lista("volScalarField::Internal", "V", "scalar", V),
    },
  };
}

describe("resultado do CFD", () => {
  it("lê campos ASCII (lista e uniforme)", () => {
    const { txt } = casoSintetico();
    const u = lerCampoOpenFOAM(txt.U);
    expect(u.vetor).toBe(true);
    expect(u.dados.length).toBe(64 * 3);
    expect(u.dados[2]).toBeCloseTo(0.5);
    const unif = lerCampoOpenFOAM(
      `${cab("volScalarField", "T")}internalField   uniform 297;\n`,
      5,
    );
    expect(Array.from(unif.dados)).toEqual([297, 297, 297, 297, 297]);
  });

  it("escolhe a última iteração com C, V, U e T", () => {
    const esc = escolherArquivos([
      "caso/smarteasybim.json",
      "caso/0/U",
      "caso/500/U",
      "caso/500/T",
      "caso/1000/U",
      "caso/1000/T",
      "caso/1000/C",
      "caso/1000/V",
      "caso/1500/U",
    ]);
    expect(esc?.tempo).toBe("1000");
    expect(esc?.arquivos.V).toBe("caso/1000/V");
    expect(escolherArquivos(["caso/1000/U"])).toBeNull();
  });

  it("monta a grade, os cortes e os indicadores da zona ocupada", () => {
    const { meta, txt } = casoSintetico();
    const c = campoDosArquivos(meta, "1000", txt);
    expect(c.nCelulas).toBe(64);
    const ind = indicadores(c);
    // Zona ocupada 0,1–1,8 m: camadas de 22, 23, 24 e 25 °C.
    expect(ind.tMin).toBeCloseTo(22);
    expect(ind.tMax).toBeCloseTo(25);
    expect(ind.estratificacao).toBeCloseTo(2);
    expect(ind.vMax).toBeCloseTo(Math.hypot(0.1, 0.5), 3);
    expect(ind.acima025).toBeCloseTo(0.25, 1);
    const h = corte(c, "z", 1.1, "temp");
    expect(h.celulas.length).toBeGreaterThan(0);
    for (const k of h.celulas) expect(k.v).toBeCloseTo(24);
    const v = corte(c, "y", 1, "vel", 0.5);
    expect(v.setas.length).toBeGreaterThan(0);
    // Nas setas do corte vertical, o ar sobe junto à parede x = 0.
    const s = v.setas.find((q) => q.a[0] < 0.3)!;
    expect(s.b[2]).toBeGreaterThan(s.a[2]);
  });
});

describe("volume 3D", () => {
  it("normaliza na faixa e marca o ar", () => {
    const { meta, txt } = casoSintetico();
    const c = campoDosArquivos(meta, "1", txt);
    const v = volumeNormalizado(c, "temp", [22, 26]);
    expect(v.length).toBe(c.temp.length * 2);
    let ar = 0;
    for (let i = 0; i < c.temp.length; i++) {
      if (!Number.isFinite(c.temp[i])) {
        expect(v[2 * i + 1]).toBe(0);
        continue;
      }
      ar++;
      expect(v[2 * i + 1]).toBe(255);
      expect(v[2 * i]).toBe(Math.round((c.temp[i] - 22) * (255 / 4)));
    }
    expect(ar).toBeGreaterThan(0);
  });
});

describe("execução no computador", () => {
  it("monta os comandos de WSL, Docker e nativo", () => {
    expect(caminhoWsl("C:\\Projetos\\caso_sala")).toBe(
      "/mnt/c/Projetos/caso_sala",
    );
    expect(() => caminhoWsl("\\\\servidor\\x")).toThrow();
    const w = comandoCfd("wsl", "D:\\x\\caso");
    expect(w.cmd).toBe("wsl.exe");
    expect(w.args.at(-1)).toContain("cd '/mnt/d/x/caso' && sh ./Allrun");
    const d = comandoCfd("docker", "/home/u/caso");
    expect(d.args).toContain("/home/u/caso:/caso");
    const n = comandoCfd("nativo", "/home/u/caso", "/opt/of/etc/bashrc");
    expect(n.args.at(-1)).toMatch(/^\. '\/opt\/of\/etc\/bashrc'/);
  });

  it("lê a iteração do log do solver", () => {
    expect(iteracaoDoLog("x\nTime = 1\n...\nTime = 42\nsmoothSolver")).toBe(42);
    expect(iteracaoDoLog("nada")).toBe(0);
  });
});
