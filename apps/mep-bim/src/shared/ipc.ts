// Contrato entre o processo principal (Electron) e o renderer.

export interface OpenedFile {
  name: string;
  path: string | null;
  data: Uint8Array;
}

export interface SaveRequest {
  defaultName: string;
  /** Texto (UTF-8) ou bytes (ex.: .zip). */
  content: string | Uint8Array;
  filters: { name: string; extensions: string[] }[];
  /** Grava direto neste arquivo do projeto (.seb/.json), sem diálogo ("Salvar"). */
  path?: string;
}

export interface OpenedTextFile {
  name: string;
  path: string | null;
  content: string;
}

export type FileFilter = { name: string; extensions: string[] };

/** Impressora instalada (Configurações › Impressão). */
export interface PrinterInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
}

/** Impressão de uma prancha (SVG no tamanho do papel). */
export interface PrintRequest {
  svg: string;
  widthMm: number;
  heightMm: number;
  /** null: impressora padrão do sistema. */
  printer: string | null;
  color: boolean;
  copies: number;
  /** Mostrar a janela de impressão do sistema. */
  dialog: boolean;
}

export interface PdfRequest {
  defaultName: string;
  /** Documento SVG completo da prancha. */
  svg: string;
  widthMm: number;
  heightMm: number;
}

/** Requisição HTTP feita pelo processo principal (CDE: sem CORS/CSP do renderer). */
export interface HttpRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}
export interface HttpResponse {
  status: number;
  contentType: string | null;
  body: Uint8Array;
}

/** Arquivos do resultado de um caso CFD (smarteasybim.json e os campos da última iteração). */
export interface ResultadoCfdArquivos {
  dir: string;
  meta: string;
  tempo: string;
  txt: Record<"C" | "V" | "U" | "T", string>;
}

export interface ProgressoCfdMsg {
  etapa: string;
  iteracao: number;
  total: number;
  fim?: boolean;
  erro?: string;
  dir?: string;
}

export interface DesktopApi {
  openIfc(): Promise<OpenedFile | null>;
  /** Vários IFC de uma vez (vínculos). */
  openIfcMany(): Promise<OpenedFile[]>;
  /** Relê um IFC pelo caminho (vínculos salvos no projeto); null se não existir mais. */
  readIfcPath(path: string): Promise<OpenedFile | null>;
  /** Arquivo recebido pela linha de comando / sistema operacional, se houver. */
  takePendingIfc(): Promise<OpenedFile | null>;
  saveFile(req: SaveRequest): Promise<string | null>;
  openTextFile(filters: FileFilter[]): Promise<OpenedTextFile | null>;
  /** Plantas em DWG ou DXF (fundos do projeto). */
  openDrawings(): Promise<OpenedFile[]>;
  savePdf(req: PdfRequest): Promise<string | null>;
  /**
   * Folha em DWG: o DXF gerado pelo app é convertido pelo ODA File Converter instalado no computador.
   * Devolve o caminho salvo, null se cancelado, ou { error } (conversor não encontrado ou falhou).
   */
  saveDwg(req: { defaultName: string; dxf: string }): Promise<string | null | { error: string }>;
  /** PDF da prancha em memória (para enviar ao CDE). */
  pdfBytes(req: PdfRequest): Promise<Uint8Array>;
  listPrinters(): Promise<PrinterInfo[]>;
  /** Imprime; devolve null quando foi para a impressora, ou o motivo da falha/cancelamento. */
  print(req: PrintRequest): Promise<string | null>;
  http(req: HttpRequest): Promise<HttpResponse>;
  /** Licença: ativação (janela de ativação) e sair. */
  license: {
    activate(server: string, key: string): Promise<{ cliente: string }>;
    quit(): void;
  };
  /** CFD: grava o caso numa pasta escolhida e roda o Allrun (WSL, Docker ou OpenFOAM nativo). */
  cfd: {
    run(req: { pasta: string; arquivos: Record<string, string>; total: number; modo: "wsl" | "docker" | "nativo"; bashrc?: string }): Promise<string | null>;
    cancel(): Promise<void>;
    /** Lê o resultado (pasta informada ou escolhida na janela); null se cancelado. */
    readResult(dir?: string): Promise<ResultadoCfdArquivos | null | { error: string }>;
    onProgress(cb: (p: ProgressoCfdMsg) => void): () => void;
  };
  on(channel: "menu:open" | "menu:fit" | "ifc:pending-available", cb: () => void): () => void;
}
