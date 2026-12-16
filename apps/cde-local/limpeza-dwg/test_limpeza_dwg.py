"""Testes da limpeza com um desenho sintético (sem DWG real nem ODA)."""

import tempfile
import unittest
from pathlib import Path

import ezdxf

import limpeza_dwg as L


def desenho_dois_pavimentos(caminho: Path):
    """Duas plantas de 20 x 10 m (mm), lado a lado, exportadas 'do Revit'."""
    doc = ezdxf.new("R2018")
    doc.header["$INSUNITS"] = 4
    for nome in ("Paredes", "Mobiliário", "Peças hidrossanitárias", "Identificadores de ambiente", "Cotas", "Notas de texto"):
        doc.layers.add(nome, color=7)
    msp = doc.modelspace()
    for i, vista in enumerate(("01 LAYOUT PAV_ TÉRREO", "02 LAYOUT PAV_ TIPO")):
        ox = i * 60000
        msp.add_lwpolyline([(ox, 0), (ox + 20000, 0), (ox + 20000, 10000), (ox, 10000)], close=True, dxfattribs={"layer": "Paredes", "color": 251})
        msp.add_hatch(dxfattribs={"layer": "Paredes"}).paths.add_polyline_path([(ox, 0), (ox + 150, 0), (ox + 150, 10000)])
        for j in range(25):
            for base, layer in (("Cadeira - Cadeira", "Mobiliário"), ("Bacia convencional - Bacia", "Peças hidrossanitárias"), ("Mesa - Mesa", "Mobiliário")):
                nome = f"{base}-{1000 + 100 * i + j}-{vista}" if base != "Bacia convencional - Bacia" else f"{base}-V{50 * i + j}-{vista}"
                if nome not in doc.blocks:
                    b = doc.blocks.new(nome)
                    b.add_circle((0, 0), 200, dxfattribs={"layer": layer, "color": 251})
                    b.add_text("ETIQUETA", dxfattribs={"height": 50})
                msp.add_blockref(nome, (ox + 1000 + 600 * j, 5000), dxfattribs={"layer": layer})
        msp.add_mtext("SALA", dxfattribs={"layer": "Identificadores de ambiente", "insert": (ox + 5000, 5000), "char_height": 200})
        msp.add_mtext("25.00 m²", dxfattribs={"layer": "Identificadores de ambiente", "insert": (ox + 5000, 4600), "char_height": 150})
        msp.add_text("VER DETALHE 3", dxfattribs={"layer": "Notas de texto", "insert": (ox + 8000, 8000)})
        msp.add_text("+0,15", dxfattribs={"layer": "Notas de texto", "insert": (ox + 9000, 8000)})
        msp.add_linear_dim(base=(ox, -1000), p1=(ox, 0), p2=(ox + 20000, 0), dxfattribs={"layer": "Cotas"}).render()
    doc.saveas(caminho)


class TestLimpeza(unittest.TestCase):
    def test_nome_pavimento(self):
        self.assertEqual(L.nome_pavimento("02 LAYOUT PAV_ TIPO"), "PAV. TIPO")
        self.assertEqual(L.nome_pavimento("TÉRREO  - LAYOUT"), "TÉRREO")

    def test_categorias(self):
        r = L.Regras()
        self.assertEqual(r.categoria("A-WALL"), "alvenaria")
        self.assertEqual(r.categoria("Paredes"), "alvenaria")
        self.assertEqual(r.categoria("I-FURN", "Cadeira - X-123-TIPO"), "layout")
        # Pela família: uma cuba no layer de mobiliário é peça hidráulica.
        self.assertEqual(r.categoria("Mobiliário", "CUBA AÇO INOX - CUBA-22805747-TÉRREO"), "hidraulica")
        # 'Vaso com bananeira' é vegetação, não vaso sanitário.
        self.assertEqual(r.categoria("Modelos genéricos", "Blocks_Vaso_com_Bananeira - Preto-25593277-TÉRREO"), "layout")
        self.assertEqual(r.categoria("G-ANNO-DIMS", "Elevações de ponto - Spot elevation - Planta-302740-02 LAYOUT PAV_ TIPO"), "cota_nivel")
        self.assertEqual(r.categoria("G-ANNO-SYMB", "Corte - M_Final do corte - Preenchido-1-TIPO"), "remover")

    def test_altura_texto_impressa(self):
        r = L.Regras()
        self.assertAlmostEqual(L.altura_texto(50, r), 90)
        self.assertAlmostEqual(L.altura_texto(125, r), 225)
        self.assertAlmostEqual(L.altura_texto(50, r, titulo=True), 250)

    def test_escala_a0(self):
        r = L.Regras()
        self.assertEqual(L.escolher_escala(32000, 36000, r), 50)
        self.assertEqual(L.escolher_escala(118000, 18000, r), 125)

    def test_processar(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            entrada = tmp / "ARQ.dxf"
            desenho_dois_pavimentos(entrada)
            res = L.processar(entrada, tmp / "A-", L.Regras(), formato_saida="DXF", log=lambda *_: None)
            nomes = sorted(p["arquivo"] for p in res["pavimentos"])
            self.assertEqual(nomes, ["A-PAV. TIPO.dxf", "A-PAV. TÉRREO.dxf"])
            doc = ezdxf.readfile(tmp / "A-" / "A-PAV. TIPO.dxf")
            msp = doc.modelspace()
            self.assertEqual(len(msp.query("HATCH")), 0)
            self.assertEqual(len(msp.query("DIMENSION")), 0)
            textos = sorted((e.dxf.text if e.dxftype() == "TEXT" else e.plain_text()) for e in msp.query("TEXT MTEXT"))
            self.assertEqual(textos, ["+0,15", "25.00 m²", "PAV. TIPO", "SALA"])
            self.assertTrue(all(e.dxf.layer == "a-textos" for e in msp.query("TEXT MTEXT")))
            # Planta de 20 m -> 1:25; texto 1,8 mm impresso = 45 mm no desenho (mm).
            esc = next(p["escala"] for p in res["pavimentos"] if p["nome"] == "PAV. TIPO")
            sala = next(e for e in msp.query("MTEXT") if e.plain_text() == "SALA")
            self.assertAlmostEqual(sala.dxf.char_height, 1.8 * esc)
            # Só os blocos do pavimento TIPO ficaram, nos layers novos.
            layers = {e.dxf.layer for e in msp.query("INSERT")}
            self.assertEqual(layers, {"a-layout", "a-hidraulica"})
            self.assertTrue(all(e.dxf.name.endswith("PAV_ TIPO") for e in msp.query("INSERT")))
            self.assertEqual({e.dxf.layer for e in msp.query("LWPOLYLINE")}, {"a-alvenaria"})
            self.assertEqual(doc.layers.get("a-layout").color, 8)
            self.assertEqual(doc.layers.get("a-hidraulica").color, 1)
            # Dentro dos blocos: sem textos, geometria por bloco.
            for ins in msp.query("INSERT"):
                for e in doc.blocks[ins.dxf.name]:
                    self.assertNotIn(e.dxftype(), ("TEXT", "MTEXT", "HATCH"))
                    self.assertEqual((e.dxf.layer, e.dxf.color), ("0", 0))


if __name__ == "__main__":
    unittest.main()
