"""Limpeza de DWG de arquitetura para servir de base aos projetos de instalações.

Fluxo de um arquivo:
  1. DWG -> DXF (ODA File Converter), leitura com ezdxf.
  2. Separa os pavimentos quando o arquivo traz mais de uma planta (exportação do Revit: o nome
     de cada bloco termina com a vista, ex.: "...-1084975-02 LAYOUT PAV_ TIPO").
  3. Limpa: apaga cotas (menos as cotas de nível), textos (menos nome e área dos ambientes),
     hachuras e indicações de corte e vista; passa alvenaria, layout e peças hidráulicas para
     a-alvenaria, a-layout e a-hidraulica.
  4. Escolhe a escala para o pavimento caber numa folha A0 e ajusta os textos (layer a-textos,
     Arial, altura proporcional à escala) e o título do pavimento.
  5. Grava A-<pavimento>.dxf e converte para DWG (ODA).

As regras de classificação ficam em regras.json. Uso pela linha de comando:
  python limpeza_dwg.py entrada.dwg --saida PASTA [--oda CAMINHO_DO_ODAFileConverter]
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import ezdxf
from ezdxf import recover

AQUI = Path(__file__).resolve().parent

# $INSUNITS -> milímetros por unidade do desenho (0 = sem unidade: tratamos como mm).
MM_POR_UNIDADE = {0: 1.0, 1: 25.4, 2: 304.8, 4: 1.0, 5: 10.0, 6: 1000.0, 14: 100.0}

COTAS = {"DIMENSION", "ARC_DIMENSION", "LARGE_RADIAL_DIMENSION", "LEADER", "MULTILEADER", "MLEADER", "TOLERANCE"}
TEXTOS = {"TEXT", "MTEXT"}
HACHURAS = {"HATCH", "MPOLYGON"}
ALVOS = ("alvenaria", "layout", "hidraulica")

# Nome de bloco exportado pelo Revit: "<família> - <tipo>-<id do elemento ou Vnn>-<vista>".
BLOCO_REVIT = re.compile(r"^(?P<base>.*)-(?:\d+|V\d+)-(?P<vista>.+)$")


def normalizar(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s.replace("_", " ")).strip().lower()


def nome_pavimento(vista: str) -> str:
    """'02 LAYOUT PAV_ TIPO' -> 'PAV. TIPO'; 'TÉRREO  - LAYOUT' -> 'TÉRREO'."""
    s = vista.replace("_", ".")
    s = re.sub(r"(?i)\blayout\b", " ", s)
    s = re.sub(r"^\s*\d+\s+", "", s)
    s = re.sub(r"\s*-\s*", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" -.")
    s = re.sub(r"(?i)\bpav\.?\s*", "PAV. ", s).strip()
    return s.upper() or "PAVIMENTO"


def nome_arquivo_seguro(s: str) -> str:
    return re.sub(r'[<>:"/\\|?*]+', "-", s).strip(" .") or "PAVIMENTO"


# ---------------------------------------------------------------------------------------------
# Regras


class Regras:
    def __init__(self, caminho: Path | None = None):
        dados = json.loads(Path(caminho or AQUI / "regras.json").read_text(encoding="utf-8"))
        self.dados = dados
        self.camadas = dados["camadas"]
        self.texto = dados["texto"]
        self.folha = dados["folha"]
        self.eixos = dados.get("eixos", "manter")
        self.classes = [
            (r["categoria"], [re.compile(p) for p in r.get("layers", [])], [re.compile(p) for p in r.get("blocos", [])])
            for r in dados["classificacao"]
        ]
        self.manter_texto = [re.compile(p, re.I) for p in dados.get("manter_textos_que_casam", {}).values()]
        self._cache: dict[tuple[str, str], str | None] = {}

    def categoria(self, layer: str, bloco: str = "") -> str | None:
        chave = (layer, bloco)
        if chave not in self._cache:
            nl = normalizar(layer)
            m = BLOCO_REVIT.match(bloco) if bloco else None
            nb = normalizar(m.group("base") if m else bloco)
            cat = None
            for nome, pl, pb in self.classes:
                if any(p.search(nl) for p in pl) or (nb and any(p.search(nb) for p in pb)):
                    cat = nome
                    break
            self._cache[chave] = cat
        return self._cache[chave]

    def texto_mantido(self, conteudo: str) -> bool:
        return any(p.search(conteudo) for p in self.manter_texto)


# ---------------------------------------------------------------------------------------------
# Geometria auxiliar


def pontos(e) -> list[tuple[float, float]]:
    """Pontos representativos de uma entidade (rápido; serve para separar pavimentos e medir)."""
    t = e.dxftype()
    try:
        if t == "LINE":
            return [(e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y)]
        if t in ("INSERT", "MTEXT", "TEXT"):
            p = e.dxf.insert
            return [(p.x, p.y)]
        if t in ("CIRCLE", "ARC", "ELLIPSE"):
            p = e.dxf.center
            r = e.dxf.get("radius", 0) or 0
            return [(p.x - r, p.y - r), (p.x + r, p.y + r)]
        if t == "LWPOLYLINE":
            return [(x, y) for x, y, *_ in e.get_points("xy")]
        if t == "POLYLINE":
            return [(v.dxf.location.x, v.dxf.location.y) for v in e.vertices]
        if t == "SPLINE":
            pts = list(e.control_points) or list(e.fit_points)
            return [(p[0], p[1]) for p in pts]
        if t == "POINT":
            p = e.dxf.location
            return [(p.x, p.y)]
    except Exception:
        pass
    return []


@dataclass
class Caixa:
    x0: float = math.inf
    y0: float = math.inf
    x1: float = -math.inf
    y1: float = -math.inf

    def add(self, x: float, y: float):
        self.x0, self.y0 = min(self.x0, x), min(self.y0, y)
        self.x1, self.y1 = max(self.x1, x), max(self.y1, y)

    @property
    def valida(self) -> bool:
        return self.x1 >= self.x0

    @property
    def largura(self) -> float:
        return self.x1 - self.x0

    @property
    def altura(self) -> float:
        return self.y1 - self.y0

    def distancia(self, x: float, y: float) -> float:
        dx = max(self.x0 - x, 0, x - self.x1)
        dy = max(self.y0 - y, 0, y - self.y1)
        return math.hypot(dx, dy)

    def sobrepoe(self, o: "Caixa") -> bool:
        return not (self.x1 < o.x0 or o.x1 < self.x0 or self.y1 < o.y0 or o.y1 < self.y0)


def caixa_robusta(pts: list[tuple[float, float]], corte: float = 0.005) -> Caixa:
    """Caixa sem os pontos extremos (0,5% de cada lado): um elemento perdido longe do desenho
    não muda a escala."""
    c = Caixa()
    if not pts:
        return c
    xs = sorted(p[0] for p in pts)
    ys = sorted(p[1] for p in pts)
    k = int(len(xs) * corte)
    c.add(xs[k], ys[k])
    c.add(xs[-1 - k], ys[-1 - k])
    return c


# ---------------------------------------------------------------------------------------------
# Leitura e conversão


def ler_dxf(caminho: Path):
    try:
        return ezdxf.readfile(caminho)
    except ezdxf.DXFStructureError:
        doc, _ = recover.readfile(caminho)
        return doc


def oda_converter(oda: str, entrada: Path, pasta_saida: Path, formato: str, versao: str = "ACAD2018") -> Path:
    """Converte um arquivo com o ODA File Converter (que trabalha por pasta)."""
    with tempfile.TemporaryDirectory() as tmp_in:
        shutil.copy2(entrada, Path(tmp_in) / entrada.name)
        cmd = [oda, tmp_in, str(pasta_saida), versao, formato, "0", "1", entrada.name]
        subprocess.run(cmd, check=True, capture_output=True, timeout=3600)
    saida = pasta_saida / (entrada.stem + "." + formato.lower())
    if not saida.exists():
        raise RuntimeError(f"O ODA File Converter não gerou {saida.name}.")
    return saida


# ---------------------------------------------------------------------------------------------
# Limpeza


@dataclass
class Pavimento:
    vista: str
    nome: str
    caixa: Caixa
    handles: set[str] = field(default_factory=set)
    escala: int = 0


@dataclass
class Relatorio:
    removidos: Counter = field(default_factory=Counter)
    movidos: Counter = field(default_factory=Counter)
    layers_sem_regra: Counter = field(default_factory=Counter)
    blocos_sem_regra: Counter = field(default_factory=Counter)
    avisos: list[str] = field(default_factory=list)


def densificar(e, passo: float) -> list[tuple[float, float]]:
    """Pontos da entidade com as linhas longas amostradas a cada `passo` (uma parede comprida não
    vira dois pontos soltos)."""
    pts = pontos(e)
    t = e.dxftype()
    if t not in ("LINE", "LWPOLYLINE", "POLYLINE") or len(pts) < 2:
        return pts
    if t != "LINE" and e.is_closed:
        pts = pts + [pts[0]]
    saida = [pts[0]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = min(int(math.hypot(x1 - x0, y1 - y0) / passo), 500)
        saida.extend((x0 + (x1 - x0) * k / (n + 1), y0 + (y1 - y0) * k / (n + 1)) for k in range(1, n + 1))
        saida.append((x1, y1))
    return saida


def manchas(pts: list[tuple[float, float]], celula: float, folga: int = 2, fracao_minima: float = 0.02) -> list[tuple[Caixa, int]]:
    """Agrupa pontos em manchas contínuas (grade de `celula`; vãos de até `folga` células não
    separam). Devolve as manchas com pelo menos `fracao_minima` dos pontos, maiores primeiro."""
    grade: Counter = Counter((math.floor(x / celula), math.floor(y / celula)) for x, y in pts)
    vistas: set = set()
    resultado = []
    for inicio in grade:
        if inicio in vistas:
            continue
        vistas.add(inicio)
        fila, caixa, n = [inicio], Caixa(), 0
        while fila:
            cx, cy = fila.pop()
            n += grade[(cx, cy)]
            caixa.add(cx * celula, cy * celula)
            caixa.add((cx + 1) * celula, (cy + 1) * celula)
            for dx in range(-folga, folga + 1):
                for dy in range(-folga, folga + 1):
                    viz = (cx + dx, cy + dy)
                    if viz in grade and viz not in vistas:
                        vistas.add(viz)
                        fila.append(viz)
        resultado.append((caixa, n))
    total = sum(n for _, n in resultado) or 1
    return sorted([r for r in resultado if r[1] >= fracao_minima * total], key=lambda r: -r[1])


def justa(caixa: Caixa, pts: list[tuple[float, float]]) -> Caixa:
    """A caixa da mancha vem arredondada para a grade: aperta nos pontos de dentro dela."""
    c = Caixa()
    for x, y in pts:
        if caixa.x0 <= x <= caixa.x1 and caixa.y0 <= y <= caixa.y1:
            c.add(x, y)
    return c if c.valida else caixa


def detectar_pavimentos(msp, regras: Regras, mm_unidade: float, minimo: int = 20) -> list[Pavimento]:
    """Separa as plantas pela geometria (cada mancha contínua de linhas é uma planta) e dá a
    cada uma o nome da vista do Revit cujos blocos caem dentro dela. O ponto de inserção dos
    blocos não serve para medir: no Revit, famílias aninhadas (marcenaria, puxadores…) saem com
    a inserção longe da geometria."""
    celula = 2000.0 / mm_unidade  # 2 m
    pts_por_vista: dict[str, list] = defaultdict(list)
    paredes: list = []
    outros: list = []
    for e in msp:
        t = e.dxftype()
        if t == "INSERT":
            m = BLOCO_REVIT.match(e.dxf.name)
            if m:
                p = e.dxf.insert
                pts_por_vista[m.group("vista").strip()].append((p.x, p.y))
            continue
        if t in TEXTOS or t in COTAS or t in HACHURAS:
            continue
        cat = regras.categoria(e.dxf.get("layer", "0"))
        if cat == "alvenaria":
            paredes.extend(densificar(e, celula))
        elif cat not in ("eixos", "remover", "cota_nivel"):
            outros.extend(densificar(e, celula))
    # Paredes e demais linhas do modelo (pisos, marcenaria, esquadrias); anotações e eixos ficam de fora.
    base = paredes + outros
    vista_principal = max(pts_por_vista, key=lambda v: len(pts_por_vista[v])) if pts_por_vista else ""
    if not base:
        return [Pavimento(vista_principal, nome_pavimento(vista_principal) if vista_principal else "", Caixa())]

    grupos = manchas(base, celula, fracao_minima=0)
    total = sum(n for _, n in grupos)
    pequena = 0.002 * total  # mancha menor que isso não mexe na medida (linha perdida, símbolo)
    vistas = {v: pts for v, pts in pts_por_vista.items() if len(pts) >= minimo}
    manchas_vista: dict[str, list[tuple[Caixa, int]]] = defaultdict(list)
    sem_vista: list[Caixa] = []
    for caixa, n in grupos:
        votos = Counter()
        for v, pts in vistas.items():
            votos[v] = sum(1 for x, y in pts if caixa.distancia(x, y) <= celula)
        v = votos.most_common(1)[0][0] if votos and votos.most_common(1)[0][1] > 0 else None
        if v is not None:
            manchas_vista[v].append((caixa, n))
        elif n >= 0.02 * total:
            sem_vista.append(caixa)
    # Toda vista com blocos vira pavimento, mesmo pequena (ex.: um anexo numa folha à parte); das
    # manchas dela, as pequenas só contam se forem a maior que ela tem.
    por_vista: dict[str, Caixa] = {}
    for v, lista in manchas_vista.items():
        maior = max(n for _, n in lista)
        c = por_vista.setdefault(v, Caixa())
        for caixa, n in lista:
            if n >= pequena or n == maior:
                c.add(caixa.x0, caixa.y0)
                c.add(caixa.x1, caixa.y1)
    if len(por_vista) <= 1:
        caixa = Caixa()
        for c, n in grupos:
            if n >= 0.02 * total:
                caixa.add(c.x0, c.y0); caixa.add(c.x1, c.y1)
        v = next(iter(por_vista), vista_principal)
        return [Pavimento(v, nome_pavimento(v) if v else "", justa(caixa, base))]
    pavs = [Pavimento(v, nome_pavimento(v), c) for v, c in por_vista.items()]
    # Manchas sem blocos de nenhuma vista (uma escada, um anexo) vão para a planta mais próxima.
    for c in sem_vista:
        alvo = min(pavs, key=lambda p: p.caixa.distancia((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2))
        alvo.caixa.add(c.x0, c.y0); alvo.caixa.add(c.x1, c.y1)
    for p in pavs:
        p.caixa = justa(p.caixa, base)
    return sorted(pavs, key=lambda p: (p.caixa.x0, -p.caixa.y0))


def escolher_escala(largura_mm: float, altura_mm: float, regras: Regras) -> int:
    f = regras.folha
    w, h = f["largura_util_mm"], f["altura_util_mm"]
    for esc in f["escalas"]:
        if largura_mm / esc <= w and altura_mm / esc <= h:
            return esc
    return f["escalas"][-1]


def altura_texto(escala: int, regras: Regras, titulo: bool = False) -> float:
    """Altura no desenho (mm) para o texto sair impresso com a altura das regras."""
    t = regras.texto
    return (t["altura_titulo_impressa_mm"] if titulo else t["altura_impressa_mm"]) * escala


def preparar_camadas(doc, regras: Regras):
    for c in regras.camadas.values():
        nome = c["layer"]
        if nome in doc.layers:
            lay = doc.layers.get(nome)
        else:
            lay = doc.layers.add(nome)
        lay.color = c["cor"]
        if lay.has_dxf_attrib("true_color"):
            lay.dxf.discard("true_color")
    t = regras.texto
    if t["estilo"] not in doc.styles:
        doc.styles.add(t["estilo"], font=t["arquivo_fonte"])
    else:
        doc.styles.get(t["estilo"]).dxf.font = t["arquivo_fonte"]


def por_bloco(e):
    """Entidade de dentro de um bloco passa a herdar layer e cor do bloco inserido."""
    e.dxf.layer = "0"
    e.dxf.color = 0  # BYBLOCK
    for a in ("true_color", "color_name", "transparency"):
        if e.dxf.hasattr(a):
            e.dxf.discard(a)
    if e.dxf.hasattr("lineweight"):
        e.dxf.lineweight = -2  # BYBLOCK


def por_layer(e, layer: str):
    e.dxf.layer = layer
    e.dxf.color = 256  # BYLAYER
    for a in ("true_color", "color_name"):
        if e.dxf.hasattr(a):
            e.dxf.discard(a)


def limpar_blocos(doc, cat_blocos: dict[str, str | None], rel: Relatorio):
    """Dentro dos blocos: sem hachuras, cotas e textos (menos nos blocos de cota de nível e
    eixos); blocos de alvenaria, layout e hidráulica passam a herdar layer e cor da inserção."""
    # Categoria propaga para os blocos aninhados.
    pendentes = [n for n, c in cat_blocos.items() if c]
    while pendentes:
        nome = pendentes.pop()
        if nome not in doc.blocks:
            continue
        for e in doc.blocks[nome]:
            if e.dxftype() == "INSERT" and not cat_blocos.get(e.dxf.name):
                cat_blocos[e.dxf.name] = cat_blocos[nome]
                pendentes.append(e.dxf.name)

    for bloco in doc.blocks:
        if bloco.is_any_layout or bloco.block.is_xref:
            continue
        cat = cat_blocos.get(bloco.name)
        manter_anotacao = cat in ("cota_nivel", "ambiente", "eixos")
        apagar = []
        for e in bloco:
            t = e.dxftype()
            if t in COTAS and cat != "cota_nivel":
                apagar.append(e); rel.removidos["cotas (em blocos)"] += 1
            elif t in HACHURAS and cat != "cota_nivel":
                apagar.append(e); rel.removidos["hachuras (em blocos)"] += 1
            elif t in TEXTOS | {"ATTDEF"} and not manter_anotacao:
                apagar.append(e); rel.removidos["textos (em blocos)"] += 1
            elif cat in ALVOS or cat == "cota_nivel":
                por_bloco(e)
        for e in apagar:
            bloco.delete_entity(e)


def limpar_modelo(doc, regras: Regras, rel: Relatorio):
    msp = doc.modelspace()
    destino = {k: regras.camadas[k]["layer"] for k in ALVOS}
    lay_textos = regras.camadas["textos"]["layer"]
    cat_blocos: dict[str, str | None] = {}
    apagar = []

    for e in msp:
        t = e.dxftype()
        layer = e.dxf.get("layer", "0")
        if t in COTAS:
            apagar.append(e); rel.removidos["cotas"] += 1
            continue
        if t in HACHURAS:
            apagar.append(e); rel.removidos["hachuras"] += 1
            continue

        if t in TEXTOS:
            cat = regras.categoria(layer)
            conteudo = e.dxf.text if t == "TEXT" else e.plain_text(split=False)
            if cat == "eixos" and regras.eixos == "manter":
                continue
            if cat in ("ambiente", "cota_nivel") or regras.texto_mantido(conteudo):
                por_layer(e, lay_textos)
                rel.movidos["textos de ambiente e nível -> " + lay_textos] += 1
            else:
                apagar.append(e); rel.removidos["textos"] += 1
            continue

        if t == "INSERT":
            cat = regras.categoria(layer, e.dxf.name)
            if cat == "remover" or (cat == "eixos" and regras.eixos != "manter"):
                apagar.append(e); rel.removidos["cortes, vistas e anotações" if cat == "remover" else "eixos"] += 1
                continue
            if cat not in ("cota_nivel", "ambiente", "eixos"):
                for a in list(e.attribs):
                    e.delete_attrib(a.dxf.tag)
                    rel.removidos["atributos de blocos"] += 1
            cat_blocos[e.dxf.name] = cat if cat != "ambiente" else "ambiente"
            if cat in ALVOS:
                por_layer(e, destino[cat]); rel.movidos[f"blocos -> {destino[cat]}"] += 1
            elif cat == "cota_nivel":
                por_layer(e, lay_textos); rel.movidos["cotas de nível -> " + lay_textos] += 1
            elif cat is None:
                m = BLOCO_REVIT.match(e.dxf.name)
                rel.layers_sem_regra[layer] += 1
                rel.blocos_sem_regra[(m.group("base") if m else e.dxf.name)[:80]] += 1
            continue

        cat = regras.categoria(layer)
        if cat == "remover" or (cat == "eixos" and regras.eixos != "manter"):
            apagar.append(e); rel.removidos["cortes, vistas e anotações" if cat == "remover" else "eixos"] += 1
        elif cat in ALVOS:
            por_layer(e, destino[cat]); rel.movidos[f"linhas -> {destino[cat]}"] += 1
        elif cat == "cota_nivel":
            por_layer(e, lay_textos)
        elif cat is None:
            rel.layers_sem_regra[layer] += 1

    for e in apagar:
        msp.delete_entity(e)
    return cat_blocos


def apagar_folhas(doc, rel: Relatorio):
    """As folhas (paper space) do arquivo de origem não servem: ficam só o modelo."""
    for nome in [l.name for l in doc.layouts if l.name != "Model"]:
        if len(doc.layouts) > 2:
            doc.layouts.delete(nome)
        else:
            lay = doc.layouts.get(nome)
            for e in list(lay):
                lay.delete_entity(e)
            if nome != "Layout1":
                doc.layouts.rename(nome, "Layout1")
    rel.removidos["folhas (layouts) de origem"] += 1


def blocos_usados(doc) -> set[str]:
    usados: set[str] = set()
    pilha = [e.dxf.name for lay in doc.layouts for e in lay.query("INSERT")]
    while pilha:
        n = pilha.pop()
        if n in usados or n not in doc.blocks:
            continue
        usados.add(n)
        pilha.extend(e.dxf.name for e in doc.blocks[n].query("INSERT"))
    for lay in doc.layouts:
        for d in lay.query("DIMENSION"):
            if d.dxf.hasattr("geometry"):
                usados.add(d.dxf.geometry)
    # Setas dos estilos de cota e de chamada (referenciadas por handle, não por inserção).
    for ds in doc.dimstyles:
        for a in ("dimblk_handle", "dimblk1_handle", "dimblk2_handle", "dimldrblk_handle"):
            h = ds.dxf.get(a)
            br = doc.entitydb.get(h) if h else None
            if br is not None and br.dxf.hasattr("name"):
                usados.add(br.dxf.name)
    for n in ("_Oblique", "_ArchTick", "_Dot", "_DotSmall", "_Open", "_Open30", "_Origin", "_ClosedBlank", "_Closed"):
        if n in doc.blocks:
            usados.add(n)
    return usados


def purgar(doc):
    """Remove definições de blocos sem uso e layers vazios."""
    usados = blocos_usados(doc)
    for b in list(doc.blocks):
        if b.is_any_layout or b.name.startswith("*") or b.name in usados:
            continue
        try:
            doc.blocks.delete_block(b.name, safe=False)
        except Exception:
            pass
    layers_usados = {"0", "Defpoints"}
    for lay in doc.layouts:
        layers_usados.update(e.dxf.get("layer", "0") for e in lay)
    for b in doc.blocks:
        layers_usados.update(e.dxf.get("layer", "0") for e in b)
    for lay in list(doc.layers):
        if lay.dxf.name not in layers_usados:
            try:
                doc.layers.remove(lay.dxf.name)
            except Exception:
                pass


def ajustar_textos(msp, escala: int, mm_unidade: float, regras: Regras):
    lay_textos = regras.camadas["textos"]["layer"]
    h = altura_texto(escala, regras) / mm_unidade
    estilo = regras.texto["estilo"]
    for e in msp.query(f'TEXT MTEXT[layer=="{lay_textos}"]'):
        e.dxf.style = estilo
        if e.dxftype() == "TEXT":
            e.dxf.height = h
            e.dxf.width = 1.0
        else:
            conteudo = e.plain_text(split=True)
            e.text = "\\P".join(conteudo)
            e.dxf.char_height = h


def inserir_titulo(msp, pav: Pavimento, caixa: Caixa, mm_unidade: float, regras: Regras):
    h = altura_texto(pav.escala, regras, titulo=True) / mm_unidade
    x = (caixa.x0 + caixa.x1) / 2
    y = caixa.y0 - 2.5 * h
    titulo = pav.nome if pav.nome.startswith("PAV") else f"PAVIMENTO {pav.nome}".strip()
    from ezdxf.enums import TextEntityAlignment

    msp.add_text(titulo, height=h, dxfattribs={"layer": regras.camadas["textos"]["layer"], "style": regras.texto["estilo"]}).set_placement(
        (x, y), align=TextEntityAlignment.TOP_CENTER
    )


def distribuir(msp, pavs: list[Pavimento]):
    """Cada entidade vai para o pavimento da sua vista (blocos) ou do mais próximo (demais)."""
    por_vista = {p.vista: p for p in pavs}
    for e in msp:
        p = None
        if e.dxftype() == "INSERT":
            m = BLOCO_REVIT.match(e.dxf.name)
            if m:
                p = por_vista.get(m.group("vista").strip())
        pts = pontos(e)
        if p is None:
            if not pts:
                continue
            x = sum(q[0] for q in pts) / len(pts)
            y = sum(q[1] for q in pts) / len(pts)
            p = min(pavs, key=lambda q: q.caixa.distancia(x, y))
        p.handles.add(e.dxf.handle)


def processar(entrada: Path, pasta_saida: Path, regras: Regras, oda: str | None = None, nomes: dict[str, str] | None = None,
              formato_saida: str = "DWG", log=print) -> dict:
    pasta_saida.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        if entrada.suffix.lower() == ".dwg":
            if not oda:
                raise RuntimeError("Para ler DWG é preciso o ODA File Converter (--oda).")
            log("Convertendo DWG -> DXF…")
            dxf = oda_converter(oda, entrada, tmp, "DXF")
        else:
            dxf = entrada

        log("Lendo o desenho…")
        doc = ler_dxf(dxf)
        mm_unidade = MM_POR_UNIDADE.get(doc.header.get("$INSUNITS", 0), 1.0)
        msp = doc.modelspace()
        rel = Relatorio()

        pavs = detectar_pavimentos(msp, regras, mm_unidade)
        if not pavs[0].nome:
            pavs[0].nome = nome_pavimento(entrada.stem)
        log(f"Pavimentos: {', '.join(p.nome for p in pavs)}")

        log("Limpando…")
        cat_blocos = limpar_modelo(doc, regras, rel)
        limpar_blocos(doc, cat_blocos, rel)
        apagar_folhas(doc, rel)
        preparar_camadas(doc, regras)

        if len(pavs) > 1:
            distribuir(msp, pavs)
        elif not pavs[0].caixa.valida:
            pavs[0].caixa = caixa_robusta([q for e in msp for q in pontos(e)])

        resultado = {"arquivo": entrada.name, "unidade_mm": mm_unidade, "pavimentos": [], "relatorio": {}}
        limpo = tmp / "limpo.dxf"
        if len(pavs) > 1:
            purgar(doc)
            doc.saveas(limpo)

        for pav in pavs:
            if nomes and pav.vista in nomes:
                pav.nome = nomes[pav.vista]
            d = doc if len(pavs) == 1 else ler_dxf(limpo)
            m = d.modelspace()
            if len(pavs) > 1:
                for e in list(m):
                    if e.dxf.handle not in pav.handles:
                        m.delete_entity(e)
            caixa = pav.caixa
            if not caixa.valida:
                rel.avisos.append(f"{pav.nome}: nenhum elemento ficou no pavimento.")
                continue
            pav.escala = escolher_escala(caixa.largura * mm_unidade, caixa.altura * mm_unidade, regras)
            ajustar_textos(m, pav.escala, mm_unidade, regras)
            inserir_titulo(m, pav, caixa, mm_unidade, regras)
            purgar(d)
            d.header["$TEXTSTYLE"] = regras.texto["estilo"]
            d.header["$CLAYER"] = "0"

            nome = "A-" + nome_arquivo_seguro(pav.nome)
            saida_dxf = (tmp if formato_saida == "DWG" else pasta_saida) / f"{nome}.dxf"
            d.saveas(saida_dxf)
            final = saida_dxf
            if formato_saida == "DWG":
                if not oda:
                    raise RuntimeError("Para gravar DWG é preciso o ODA File Converter (--oda).")
                final = oda_converter(oda, saida_dxf, pasta_saida, "DWG")
            log(f"Gravado {final.name} (escala 1:{pav.escala})")
            resultado["pavimentos"].append({
                "vista": pav.vista,
                "nome": pav.nome,
                "arquivo": final.name,
                "escala": pav.escala,
                "tamanho_m": [round(caixa.largura * mm_unidade / 1000, 1), round(caixa.altura * mm_unidade / 1000, 1)],
                "altura_texto_mm": round(altura_texto(pav.escala, regras), 2),
                "altura_titulo_mm": round(altura_texto(pav.escala, regras, True), 2),
            })

        resultado["relatorio"] = {
            "removidos": dict(rel.removidos),
            "movidos": dict(rel.movidos),
            "layers_sem_regra": dict(rel.layers_sem_regra.most_common(40)),
            "blocos_sem_regra": dict(rel.blocos_sem_regra.most_common(40)),
            "avisos": rel.avisos,
        }
        return resultado


def main(argv=None):
    ap = argparse.ArgumentParser(description="Limpeza de DWG de arquitetura (base para projetos de instalações).")
    ap.add_argument("entrada", nargs="+", type=Path, help="arquivos DWG ou DXF")
    ap.add_argument("--saida", type=Path, required=True, help="pasta de saída (a pasta A- do empreendimento)")
    ap.add_argument("--oda", default=os.environ.get("ODA_FILE_CONVERTER"), help="caminho do ODAFileConverter")
    ap.add_argument("--regras", type=Path, help="arquivo de regras (padrão: regras.json ao lado do script)")
    ap.add_argument("--formato", choices=["DWG", "DXF"], default="DWG")
    ap.add_argument("--nomes", help='JSON {"vista": "nome do pavimento"} para renomear pavimentos')
    ap.add_argument("--json", action="store_true", help="imprime o resultado em JSON (para o servidor CDE)")
    a = ap.parse_args(argv)
    regras = Regras(a.regras)
    nomes = json.loads(a.nomes) if a.nomes else None
    # Com --json, o andamento vai para o stderr (o servidor CDE mostra na tela) e o resultado, para o stdout.
    log = (lambda m: print(m, file=sys.stderr, flush=True)) if a.json else print
    resultados = []
    for f in a.entrada:
        try:
            resultados.append(processar(f, a.saida, regras, a.oda, nomes, a.formato, log))
        except Exception as ex:  # um arquivo com problema não impede os outros
            resultados.append({"arquivo": f.name, "erro": str(ex)})
            log(f"ERRO em {f.name}: {ex}")
    if a.json:
        print(json.dumps(resultados, ensure_ascii=False))
    else:
        print(json.dumps(resultados, ensure_ascii=False, indent=2))
    return 0 if all("erro" not in r for r in resultados) else 1


if __name__ == "__main__":
    sys.exit(main())
