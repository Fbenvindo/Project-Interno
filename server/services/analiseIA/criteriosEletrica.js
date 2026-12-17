// Base de conhecimento da análise de projetos elétricos: o que o escritório verifica em cada seção
// do checklist (modelos "Check List - ELE C" comercial, galpão e residencial) e os critérios
// internos que prevalecem sobre o mínimo da norma.
//
// É esta base, e não o modelo de linguagem, que define a "inteligência pericial" do escritório.
// Para ajustar a análise, edite os textos daqui: não é preciso mexer no código.
//
// As seções são reconhecidas por palavras do título (a numeração muda entre as tipologias).
// Os critérios por item são reconhecidos por palavras da descrição do item.

const NORMAS_ELETRICA = [
  'ABNT NBR 5410:2004 (versão corrigida 2008) – Instalações elétricas de baixa tensão',
  'ABNT NBR 5419:2015, partes 1 a 4 – Proteção contra descargas atmosféricas',
  'ABNT NBR 14039:2005 – Instalações elétricas de média tensão de 1,0 kV a 36,2 kV',
  'ABNT NBR ISO/CIE 8995-1 – Iluminação de ambientes de trabalho',
  'ABNT NBR 10898 – Sistema de iluminação de emergência',
  'ABNT NBR 9050 – Acessibilidade (alturas de comandos)',
  'NR-10 – Segurança em instalações e serviços em eletricidade',
  'Normas técnicas da concessionária local (padrão de entrada, medição e proteção geral)',
];

/** Critérios internos do escritório. Quando mais restritivos que a norma, prevalecem. */
const CRITERIOS_ESCRITORIO = [
  'Reserva nos quadros: 25% (acima do mínimo da NBR 5410).',
  'Partida de motores: abaixo de 7,5 CV partida direta; a partir disso, partida indireta.',
  'Linhas elétricas em rotas de fuga: especificadas para o tempo de resistência ao fogo aplicável ou 2 h.',
  'Grupo gerador: dimensionado considerando 3× a carga do pior motor na partida.',
  'Bombas: proteção térmica para todas, exceto a bomba principal de incêndio.',
  'Incêndio: cargas de incêndio com alimentação independente; botoeira ou comando na central de alarme para desligamento em caso de sinistro; cargas de emergência (ex.: pressurização de escada) coordenadas com o projeto de incêndio.',
  'DR: em tomadas de áreas molhadas, iluminação externa e chuveiros.',
  'SPDA: malhas ou anéis intermediários a no máximo 20 m; indicar bitolas de interligação dos elementos metálicos às descidas; indicar esperas nas descidas embutidas em pilar.',
  'Aterramento: indicar a resistência máxima de cada sistema; estratificação do solo antes da contratação da instaladora; definir se há aterramento exclusivo (ex.: data center).',
  'Memorial: critérios de dimensionamento explícitos (queda de tensão máxima, fatores de temperatura e agrupamento, folgas e carga reserva) e limite de fornecimento dos pontos de força.',
  'Automação: protocolos, pontos e limite de fornecimento definidos junto aos quadros (multimedidores, gerador, disjuntores).',
  'Coerência entre documentos: quantidade e potência de equipamentos e classe do SPDA iguais no memorial e nos desenhos.',
];

/**
 * Orientação por seção: onde procurar e o que verificar. `chaves` são trechos (sem acento, em
 * minúsculas) procurados no título da seção; vence a primeira regra que casar.
 */
