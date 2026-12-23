import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } from "electron";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, normalize, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { ensureLicense, showLicenseDialog } from "./license";
import { ExecucaoCfd } from "./cfdRunner";
import { escolherArquivos } from "../core/cfd/resultado";
import type { ProgressoCfdMsg, ResultadoCfdArquivos } from "../shared/ipc";
import type { FileFilter, HttpRequest, HttpResponse, OpenedFile, OpenedTextFile, PdfRequest, PrinterInfo, PrintRequest, SaveRequest } from "../shared/ipc";

// Desempenho: o Chromium põe a janela em segundo plano (prioridade baixa e, no Windows 11,
// "Modo de eficiência"/EcoQoS) quando ela perde o foco, fica encoberta ou minimizada, e reduz
// os temporizadores. Num modelo BIM grande isso deixa tudo lento ao voltar para o app (e
// atrasa leituras de IFC e cálculos em andamento). Mantém o app sempre em prioridade normal
// e usa a placa de vídeo dedicada, quando houver.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-features", "UseEcoQoSForBackgroundProcess,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling");
app.commandLine.appendSwitch("force_high_performance_gpu");

// Em produção o renderer é servido por um protocolo próprio (app://), com
// origem estável e cabeçalho CSP, em vez de file://.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const RENDERER_DIR = join(__dirname, "../renderer");
// 'unsafe-eval' é exigido pelo web-ifc (o embind do Emscripten gera funções
// com new Function). O renderer só carrega conteúdo local do próprio app e
// roda com sandbox + contextIsolation, sem acesso direto ao Node.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:";

let mainWindow: BrowserWindow | null = null;
/** Arquivo passado na linha de comando (ex.: duplo clique em um .ifc). */
let pendingFile: string | null = process.argv.slice(1).find((a) => a.toLowerCase().endsWith(".ifc")) ?? null;

// IFCs abertos são de terceiros (arquitetura, estrutura, outras disciplinas): o app só lê.
// Nenhum salvamento pode cair em cima de um deles.
const readOnlyFiles = new Set<string>();
const keyOf = (p: string) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
const isReadOnly = (p: string) => readOnlyFiles.has(keyOf(p));

async function refuseReadOnly(p: string): Promise<boolean> {
  if (!isReadOnly(p)) return false;
  await dialog.showMessageBox(mainWindow!, {
    type: "warning",
    title: "Arquivo protegido",
    message: "Este IFC é um modelo de referência (de terceiros) e não pode ser alterado.",
    detail: `${basename(p)}\n\nEscolha outro nome ou outra pasta. O SmartEasyBIM só grava os seus próprios arquivos (projeto .seb e exportações).`,
  });
  return true;
}

async function readIfc(filePath: string): Promise<OpenedFile> {
  // Projeto .seb vinculado é de outra equipe, mas pode ser aberto e salvo como projeto depois.
  if (!/\.seb$/i.test(filePath)) readOnlyFiles.add(keyOf(filePath));
  const data = await readFile(filePath);
  return { name: basename(filePath), path: filePath, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: "SmartEasyBIM",
    backgroundColor: "#14171c",
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Sem redução de desempenho quando a janela perde o foco ou fica encoberta.
      backgroundThrottling: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  const devUrl = process.env["ELECTRON_RENDERER_URL"];
  if (!app.isPackaged && devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadURL("app://renderer/index.html");
}

function buildMenu() {
  const send = (channel: string) => () => mainWindow?.webContents.send(channel);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
      {
        label: "Arquivo",
        submenu: [
          { label: "Abrir IFC…", accelerator: "CmdOrCtrl+O", click: send("menu:open") },
          { type: "separator" },
          { role: "quit", label: "Sair" },
        ],
      },
      {
        label: "Exibir",
        submenu: [
          { label: "Enquadrar modelo", accelerator: "F", click: send("menu:fit") },
          { type: "separator" },
          { role: "reload", label: "Recarregar" },
          { role: "toggleDevTools", label: "Ferramentas do desenvolvedor" },
          { role: "togglefullscreen", label: "Tela cheia" },
        ],
      },
      {
        label: "Ajuda",
        submenu: [{ label: "Licença…", click: () => void showLicenseDialog(mainWindow) }],
      },
    ]),
  );
}

