// Menu superior (por disciplina) e faixa de ferramentas de cada um.
import type { DraftCmd } from "../desenho/useDraftTool";
import type { ArchKind } from "../../../core/arch";

export type TopTab =
  | "arquivo"
  | "criar"
  | "modificar"
  | "geral"
  | "modelo"
  | "arquitetura"
  | "estrutura"
  | "programa"
  | "eletrica"
  | "eletronica"
  | "hidraulica"
  | "incendio"
  | "climatizacao"
  | "coordenacao"
  | "pranchas"
  | "configuracoes";
export type DisciplineTab = "eletrica" | "eletronica" | "hidraulica" | "incendio" | "climatizacao";

export const TOP_TABS: { id: TopTab; label: string }[] = [
  { id: "arquivo", label: "Arquivo" },
  { id: "criar", label: "Criar" },
  { id: "modificar", label: "Modificar" },
  { id: "geral", label: "Geral" },
  { id: "modelo", label: "Modelo" },
  { id: "arquitetura", label: "Arquitetura" },
  { id: "estrutura", label: "Estrutura" },
  { id: "programa", label: "Programa" },
  { id: "eletrica", label: "Elétrica" },
  { id: "eletronica", label: "Sist. eletrônicos" },
  { id: "hidraulica", label: "Hidráulica" },
  { id: "incendio", label: "Incêndio" },
  { id: "climatizacao", label: "Climatização" },
  { id: "coordenacao", label: "Coordenação" },
  { id: "pranchas", label: "Pranchas" },
  { id: "configuracoes", label: "Configurações" },
];

// ---- Disciplina de trabalho (escolhida ao entrar no aplicativo) ------------------------------

export type Workspace = "eletrica" | "eletronica" | "hidraulica" | "incendio" | "hvac" | "coordenacao" | "geral";

/** Menus de qualquer disciplina. */
export const COMMON_TABS: TopTab[] = ["arquivo", "criar", "modificar", "geral", "modelo", "pranchas", "configuracoes"];

export const WORKSPACES: { id: Workspace; label: string; hint: string; tab: TopTab | null }[] = [
  { id: "eletrica", label: "Elétrica", hint: "Pontos, entrada de energia, infraestrutura e circuitos", tab: "eletrica" },
  { id: "eletronica", label: "Sistemas eletrônicos", hint: "Dados, comunicação, SDAI, controle de acesso, CFTV…", tab: "eletronica" },
  { id: "hidraulica", label: "Hidráulica", hint: "Água fria e quente, esgoto, pluvial e gás", tab: "hidraulica" },
  { id: "incendio", label: "Incêndio", hint: "Sprinklers, hidrantes, bombas e rede", tab: "incendio" },
  { id: "hvac", label: "HVAC", hint: "Distribuição de ar, equipamentos e rede frigorífica", tab: "climatizacao" },
  { id: "coordenacao", label: "Coordenação", hint: "Interferências, quantitativos, referências e gestão", tab: "coordenacao" },
  { id: "geral", label: "Geral", hint: "Todas as funcionalidades", tab: null },
];

/** Menus mostrados na disciplina de trabalho: os comuns e o da disciplina (Geral: todos). */
export function tabsFor(ws: Workspace): TopTab[] {
  if (ws === "geral") return TOP_TABS.map((t) => t.id);
  const own = WORKSPACES.find((w) => w.id === ws)?.tab;
  return TOP_TABS.map((t) => t.id).filter((id) => COMMON_TABS.includes(id) || id === own);
}

/** Ferramenta ativa: define o painel da direita e o modo de edição. */
export type ToolSpec =
  | { kind: "propriedades" }
  | { kind: "locacao"; componentId: string }
  | {
      kind: "tracado";
      typeId: string;
      /** Continuar a partir da ponta de um trecho: começa nela, com a bitola e o sistema dele. */
      from?: { start: [number, number, number]; size: string; system: string; circuit?: string | null };
    }
  | { kind: "circuitos" }
  | { kind: "calc"; which: "eletrica" | "hidraulica" | "hvac" | "frigo" | "perda" }
  | { kind: "quantitativos" }
  | { kind: "interferencias" }
  | { kind: "pranchas" }
  | { kind: "biblioteca" }
  | { kind: "vinculos" }
  | { kind: "coordenadas" }
  | { kind: "instalacoes" }
  | { kind: "perfil" }
  | { kind: "visibilidade" }
  | { kind: "grupos" }
  | { kind: "desenho"; cmd: DraftCmd }
  | { kind: "arq"; elem: ArchKind; structural?: boolean }
  | { kind: "gestao" }
  | { kind: "fundos" }
  | { kind: "externos" }
  | { kind: "luminotecnico" }
  | { kind: "cfd" }
  | { kind: "programa"; section: "tipos" | "ambientes" };

export type Tool = ToolSpec & { n: number };