const SECOES = [
  {
    chaves: ['memorial'],
    onde: 'Memorial descritivo e especificações técnicas.',
    verificar: [
      'O memorial descreve o sistema com parâmetros concretos (tensões, potências, critérios), não só texto genérico.',
      'Critérios de dimensionamento explícitos: queda de tensão (NBR 5410 6.2.7: 7% com subestação própria, 5% a partir do ponto de entrega em BT, circuitos terminais ≤ 4%), fatores de temperatura e agrupamento, reservas.',
      'Normas citadas nas edições vigentes.',
      'Especificações com dados suficientes para compra: tipo, classe de tensão, corrente, grau de proteção, material, ensaios.',
      'Coerência com os desenhos e diagramas.',
    ],
  },
  {
    chaves: ['entrada de energia'],
    onde: 'Memorial, cálculo de demanda, planta e detalhes da entrada e da cabine/subestação.',
    verificar: [
      'Diretriz ou viabilidade da concessionária anexada ou citada.',
      'Cálculo de demanda pelo padrão da concessionária, com potência instalada, fatores de demanda e resultado.',
      'Conceito de medição (BT, MT, individualizada) coerente com a demanda e o limite da concessionária.',
      'Alimentação dos equipamentos de incêndio independente (derivada antes da proteção geral, quando exigido).',
      'Detalhamento com planta, cortes, vistas, ventilação, cotas, aterramento e notas.',
    ],
  },
  {
    chaves: ['geracao', 'gerador'],
    onde: 'Memorial, cálculo do gerador, diagramas e planta/cortes da sala do gerador.',
    verificar: [
      'Lista das cargas atendidas pelo gerador.',
      'Cálculo do gerador considerando 3× a carga do pior motor na partida (critério do escritório).',
      'Funcionamento: partida, transferência (QTA), redundância, seleção e rejeição de cargas.',
      'Autonomia e volume de diesel (tanque diário e armazenamento).',
      'Sala técnica: ventilação, escape, acústica, acesso para manutenção.',
    ],
  },
  {
    chaves: ['ups', 'ininterrupta'],
    onde: 'Memorial, cálculo de UPS e baterias, diagramas e planta da sala.',
    verificar: [
      'Cargas críticas listadas e somadas.',
      'Potência da UPS com folga, autonomia e banco de baterias definidos.',
      'Topologia e redundância (N+1, 2N, by-pass).',
      'Sala de UPS/baterias detalhada (ventilação, carga estrutural, acesso).',
    ],
  },
  {
    chaves: ['fotovolta'],
    onde: 'Memorial, cálculo do sistema fotovoltaico, diagramas e planta de cobertura.',
    verificar: [
      'Cargas atendidas e geração estimada.',
      'Quantidade de módulos, inversores e strings.',
      'Proteções CC e CA (DPS, seccionamento) e interligação com a rede conforme concessionária.',
      'Diagrama do quadro de conexão.',
    ],
  },
  {
    chaves: ['media tensao'],
    onde: 'Diagramas unifilares de MT, estudo de curto-circuito e seletividade, memorial.',
    verificar: [
      'NBR 14039: proteção geral (relés 50/51 e 50N/51N ou conforme concessionária), TCs e TPs indicados.',
      'Correntes de curto-circuito e classes de tensão dos equipamentos (cubículos, seccionadoras).',
      'Estudo de seletividade MT × BT.',
      'Dados dos transformadores: potência, tensões, isolação, proteção térmica (alarme/desligamento), IP.',
      'Desligamento por sinistro a partir da central de alarme e alimentação independente das cargas de incêndio.',
      'Intertravamentos e fonte de comando (no-break/retificador).',
    ],
  },
  {
    chaves: ['baixa tensao'],
    onde: 'Diagramas unifilares dos quadros gerais de BT, memorial de cálculo.',
    verificar: [
      'Coordenação Ib ≤ In ≤ Iz e I2 ≤ 1,45·Iz (NBR 5410) para cada alimentador.',
      'Seletividade entre disjuntores dos quadros gerais.',
      'Icc e tensão de operação indicadas em cada quadro; forma construtiva e ensaio (NBR IEC 61439).',
      'DPS com classe indicada e coordenado com a NBR 5419-4.',
      'Multimedidores, TCs com corrente coerente, intertravamentos (Kirk), alarmes de temperatura do trafo.',
      'Barramento blindado: diagrama, correntes, cálculo de dimensionamento e queda de tensão trecho a trecho.',
      'Pontos para automação e limite de fornecimento.',
    ],
  },
  {
    chaves: ['diagramas de iluminacao', 'diagrama de iluminacao'],
    onde: 'Diagramas unifilares e quadros de carga dos quadros terminais.',
    verificar: [
      'Quadro de cargas com potência instalada, demandada, balanceamento de fases e reserva de 25% (critério do escritório).',
      'Tensão, Icc, barras de neutro e terra indicadas.',
      'Curva de disparo dos minidisjuntores e coordenação com os condutores.',
      'DR ≤ 30 mA em áreas molhadas, iluminação externa, chuveiros e demais casos da NBR 5410 5.1.3.2.2.',
      'DPS no quadro, com especificação.',
      'Identificação dos circuitos e descrição das cargas.',
    ],
  },
  {
    chaves: ['bombas', 'motores'],
    onde: 'Diagramas unifilares e funcionais dos quadros de bombas e motores, projeto hidráulico/incêndio.',
    verificar: [
      'Potências coerentes com os projetos hidráulico, de incêndio e de ar-condicionado.',
      'Partida direta abaixo de 7,5 CV e indireta a partir disso (critério do escritório).',
      'Proteção térmica em todas as bombas, exceto a principal de incêndio.',
      'Diagramas funcionais com numeração dos dispositivos e bornes para automação.',
      'Tensão, Icc, barra de terra e grau de proteção do quadro.',
    ],
  },
  {
    chaves: ['alimentadores'],
    onde: 'Plantas de distribuição de alimentadores, esquema vertical, detalhes de shafts.',
    verificar: [
      'Infraestrutura dimensionada (eletrocalhas, leitos, eletrodutos) com taxa de ocupação compatível (NBR 5410: 53% / 31% / 40%).',
      'TAGs dos alimentadores em planta coerentes com os diagramas.',
      'Pontos de força de ar-condicionado, bombas e sistemas especiais conforme os projetos dessas disciplinas.',
      'Shafts detalhados com cotas, furações e cortes; esquema vertical de quadros e alimentadores.',
      'Linhas em rotas de fuga especificadas para resistência ao fogo (critério do escritório: tempo aplicável ou 2 h).',
    ],
  },
  {
    chaves: ['unidades privativas'],
    onde: 'Plantas das unidades, diagramas dos quadros das unidades, detalhes.',
    verificar: [
      'Previsão de cargas mínima da NBR 5410 seção 9: pontos de luz e TUG por cômodo (1 a cada 3,5 m de perímetro em áreas molhadas, 1 a cada 5 m nas salas e dormitórios).',
      'Tomadas conforme layout de arquitetura e TUE para equipamentos > 10 A em circuito independente.',
      'DR ≤ 30 mA nos circuitos de áreas molhadas.',
      'Quadro na área de serviço, ocupação das caixas e bitolas das tubulações.',
      'Alturas de comandos conforme NBR 9050 nas unidades adaptáveis.',
    ],
  },
  {
    chaves: ['eletronicos', 'infraestrutura seca'],
    onde: 'Plantas e esquemas de telecomunicações, CFTV, controle de acesso e segurança.',
    verificar: [
      'Entrada de telefonia e DG conforme concessionária/operadora.',
      'Rede primária, pontos de voz e dados, CFTV, segurança perimetral, controle de acesso.',
      'Infraestrutura seca dimensionada e caminhos separados da energia.',
    ],
  },
  {
    chaves: ['distribuicao de tomadas', 'iluminacoes'],
    onde: 'Plantas de iluminação e tomadas, cálculo luminotécnico, legendas e notas.',
    verificar: [
      'Áreas atendidas conforme projeto luminotécnico e arquitetura.',
      'Iluminação de emergência (NBR 10898): blocos ou central, rotas de fuga, saídas e escadas.',
      'Cálculo luminotécnico com iluminância por ambiente (NBR ISO/CIE 8995-1).',
      'TUG e TUE conforme layout, áreas técnicas, poço do elevador, portões e equipamentos específicos.',
      'Alturas de interruptores e comandos conforme NBR 9050.',
      'Setorização dos circuitos e comandos; bitolas de tubulação e enfiação coerentes com os diagramas.',
    ],
  },
  {
    chaves: ['descarga atmosferica', 'spda', 'aterramento'],
    onde: 'Memorial do SPDA, gerenciamento de risco, plantas de cobertura, descidas, malha e detalhes.',
    verificar: [
      'Gerenciamento de risco conforme NBR 5419-2 (R1 e demais riscos aplicáveis, parâmetros e Ng documentados).',
      'Nível de proteção coerente com o gerenciamento de risco e igual no memorial e nos desenhos.',
      'Captação: esfera rolante (20/30/45/60 m) ou malha (5×5/10×10/15×15/20×20 m) para NP I a IV.',
      'Descidas: espaçamento médio de 10/10/15/20 m (NP I a IV), mínimo 2; continuidade das armaduras quando natural.',
      'Anéis intermediários a no máximo 20 m (critério do escritório).',
      'Equipotencialização (BEP), aterramento de elementos metálicos, trilhos de elevador, tubulações, fachadas.',
      'Resistência máxima de aterramento indicada para cada sistema e pontos de medição.',
      'Aterramento de energia (neutro dos trafos, painéis MT/BT) e de telecomunicações.',
    ],
  },
];