ipcMain.handle("ifc:open", async (): Promise<OpenedFile | null> => {
  const res = await dialog.showOpenDialog(mainWindow!, {
    title: "Abrir modelo IFC",
    filters: [{ name: "Modelos IFC ou do Revit (SmartEasyBIM)", extensions: ["ifc", "sebmod"] }],
    properties: ["openFile"],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  return readIfc(res.filePaths[0]);
});

ipcMain.handle("ifc:openMany", async (): Promise<OpenedFile[]> => {
  const res = await dialog.showOpenDialog(mainWindow!, {
    title: "Vincular modelos IFC ou projetos SmartEasyBIM",
    filters: [{ name: "Modelos IFC, do Revit ou projetos SmartEasyBIM", extensions: ["ifc", "sebmod", "seb"] }],
    properties: ["openFile", "multiSelections"],
  });
  if (res.canceled) return [];
  return Promise.all(res.filePaths.map(readIfc));
});

// Só modelos (.ifc, .sebmod) e projetos vinculados (.seb): o caminho vem do arquivo de projeto salvo pelo próprio usuário.
ipcMain.handle("ifc:readPath", async (_e, filePath: string): Promise<OpenedFile | null> => {
  if (typeof filePath !== "string" || !/\.(ifc|sebmod|seb)$/i.test(filePath)) return null;
  try {
    return await readIfc(filePath);
  } catch {
    return null;
  }
});

ipcMain.handle("ifc:pending", async (): Promise<OpenedFile | null> => {
  if (!pendingFile) return null;
  const file = pendingFile;
  pendingFile = null;
  return readIfc(file);
});

ipcMain.handle("file:openDrawings", async (): Promise<OpenedFile[]> => {
  const res = await dialog.showOpenDialog(mainWindow!, {
    title: "Plantas em DWG ou DXF",
    filters: [{ name: "Desenhos (DWG, DXF)", extensions: ["dwg", "dxf"] }],
    properties: ["openFile", "multiSelections"],
  });
  if (res.canceled) return [];
  return Promise.all(
    res.filePaths.map(async (p) => {
      const data = await readFile(p);
      return { name: basename(p), path: p, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
    }),
  );
});

ipcMain.handle("file:openText", async (_e, filters: FileFilter[]): Promise<OpenedTextFile | null> => {
  const res = await dialog.showOpenDialog(mainWindow!, { title: "Abrir arquivo", filters, properties: ["openFile"] });
  if (res.canceled || !res.filePaths[0]) return null;
  const path = res.filePaths[0];
  return { name: basename(path), path, content: await readFile(path, "utf8") };
});

// Prancha em PDF: o SVG é impresso por uma janela oculta, sem JavaScript, no tamanho exato do formato.
ipcMain.handle("file:savePdf", async (_e, req: PdfRequest): Promise<string | null> => {
  const res = await dialog.showSaveDialog(mainWindow!, {
    title: "Exportar prancha em PDF",
    defaultPath: req.defaultName,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (res.canceled || !res.filePath) return null;
  if (await refuseReadOnly(res.filePath)) return null;
  await writeFile(res.filePath, await renderPdf(req));
  return res.filePath;
});

/** Página HTML com o SVG da prancha no tamanho do papel (para PDF e impressão). */
async function sheetPage(req: { svg: string; widthMm: number; heightMm: number }): Promise<string> {
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${req.widthMm}mm ${req.heightMm}mm;margin:0}` +
    `html,body{margin:0;padding:0}svg{display:block;width:${req.widthMm}mm;height:${req.heightMm}mm}</style></head><body>${req.svg}</body></html>`;
  const tmp = join(app.getPath("temp"), `mep-bim-prancha-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);
  await writeFile(tmp, html, "utf8");
  return tmp;
}

// Impressoras instaladas e impressão direta das pranchas (Configurações › Impressão).
ipcMain.handle("print:list", async (): Promise<PrinterInfo[]> => {
  const list = (await mainWindow?.webContents.getPrintersAsync()) ?? [];
  return list.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault }));
});
ipcMain.handle("print:svg", async (_e, req: PrintRequest): Promise<string | null> => {
  const tmp = await sheetPage(req);
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await win.loadFile(tmp);
    return await new Promise<string | null>((resolve) =>
      win.webContents.print(
        {
          silent: !req.dialog,
          printBackground: true,
          color: req.color,
          copies: Math.max(1, Math.round(req.copies || 1)),
          ...(req.printer ? { deviceName: req.printer } : {}),
          margins: { marginType: "none" },
          // Tamanho do papel em mícrons (o da folha).
          pageSize: { width: Math.round(req.widthMm * 1000), height: Math.round(req.heightMm * 1000) },
        },
        (ok, reason) => resolve(ok ? null : reason || "cancelada"),
      ),
    );
  } finally {
    win.destroy();
    await rm(tmp, { force: true });
  }
});

