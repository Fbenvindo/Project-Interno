// Juntas das tubulações e raios das conexões pelos fabricantes: define a marca das pontas das
// conexões na planta unifilar (soldada: ponto; rosca, ranhura ou crimpagem: traço) e o raio das
// curvas no 3D e na planta.
import { RUN_TYPE_BY_ID, type Run } from "./runs";

export type PipeJoint = "soldada" | "rosca";

export const JOINT_PARAM = "Junta";

export const PIPE_JOINT_LABEL: Record<PipeJoint, string> = {
  soldada: "Soldada (solda, termofusão, brasagem)",
  rosca: "Roscada, ranhurada ou crimpada",
};

/** Junta do tubo pelo tipo: PVC soldável, CPVC, PPR, cobre: soldada; PVC roscável, aço (rosca ou ranhura), PEX: mecânica. */
export function pipeJoint(r: Pick<Run, "typeId" | "params">): PipeJoint {
  const p = String(r.params?.[JOINT_PARAM] ?? "");
  if (p === "soldada" || p === "rosca") return p;
  return /roscavel|incendio-aco|pex/.test(r.typeId) ? "rosca" : "soldada";
}

/** Tubulação desenhada em linha única com as marcas de junta (não dutos, bandejas ou eletrodutos). */
export function isPipeRun(r: Pick<Run, "typeId">): boolean {
  const t = RUN_TYPE_BY_ID[r.typeId];
  return !!t && t.segmentType === "IFCPIPESEGMENT" && !t.refnet;
}

/**
 * Raio da curva no eixo, em diâmetros: joelhos e curvas curtas de PVC, CPVC, PPR e cobre ≈ 1 D (o
 * centro da conexão); aço carbono soldado (curva de raio longo ANSI B16.9) 1,5 D; esgoto em PVC
 * (curva longa de 90°) 2 D.
 */
export function pipeBendFactor(r: Pick<Run, "typeId">): number {
  if (r.typeId === "incendio-aco") return 1.5;
  if (/esgoto|pluvial|ventilacao/.test(r.typeId)) return 2;
  return 1;
}