export type ActionId =
  | "abrirIfc"
  | "novoProjetoDwg"
  | "exemplo"
  | "exemploApartamento"
  | "vincularIfc"
  | "abrirProjeto"
  | "salvarProjeto"
  | "salvarProjetoComo"
  | "exportarIfc"
  | "limparCache"
  | "desfazer"
  | "definirPasso"
  | "refazer"
  | "temaClaro"
  | "temaEscuro"
  | "cores"
  | "renderizar"
  | "vistaPlanta"
  | "vista3d"
  | "enquadrar"
  | "corte"
  | "removerCortes"
  | "exportarIfcDisciplinas"
  | "novaFolha"
  | "folhasPlantas"
  | "propriedades"
  | "novoElemento"
  | "exportarBiblioteca"
  | "importarBiblioteca"
  | "fluxogramas"
  | "novoFluxograma"
  | "fluxogramasAgua"
  | "novoFluxogramaAgua"
  | "pecasArquitetura"
  | "atalhosTeclado"
  | "cfgUnidades"
  | "cfgExibicao"
  | "cfgDesenho"
  | "cfgMouse"
  | "cfgImpressao"
  | "cfgDesempenho"
  | "modoVoo";

export interface RibbonButton {
  key: string;
  label: string;
  icon: string;
  tool?: ToolSpec;
  action?: ActionId;
  /** Exige um modelo aberto. */
  needsModel?: boolean;
}

export interface RibbonGroup {
  label: string;
  buttons: RibbonButton[];
}

export interface DisciplineCfg {
  label: string;
  /** Cor da disciplina (ícones e destaque) e cor de texto com contraste. */
  color: string;
  text: string;
  /** Grupos da biblioteca de componentes. */
  groups: string[];
  /** Tipos de trecho. */
  runs: string[];
}

export const DISCIPLINE_TABS: Record<DisciplineTab, DisciplineCfg> = {
  eletrica: {
    label: "Elétrica",
    color: "#F59E0B",
    text: "#B45309",
    groups: ["Iluminação", "Tomadas e comandos", "Entrada de energia", "Telecom e segurança"],
    runs: ["eletroduto-pvc", "eletroduto-aco-eletrolitico", "eletroduto-aco", "eletroduto-flexivel", "eletroduto-flexivel-reforcado", "eletroduto-pead", "eletrocalha", "perfilado", "leito", "barramento-gimi-bxe-cu", "barramento-gimi-bxe-al", "barramento-schneider-kta", "barramento-bbtec-espacada", "barramento-novemp-mbi", "barramento-cobre", "barramento-aluminio", "eletroduto-dados"],
  },
  eletronica: {
    label: "Sistemas eletrônicos",
    color: "#7C3AED",
    text: "#6D28D9",
    groups: ["Telecom e segurança", "Incêndio"],
    runs: ["eletroduto-dados", "eletroduto-pvc", "eletroduto-flexivel", "eletroduto-flexivel-reforcado", "eletroduto-aco-eletrolitico", "eletroduto-aco", "eletroduto-pead", "eletrocalha", "perfilado", "leito"],
  },
  hidraulica: {
    label: "Hidráulica",
    color: "#0284C7",
    text: "#0369A1",
    groups: ["Hidráulica"],
    runs: ["agua-fria", "agua-quente", "esgoto", "pluvial", "gas-cobre", "agua-fria-roscavel", "agua-quente-aquatherm", "agua-fria-ppr", "agua-quente-ppr", "agua-fria-pex", "agua-quente-pex", "esgoto-reforcado", "ventilacao"],
  },
  incendio: {
    label: "Incêndio",
    color: "#DC2626",
    text: "#B91C1C",
    groups: ["Incêndio"],
    runs: ["incendio-aco", "incendio-cpvc"],
  },
  climatizacao: {
    label: "Climatização",
    color: "#0D9488",
    text: "#0F766E",
    groups: ["Climatização"],
    runs: ["duto-retangular", "duto-soldado", "duto-circular", "duto-oval", "duto-mpu", "frigorifica-cobre", "dreno-condensado"],
  },
};

const draw = (cmd: DraftCmd, label: string, icon: string): RibbonButton => ({ key: `d-${cmd}`, label, icon, tool: { kind: "desenho", cmd }, needsModel: true });
const loc = (key: string, label: string, icon: string, componentId: string): RibbonButton => ({ key, label, icon, tool: { kind: "locacao", componentId }, needsModel: true });
const arq = (key: string, label: string, icon: string, elem: ArchKind, structural = false): RibbonButton => ({ key, label, icon, tool: { kind: "arq", elem, ...(structural ? { structural } : {}) }, needsModel: true });
const run = (key: string, label: string, icon: string, typeId: string): RibbonButton => ({ key, label, icon, tool: { kind: "tracado", typeId }, needsModel: true });