async function renderPdf(req: PdfRequest): Promise<Buffer> {
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${req.widthMm}mm ${req.heightMm}mm;margin:0}` +
    `html,body{margin:0;padding:0}svg{display:block;width:${req.widthMm}mm;height:${req.heightMm}mm}</style></head><body>${req.svg}</body></html>`;
  const tmp = join(app.getPath("temp"), `mep-bim-prancha-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);
  await writeFile(tmp, html, "utf8");
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await win.loadFile(tmp);
    return await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  } finally {
    win.destroy();
    await rm(tmp, { force: true });
  }
}

// PDF em memória (envio das folhas ao CDE).
ipcMain.handle("file:pdfBytes", async (_e, req: PdfRequest): Promise<Uint8Array> => new Uint8Array(await renderPdf(req)));

// CDE: requisições ao servidor e ao armazenamento (S3) pelo processo principal — o renderer
// tem CSP restrita (só o próprio app) e o S3 exigiria CORS para a origem do app.
ipcMain.handle("net:http", async (_e, req: HttpRequest): Promise<HttpResponse> => {
  if (!/^https?:\/\//i.test(req.url)) throw new Error("Endereço inválido.");
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body as BodyInit | undefined });
  return { status: r.status, contentType: r.headers.get("content-type"), body: new Uint8Array(await r.arrayBuffer()) };
});

/**
 * ODA File Converter (gratuito, Open Design Alliance): grava o DWG a partir do DXF da folha. O app não
 * traz um gravador de DWG; procura o conversor instalado (ou o caminho em ODA_FILE_CONVERTER).
 */
const odaConfig = () => join(app.getPath("userData"), "oda-converter.txt");

async function findOdaConverter(): Promise<string | null> {
  const exists = async (p: string) => !!(await stat(p).catch(() => null))?.isFile();
  const env = process.env.ODA_FILE_CONVERTER;
  if (env && (await exists(env))) return env;
  const saved = (await readFile(odaConfig(), "utf8").catch(() => "")).trim();
  if (saved && (await exists(saved))) return saved;
  if (process.platform === "win32") {
    const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramW6432, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs"), "C:\\Program Files", "C:\\Program Files (x86)"];
    for (const root of [...new Set(roots.filter((r): r is string => !!r))]) {
      // Instalações conhecidas: <root>\ODA\ODAFileConverter 26.x\, <root>\ODA\ODA File Converter\, <root>\ODAFileConverter\.
      const candidates: string[] = [join(root, "ODAFileConverter", "ODAFileConverter.exe")];
      const odaDir = join(root, "ODA");
      const dirs = (await readdir(odaDir).catch(() => [] as string[])).sort().reverse();
      for (const d of dirs) candidates.push(join(odaDir, d, "ODAFileConverter.exe"));
      for (const exe of candidates) if (await exists(exe)) return exe;
    }
    return null;
  }
  for (const p of ["/usr/bin/ODAFileConverter", "/usr/local/bin/ODAFileConverter", "/Applications/ODAFileConverter.app/Contents/MacOS/ODAFileConverter"]) if (await exists(p)) return p;
  return null;
}

