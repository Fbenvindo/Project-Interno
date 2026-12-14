import { describe, expect, it } from "vitest";
import { keepLogoAspect } from "../src/core/plan/titleLayout";

const svg64 = (s: string) =>
  `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;
const root = (href: string) => {
  const b = href.split(",")[1];
  return Buffer.from(b, "base64")
    .toString("utf8")
    .match(/<svg\b[^>]*>/)![0];
};

describe("logo do carimbo mantém a proporção", () => {
  it("SVG só com largura e altura ganha o viewBox e a proporção travada", () => {
    const r = root(
      keepLogoAspect(
        svg64(
          '<svg xmlns="http://www.w3.org/2000/svg" width="680px" height="350"><circle r="5"/></svg>',
        ),
      ),
    );
    expect(r).toContain('viewBox="0 0 680 350"');
    expect(r).toContain('preserveAspectRatio="xMidYMid meet"');
  });
  it("preserveAspectRatio=none é trocado; texto com acentos (utf-8) e SVG em texto puro", () => {
    const r = root(
      keepLogoAspect(
        svg64(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5" preserveAspectRatio="none"><text>Cacau ç</text></svg>',
        ),
      ),
    );
    expect(r).not.toContain("none");
    expect(r).toContain('viewBox="0 0 10 5"');
    const plain = keepLogoAspect(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg width="4" height="2"></svg>')}`,
    );
    expect(root(plain)).toContain('viewBox="0 0 4 2"');
    expect(
      Buffer.from(
        keepLogoAspect(
          svg64('<svg viewBox="0 0 1 1"><text>Cacau ç</text></svg>'),
        ).split(",")[1],
        "base64",
      ).toString("utf8"),
    ).toContain("Cacau ç");
  });
  it("PNG/JPG passam como estão", () => {
    expect(keepLogoAspect("data:image/png;base64,AAAA")).toBe(
      "data:image/png;base64,AAAA",
    );
  });
});
