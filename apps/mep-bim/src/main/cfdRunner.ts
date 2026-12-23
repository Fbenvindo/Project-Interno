// Roda o caso OpenFOAM no computador (app desktop): WSL no Windows, Docker ou OpenFOAM instalado
// (Linux/macOS). Acompanha a etapa (saída do Allrun) e a iteração do solver (log.buoyantSimpleFoam).
import { spawn, type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type ModoCfd = "wsl" | "docker" | "nativo";

export interface ProgressoCfd {
  etapa: string;
  iteracao: number;
  total: number;
  fim?: boolean;
  erro?: string;
}

/** Carrega o ambiente do OpenFOAM: o bashrc informado ou o primeiro das instalações usuais. */
export function scriptAmbiente(bashrc?: string): string {
  if (bashrc?.trim()) return `. '${bashrc.trim().replace(/'/g, "'\\''")}'`;
  return [
    "if ! command -v buoyantSimpleFoam >/dev/null 2>&1; then",
    '  for f in /usr/lib/openfoam/openfoam2412/etc/bashrc /usr/lib/openfoam/openfoam*/etc/bashrc /opt/openfoam*/etc/bashrc "$HOME"/OpenFOAM/OpenFOAM-v*/etc/bashrc; do',
    '    if [ -f "$f" ]; then . "$f"; break; fi',
    "  done",
    "fi",
  ].join("\n");
}

/** C:\pasta\caso → /mnt/c/pasta/caso (caminho do Windows visto de dentro do WSL). */
export function caminhoWsl(dir: string): string {
  const m = /^([a-zA-Z]):[\\/](.*)$/.exec(dir);
  if (!m)
    throw new Error(
      "A pasta do caso precisa estar num disco local (C:, D:…) para o WSL.",
    );
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`;
}

const aspas = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/** Comando que roda o Allrun do caso na pasta `dir`. */
export function comandoCfd(
  modo: ModoCfd,
  dir: string,
  bashrc?: string,
): { cmd: string; args: string[] } {
  if (modo === "docker")
    return {
      cmd: "docker",
      args: [
        "run",
        "--rm",
        "-v",
        `${dir}:/caso`,
        "-w",
        "/caso",
        "opencfd/openfoam-default:2412",
        "sh",
        "./Allrun",
      ],
    };
  const corpo = `${scriptAmbiente(bashrc)}\ncd ${aspas(modo === "wsl" ? caminhoWsl(dir) : dir)} && sh ./Allrun`;
  if (modo === "wsl")
    return { cmd: "wsl.exe", args: ["-e", "bash", "-lc", corpo] };
  return { cmd: "bash", args: ["-lc", corpo] };
}

/** Última iteração registrada no log do solver. */
export function iteracaoDoLog(log: string): number {
  const m = log.match(/\nTime = (\d+)/g);
  return m ? Number(m[m.length - 1].slice(8)) : 0;
}

export class ExecucaoCfd {
  private proc: ChildProcess | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private cancelado = false;

  constructor(
    private dir: string,
    private total: number,
    private onProgresso: (p: ProgressoCfd) => void,
  ) {}

  iniciar(modo: ModoCfd, bashrc?: string) {
    const { cmd, args } = comandoCfd(modo, this.dir, bashrc);
    let etapa = "Iniciando";
    let saida = "";
    const emitir = async (extra: Partial<ProgressoCfd> = {}) => {
      let it = 0;
      if (etapa === "buoyantSimpleFoam") {
        const log = await readFile(
          join(this.dir, "log.buoyantSimpleFoam"),
          "utf8",
        ).catch(() => "");
        it = iteracaoDoLog(log);
      } else if (etapa === "postProcess") it = this.total;
      this.onProgresso({ etapa, iteracao: it, total: this.total, ...extra });
    };
    try {
      this.proc = spawn(cmd, args, {
        cwd: modo === "nativo" ? this.dir : undefined,
        windowsHide: true,
      });
    } catch (e) {
      this.onProgresso({
        etapa,
        iteracao: 0,
        total: this.total,
        fim: true,
        erro: (e as Error).message,
      });
      return;
    }
    const ler = (b: Buffer) => {
      const s = b.toString();
      saida = (saida + s).slice(-4000);
      const m = s.match(/Rodando (\S+?)\.\.\./g);
      if (m) {
        etapa = m[m.length - 1].replace(/^Rodando /, "").replace(/\.\.\.$/, "");
        void emitir();
      }
    };
    this.proc.stdout?.on("data", ler);
    this.proc.stderr?.on("data", ler);
    this.timer = setInterval(() => void emitir(), 2000);
    this.proc.on("error", (e) => {
      this.parar();
      const dica =
        modo === "wsl"
          ? " Instale o WSL (Ubuntu) e o OpenFOAM v2412 dentro dele."
          : modo === "docker"
            ? " Instale o Docker Desktop e deixe-o aberto."
            : " Instale o OpenFOAM v2412 ou informe o bashrc dele.";
      this.onProgresso({
        etapa,
        iteracao: 0,
        total: this.total,
        fim: true,
        erro: `Não foi possível iniciar ${cmd}: ${e.message}.${dica}`,
      });
    });
    this.proc.on("close", async (code) => {
      this.parar();
      if (this.cancelado) {
        this.onProgresso({
          etapa,
          iteracao: 0,
          total: this.total,
          fim: true,
          erro: "Cancelado.",
        });
        return;
      }
      if (code === 0 && !/Falhou:/.test(saida)) {
        await emitir({ fim: true });
        return;
      }
      // Últimas linhas do log da etapa que falhou.
      const log = await readFile(join(this.dir, `log.${etapa}`), "utf8").catch(
        () => "",
      );
      const fim = (log || saida).trim().split("\n").slice(-12).join("\n");
      await emitir({
        fim: true,
        erro: `Falhou em ${etapa} (código ${code}).\n${fim}`,
      });
    });
  }

  cancelar() {
    this.cancelado = true;
    this.proc?.kill();
  }

  private parar() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