/** Não encontrou o conversor: pergunta onde ele está (e lembra o caminho). */
async function locateOdaConverter(): Promise<string | null> {
  const ask = await dialog.showMessageBox(mainWindow!, {
    type: "question",
    title: "ODA File Converter",
    message: "Para gravar DWG o app usa o ODA File Converter (gratuito), que não foi encontrado.",
    detail: "Se ele já está instalado, indique o ODAFileConverter.exe (normalmente em C:\\Program Files\\ODA\\ODAFileConverter <versão>). Se não, baixe em opendesign.com › Guestfiles › ODA File Converter.",
    buttons: ["Localizar ODAFileConverter.exe…", "Baixar o conversor", "Cancelar"],
    defaultId: 0,
    cancelId: 2,
  });
  if (ask.response === 1) void shell.openExternal("https://www.opendesign.com/guestfiles/oda_file_converter");
  if (ask.response !== 0) return null;
  const res = await dialog.showOpenDialog(mainWindow!, {
    title: "Localizar ODAFileConverter",
    filters: process.platform === "win32" ? [{ name: "ODAFileConverter.exe", extensions: ["exe"] }] : [],
    properties: ["openFile"],
  });
  const exe = res.canceled ? null : res.filePaths[0];
  if (!exe) return null;
  await writeFile(odaConfig(), exe, "utf8").catch(() => undefined);
  return exe;
}