export const RIBBON: Record<TopTab, RibbonGroup[]> = {
  arquivo: [
    {
      label: "Projeto",
      buttons: [
        { key: "novo-projeto", label: "Novo projeto", icon: "importar", action: "abrirIfc" },
        { key: "novo-dwg", label: "Novo projeto (DWG/DXF)", icon: "planta", action: "novoProjetoDwg" },
        { key: "abrir-projeto", label: "Abrir projeto", icon: "abrir", action: "abrirProjeto" },
        { key: "salvar-projeto", label: "Salvar", icon: "salvar", action: "salvarProjeto", needsModel: true },
        { key: "salvar-como", label: "Salvar como", icon: "salvar", action: "salvarProjetoComo", needsModel: true },
      ],
    },
    {
      label: "Referências (IFC de terceiros)",
      buttons: [
        { key: "vincular", label: "Vincular IFC", icon: "vinculo", action: "vincularIfc", needsModel: true },
        { key: "exemplo", label: "Exemplo", icon: "exemplo", action: "exemplo" },
        { key: "exemplo-apto", label: "Exemplo apartamento", icon: "planta", action: "exemploApartamento" },
      ],
    },
    {
      label: "Exportar",
      buttons: [
        { key: "exportar-ifc", label: "Exportar IFC", icon: "exportar", action: "exportarIfc", needsModel: true },
        { key: "exportar-ifc-disc", label: "IFC por disciplina", icon: "exportar", action: "exportarIfcDisciplinas", needsModel: true },
      ],
    },
    {
      label: "Biblioteca",
      buttons: [
        { key: "familias", label: "Importar elementos em IFC", icon: "familia", tool: { kind: "biblioteca" } },
        { key: "novo-elemento-arq", label: "Novo elemento", icon: "elNovo", action: "novoElemento" },
        { key: "exportar-biblioteca", label: "Exportar biblioteca", icon: "exportar", action: "exportarBiblioteca" },
        { key: "importar-biblioteca", label: "Importar biblioteca", icon: "importar", action: "importarBiblioteca" },
      ],
    },
    {
      label: "Fundo",
      buttons: [
        { key: "tema-claro", label: "Branco", icon: "sol", action: "temaClaro" },
        { key: "tema-escuro", label: "Preto", icon: "lua", action: "temaEscuro" },
      ],
    },
    {
      label: "Desempenho",
      buttons: [{ key: "limpar-cache", label: "Limpar cache de modelos", icon: "importar", action: "limparCache" }],
    },
  ],
  criar: [
    {
      label: "Desenho",
      buttons: [
        draw("linha", "Linha", "dLinha"),
        draw("arco", "Arco", "dArco"),
        draw("circulo", "Círculo", "dCirculo"),
        draw("elipse", "Elipse", "dElipse"),
      ],
    },
    {
      label: "Formas",
      buttons: [
        draw("quadrado", "Quadrado", "dQuadrado"),
        draw("retangulo", "Retângulo", "dRetangulo"),
        draw("triangulo", "Triângulo", "dTriangulo"),
        draw("poligonal", "Poligonal", "dPoligonal"),
      ],
    },
    {
      label: "Anotação",
      buttons: [
        draw("texto", "Texto", "dTexto"),
        draw("cota-ortogonal", "Cota ortogonal", "dCotaOrto"),
        draw("cota-inclinada", "Cota inclinada", "dCotaInclinada"),
        draw("cota-sequencia", "Cota em sequência", "dCotaSeq"),
        draw("cota-angular", "Cota angular", "dCotaAngular"),
        draw("coordenada", "Indicar coordenada", "gIndicar"),
        draw("tag", "TAG de equipamento", "dTag"),
        draw("tag-prumada", "TAG de prumada", "dTagPrumada"),
      ],
    },
    {
      label: "Elemento",
      buttons: [
        { key: "novo-elemento", label: "Novo elemento", icon: "elNovo", action: "novoElemento" },
        { key: "biblioteca-elementos", label: "Biblioteca", icon: "familia", tool: { kind: "biblioteca" } },
      ],
    },
  ],
  modificar: [
    {
      label: "Histórico",
      buttons: [
        { key: "desfazer", label: "Desfazer", icon: "desfazer", action: "desfazer" },
        { key: "refazer", label: "Refazer", icon: "refazer", action: "refazer" },
      ],
    },
    {
      label: "Área de transferência",
      buttons: [draw("copiar", "Copiar", "mCopiar"), draw("recortar", "Recortar", "mRecortar"), draw("colar", "Colar", "mColar")],
    },
    {
      label: "Modificar",
      buttons: [draw("mover", "Mover", "mMover"), draw("apagar", "Apagar", "mApagar"), draw("estender", "Estender", "mEstender"), draw("conectar", "Conectar", "mConectar"), draw("desvio", "Desvio", "mDesvio"), draw("alinhar", "Alinhar", "mAlinhar"), draw("offset", "Offset", "mOffset"), draw("matriz", "Matriz", "mMatriz"), draw("espelhar", "Espelhar", "mEspelhar"), draw("rotacionar", "Rotacionar", "mRotacionar")],
    },
    {
      label: "Passo",
      buttons: [{ key: "passo", label: "Passo", icon: "mMover", action: "definirPasso" }],
    },
    {
      label: "Repetir",
      buttons: [{ key: "grupos", label: "Grupos", icon: "predio", tool: { kind: "grupos" }, needsModel: true }],
    },
  ],
  geral: [
    {
      label: "Corte",
      buttons: [
        draw("corte-selecao", "Corte pela seleção", "corte"),
        draw("corte-linha", "Corte por linha", "gCorteLinha"),
        { key: "remover-cortes", label: "Remover cortes", icon: "gSemCorte", action: "removerCortes", needsModel: true },
      ],
    },
    {
      label: "Vistas",
      buttons: [draw("ampliacao", "Ampliação", "gAmpliacao"), draw("isometrico", "Isométrico", "isometrico"), draw("vista-3d", "Vista 3D no local", "gVista3d"), draw("recorte-retangulo", "Recorte retangular", "gRecorteRet"), draw("recorte-poligonal", "Recorte poligonal", "gRecortePol")],
    },
    {
      label: "Medir",
      buttons: [draw("medir-distancia", "Distância", "gMedDist"), draw("medir-area", "Área", "gMedArea"), draw("medir-angulo", "Ângulo", "gMedAng")],
    },
  ],
  modelo: [
    {
      label: "Vistas",
      buttons: [
        { key: "vista-planta", label: "Planta", icon: "planta", action: "vistaPlanta", needsModel: true },
        { key: "vista-3d", label: "3D", icon: "3d", action: "vista3d", needsModel: true },
        { key: "enquadrar", label: "Enquadrar", icon: "enquadrar", action: "enquadrar", needsModel: true },
        { key: "modo-voo", label: "Voo", icon: "gVista3d", action: "modoVoo", needsModel: true },
        { key: "corte", label: "Corte", icon: "corte", action: "corte", needsModel: true },
        { key: "cores", label: "Cores", icon: "cores", action: "cores", needsModel: true },
        { key: "renderizar", label: "Renderizar", icon: "renderizar", action: "renderizar", needsModel: true },
        { key: "visibilidade", label: "Visibilidade geral", icon: "olho", tool: { kind: "visibilidade" }, needsModel: true },
      ],
    },
    {
      label: "Referências",
      buttons: [
        { key: "vinculos", label: "Vínculos IFC", icon: "vinculo", tool: { kind: "vinculos" }, needsModel: true },
        { key: "coordenadas", label: "Coordenadas", icon: "coordenadas", tool: { kind: "coordenadas" }, needsModel: true },
        { key: "fundos", label: "Fundos DWG", icon: "planta", tool: { kind: "fundos" }, needsModel: true },
        { key: "externos", label: "Pontos e luminárias externos", icon: "tomada", tool: { kind: "externos" }, needsModel: true },
      ],
    },
    {
      label: "Empreendimento",
      buttons: [{ key: "perfil", label: "Perfil do empreendimento", icon: "predio", tool: { kind: "perfil" } }],
    },
    {
      label: "Consulta",
      buttons: [
        { key: "selecionar", label: "Selecionar", icon: "selecionar", tool: { kind: "propriedades" }, needsModel: true },
        { key: "propriedades", label: "Propriedades", icon: "propriedades", action: "propriedades", needsModel: true },
        { key: "quantitativos", label: "Quantitativos", icon: "quantitativos", tool: { kind: "quantitativos" }, needsModel: true },
        { key: "interferencias", label: "Interferências", icon: "interferencias", tool: { kind: "interferencias" }, needsModel: true },
      ],
    },
  ],
  arquitetura: [
    {
      label: "Construir",
      buttons: [arq("a-parede", "Parede", "aParede", "parede"), arq("a-porta", "Porta", "aPorta", "porta"), arq("a-janela", "Janela", "aJanela", "janela"), arq("a-piso", "Piso / laje", "aLaje", "laje")],
    },
    {
      label: "Modificar",
      buttons: [draw("mover", "Mover", "mMover"), draw("copiar", "Copiar", "mCopiar"), draw("apagar", "Apagar", "mApagar")],
    },
    {
      label: "Consulta",
      buttons: [
        { key: "a-selecionar", label: "Selecionar", icon: "selecionar", tool: { kind: "propriedades" }, needsModel: true },
        { key: "a-quantitativos", label: "Quantitativos", icon: "quantitativos", tool: { kind: "quantitativos" }, needsModel: true },
      ],
    },
  ],
  estrutura: [
    {
      label: "Estrutura",
      buttons: [
        arq("e-pilar", "Pilar", "aPilar", "pilar"),
        arq("e-viga", "Viga", "aViga", "viga"),
        arq("e-laje", "Laje", "aLaje", "laje", true),
        arq("e-parede", "Parede estrutural", "aParede", "parede", true),
      ],
    },
    {
      label: "Modificar",
      buttons: [draw("mover", "Mover", "mMover"), draw("copiar", "Copiar", "mCopiar"), draw("apagar", "Apagar", "mApagar")],
    },
    {
      label: "Consulta",
      buttons: [
        { key: "e-selecionar", label: "Selecionar", icon: "selecionar", tool: { kind: "propriedades" }, needsModel: true },
        { key: "e-quantitativos", label: "Quantitativos", icon: "quantitativos", tool: { kind: "quantitativos" }, needsModel: true },
      ],
    },
  ],
  programa: [
    {
      label: "Padrão do escritório",
      buttons: [{ key: "prog-tipos", label: "Equipamentos", icon: "equipamento", tool: { kind: "programa", section: "tipos" } }],
    },
    {
      label: "Projeto",
      buttons: [{ key: "prog-ambientes", label: "Ambientes", icon: "planta", tool: { kind: "programa", section: "ambientes" }, needsModel: true }],
    },
  ],
  eletrica: [
    {
      label: "Pontos",
      buttons: [
        loc("tomada", "Tomada", "tomada", "tomada-baixa"),
        loc("interruptor", "Interruptor simples", "interruptor", "interruptor-simples"),
        loc("interruptor-paralelo", "Paralelo", "interruptor", "interruptor-paralelo"),
        loc("interruptor-intermediario", "Intermediário", "interruptor", "interruptor-intermediario"),
        loc("interruptor-bipolar", "Bipolar", "interruptor", "interruptor-bipolar"),
        loc("luminaria", "Luminária", "luminaria", "lum-embutir-6060"),
        loc("quadro", "Quadro terminal", "quadro", "quadro-distribuicao"),
      ],
    },
    {
      label: "Entrada de energia",
      buttons: [
        loc("mec-ii", "MEC II", "mec", "mec-ii"),
        loc("mec-iv", "MEC IV", "mec", "mec-iv"),
        loc("mec-vi", "MEC VI", "mec", "mec-vi"),
        loc("mec-ix", "MEC IX", "mec", "mec-ix"),
        loc("mec-xii", "MEC XII", "mec", "mec-xii"),
        loc("cofre-derivacao", "Cofre de derivação", "quadro", "cofre-derivacao"),
        loc("qgbt", "QGBT modular", "quadro", "qgbt"),
      ],
    },
    {
      label: "Infraestrutura",
      buttons: [
        run("eletroduto", "Eletroduto rígido", "eletroduto", "eletroduto-pvc"),
        run("eletroduto-flex", "Eletroduto flexível", "eletrodutoFlex", "eletroduto-flexivel"),
        run("eletrocalha", "Eletrocalha", "eletrocalha", "eletrocalha"),
        run("perfilado", "Perfilado", "perfilado", "perfilado"),
        run("leito", "Leito", "eletrocalha", "leito"),
        run("barramento", "Barramento blindado", "barramento", "barramento-gimi-bxe-cu"),
        { key: "instalacoes", label: "Instalações", icon: "gInstal", tool: { kind: "instalacoes" } },
      ],
    },
    {
      label: "Circuitos",
      buttons: [
        { key: "circuitos", label: "Circuitos", icon: "circuito", tool: { kind: "circuitos" }, needsModel: true },
        { key: "externos-lum", label: "Pontos e luminárias externos", icon: "luminaria", tool: { kind: "externos" }, needsModel: true },
        { key: "luminotecnico", label: "Cálculo luminotécnico", icon: "luminaria", tool: { kind: "luminotecnico" }, needsModel: true },
        { key: "queda", label: "Queda de tensão", icon: "calculo", tool: { kind: "calc", which: "eletrica" } },
      ],
    },
    {
      label: "Fluxograma",
      buttons: [
        { key: "fluxogramas", label: "Fluxogramas", icon: "fluxo", action: "fluxogramas", needsModel: true },
        { key: "novo-fluxograma", label: "Novo fluxograma", icon: "fluxoNovo", action: "novoFluxograma", needsModel: true },
        { key: "perfil-el", label: "Perfil do empreendimento", icon: "predio", tool: { kind: "perfil" } },
      ],
    },
  ],
  eletronica: [
    {
      label: "Dados e comunicação",
      buttons: [
        loc("dados", "Dados", "dados", "ponto-dados"),
        loc("tv", "TV", "dados", "ponto-tv"),
        loc("wifi", "Wi-Fi", "wifi", "access-point"),
      ],
    },
    {
      label: "Segurança",
      buttons: [loc("cftv", "CFTV", "camera", "camera-cftv")],
    },
    {
      label: "SDAI",
      buttons: [
        loc("el-detector", "Detector", "detector", "detector-fumaca"),
        loc("el-acionador", "Acionador", "acionador", "acionador-manual"),
        loc("el-sirene", "Sirene", "sirene", "sirene"),
      ],
    },
    {
      label: "Infraestrutura",
      buttons: [
        run("el-eletroduto-dados", "Eletroduto de dados", "eletroduto", "eletroduto-dados"),
        run("el-eletroduto", "Eletroduto rígido", "eletroduto", "eletroduto-pvc"),
        run("el-eletroduto-flex", "Eletroduto flexível", "eletrodutoFlex", "eletroduto-flexivel"),
        run("el-eletrocalha", "Eletrocalha", "eletrocalha", "eletrocalha"),
        run("el-perfilado", "Perfilado", "perfilado", "perfilado"),
        run("el-leito", "Leito", "eletrocalha", "leito"),
      ],
    },
  ],
  coordenacao: [
    {
      label: "Compatibilização",
      buttons: [
        { key: "c-interferencias", label: "Interferências", icon: "interferencias", tool: { kind: "interferencias" }, needsModel: true },
        { key: "c-quantitativos", label: "Quantitativos", icon: "quantitativos", tool: { kind: "quantitativos" }, needsModel: true },
      ],
    },
    {
      label: "Referências",
      buttons: [
        { key: "c-vinculos", label: "Vínculos IFC", icon: "vinculo", tool: { kind: "vinculos" }, needsModel: true },
        { key: "c-coordenadas", label: "Coordenadas", icon: "coordenadas", tool: { kind: "coordenadas" }, needsModel: true },
        { key: "c-fundos", label: "Fundos DWG", icon: "planta", tool: { kind: "fundos" }, needsModel: true },
      ],
    },
    {
      label: "Gestão (ISO 19650)",
      buttons: [{ key: "c-gestao", label: "Documentos e emissões", icon: "quantitativos", tool: { kind: "gestao" }, needsModel: true }],
    },
  ],
  hidraulica: [
    {
      label: "Pontos",
      buttons: [
        // Só os pontos de AF, AQ (se aplicável) e esgoto, sem a peça.
        loc("pt-bacia-cx", "Bacia c/ caixa", "bacia", "pontos-bacia-caixa-acoplada"),
        loc("pt-bacia-vd", "Bacia c/ válvula", "bacia", "pontos-bacia-valvula-descarga"),
        loc("pt-lavatorio", "Lavatório", "lavatorio", "pontos-lavatorio-suspenso"),
        loc("pt-pia", "Pia", "pia", "pontos-pia-cozinha-bancada"),
        loc("pt-tanque", "Tanque", "pia", "pontos-tanque-coluna"),
        loc("pt-chuveiro", "Chuveiro", "chuveiro", "pontos-chuveiro-registros"),
        loc("pt-mlr", "Máq. roupa", "equipamento", "pontos-maquina-lavar-roupa"),
        loc("pt-mll", "Máq. louça", "equipamento", "pontos-maquina-lavar-louca"),
        loc("pt-ducha", "Ducha hig.", "chuveiro", "pontos-ducha-higienica"),
        loc("pt-mictorio", "Mictório", "bacia", "pontos-mictorio"),
        loc("pt-af", "Água fria", "registro", "ponto-agua-fria"),
        loc("pt-aq", "Água quente", "registro", "ponto-agua-quente"),
        loc("pt-es", "Esgoto parede", "ralo", "saida-esgoto-parede"),
        loc("pt-esp", "Esgoto piso", "ralo", "ponto-esgoto"),
        loc("ralo", "Ralo", "ralo", "ralo-sifonado"),
        loc("registro", "Registro", "registro", "registro-gaveta"),
      ],
    },
    {
      label: "Peças com pontos",
      buttons: [
        loc("p-bacia-cx", "Bacia c/ caixa", "bacia", "peca-bacia-caixa-acoplada"),
        loc("p-bacia-vd", "Bacia c/ válvula", "bacia", "peca-bacia-valvula-descarga"),
        loc("p-lavatorio", "Lavatório", "lavatorio", "peca-lavatorio-suspenso"),
        loc("p-pia", "Pia", "pia", "peca-pia-cozinha-bancada"),
        loc("p-tanque", "Tanque", "pia", "peca-tanque-coluna"),
        loc("p-chuveiro", "Chuveiro", "chuveiro", "peca-chuveiro-registros"),
        loc("p-mlr", "Máq. roupa", "equipamento", "peca-maquina-lavar-roupa"),
        loc("p-mll", "Máq. louça", "equipamento", "peca-maquina-lavar-louca"),
        loc("p-ducha", "Ducha hig.", "chuveiro", "peca-ducha-higienica"),
        loc("p-mictorio", "Mictório", "bacia", "peca-mictorio"),
        { key: "pecas-arq", label: "Substituir da arquitetura", icon: "bacia", action: "pecasArquitetura", needsModel: true },
      ],
    },
    {
      label: "Registros e válvulas",
      buttons: [
        loc("rg-deca", "Gaveta Deca", "registro", "registro-gaveta-deca"),
        loc("rp-deca", "Pressão Deca", "registro", "registro-pressao-deca"),
        loc("esfera", "Esfera Tupy", "registro", "valvula-esfera-tupy"),
        loc("retencao", "Retenção", "registro", "retencao-horizontal"),
        loc("retencao-v", "Retenção vert.", "registro", "retencao-vertical"),
        loc("globo", "Globo", "registro", "valvula-globo"),
        loc("angular", "Angular", "registro", "registro-angular"),
        loc("borboleta", "Borboleta", "registro", "valvula-borboleta"),
        loc("filtro-y", "Filtro Y", "registro", "filtro-y-bronze"),
        loc("ventosa", "Ventosa", "registro", "ventosa-bronze"),
        loc("boia", "Boia", "registro", "torneira-boia"),
        loc("valvula-pe", "Válvula de pé", "registro", "valvula-pe"),
      ],
    },
    {
      label: "Redutoras de pressão",
      buttons: [
        loc("vrp-bronze", "Bronze", "registro", "redutora-bronze"),
        loc("vrp-caleffi", "Caleffi direta", "registro", "redutora-caleffi-direta"),
        loc("vrp-576", "Caleffi 576", "equipamento", "redutora-caleffi-576"),
        loc("vrp-578", "Caleffi 578", "equipamento", "redutora-caleffi-578"),
        loc("crp-bermad", "Conjunto Bermad", "equipamento", "conjunto-redutor-bermad"),
        loc("crp-bermad-sol", "Bermad c/ solenoide", "equipamento", "conjunto-redutor-bermad-solenoide"),
      ],
    },
    {
      label: "Bombas",
      buttons: [
        loc("b-bc92", "BC-92 Schneider", "bomba", "bomba-bc92-schneider"),
        loc("b-cr", "CR Grundfos", "bomba", "bomba-cr-grundfos"),
        loc("b-megabloc", "Megabloc KSB", "bomba", "bomba-megabloc-ksb"),
        loc("b-booster", "Booster", "bomba", "bomba-booster"),
        loc("b-sp", "Submersa poço", "bomba", "bomba-sp-grundfos"),
        loc("b-unilift", "Drenagem", "bomba", "bomba-unilift-grundfos"),
        loc("b-xfp", "Esgoto XFP", "bomba", "bomba-xfp-sulzer"),
        loc("b-sanimat", "Sanimat", "bomba", "estacao-sanimat-sulzer"),
        loc("b-drainlift", "DrainLift", "bomba", "estacao-drainlift-wilo"),
        loc("b-alpha2", "Circulador", "bomba", "bomba-alpha2-grundfos"),
      ],
    },
    {
      label: "Ralos",
      buttons: [
        loc("cx-sifonada", "Caixa sifonada", "ralo", "caixa-sifonada-tigre"),
        loc("ralo-linear", "Ralo linear", "ralo", "ralo-linear-tigre"),
      ],
    },
    {
      label: "Tubulações",
      buttons: [
        run("agua-fria", "Água fria", "tubulacao", "agua-fria"),
        run("agua-quente", "Água quente", "tubulacao", "agua-quente"),
        run("esgoto", "Esgoto", "tubulacao", "esgoto"),
        run("pluvial", "Pluvial", "gota", "pluvial"),
        run("gas", "Gás", "tubulacao", "gas-cobre"),
      ],
    },
    {
      label: "Linhas Tigre",
      buttons: [
        run("af-roscavel", "Roscável", "tubulacao", "agua-fria-roscavel"),
        run("aq-aquatherm", "Aquatherm", "tubulacao", "agua-quente-aquatherm"),
        run("af-ppr", "PPR fria", "tubulacao", "agua-fria-ppr"),
        run("aq-ppr", "PPR quente", "tubulacao", "agua-quente-ppr"),
        run("af-pex", "PEX fria", "tubulacao", "agua-fria-pex"),
        run("aq-pex", "PEX quente", "tubulacao", "agua-quente-pex"),
        run("es-reforcado", "Esgoto reforç.", "tubulacao", "esgoto-reforcado"),
        run("ventilacao", "Ventilação", "tubulacao", "ventilacao"),
      ],
    },
    {
      label: "Isométrico",
      buttons: [draw("isometrico", "Isométrico", "isometrico")],
    },
    {
      label: "Cálculo",
      buttons: [{ key: "calc-af", label: "Água fria", icon: "calculo", tool: { kind: "calc", which: "hidraulica" } }],
    },
    {
      label: "Fluxograma",
      buttons: [
        { key: "fluxogramas-af", label: "Fluxogramas", icon: "fluxo", action: "fluxogramasAgua", needsModel: true },
        { key: "novo-fluxograma-af", label: "Novo fluxograma (água fria)", icon: "fluxoNovo", action: "novoFluxogramaAgua", needsModel: true },
        { key: "perfil-hid", label: "Perfil do empreendimento", icon: "predio", tool: { kind: "perfil" } },
      ],
    },
  ],
  incendio: [
    {
      label: "Pontos",
      buttons: [
        loc("sprinkler", "Sprinkler", "sprinkler", "sprinkler-pendente"),
        loc("detector", "Detector", "detector", "detector-fumaca"),
        loc("acionador", "Acionador", "acionador", "acionador-manual"),
        loc("sirene", "Sirene", "sirene", "sirene"),
        loc("hidrante", "Hidrante", "hidrante", "abrigo-hidrante"),
      ],
    },
    {
      label: "Bombas",
      buttons: [loc("b-incendio", "Conjunto de bombas", "bomba", "bomba-incendio-conjunto")],
    },
    {
      label: "Tubulações",
      buttons: [run("rede-incendio", "Rede", "tubulacao", "incendio-aco"), run("rede-cpvc", "TigreFire", "tubulacao", "incendio-cpvc")],
    },
  ],
  climatizacao: [
    {
      label: "Distribuição de ar",
      buttons: [
        loc("difusor", "Difusor", "difusor", "difusor-6060"),
        loc("grelha", "Grelha", "grelha", "grelha-retorno"),
        run("duto", "Duto", "duto", "duto-retangular"),
        run("duto-circ", "Duto circular", "duto", "duto-circular"),
        run("duto-oval", "Duto oval", "duto", "duto-oval"),
        run("duto-mpu", "Duto MPU", "duto", "duto-mpu"),
      ],
    },
    {
      label: "Equipamentos",
      buttons: [
        loc("hiwall", "Hi-wall", "evaporadora", "evaporadora-hiwall"),
        loc("cassete", "Cassete", "equipamento", "evaporadora-cassete"),
        loc("dutada", "Dutada", "evaporadora", "evaporadora-dutada"),
        loc("piso-teto", "Piso-teto", "evaporadora", "evaporadora-piso-teto"),
        loc("condensadora", "Condensadora", "condensadora", "condensadora"),
        loc("vrf", "VRF", "condensadora", "condensadora-vrf"),
        loc("chiller", "Chiller", "condensadora", "chiller-ar"),
        loc("torre", "Torre", "exaustor", "torre-resfriamento"),
        loc("exaustor", "Exaustor", "exaustor", "exaustor"),
      ],
    },
    {
      label: "Rede frigorífica",
      buttons: [
        run("frigo", "Linha frigorífica", "tubulacao", "frigorifica-cobre"),
        loc("refnet-coletor", "Coletor refnet", "tubulacao", "refnet-coletor"),
        loc("caixa-split", "Caixa split", "tubulacao", "caixa-split"),
        run("dreno", "Dreno", "tubulacao", "dreno-condensado"),
        { key: "calc-frigo", label: "Dimensionar", icon: "calculo", tool: { kind: "calc", which: "frigo" }, needsModel: true },
      ],
    },
    {
      label: "Cálculo",
      buttons: [
        { key: "calc-duto", label: "Dutos", icon: "calculo", tool: { kind: "calc", which: "hvac" } },
        { key: "calc-perda", label: "Perda de carga", icon: "calculo", tool: { kind: "calc", which: "perda" }, needsModel: true },
        { key: "cfd", label: "CFD (OpenFOAM)", icon: "difusor", tool: { kind: "cfd" }, needsModel: true },
      ],
    },
  ],
  pranchas: [
    {
      label: "Prancha",
      buttons: [
        { key: "prancha", label: "Folhas", icon: "prancha", tool: { kind: "pranchas" }, needsModel: true },
        { key: "nova-folha", label: "Nova folha", icon: "prancha", action: "novaFolha", needsModel: true },
        { key: "folhas-plantas", label: "Folhas das plantas", icon: "planta", action: "folhasPlantas", needsModel: true },
      ],
    },
    {
      label: "Gestão (ISO 19650)",
      buttons: [{ key: "gestao", label: "Documentos e emissões", icon: "quantitativos", tool: { kind: "gestao" }, needsModel: true }],
    },
  ],
  configuracoes: [
    {
      label: "Operação e visualização",
      buttons: [
        { key: "cfg-unidades", label: "Unidades", icon: "dCotaOrto", action: "cfgUnidades" },
        { key: "cfg-exibicao", label: "Exibição", icon: "olho", action: "cfgExibicao" },
        { key: "cfg-desenho", label: "Auxílios de desenho", icon: "dLinha", action: "cfgDesenho" },
        { key: "cfg-impressao", label: "Impressão", icon: "impressora", action: "cfgImpressao" },
        { key: "cfg-desempenho", label: "Desempenho", icon: "importar", action: "cfgDesempenho" },
      ],
    },
    {
      label: "Mouse",
      buttons: [{ key: "cfg-mouse", label: "Botões do mouse", icon: "mouse", action: "cfgMouse" }],
    },
    {
      label: "Teclado",
      buttons: [{ key: "atalhos", label: "Atalhos do teclado", icon: "teclado", action: "atalhosTeclado" }],
    },
  ],
};