/**
 * Critérios específicos por item, reconhecidos por palavras da descrição (sem acento, minúsculas).
 * Todas as chaves de uma regra precisam aparecer na descrição.
 */
const ITENS = [
  { chaves: ['rotas de fuga'], criterio: 'Linhas em rotas de fuga especificadas para o tempo de resistência ao fogo aplicável ou 2 h (critério do escritório). Procurar a especificação do cabo (ex.: resistente ao fogo, NBR 13418 ou equivalente).' },
  { chaves: ['7,5'], criterio: 'Abaixo de 7,5 CV partida direta; a partir de 7,5 CV partida indireta (soft-starter, inversor ou estrela-triângulo). Conferir cada motor do diagrama.' },
  { chaves: ['25%'], criterio: 'Reserva de 25% nos quadros (critério do escritório), acima do mínimo da NBR 5410 (2 a 15% conforme o número de circuitos).' },
  { chaves: ['dr'], criterio: 'DR ≤ 30 mA nas tomadas de áreas molhadas, iluminação externa e chuveiros (NBR 5410 5.1.3.2.2 e critério do escritório). Conferir a corrente diferencial indicada.' },
  { chaves: ['dps'], criterio: 'DPS na entrada ou no quadro principal, com classe, Up e Imax/Iimp indicados e coordenação com a NBR 5419-4 (classe I quando houver SPDA ou linha aérea).' },
  { chaves: ['tvss'], criterio: 'DPS (TVSS) com classe de proteção indicada e coordenação com a NBR 5419-4.' },
  { chaves: ['gerenciamento de risco'], criterio: 'Cálculo conforme NBR 5419-2:2015, com R1 (e R2, R3, R4 quando aplicáveis) abaixo dos toleráveis e Ng do local documentado.' },
  { chaves: ['protec', 'termica'], criterio: 'Proteção térmica em todas as bombas, exceto a bomba principal de incêndio (critério do escritório).' },
  { chaves: ['botoeira'], criterio: 'Botoeira ou comando na central de alarme de incêndio para desligamento em caso de sinistro (critério do escritório).' },
  { chaves: ['alimentacao independente'], criterio: 'Cargas de incêndio com alimentação independente da proteção geral, conforme critério do escritório e exigência do Corpo de Bombeiros local.' },
  { chaves: ['incendio'], criterio: 'Conferir o conceito de alimentação das cargas de incêndio e a coordenação com o projeto de incêndio (cargas de emergência, pressurização de escada).' },
  { chaves: ['calculo', 'geracao autonoma'], criterio: 'Cálculo do gerador considerando 3× a carga do pior motor na partida (critério do escritório).' },
  { chaves: ['queda de tensao'], criterio: 'Limites da NBR 5410 6.2.7: 7% com subestação ou gerador próprio, 5% a partir do ponto de entrega em BT, circuitos terminais ≤ 4%. O cálculo deve aparecer trecho a trecho.' },
  { chaves: ['seletividade'], criterio: 'Estudo ou curvas de seletividade apresentados, com os ajustes dos disjuntores indicados.' },
  { chaves: ['balanceamento'], criterio: 'Correntes por fase indicadas no quadro de cargas, com desequilíbrio pequeno (referência usual ≤ 10%).' },
  { chaves: ['automacao'], criterio: 'Protocolos, pontos e limite de fornecimento definidos junto aos quadros (critério do escritório).' },
  { chaves: ['luminotecnico'], criterio: 'Cálculo luminotécnico com iluminância mantida por ambiente conforme NBR ISO/CIE 8995-1, uniformidade e fator de manutenção.' },
  { chaves: ['emergencia'], criterio: 'Iluminação de emergência conforme NBR 10898 e instrução técnica do Corpo de Bombeiros: autonomia, nível de iluminamento e sinalização de saídas.' },
  { chaves: ['pne'], criterio: 'Alturas de interruptores, tomadas e comandos conforme NBR 9050.' },
  { chaves: ['elevador'], criterio: 'Conferir os requisitos do fabricante do elevador e da NBR 16858 (tomada e iluminação do poço, aterramento do trilho).' },
  { chaves: ['estratificacao'], criterio: 'Estratificação do solo antes da contratação da instaladora (critério do escritório).' },
  { chaves: ['pontos de medicao'], criterio: 'Indicar a resistência máxima de aterramento de cada sistema e os pontos de medição (critério do escritório).' },
];

function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function temPalavra(texto, chave) {
  // Siglas curtas (ex.: "dr", "pne") precisam ser palavra inteira, aceitando plural ("DRs"),
  // para não casar dentro de outras palavras. As demais chaves casam como trecho.
  if (/^[a-z]{1,4}$/.test(chave)) return new RegExp(`(^|[^a-z0-9])${chave}s?([^a-z0-9]|$)`).test(texto);
  return texto.includes(chave);
}

/** Orientação da seção pelo título, ou null quando nenhuma regra casar. */
function orientacaoSecao(tituloSecao) {
  const t = normalizar(tituloSecao);
  return SECOES.find((s) => s.chaves.some((c) => temPalavra(t, c))) || null;
}

/** Critérios específicos que valem para a descrição do item. */
function criteriosItem(descricao) {
  const d = normalizar(descricao);
  return ITENS.filter((r) => r.chaves.every((c) => temPalavra(d, c))).map((r) => r.criterio);
}

module.exports = {
  disciplina: 'Elétrica',
  NORMAS: NORMAS_ELETRICA,
  CRITERIOS_ESCRITORIO,
  SECOES,
  ITENS,
  orientacaoSecao,
  criteriosItem,
  normalizar,
};
