import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi } from "../shared/ipc";

const ALLOWED = new Set(["menu:open", "menu:fit", "ifc:pending-available"]);

const api: DesktopApi = {
  openIfc: () => ipcRenderer.invoke("ifc:open"),
  openIfcMany: () => ipcRenderer.invoke("ifc:openMany"),
  readIfcPath: (path) => ipcRenderer.invoke("ifc:readPath", path),
  takePendingIfc: () => ipcRenderer.invoke("ifc:pending"),
  saveFile: (req) => ipcRenderer.invoke("file:save", req),
  openTextFile: (filters) => ipcRenderer.invoke("file:openText", filters),
  openDrawings: () => ipcRenderer.invoke("file:openDrawings"),
  savePdf: (req) => ipcRenderer.invoke("file:savePdf", req),
  saveDwg: (req) => ipcRenderer.invoke("file:saveDwg", req),
  pdfBytes: (req) => ipcRenderer.invoke("file:pdfBytes", req),
  listPrinters: () => ipcRenderer.invoke("print:list"),
  print: (req) => ipcRenderer.invoke("print:svg", req),
  http: (req) => ipcRenderer.invoke("net:http", req),
  cfd: {
    run: (req) => ipcRenderer.invoke("cfd:run", req),
    cancel: () => ipcRenderer.invoke("cfd:cancel"),
    readResult: (dir) => ipcRenderer.invoke("cfd:readResult", dir),
    onProgress(cb) {
      const listener = (_e: unknown, p: Parameters<typeof cb>[0]) => cb(p);
      ipcRenderer.on("cfd:progress", listener);
      return () => ipcRenderer.removeListener("cfd:progress", listener);
    },
  },
  license: {
    activate: (server, key) => ipcRenderer.invoke("license:activate", server, key),
    quit: () => ipcRenderer.send("license:quit"),
  },
  on(channel, cb) {
    if (!ALLOWED.has(channel)) throw new Error(`Canal não permitido: ${channel}`);
    const listener = () => cb();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
};

contextBridge.exposeInMainWorld("desktop", api);