ipcMain.handle("file:saveDwg", async (_e, req: { defaultName: string; dxf: string }): Promise<string | null | { error: string }> => {
  const exe = (await findOdaConverter()) ?? (await locateOdaConverter());
  if (!exe)
    return {
      error:
        "DWG não gravado: o ODA File Converter não foi encontrado. Instale-o (gratuito, opendesign.com › Guestfiles › ODA File Converter) ou indique o ODAFileConverter.exe. Enquanto isso, use Exportar DXF: o AutoCAD abre e salva como DWG.",
    };
  const res = await dialog.showSaveDialog(mainWindow!, { title: "Salvar folha em DWG", defaultPath: req.defaultName, filters: [{ name: "DWG", extensions: ["dwg"] }] });
  if (res.canceled || !res.filePath) return null;
  if (await refuseReadOnly(res.filePath)) return null;
  const work = await mkdtemp(join(tmpdir(), "seb-dwg-"));
  try {
    const inDir = join(work, "in");
    const outDir = join(work, "out");
    await mkdir(inDir, { recursive: true });
    await mkdir(outDir, { recursive: true });
    await writeFile(join(inDir, "folha.dxf"), req.dxf, "utf8");
    // Argumentos: pasta de entrada, de saída, versão, formato, recursivo, auditar, filtro.
    // Algumas versões do conversor saem com código diferente de 0 mesmo gravando o arquivo: vale o DWG gerado.
    const runErr = await new Promise<Error | null>((ok) =>
      execFile(exe, [inDir, outDir, "ACAD2018", "DWG", "0", "1", "*.dxf"], { timeout: 120000, windowsHide: true }, (err) => ok(err)),
    );
    const out = (await readdir(outDir).catch(() => [] as string[])).find((f) => /\.dwg$/i.test(f));
    if (!out) {
      const log = (await readdir(outDir).catch(() => [] as string[])).find((f) => /\.err$/i.test(f));
      const detail = log ? (await readFile(join(outDir, log), "utf8").catch(() => "")).trim().slice(0, 300) : runErr?.message;
      return { error: `O ODA File Converter (${exe}) não gerou o DWG${detail ? `: ${detail}` : ""}. Use Exportar DXF e salve como DWG no AutoCAD.` };
    }
    await copyFile(join(outDir, out), res.filePath);
    return res.filePath;
  } catch (e) {
    return { error: `Falha ao converter para DWG: ${e instanceof Error ? e.message : e}` };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
});

ipcMain.handle("file:save", async (_e, req: SaveRequest): Promise<string | null> => {
  // "Salvar" do projeto: grava direto no arquivo do próprio projeto (.seb ou .json), sem perguntar.
  if (req.path) {
    const ext = extname(req.path).toLowerCase();
    if ((ext === ".seb" || ext === ".json") && !isReadOnly(req.path)) {
      await writeFile(req.path, req.content, typeof req.content === "string" ? "utf8" : undefined);
      return req.path;
    }
  }
  const res = await dialog.showSaveDialog(mainWindow!, {
    title: "Salvar arquivo",
    defaultPath: req.defaultName,
    filters: req.filters,
  });
  if (res.canceled || !res.filePath) return null;
  if (await refuseReadOnly(res.filePath)) return null;
  if (typeof req.content === "string") await writeFile(res.filePath, req.content, "utf8");
  else await writeFile(res.filePath, req.content);
  return res.filePath;
});

// CFD: grava o caso numa pasta nova dentro da pasta escolhida e roda o Allrun.
let execucaoCfd: ExecucaoCfd | null = null;
ipcMain.handle(
  "cfd:run",
  async (e, req: { pasta: string; arquivos: Record<string, string>; total: number; modo: "wsl" | "docker" | "nativo"; bashrc?: string }) => {
    if (execucaoCfd) throw new Error("Já há um cálculo CFD em andamento.");
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: "Pasta onde gravar o caso CFD",
      properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const nome = req.pasta.replace(/[^\w.-]+/g, "_") || "caso_cfd";
    const dir = join(res.filePaths[0], nome);
    for (const [rel, txt] of Object.entries(req.arquivos)) {
      const alvo = normalize(join(dir, rel));
      if (!alvo.startsWith(normalize(dir) + sep)) continue;
      await mkdir(join(alvo, ".."), { recursive: true });
      await writeFile(alvo, txt, { encoding: "utf8", mode: rel === "Allrun" || rel === "Allclean" ? 0o755 : 0o644 });
    }
    const wc = e.sender;
    execucaoCfd = new ExecucaoCfd(dir, req.total, (p) => {
      const msg: ProgressoCfdMsg = { ...p, dir };
      if (!wc.isDestroyed()) wc.send("cfd:progress", msg);
      if (p.fim) execucaoCfd = null;
    });
    execucaoCfd.iniciar(req.modo, req.bashrc);
    return dir;
  },
);
ipcMain.handle("cfd:cancel", async () => execucaoCfd?.cancelar());
ipcMain.handle("cfd:readResult", async (_e, dirReq?: string): Promise<ResultadoCfdArquivos | null | { error: string }> => {
  let dir = dirReq;
  if (!dir) {
    const res = await dialog.showOpenDialog(mainWindow!, { title: "Pasta do caso CFD calculado", properties: ["openDirectory"] });
    if (res.canceled || !res.filePaths[0]) return null;
    dir = res.filePaths[0];
  }
  // Lista a pasta do caso e as pastas de tempo (um nível).
  const lista: string[] = [];
  for (const f of await readdir(dir, { withFileTypes: true })) {
    if (f.isFile()) lista.push(f.name);
    else if (f.isDirectory() && /^\d+(\.\d+)?$/.test(f.name))
      for (const g of await readdir(join(dir, f.name)).catch(() => [] as string[])) lista.push(`${f.name}/${g}`);
  }
  const esc = escolherArquivos(lista);
  if (!lista.includes("smarteasybim.json")) return { error: "A pasta não é um caso gerado pelo SmartEasyBIM (falta smarteasybim.json)." };
  if (!esc) return { error: "O caso ainda não tem resultado: rode o Allrun até o fim (ele grava U, T, C e V na última iteração)." };
  const ler = (p: string) => readFile(join(dir!, p), "utf8");
  const [meta, C, V, U, T] = await Promise.all([ler(esc.meta), ler(esc.arquivos.C), ler(esc.arquivos.V), ler(esc.arquivos.U), ler(esc.arquivos.T)]);
  return { dir, meta, tempo: esc.tempo, txt: { C, V, U, T } };
});

app.whenReady().then(() => {
  protocol.handle("app", async (request) => {
    const { pathname } = new URL(request.url);
    const filePath = normalize(join(RENDERER_DIR, decodeURIComponent(pathname)));
    if (!filePath.startsWith(normalize(RENDERER_DIR) + sep)) return new Response("Not found", { status: 404 });
    const response = await net.fetch(pathToFileURL(filePath).toString());
    const headers = new Headers(response.headers);
    if (filePath.endsWith(".html")) headers.set("Content-Security-Policy", CSP);
    if (filePath.endsWith(".wasm")) headers.set("Content-Type", "application/wasm");
    // Workers em módulo (leitor IFC) exigem o tipo JavaScript.
    if (filePath.endsWith(".js")) headers.set("Content-Type", "text/javascript");
    return new Response(response.body, { status: response.status, headers });
  });

  buildMenu();
  // O app só abre com licença válida (no app instalado); sem ela, a janela de ativação.
  void ensureLicense(createWindow);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void ensureLicense(createWindow);
  });
});

// macOS: arquivo aberto pelo Finder com o app já em execução.
app.on("open-file", (event, path) => {
  event.preventDefault();
  pendingFile = path;
  mainWindow?.webContents.send("ifc:pending-available");
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