// TAG de equipamentos (quadros, bombas, hidrantes, condensadoras, evaporadoras…) também nas disciplinas.
for (const t of ["eletrica", "hidraulica", "incendio", "climatizacao"] as const) RIBBON[t].push({ label: "Anotação", buttons: [draw("tag", "TAG de equipamento", "dTag"), draw("tag-prumada", "TAG de prumada", "dTagPrumada")] });

/** Disciplina da faixa (para cores e filtros) a partir da aba superior. */
export const disciplineOfTab = (t: TopTab): DisciplineCfg | null => (t in DISCIPLINE_TABS ? DISCIPLINE_TABS[t as DisciplineTab] : null);

/** Chave do botão que corresponde à ferramenta ativa (para destacá-lo). */
export function sameTool(a: ToolSpec, b: ToolSpec | undefined): boolean {
  if (!b || a.kind !== b.kind) return false;
  if (a.kind === "locacao" && b.kind === "locacao") return a.componentId === b.componentId;
  if (a.kind === "tracado" && b.kind === "tracado") return a.typeId === b.typeId;
  if (a.kind === "calc" && b.kind === "calc") return a.which === b.which;
  if (a.kind === "programa" && b.kind === "programa") return a.section === b.section;
  if (a.kind === "desenho" && b.kind === "desenho") return a.cmd === b.cmd;
  if (a.kind === "arq" && b.kind === "arq") return a.elem === b.elem && !!a.structural === !!b.structural;
  return true;
}
