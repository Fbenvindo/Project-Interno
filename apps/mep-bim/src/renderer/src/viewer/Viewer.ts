import { buttonOf, comboOf, DEFAULT_MOUSE_BINDINGS, dragOnElement, modsOf, navButtons, pickModeOf, sameMods, type MouseBindings, type MouseButton, type PickMode } from "../../../core/mouseBindings";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { label3Point, measure3Text, type Measure3 } from "../../../core/measure";
import type { ComponentMesh } from "../../../core/library";
import type { SurfaceHit } from "../../../core/placement";
import { segmentBasis } from "../../../core/runs";
import type { Vec3 } from "../../../core/types";
import type { ElementMesh } from "../../../ifc/loadIfc";
import { ModelBatches, type RGBA } from "./modelBatches";

export type ColorMode = "ifc" | "disciplina";

import type { PointVisual, Visual } from "../../../core/mepScene";
export type { PointVisual, Visual };
/** Guia de referência tracejada (ex.: elemento na perpendicular do trecho em desenho). */
export type GuideVisual = { kind: "guia"; start: Vec3; end: Vec3 };
export type PreviewItem = (Visual | GuideVisual) & { ok: boolean };

export type ExtraLayer = "points" | "runs";

/** Contexto do cursor entregue ao modo de edição. */
export interface PointerContext {
  /** Raio da câmera pelo cursor (cena). */
  ray: { origin: Vec3; direction: Vec3 };
  shift: boolean;
  /** Objeto criado no app (ponto ou trecho) sob o cursor, se estiver na frente do modelo. */
  objectId: number | null;
  objectPoint: Vec3 | null;
  /** Posição do cursor sobre o objeto (cena), quando conhecida (ex.: na planta: para escolher a face da caixa). */
  cursor?: Vec3 | null;
  /** Tamanho aproximado de um pixel da tela (m) perto do cursor: tolerâncias de rastreamento. */
  pxSize?: number;
}

/** Modo de edição: o visualizador informa a superfície sob o cursor e os cliques. */
/** Cortes da vista 3D, em coordenadas da cena (null = desligado). */
export interface SectionPlanes {
  /** Mantém o que está abaixo desta cota (Y). */
  horizontal: number | null;
  /** Corte vertical perpendicular a X: mantém x ≤ pos (ou ≥ pos se invertido). */
  x: { pos: number; invert: boolean } | null;
  /** Corte vertical perpendicular a Z: mantém z ≤ pos (ou ≥ pos se invertido). */
  z: { pos: number; invert: boolean } | null;
}

export interface PlacementHandler {
  /** Superfície desejada quando o modo é usado na planta 2D (padrão: teto). */
  surface?(): "parede" | "teto" | "piso";
  hover(hit: SurfaceHit | null, ctx: PointerContext): PreviewItem[];
  click(hit: SurfaceHit | null, ctx: PointerContext): void;
  /** Duplo clique (ex.: finalizar um trecho). */
  doubleClick?(): void;
  /**
   * Na planta, pontos/caixas empilhados (mesma posição em planta, alturas diferentes) sob o
   * clique: com dois ou mais, a planta pergunta qual usar antes do clique.
   */
  stacked?(ctx: PointerContext): { id: number; label: string; point: Vec3 }[];
}

interface Entry {
  mesh: THREE.Mesh;
  ifcMaterial: THREE.Material;
  disciplineMaterial: THREE.Material;
  layer: "model" | ExtraLayer;
}

/** Camada dos Mesh de cada elemento do modelo: usados na seleção, não desenhados (os blocos desenham). */
const PICK_LAYER = 1;

/** Visualizador 3D: modelo IFC em blocos (um THREE.Mesh por elemento para seleção), pontos locados, filtros e locação. */
/** Opacidade dos elementos transparentes pela Visibilidade da vista. */
const TRANSPARENT_OPACITY = 0.25;

export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  /**
   * Vista axonométrica (sem perspectiva): câmera ortográfica que acompanha a de perspectiva (a
   * órbita e o zoom continuam nela); a altura vista é a do campo de visão na distância do alvo.
   */
  private orthoCam = new THREE.OrthographicCamera();
  private axo = false;
  private viewCam(): THREE.Camera {
    if (!this.axo) return this.camera;
    const o = this.orthoCam;
    const dist = Math.max(0.01, this.camera.position.distanceTo(this.controls.target));
    const h = 2 * dist * Math.tan((this.camera.fov * Math.PI) / 360);
    const w = h * this.camera.aspect;
    o.left = -w / 2;
    o.right = w / 2;
    o.top = h / 2;
    o.bottom = -h / 2;
    o.near = -dist * 20 - 200;
    o.far = dist * 50 + 2000;
    o.position.copy(this.camera.position);
    o.quaternion.copy(this.camera.quaternion);
    o.updateProjectionMatrix();
    o.updateMatrixWorld();
    return o;
  }
  /** Perspectiva (padrão) ou axonométrica (sem perspectiva, com escala na folha). */
  setAxonometric(on: boolean) {
    if (this.axo === on) return;
    this.axo = on;
    this.requestRender();
  }
  isAxonometric() {
    return this.axo;
  }
  private controls: OrbitControls;
  private modelGroup = new THREE.Group();
  private pointsGroup = new THREE.Group();
  private runsGroup = new THREE.Group();
  private staticPreviewGroup = new THREE.Group();
  private spacesGroup = new THREE.Group();
  /** Mapa de iluminâncias (cálculo luminotécnico), com cor por vértice. */
  private lightMapGroup = new THREE.Group();
  /** Resultado do CFD: cortes coloridos e setas da direção do ar. */
  private cfdGroup = new THREE.Group();
  private cfdVolume: THREE.Mesh | null = null;
  private shiftDown = false;
  private clipPlanes: THREE.Plane[] = [];
  private placementListeners = new Set<() => void>();
  private staticPreviewItems: PreviewItem[] = [];
  private spaceOutlineItems: { points: Vec3[]; selected: boolean }[] = [];
  private removeKeyListeners = () => {};
  private previewGroup = new THREE.Group();
  private entries = new Map<number, Entry>();
  private materialCache = new Map<string, THREE.Material>();
  private geometryCache = new Map<string, THREE.BufferGeometry>();
  /** Geometria das famílias importadas (mm → m), por malha. */
  /**
   * Geometrias das peças com modelo próprio (famílias, eletrodutos, caixas), pelo conteúdo da
   * malha: peças iguais (mesmo recriadas a cada edição) usam a mesma geometria, e ela é liberada
   * (dispose, na memória e na GPU) quando nenhum objeto da cena a usa mais.
   */
  private meshGeometry = new Map<string, { geometry: THREE.BufferGeometry; edges: THREE.BufferGeometry; refs: number }>();
  private meshKeys = new WeakMap<ComponentMesh, string>();
  /** Famílias com cores dos materiais (modo de cor "IFC"/original). */
  private vertexColorMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private edgeMaterial = new THREE.LineBasicMaterial({ color: 0x2b2f36, transparent: true, opacity: 0.55 });
  private selectionMaterial = new THREE.MeshLambertMaterial({ color: 0x00e5ff, emissive: 0x004455, side: THREE.DoubleSide });
  private highlightMaterial = new THREE.MeshLambertMaterial({ color: 0xff2d55, emissive: 0x440011, side: THREE.DoubleSide });
  private ghostMaterial = new THREE.MeshLambertMaterial({ color: 0x9aa4b2, transparent: true, opacity: 0.08, depthWrite: false });
  /** Modelo desenhado em blocos; o Mesh de cada elemento só é desenhado em destaque. */
  private batches = new ModelBatches(this.ghostMaterial);
  /** Cores de cada elemento do modelo nos dois modos (IFC e disciplina). */
  private modelColors = new Map<number, { ifc: RGBA; disc: RGBA }>();
  private previewOk = new THREE.MeshLambertMaterial({ color: 0x2fbf71, emissive: 0x0c3a20, transparent: true, opacity: 0.75 });
  private previewBad = new THREE.MeshLambertMaterial({ color: 0xef5350, emissive: 0x3a0c0c, transparent: true, opacity: 0.6 });
  private colorMode: ColorMode = "ifc";
  private selected = new Set<number>();
  private sectionPlanes: THREE.Plane[] = [];
  private extraPlanes: THREE.Plane[] = [];
  private highlighted = new Set<number>();
  private ghosted = false;
  /** Elementos transparentes nesta vista (Visibilidade: disciplina ou tipo "transparente"). */
  private transparent = new Set<number>();
  private visible: Set<number> | null = null;
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private needsRender = true;
  private pointerDown: { x: number; y: number } | null = null;
  private placement: PlacementHandler | null = null;
  private hoverPos: { x: number; y: number } | null = null;
  private hoverDirty = false;

  onPick: (expressID: number | null, mode: PickMode) => void = () => {};
  /** Janela de seleção (arrastar com o botão esquerdo fora dos comandos de locação/traçado). */
  onPickMany: (ids: number[], mode: PickMode) => void = () => {};
  /** Clique com o botão direito sem arrastar (menu de contexto): elemento sob o cursor ou null. */
  onContext: (expressID: number | null, clientX: number, clientY: number) => void = () => {};
  private rightDown: { x: number; y: number; button: number } | null = null;
  private boxStart: { x: number; y: number } | null = null;
  // ---- Mover arrastando com o botão direito (em Selecionar) ----
  /** Elementos que podem ser arrastados (pontos e trechos do projeto). */
  canMove: (id: number) => boolean = () => false;
  /** Deslocamento final do arraste (cena, metros). */
  onMoveBy: (d: Vec3, copy: boolean) => void = () => {};
  private moveDrag: { start: THREE.Vector3; d: Vec3; copy: boolean; mask: number; button: number } | null = null;
  /** Ortogonal (botão ORTO): o arraste fica preso ao eixo dominante; Shift inverte. */
  ortho = false;
  /** Passo do arraste de mover (m), do botão PASSO (F9); 0 = livre (arredonda a 1 mm). */
  moveStep = 0;
  private moveLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x7c3aed, dashSize: 0.08, gapSize: 0.05, depthTest: false, transparent: true }));
  private moveLabel: HTMLDivElement;
  // ---- Medição no 3D ----
  private measureMode: { onClick: (p: Vec3) => void; onFinish: () => void } | null = null;
  private measureGroup = new THREE.Group();
  private measureLabelsEl: HTMLDivElement;
  private measureLabels: { el: HTMLDivElement; p: THREE.Vector3 }[] = [];
  private measureDone: Measure3[] = [];
  private measurePending: Measure3 | null = null;
  private measureHover: { p: Vec3; snapped: boolean } | null = null;
  private measureLineMat = new THREE.LineBasicMaterial({ color: 0xdb2777, depthTest: false, transparent: true });
  private measureDotMat = new THREE.MeshBasicMaterial({ color: 0xdb2777, depthTest: false, transparent: true });
  private measureSnapMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false, transparent: true });
  private measureDot = new THREE.SphereGeometry(1, 12, 8);
  private measureRaf = 0;
  private boxEl: HTMLDivElement;

  constructor(private container: HTMLElement) {
    // Sem preserveDrawingBuffer: as capturas desenham e leem na mesma chamada, e o navegador não
    // precisa copiar a imagem da GPU a cada quadro.
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x1b1f26);
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 5000);
    this.camera.position.set(15, 12, 15);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.screenSpacePanning = true;
    this.applyMouseButtons();
    this.installFly(this.renderer.domElement);
    this.controls.addEventListener("change", () => this.requestRender());
    // Modelos grandes: enquanto a câmera se move, elementos pequenos somem e a resolução baixa;
    // ao parar, tudo volta.
    this.controls.addEventListener("start", () => this.setMoving(true));
    this.controls.addEventListener("end", () => this.setMoving(false));

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(30, 50, 20);
    this.scene.add(sun);
    // Os Mesh de cada elemento ficam na camada de seleção (não desenhados); os blocos desenham o modelo.
    this.raycaster.layers.enableAll();
    this.scene.add(this.batches.group);
    this.scene.add(this.modelGroup, this.pointsGroup, this.runsGroup, this.previewGroup, this.staticPreviewGroup, this.spacesGroup, this.measureGroup, this.lightMapGroup, this.cfdGroup);
    this.measureGroup.renderOrder = 999;
    this.measureLabelsEl = document.createElement("div");
    this.measureLabelsEl.className = "measure-labels";
    container.appendChild(this.measureLabelsEl);

    const grid = new THREE.GridHelper(100, 100, 0x3a4250, 0x262c35);
    grid.name = "grid";
    // Malha do chão escondida: atrapalhava as vistas 3D (fica fora do modelo e aparece nas folhas).
    grid.visible = false;
    this.scene.add(grid);

    const canvas = this.renderer.domElement;
    // Janela de seleção: esquerda→direita só o que está inteiro dentro; direita→esquerda o que ela toca.
    this.boxEl = document.createElement("div");
    this.boxEl.className = "viewer-box";
    this.boxEl.hidden = true;
    container.appendChild(this.boxEl);
    // Botão direito sobre um ponto ou trecho: arrasta para mover (antes do OrbitControls, que giraria).
    this.moveLine.renderOrder = 1000;
    this.moveLine.visible = false;
    this.scene.add(this.moveLine);
    this.moveLabel = document.createElement("div");
    this.moveLabel.className = "measure-label move-label";
    this.moveLabel.hidden = true;
    container.appendChild(this.moveLabel);
    // Botão direito sem arrastar: menu de contexto (arrastar continua movendo ou deslocando a vista).
    container.addEventListener(
      "pointerdown",
      (e) => {
        const k = comboOf(this.mouseBindings, "menu-contexto");
        const isMenu = !!k && buttonOf(e.button) === k.button && sameMods(k.mods, modsOf(e));
        this.rightDown = isMenu && e.target === canvas && !this.placement && !this.measureMode && !this.zoomWin && !this.fly ? { x: e.clientX, y: e.clientY, button: e.button } : null;
      },
      { capture: true },
    );
    canvas.addEventListener("pointerup", (e) => {
      const d = this.rightDown;
      this.rightDown = null;
      if (!d || e.button !== d.button || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 4) return;
      this.onContext(this.pick(e.clientX, e.clientY), e.clientX, e.clientY);
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    container.addEventListener(
      "pointerdown",
      (e) => {
        const btn = buttonOf(e.button);
        const kind = btn ? dragOnElement(this.mouseBindings, btn, modsOf(e)) : null;
        if (!kind || e.target !== canvas || this.placement || this.measureMode || this.fly) return;
        this.raycaster.setFromCamera(this.ndc(e.clientX, e.clientY), this.viewCam());
        // O primeiro objeto visível sob o cursor tem de ser o ponto/trecho (não algo atrás de uma laje).
        const targets = [...this.pointsGroup.children, ...this.runsGroup.children, ...this.modelGroup.children].filter(
          (o) => o.visible && (o as THREE.Mesh).material !== this.ghostMaterial,
        );
        const hit = this.raycaster.intersectObjects(targets, false).find((h) => !this.clipped(h.point));
        const id = hit && hit.object.parent !== this.modelGroup ? (hit.object.userData.expressID as number) : null;
        if (!hit || id == null || !this.canMove(id)) return;
        e.stopPropagation();
        e.preventDefault();
        if (!this.selected.has(id)) this.onPick(id, "substituir");
        this.moveDrag = { start: hit.point.clone(), d: [0, 0, 0], copy: kind === "copiar", mask: e.button === 0 ? 1 : e.button === 1 ? 4 : 2, button: e.button };
        canvas.setPointerCapture(e.pointerId);
      },
      { capture: true },
    );
    canvas.addEventListener("pointermove", (e) => {
      const m = this.moveDrag;
      if (!m) return;
      if (!(e.buttons & m.mask)) return this.endMoveDrag(false);
      m.d = this.moveDelta(m.start, e);
      this.showMoveDrag();
    });
    canvas.addEventListener("pointerup", (e) => {
      if (this.moveDrag && e.button === this.moveDrag.button) this.endMoveDrag(true);
    });
    // Zoom janela: os cliques são da janela (nada de seleção ou giro enquanto ativo).
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.zoomWin) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        this.zoomWindowClick(e);
      },
      { capture: true },
    );
    canvas.addEventListener("pointermove", (e) => {
      const z = this.zoomWin;
      if (!z?.p0) return;
      const r = this.container.getBoundingClientRect();
      Object.assign(this.boxEl.style, {
        left: `${Math.min(z.p0.x, e.clientX) - r.left}px`,
        top: `${Math.min(z.p0.y, e.clientY) - r.top}px`,
        width: `${Math.abs(e.clientX - z.p0.x)}px`,
        height: `${Math.abs(e.clientY - z.p0.y)}px`,
      });
      this.boxEl.classList.remove("crossing");
      this.boxEl.hidden = false;
    });
    canvas.addEventListener("pointerdown", (e) => {
      this.pointerDown = { x: e.clientX, y: e.clientY };
      this.boxStart = e.button === 0 && !this.placement && !this.measureMode && !this.fly ? { x: e.clientX, y: e.clientY } : null;
    });
    canvas.addEventListener("pointermove", (e) => {
      const b = this.boxStart;
      if (!b || !(e.buttons & 1) || Math.hypot(e.clientX - b.x, e.clientY - b.y) < 4) return;
      const r = this.container.getBoundingClientRect();
      const crossing = e.clientX < b.x;
      Object.assign(this.boxEl.style, {
        left: `${Math.min(b.x, e.clientX) - r.left}px`,
        top: `${Math.min(b.y, e.clientY) - r.top}px`,
        width: `${Math.abs(e.clientX - b.x)}px`,
        height: `${Math.abs(e.clientY - b.y)}px`,
      });
      this.boxEl.classList.toggle("crossing", crossing);
      this.boxEl.hidden = false;
    });
    canvas.addEventListener("pointerup", (e) => {
      const b = this.boxStart;
      this.boxStart = null;
      if (b && !this.boxEl.hidden) {
        this.boxEl.hidden = true;
        this.pointerDown = null;
        this.onPickMany(this.idsInScreenBox(b.x, b.y, e.clientX, e.clientY, e.clientX < b.x), pickModeOf(this.mouseBindings, modsOf(e)));
        return;
      }
      if (!this.pointerDown) return;
      const moved = Math.hypot(e.clientX - this.pointerDown.x, e.clientY - this.pointerDown.y);
      this.pointerDown = null;
      if (moved >= 4 || e.button !== 0 || this.fly) return;
      if (this.measureMode) {
        const s = this.measureSnap(e.clientX, e.clientY);
        if (s) this.measureMode.onClick(s.p);
        return;
      }
      if (this.placement) {
        this.shiftDown = e.shiftKey;
        const { hit, ctx } = this.probe(e.clientX, e.clientY);
        this.placement.click(hit, ctx);
        this.refreshPlacement();
      } else {
        this.onPick(this.pick(e.clientX, e.clientY), pickModeOf(this.mouseBindings, modsOf(e)));
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.measureMode && !e.buttons) {
        const { clientX, clientY } = e;
        cancelAnimationFrame(this.measureRaf);
        this.measureRaf = requestAnimationFrame(() => {
          this.measureHover = this.measureSnap(clientX, clientY);
          this.rebuildMeasure();
        });
        return;
      }
      if (!this.placement) return;
      this.hoverPos = { x: e.clientX, y: e.clientY };
      this.shiftDown = e.shiftKey;
      this.hoverDirty = true;
    });
    canvas.addEventListener("pointerleave", () => {
      if (!this.placement) return;
      this.hoverPos = null;
      this.hoverDirty = true;
    });
    canvas.addEventListener("dblclick", () => {
      if (this.measureMode) return this.measureMode.onFinish();
      if (this.placement) this.placement.doubleClick?.();
      else this.fitTo(this.selected.size ? [...this.selected] : undefined);
    });
    const onShift = (e: KeyboardEvent) => {
      if (e.key === "Shift" && this.placement && this.shiftDown !== e.type.endsWith("down")) {
        this.shiftDown = e.type.endsWith("down");
        this.hoverDirty = true;
      }
    };
    window.addEventListener("keydown", onShift);
    window.addEventListener("keyup", onShift);
    this.removeKeyListeners = () => {
      window.removeEventListener("keydown", onShift);
      window.removeEventListener("keyup", onShift);
    };

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  load(meshes: ElementMesh[], disciplineColorOf: (expressID: number) => string) {
    this.clear();
    this.addModelMeshes(meshes, disciplineColorOf);
    this.placeGrid();
    this.fitTo();
  }

  /** Acrescenta malhas de modelo (vínculos IFC) sem limpar a cena; opacity < 1 deixa transparente. */
  addModelMeshes(meshes: ElementMesh[], disciplineColorOf: (expressID: number) => string, opacity = 1) {
    const fresh = meshes.filter((m) => m.positions.length && !this.entries.has(m.expressID));
    for (const m of fresh) {
      const alpha = Math.min(m.color[3], opacity);
      const dc = new THREE.Color(disciplineColorOf(m.expressID));
      this.modelColors.set(m.expressID, {
        ifc: [m.color[0], m.color[1], m.color[2], alpha],
        disc: [dc.r, dc.g, dc.b, m.color[3] < 1 ? Math.min(0.4, opacity) : opacity],
      });
    }
    // Blocos primeiro: as malhas passam a ser vistas dos blocos (sem duplicar a memória).
    this.batches.add(fresh, (m) => this.colorsOf(m.expressID)!);
    for (const m of fresh) {
      // Sem normais: este Mesh serve à seleção; se for desenhado (destaque), elas são calculadas.
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(m.indices, 1));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const c = this.modelColors.get(m.expressID)!;
      const ifcMaterial = this.material(c.ifc[0], c.ifc[1], c.ifc[2], c.ifc[3]);
      const disciplineMaterial = this.material(c.disc[0], c.disc[1], c.disc[2], c.disc[3]);
      const mesh = new THREE.Mesh(geometry, this.colorMode === "ifc" ? ifcMaterial : disciplineMaterial);
      mesh.userData.expressID = m.expressID;
      mesh.layers.set(PICK_LAYER);
      this.modelGroup.add(mesh);
      this.entries.set(m.expressID, { mesh, ifcMaterial, disciplineMaterial, layer: "model" });
    }
    this.setVisible(this.visible);
  }

  private colorsOf(id: number): RGBA | null {
    const c = this.modelColors.get(id);
    return c ? (this.colorMode === "ifc" ? c.ifc : c.disc) : null;
  }

  /** Remove malhas de modelo (vínculo desligado ou removido). */
  removeModelMeshes(ids: Iterable<number>) {
    for (const id of ids) {
      const e = this.entries.get(id);
      if (!e || e.layer !== "model") continue;
      this.modelGroup.remove(e.mesh);
      e.mesh.geometry.dispose();
      this.entries.delete(id);
      this.modelColors.delete(id);
      this.batches.remove([id]);
      this.selected.delete(id);
      this.highlighted.delete(id);
    }
    this.requestRender();
  }

  clear() {
    for (const { mesh, layer } of this.entries.values()) if (layer === "model") mesh.geometry.dispose();
    this.modelGroup.clear();
    this.batches.clear();
    this.modelColors.clear();
    this.releaseMeshes([...this.pointsGroup.children, ...this.runsGroup.children]);
    this.pointsGroup.clear();
    this.runsGroup.clear();
    this.entries.clear();
    this.selected.clear();
    this.highlighted.clear();
    this.visible = null;
    this.requestRender();
  }

  /** Substitui os objetos criados no app de uma camada (pontos locados ou trechos). */
  setExtras(layer: ExtraLayer, items: PointVisual[]) {
    for (const [id, e] of this.entries) if (e.layer === layer) this.entries.delete(id);
    const group = layer === "points" ? this.pointsGroup : this.runsGroup;
    this.replaceGroup(group, () => {
      for (const p of items) {
        const c = new THREE.Color(p.color);
        const mat = this.material(c.r, c.g, c.b, 1);
        const mesh = this.buildMesh(p, mat);
        mesh.userData.expressID = p.id;
        group.add(mesh);
        // Famílias com materiais: no modo de cor original, as cores do Revit/IFC.
        const ic = p.ifcColor ? new THREE.Color(p.ifcColor) : null;
        const original = "mesh" in p && p.mesh?.triColors ? this.vertexColorMaterial : ic ? this.material(ic.r, ic.g, ic.b, 1) : mat;
        if (original !== mat && this.colorMode === "ifc") mesh.material = original;
        this.entries.set(p.id, { mesh, ifcMaterial: original, disciplineMaterial: mat, layer });
      }
    });
    this.setVisible(this.visible);
  }

  setPoints(points: PointVisual[]) {
    this.setExtras("points", points);
  }

  /** Ativa (ou desativa, com null) o modo de locação. */
  setPlacementHandler(handler: PlacementHandler | null) {
    this.placement = handler;
    this.applyMouseButtons();
    this.renderer.domElement.style.cursor = handler ? "crosshair" : "";
    if (!handler) this.showPreview([]);
    this.hoverDirty = true;
    this.notifyPlacement();
  }

  /** Recalcula a pré-visualização (ex.: após girar ou mudar a altura). */
  refreshPlacement() {
    this.hoverDirty = true;
    this.notifyPlacement();
  }

  /** Modo de edição ativo (usado também pelo editor em planta 2D). */
  getPlacementHandler(): PlacementHandler | null {
    return this.placement;
  }

  getStaticPreview(): PreviewItem[] {
    return this.staticPreviewItems;
  }

  getSpaceOutlines() {
    return this.spaceOutlineItems;
  }

  /** Avisa quando o modo de edição, as pré-visualizações ou os ambientes destacados mudam. */
  onPlacementChange(cb: () => void): () => void {
    this.placementListeners.add(cb);
    return () => this.placementListeners.delete(cb);
  }

  private notifyPlacement() {
    this.placementListeners.forEach((cb) => cb());
  }

  // ---- Cortes -----------------------------------------------------------------------
  setSection(section: SectionPlanes) {
    const planes: THREE.Plane[] = [];
    if (section.horizontal != null) planes.push(new THREE.Plane(new THREE.Vector3(0, -1, 0), section.horizontal));
    if (section.x) planes.push(section.x.invert ? new THREE.Plane(new THREE.Vector3(1, 0, 0), -section.x.pos) : new THREE.Plane(new THREE.Vector3(-1, 0, 0), section.x.pos));
    if (section.z) planes.push(section.z.invert ? new THREE.Plane(new THREE.Vector3(0, 0, 1), -section.z.pos) : new THREE.Plane(new THREE.Vector3(0, 0, -1), section.z.pos));
    this.sectionPlanes = planes;
    this.applyClip();
  }

  /**
   * Cortes extras (corte por seleção ou por linha): mantém o lado para onde aponta a normal
   * de cada plano. null remove.
   */
  setExtraClip(planes: { normal: Vec3; point: Vec3 }[] | null) {
    this.extraPlanes = (planes ?? []).map((p) => {
      const n = new THREE.Vector3(...p.normal).normalize();
      return new THREE.Plane(n, -n.dot(new THREE.Vector3(...p.point)));
    });
    this.applyClip();
  }

  hasExtraClip() {
    return this.extraPlanes.length > 0;
  }

  private applyClip() {
    this.clipPlanes = [...this.sectionPlanes, ...this.extraPlanes];
    this.renderer.clippingPlanes = this.clipPlanes;
    this.requestRender();
    this.hoverDirty = true;
  }

  /** Limites do modelo IFC na cena (para os controles de corte). */
  getModelBounds(): { min: Vec3; max: Vec3 } | null {
    const box = new THREE.Box3().setFromObject(this.modelGroup);
    if (box.isEmpty()) return null;
    return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
  }

  private clipped(p: THREE.Vector3): boolean {
    return this.clipPlanes.some((pl) => pl.distanceToPoint(p) < -1e-6);
  }

  /**
   * Cota do piso abaixo de um ponto: primeira face voltada para cima atingida
   * por um raio vertical (até 8 m). null se não houver piso modelado.
   */
  floorBelow([x, y, z]: Vec3, awayFrom?: Vec3, accept: (expressID: number) => boolean = () => true): number | null {
    const origin = new THREE.Vector3(x, y, z);
    if (awayFrom) origin.add(new THREE.Vector3(...awayFrom).multiplyScalar(0.05));
    this.raycaster.set(origin, new THREE.Vector3(0, -1, 0));
    this.raycaster.far = 8;
    const hits = this.raycaster.intersectObjects(this.pickTargets(), false).filter((h) => accept(h.object.userData.expressID));
    this.raycaster.far = Infinity;
    for (const h of hits) {
      const n = this.worldNormal(h);
      if (n && Math.abs(n.y) > 0.7) return h.point.y;
    }
    return null;
  }

  /**
   * Primeira superfície do modelo (visível) atingida por um raio, com a normal
   * voltada para a origem. `accept` filtra pela normal (ex.: só faces de teto).
   */
  castRay(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    accept: (normal: Vec3, expressID: number) => boolean = () => true,
    includeHidden = false,
  ): SurfaceHit | null {
    this.raycaster.set(new THREE.Vector3(...origin), new THREE.Vector3(...direction).normalize());
    this.raycaster.far = maxDistance;
    const hits = this.raycaster.intersectObjects(includeHidden ? this.modelGroup.children : this.pickTargets(), false);
    this.raycaster.far = Infinity;
    for (const h of hits) {
      const n = this.worldNormal(h);
      if (!n) continue;
      const normal: Vec3 = [n.x, n.y, n.z];
      if (accept(normal, h.object.userData.expressID as number)) return { point: [h.point.x, h.point.y, h.point.z], normal };
    }
    return null;
  }

  /**
   * Destaca ambientes: contorno e preenchimento translúcido sobre o piso.
   * Cada ambiente é uma lista de vértices na cena (já na cota desejada).
   */
  setSpaceOutlines(loops: { points: Vec3[]; selected: boolean }[]) {
    this.spaceOutlineItems = loops;
    this.notifyPlacement();
    for (const o of this.spacesGroup.children) {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.spacesGroup.clear();
    for (const { points, selected } of loops) {
      if (points.length < 3) continue;
      const color = selected ? 0x00e5ff : 0x7f8c9d;
      const line = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p))),
        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: selected ? 1 : 0.6 }),
      );
      line.renderOrder = 3;
      this.spacesGroup.add(line);
      if (selected) {
        const tris = THREE.ShapeUtils.triangulateShape(points.map((p) => new THREE.Vector2(p[0], p[2])), []);
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
        geom.setIndex(tris.flat());
        const fill = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
        fill.renderOrder = 3;
        this.spacesGroup.add(fill);
      }
    }
    this.requestRender();
  }

  /**
   * Mapa de iluminâncias: quadriláteros (4 cantos na cena) com uma cor (r, g, b em 0–1) por canto.
   * null remove.
   */
  setLightMap(quads: { p: Vec3[]; c: [number, number, number][] }[] | null) {
    for (const o of this.lightMapGroup.children) {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.lightMapGroup.clear();
    if (quads?.length) {
      const pos: number[] = [];
      const col: number[] = [];
      for (const q of quads)
        for (const k of [0, 1, 2, 0, 2, 3]) {
          pos.push(...q.p[k]);
          col.push(...q.c[k]);
        }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geom.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(
        geom,
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      mesh.renderOrder = 2;
      this.lightMapGroup.add(mesh);
    }
    this.requestRender();
  }

  /** Cortes do CFD (quadriláteros com cor por vértice) e setas (segmentos coloridos), na cena. */
  setCfd(data: { quads: { p: Vec3[]; c: [number, number, number] }[]; lines: { a: Vec3; b: Vec3; c: [number, number, number] }[] } | null) {
    for (const o of this.cfdGroup.children) {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.cfdGroup.clear();
    if (data?.quads.length) {
      const pos = new Float32Array(data.quads.length * 18);
      const col = new Float32Array(data.quads.length * 18);
      let o = 0;
      for (const q of data.quads)
        for (const k of [0, 1, 2, 0, 2, 3]) {
          pos.set(q.p[k], o);
          col.set(q.c, o);
          o += 3;
        }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false }));
      mesh.renderOrder = 3;
      this.cfdGroup.add(mesh);
    }
    if (data?.lines.length) {
      const pos = new Float32Array(data.lines.length * 6);
      const col = new Float32Array(data.lines.length * 6);
      data.lines.forEach((l, i) => {
        pos.set(l.a, i * 6);
        pos.set(l.b, i * 6 + 3);
        col.set(l.c, i * 6);
        col.set(l.c, i * 6 + 3);
      });
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const lines = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }));
      lines.renderOrder = 4;
      this.cfdGroup.add(lines);
    }
    this.requestRender();
  }

  /**
   * Volume do CFD (nuvem colorida no ambiente todo), por raymarching numa textura 3D.
   * `o`, `ex`, `ey`, `ez`: canto e arestas da grade na cena. Modo: 0 = valores altos,
   * 1 = baixos, 2 = extremos (longe de `centro`). `limiar` esconde os valores próximos do neutro.
   */
  setCfdVolume(
    v: {
      dados: Uint8Array;
      n: [number, number, number];
      o: Vec3;
      ex: Vec3;
      ey: Vec3;
      ez: Vec3;
      modo: 0 | 1 | 2;
      centro: number;
      limiar: number;
      densidade: number;
    } | null,
  ) {
    if (this.cfdVolume) {
      this.scene.remove(this.cfdVolume);
      this.cfdVolume.geometry.dispose();
      const m = this.cfdVolume.material as THREE.ShaderMaterial;
      (m.uniforms.uVol.value as THREE.Texture).dispose();
      m.dispose();
      this.cfdVolume = null;
    }
    if (v) {
      const tex = new THREE.Data3DTexture(v.dados, v.n[0], v.n[1], v.n[2]);
      tex.format = THREE.RGFormat;
      tex.type = THREE.UnsignedByteType;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      tex.unpackAlignment = 1;
      tex.needsUpdate = true;
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -4,
        uniforms: {
          uVol: { value: tex },
          uCam: { value: new THREE.Vector3() },
          uDir: { value: new THREE.Vector3() },
          uOrto: { value: 0 },
          uN: { value: new THREE.Vector3(...v.n) },
          uModo: { value: v.modo },
          uCentro: { value: v.centro },
          uLimiar: { value: v.limiar },
          uDens: { value: v.densidade },
        },
        vertexShader: `
          out vec3 vPos;
          void main() {
            vPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          precision highp float;
          precision highp sampler3D;
          uniform sampler3D uVol;
          uniform vec3 uCam;
          uniform vec3 uDir;
          uniform int uOrto;
          uniform vec3 uN;
          uniform int uModo;
          uniform float uCentro;
          uniform float uLimiar;
          uniform float uDens;
          in vec3 vPos;
          out vec4 outColor;
          vec3 escala(float t) {
            vec3 c0 = vec3(0.13, 0.3, 0.75), c1 = vec3(0.1, 0.65, 0.9), c2 = vec3(0.2, 0.75, 0.35),
                 c3 = vec3(0.98, 0.8, 0.15), c4 = vec3(0.85, 0.15, 0.12);
            if (t < 0.25) return mix(c0, c1, t / 0.25);
            if (t < 0.5) return mix(c1, c2, (t - 0.25) / 0.25);
            if (t < 0.75) return mix(c2, c3, (t - 0.5) / 0.25);
            return mix(c3, c4, (t - 0.75) / 0.25);
          }
          float opacidade(float v) {
            float e = uModo == 0 ? v : uModo == 1 ? 1.0 - v
              : v > uCentro ? (v - uCentro) / max(1.0 - uCentro, 0.05) : (uCentro - v) / max(uCentro, 0.05);
            return smoothstep(uLimiar, 1.0, e);
          }
          void main() {
            // Perspectiva: raio da câmera; ortográfica: raios paralelos.
            vec3 d = uOrto == 1 ? normalize(uDir) : normalize(vPos - uCam);
            vec3 cam = uOrto == 1 ? vPos - d * 4.0 : uCam;
            vec3 inv = 1.0 / d;
            vec3 t0 = (vec3(0.0) - cam) * inv;
            vec3 t1 = (vec3(1.0) - cam) * inv;
            vec3 tmin = min(t0, t1);
            vec3 tmax = max(t0, t1);
            float ta = max(max(max(tmin.x, tmin.y), tmin.z), 0.0);
            float tb = min(min(tmax.x, tmax.y), tmax.z);
            // Passo de meia célula.
            float voxPorUnid = length(d * uN);
            float dt = 0.5 / voxPorUnid;
            vec4 acc = vec4(0.0);
            float t = ta + dt * 0.5;
            for (int i = 0; i < 768; i++) {
              if (t > tb || acc.a > 0.96) break;
              vec2 s = texture(uVol, cam + d * t).rg;
              if (s.g > 0.5) {
                float a = opacidade(s.r) * uDens;
                a = 1.0 - pow(1.0 - min(a, 0.99), 0.5);
                acc.rgb += (1.0 - acc.a) * a * escala(s.r);
                acc.a += (1.0 - acc.a) * a;
              }
              t += dt;
            }
            if (acc.a < 0.003) discard;
            outColor = vec4(acc.rgb / acc.a, acc.a);
          }`,
      });
      const geom = new THREE.BoxGeometry(1, 1, 1);
      geom.translate(0.5, 0.5, 0.5);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeBasis(new THREE.Vector3(...v.ex), new THREE.Vector3(...v.ey), new THREE.Vector3(...v.ez)).setPosition(...v.o);
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      const inv = new THREE.Matrix4();
      mesh.onBeforeRender = (_r, _s, camera) => {
        inv.copy(mesh.matrixWorld).invert();
        const c = (mat.uniforms.uCam.value as THREE.Vector3).copy(camera.position).applyMatrix4(inv);
        const orto = (camera as THREE.OrthographicCamera).isOrthographicCamera === true;
        mat.uniforms.uOrto.value = orto ? 1 : 0;
        if (orto) {
          const fw = camera.getWorldDirection(new THREE.Vector3());
          const p0 = camera.position.clone().applyMatrix4(inv);
          const p1 = camera.position.clone().add(fw).applyMatrix4(inv);
          (mat.uniforms.uDir.value as THREE.Vector3).subVectors(p1, p0);
        }
        // Câmera dentro do volume: desenha pelas faces de trás, sem teste de profundidade.
        const dentro = !orto && c.x > 0 && c.y > 0 && c.z > 0 && c.x < 1 && c.y < 1 && c.z < 1;
        mat.side = dentro ? THREE.BackSide : THREE.FrontSide;
        mat.depthTest = !dentro;
      };
      this.cfdVolume = mesh;
      this.scene.add(mesh);
    }
    this.requestRender();
  }

  setColorMode(mode: ColorMode) {
    this.colorMode = mode;
    this.batches.recolor((id) => this.colorsOf(id));
    this.refreshMaterials();
  }

  /** null = todos visíveis. */
  setVisible(ids: Set<number> | null) {
    this.visible = ids;
    for (const [id, e] of this.entries) e.mesh.visible = !ids || ids.has(id) || this.highlighted.has(id);
    this.refreshMaterials();
  }

  setSelection(ids: number[]) {
    this.selected = new Set(ids);
    this.refreshMaterials();
  }

  /** Elementos desenhados translúcidos (na cor de cada um), sem perder a seleção. */
  setTransparent(ids: Set<number>) {
    if (ids.size === 0 && this.transparent.size === 0) return;
    this.transparent = ids;
    this.refreshMaterials();
  }

  /** Destaca elementos (ex.: par em interferência). `ghostOthers` deixa o resto translúcido. */
  setHighlight(ids: number[], ghostOthers = false) {
    this.highlighted = new Set(ids);
    this.ghosted = ghostOthers && ids.length > 0;
    this.setVisible(this.visible);
  }

  /**
   * Botões do mouse: em Selecionar, o esquerdo faz a janela de seleção, o do meio desloca e o
   * direito (ou Shift + meio) gira. Locando/traçando, o esquerdo volta a girar a vista.
   */
  private applyMouseButtons() {
    const { pan, orbit } = navButtons(this.mouseBindings);
    const NONE = -1 as unknown as THREE.MOUSE;
    const of = (b: MouseButton) => (pan === b ? THREE.MOUSE.PAN : orbit === b ? THREE.MOUSE.ROTATE : NONE);
    this.controls.mouseButtons = {
      // Modo de voo: o esquerdo controla a direção do olhar (tratado à parte).
      LEFT: this.fly ? NONE : this.placement || this.measureMode ? THREE.MOUSE.ROTATE : NONE,
      MIDDLE: of("meio"),
      RIGHT: of("direito"),
    };
  }

  private mouseBindings: MouseBindings = DEFAULT_MOUSE_BINDINGS;

  /** Configurações › Mouse: funções dos botões e rolagem (direção e velocidade). */
  setMousePrefs(p: { bindings: MouseBindings; invertWheel: boolean; zoomSpeed: number; flySpeed: number }) {
    this.mouseBindings = p.bindings;
    this.flySpeed = p.flySpeed;
    this.controls.zoomSpeed = (p.invertWheel ? -1 : 1) * Math.max(0.1, p.zoomSpeed);
    this.applyMouseButtons();
  }

  // ---- Modo de voo (W/A/S/D anda, Q/E desce/sobe, arrastar com o esquerdo olha em volta) ----
  private fly = false;
  private flySpeed = 3;
  private flyKeys = new Set<string>();
  private flyLook: { x: number; y: number } | null = null;
  private flyLast = 0;
  /** Avisado quando o modo de voo liga ou desliga (Esc também sai). */
  onFlyChange: (on: boolean) => void = () => {};

  isFlying(): boolean {
    return this.fly;
  }

  setFly(on: boolean) {
    if (this.fly === on) return;
    this.fly = on;
    this.flyKeys.clear();
    this.flyLook = null;
    this.flyLast = 0;
    this.controls.enableDamping = !on;
    this.applyMouseButtons();
    this.onFlyChange(on);
    this.requestRender();
  }

  private installFly(canvas: HTMLCanvasElement) {
    const KEYS = new Set(["w", "a", "s", "d", "q", "e", "shift"]);
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable);
    window.addEventListener(
      "keydown",
      (e) => {
        if (!this.fly || typing(e.target)) return;
        const k = e.key.toLowerCase();
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          return this.setFly(false);
        }
        if (!KEYS.has(k) || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.flyKeys.add(k);
      },
      true,
    );
    window.addEventListener("keyup", (e) => this.flyKeys.delete(e.key.toLowerCase()), true);
    window.addEventListener("blur", () => this.flyKeys.clear());
    canvas.addEventListener("pointerdown", (e) => {
      if (!this.fly || e.button !== 0) return;
      this.flyLook = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      const l = this.flyLook;
      if (!this.fly || !l || !(e.buttons & 1)) return;
      const dx = e.clientX - l.x;
      const dy = e.clientY - l.y;
      this.flyLook = { x: e.clientX, y: e.clientY };
      // Olhar em volta: gira a direção (alvo) em torno da câmera.
      const cam = this.camera.position;
      const dir = this.controls.target.clone().sub(cam);
      const dist = Math.max(dir.length(), 1);
      dir.normalize();
      const yaw = -dx * 0.004;
      const pitch = -dy * 0.004;
      dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      const pitched = dir.clone().applyAxisAngle(right, pitch);
      if (Math.abs(pitched.y) < 0.98) dir.copy(pitched);
      this.controls.target.copy(cam).addScaledVector(dir, dist);
      this.camera.lookAt(this.controls.target);
      this.requestRender();
    });
    canvas.addEventListener("pointerup", () => (this.flyLook = null));
  }

  /** Um passo do voo (chamado a cada quadro). */
  private stepFly() {
    const now = performance.now();
    const dt = this.flyLast ? Math.min(0.1, (now - this.flyLast) / 1000) : 0;
    this.flyLast = now;
    if (!this.flyKeys.size || !dt) return;
    const k = this.flyKeys;
    const fwd = this.controls.target.clone().sub(this.camera.position);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-9) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const v = new THREE.Vector3();
    if (k.has("w")) v.add(fwd);
    if (k.has("s")) v.sub(fwd);
    if (k.has("d")) v.add(right);
    if (k.has("a")) v.sub(right);
    if (k.has("e")) v.y += 1;
    if (k.has("q")) v.y -= 1;
    if (v.lengthSq() < 1e-9) return;
    v.normalize().multiplyScalar(this.flySpeed * (k.has("shift") ? 3 : 1) * dt);
    this.camera.position.add(v);
    this.controls.target.add(v);
    this.requestRender();
  }

  /** Elementos visíveis na janela da tela (coordenadas do cliente). */
  private idsInScreenBox(x0: number, y0: number, x1: number, y1: number, crossing: boolean): number[] {
    const r = this.renderer.domElement.getBoundingClientRect();
    const [minX, maxX] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [minY, maxY] = [Math.min(y0, y1), Math.max(y0, y1)];
    this.camera.updateMatrixWorld();
    const out: number[] = [];
    const v = new THREE.Vector3();
    for (const [id, e] of this.entries) {
      const m = e.mesh;
      if (!m.visible || !m.parent?.visible) continue;
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const bb = g.boundingBox!;
      let sx0 = Infinity;
      let sy0 = Infinity;
      let sx1 = -Infinity;
      let sy1 = -Infinity;
      let behind = false;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(m.matrixWorld).project(this.viewCam());
        if (v.z > 1) behind = true;
        const px = r.left + ((v.x + 1) / 2) * r.width;
        const py = r.top + ((1 - v.y) / 2) * r.height;
        sx0 = Math.min(sx0, px);
        sy0 = Math.min(sy0, py);
        sx1 = Math.max(sx1, px);
        sy1 = Math.max(sy1, py);
      }
      if (behind) continue;
      const inside = sx0 >= minX && sx1 <= maxX && sy0 >= minY && sy1 <= maxY;
      const touches = sx0 <= maxX && sx1 >= minX && sy0 <= maxY && sy1 >= minY;
      if (crossing ? touches : inside) out.push(id);
    }
    return out;
  }

  /** Caixa (cena) dos elementos indicados, ou null. */
  getBounds(ids: number[]): { min: Vec3; max: Vec3 } | null {
    const box = new THREE.Box3();
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) box.expandByObject(e.mesh);
    }
    return box.isEmpty() ? null : { min: box.min.toArray() as Vec3, max: box.max.toArray() as Vec3 };
  }

  /** Enquadra os elementos; `direction` é de onde a câmera olha (padrão: diagonal superior). */
  fitTo(ids?: number[], direction?: Vec3) {
    const box = new THREE.Box3();
    const list = ids?.length ? ids : [...this.entries.keys()].filter((id) => this.entries.get(id)!.mesh.visible);
    for (const id of list) {
      const e = this.entries.get(id);
      if (e) box.expandByObject(e.mesh);
    }
    if (box.isEmpty()) return;
    this.fitBox(box, direction);
  }

  /** Enquadra uma caixa (cena). */
  fitBounds(min: Vec3, max: Vec3, direction?: Vec3) {
    this.fitBox(new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)), direction);
  }

  private fitBox(box: THREE.Box3, direction?: Vec3) {
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5);
    // Usa o menor entre os campos de visão vertical e horizontal.
    const vFov = (this.camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const distance = radius / Math.sin(Math.min(vFov, hFov) / 2);
    const dir = new THREE.Vector3(...(direction ?? [1, 0.8, 1])).normalize();
    this.camera.position.copy(center).addScaledVector(dir, Math.max(distance * 1.1, 1.5));
    this.camera.near = Math.max(distance / 1000, 0.01);
    this.camera.far = distance * 100;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.requestRender();
  }

  /** Posiciona a câmera olhando de `eye` para `target` (coordenadas da cena). */
  setView(eye: Vec3, target: Vec3) {
    this.camera.position.set(...eye);
    this.camera.near = 0.01;
    this.camera.far = 5000;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(...target);
    this.controls.update();
    this.requestRender();
  }

  /**
   * Deslocamento do arraste: no plano horizontal do ponto pego; com Alt ou Ctrl, só na vertical
   * (num plano de frente para a câmera). Com o ortogonal (ORTO, ou Shift), fica no eixo dominante. Arredonda ao passo (PASSO) ou a 1 mm.
   */
  private moveDelta(start: THREE.Vector3, e: PointerEvent): Vec3 {
    this.raycaster.setFromCamera(this.ndc(e.clientX, e.clientY), this.viewCam());
    const ray = this.raycaster.ray;
    const g = this.moveStep > 0 ? this.moveStep : 0.001;
    const r = (v: number) => Math.round(Math.round(v / g) * g * 1e6) / 1e6;
    if (e.altKey || e.ctrlKey || e.metaKey) {
      const n = new THREE.Vector3().subVectors(this.camera.position, start).setY(0);
      if (n.lengthSq() < 1e-9) n.set(0, 0, 1);
      const q = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), start), new THREE.Vector3());
      return q ? [0, r(q.y - start.y), 0] : [0, 0, 0];
    }
    const q = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -start.y), new THREE.Vector3());
    if (!q) return [0, 0, 0];
    let dx = q.x - start.x;
    let dz = q.z - start.z;
    // Limite: com a câmera quase rasante, o plano foge para longe.
    const far = 200;
    if (Math.hypot(dx, dz) > far) return [0, 0, 0];
    if (this.ortho !== e.shiftKey) Math.abs(dx) >= Math.abs(dz) ? (dz = 0) : (dx = 0);
    return [r(dx), 0, r(dz)];
  }

  private showMoveDrag() {
    const m = this.moveDrag;
    if (!m) return;
    const b = m.start.clone().add(new THREE.Vector3(...m.d));
    this.moveLine.geometry.setFromPoints([m.start, b]);
    this.moveLine.computeLineDistances();
    this.moveLine.visible = true;
    const len = Math.hypot(...m.d);
    const sp = this.toScreen([b.x, b.y, b.z]);
    const rect = this.container.getBoundingClientRect();
    Object.assign(this.moveLabel.style, { left: `${sp.x - rect.left}px`, top: `${sp.y - rect.top}px` });
    const fmt = (v: number) => v.toFixed(2).replace(".", ",");
    this.moveLabel.textContent = m.d[1] ? `${m.d[1] > 0 ? "↑" : "↓"} ${fmt(Math.abs(m.d[1]))} m` : `${fmt(len)} m`;
    this.moveLabel.hidden = false;
    this.requestRender();
  }

  private endMoveDrag(apply: boolean) {
    const m = this.moveDrag;
    this.moveDrag = null;
    this.moveLine.visible = false;
    this.moveLabel.hidden = true;
    this.requestRender();
    if (apply && m && Math.hypot(...m.d) >= 0.005) this.onMoveBy(m.d, m.copy);
  }

  /** Posição na tela (px, coordenadas do cliente) de um ponto da cena. */
  toScreen(p: Vec3): { x: number; y: number } {
    const v = new THREE.Vector3(...p).project(this.viewCam());
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /** Câmera atual (para gravar numa vista 3D). */
  getCamera(): { eye: Vec3; target: Vec3 } {
    return { eye: this.camera.position.toArray() as Vec3, target: this.controls.target.toArray() as Vec3 };
  }

  /**
   * Imagem de uma vista 3D (câmera, recortes e elementos visíveis), sem mudar a vista atual.
   * Devolve o PNG e a proporção largura/altura.
   */
  snapshotView(v: { eye?: Vec3; target?: Vec3; frame?: { min: Vec3; max: Vec3 }; clip?: { normal: Vec3; point: Vec3 }[]; visible?: Set<number> | null; axonometric?: boolean }): {
    href: string;
    aspect: number;
    /** Axonométrica: largura da imagem no modelo (m), para a escala na folha. */
    worldWidth?: number;
  } {
    const axo = this.axo;
    this.axo = !!v.axonometric;
    const pos = this.camera.position.clone();
    const tgt = this.controls.target.clone();
    const near = this.camera.near;
    const far = this.camera.far;
    const extra = this.extraPlanes;
    const vis = this.visible;
    if (v.visible !== undefined) this.setVisible(v.visible);
    this.extraPlanes = (v.clip ?? []).map((p) => {
      const n = new THREE.Vector3(...p.normal).normalize();
      return new THREE.Plane(n, -n.dot(new THREE.Vector3(...p.point)));
    });
    this.clipPlanes = [...this.sectionPlanes, ...this.extraPlanes];
    this.renderer.clippingPlanes = this.clipPlanes;
    if (v.eye && v.target) this.setView(v.eye, v.target);
    else if (v.frame) this.fitBounds(v.frame.min, v.frame.max);
    this.controls.update();
    this.renderer.render(this.scene, this.viewCam());
    const href = this.renderer.domElement.toDataURL("image/png");
    const aspect = this.renderer.domElement.width / Math.max(1, this.renderer.domElement.height);
    const worldWidth = this.axo ? this.orthoCam.right - this.orthoCam.left : undefined;
    this.axo = axo;
    // Restaura a vista.
    this.camera.position.copy(pos);
    this.controls.target.copy(tgt);
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.extraPlanes = extra;
    this.applyClip();
    if (v.visible !== undefined) this.setVisible(vis);
    this.requestRender();
    return { href, aspect, worldWidth };
  }

  screenshot(): string {
    this.renderer.render(this.scene, this.viewCam());
    return this.renderer.domElement.toDataURL("image/png");
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.removeKeyListeners();
    this.clear();
    this.materialCache.forEach((m) => m.dispose());
    this.geometryCache.forEach((g) => g.dispose());
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private cachedGeometry(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geometryCache.get(key);
    if (!g) {
      g = make();
      this.geometryCache.set(key, g);
    }
    return g;
  }

  /** Chave do conteúdo da malha (hash das coordenadas, índices e cores), guardada por objeto. */
  private meshKey(m: ComponentMesh): string {
    let k = this.meshKeys.get(m);
    if (k) return k;
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    const mix = (a: ArrayLike<number>) => {
      for (let i = 0; i < a.length; i++) {
        const x = a[i];
        h1 = Math.imul(h1 ^ x, 0x01000193);
        h2 = Math.imul(h2 ^ x, 0x5bd1e995) ^ (h2 >>> 13);
      }
    };
    mix(new Uint32Array(m.positions.buffer, m.positions.byteOffset, m.positions.length));
    mix(m.indices);
    if (m.triColors) mix(m.triColors);
    k = `${m.positions.length}:${m.indices.length}:${m.triColors?.length ?? 0}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
    this.meshKeys.set(m, k);
    return k;
  }

  /** Solta as geometrias de peças usadas pelos objetos (libera as que ficaram sem uso). */
  private releaseMeshes(objects: THREE.Object3D[]) {
    for (const o of objects) {
      const key = o.userData.geoKey as string | undefined;
      if (!key) continue;
      const c = this.meshGeometry.get(key);
      if (!c || --c.refs > 0) continue;
      c.geometry.dispose();
      c.edges.dispose();
      this.meshGeometry.delete(key);
    }
  }

  /** Troca o conteúdo de um grupo: monta os novos objetos antes de soltar os antigos (as peças iguais são reaproveitadas). */
  private replaceGroup(group: THREE.Group, build: () => void) {
    const old = [...group.children];
    group.clear();
    build();
    this.releaseMeshes(old);
  }

  private buildMesh(v: Visual, material: THREE.Material): THREE.Mesh {
    if (v.kind === "segmento") {
      // Geometria de comprimento unitário ao longo de Y, escalada e orientada pela base do perfil.
      const geometry =
        v.profile === "circular"
          ? this.cachedGeometry(`seg:c:${v.width}`, () => new THREE.CylinderGeometry(v.width / 2, v.width / 2, 1, 16).translate(0, 0.5, 0))
          : this.cachedGeometry(`seg:r:${v.width}:${v.height}`, () => new THREE.BoxGeometry(v.width, 1, v.height).translate(0, 0.5, 0));
      const mesh = new THREE.Mesh(geometry, material);
      const start = new THREE.Vector3(...v.start);
      const dir = new THREE.Vector3(...v.end).sub(start);
      const length = Math.max(dir.length(), 1e-4);
      const { x, z } = segmentBasis([dir.x, dir.y, dir.z]);
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), dir.clone().normalize(), new THREE.Vector3(...z));
      mesh.quaternion.setFromRotationMatrix(basis);
      mesh.scale.set(1, length, 1);
      mesh.position.copy(start);
      mesh.updateMatrixWorld();
      return mesh;
    }
    if (v.kind === "no") {
      const geometry =
        v.profile === "circular"
          ? this.cachedGeometry(`no:c:${v.width}`, () => new THREE.SphereGeometry(v.width * 0.6, 16, 12))
          : this.cachedGeometry(`no:r:${v.width}:${v.height}`, () => new THREE.BoxGeometry(v.width * 1.05, v.height * 1.05, v.width * 1.05));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...v.position);
      mesh.updateMatrixWorld();
      return mesh;
    }
    const [w, d, h] = v.size;
    if (v.mesh) {
      const key = this.meshKey(v.mesh);
      let cached = this.meshGeometry.get(key);
      if (!cached) {
        // Triângulos soltos (não compartilham vértices entre faces) e normais com quinas: as
        // arestas vivas da família ficam nítidas e só as superfícies curvas são suavizadas.
        const { positions, indices, triColors } = v.mesh;
        const n = indices.length;
        const pos = new Float32Array(n * 3);
        const col = triColors ? new Float32Array(n * 3) : null;
        for (let i = 0; i < n; i++) {
          const vi = indices[i] * 3;
          pos[i * 3] = positions[vi] / 1000;
          pos[i * 3 + 1] = positions[vi + 1] / 1000;
          pos[i * 3 + 2] = positions[vi + 2] / 1000;
          if (col && triColors) {
            const t = Math.floor(i / 3) * 3;
            col[i * 3] = triColors[t] / 255;
            col[i * 3 + 1] = triColors[t + 1] / 255;
            col[i * 3 + 2] = triColors[t + 2] / 255;
          }
        }
        let g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        if (col) g.setAttribute("color", new THREE.BufferAttribute(col, 3));
        g = toCreasedNormals(g, Math.PI / 6);
        g.computeBoundingBox();
        g.computeBoundingSphere();
        cached = { geometry: g, edges: new THREE.EdgesGeometry(g, 30), refs: 0 };
        this.meshGeometry.set(key, cached);
      }
      cached.refs++;
      const mesh = new THREE.Mesh(cached.geometry, material);
      mesh.userData.geoKey = key;
      // Contorno das arestas (como a vista sombreada com arestas do Revit).
      const edges = new THREE.LineSegments(cached.edges, this.edgeMaterial);
      edges.raycast = () => {};
      mesh.add(edges);
      mesh.position.set(...v.position);
      mesh.rotation.y = v.rotation;
      mesh.updateMatrixWorld();
      return mesh;
    }
    const geometry = this.cachedGeometry(`${v.shape}:${w}:${d}:${h}`, () =>
      v.shape === "cilindro" ? new THREE.CylinderGeometry(w / 2, w / 2, h, 24) : new THREE.BoxGeometry(w, h, d),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...v.position);
    mesh.rotation.y = v.rotation;
    mesh.updateMatrixWorld();
    return mesh;
  }

  /** Pré-visualização fixa, independente do cursor (ex.: traçado automático proposto). */
  setStaticPreview(items: PreviewItem[]) {
    this.staticPreviewItems = items;
    this.notifyPlacement();
    this.replaceGroup(this.staticPreviewGroup, () => {
      for (const it of items) {
        if (it.kind === "guia") continue;
        const mesh = this.buildMesh(it, it.ok ? this.previewOk : this.previewBad);
        mesh.renderOrder = 2;
        this.staticPreviewGroup.add(mesh);
      }
    });
    this.requestRender();
  }

  private showPreview(items: PreviewItem[]) {
    this.replaceGroup(this.previewGroup, () => {
      for (const it of items) {
        if (it.kind === "guia") {
          const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...it.start), new THREE.Vector3(...it.end)]);
          const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0x00a3c4, dashSize: 0.15, gapSize: 0.1, depthTest: false }));
          line.computeLineDistances();
          line.renderOrder = 3;
          this.previewGroup.add(line);
          continue;
        }
        const mesh = this.buildMesh(it, it.ok ? this.previewOk : this.previewBad);
        mesh.renderOrder = 2;
        this.previewGroup.add(mesh);
      }
    });
    this.requestRender();
  }

  private ndc(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  }

  /** Superfícies do modelo IFC que aceitam locação (visíveis e não translúcidas). */
  private pickTargets(): THREE.Object3D[] {
    return this.modelGroup.children.filter((o) => o.visible && (o as THREE.Mesh).material !== this.ghostMaterial);
  }

  private worldNormal(hit: THREE.Intersection): THREE.Vector3 | null {
    if (!hit.face) return null;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    // Faces de malhas de dupla face podem vir invertidas: aponta para quem olha.
    if (n.dot(this.raycaster.ray.direction) > 0) n.negate();
    return n;
  }

  /** Superfície do modelo e objeto do app sob o cursor, mais o raio da câmera. */
  private probe(clientX: number, clientY: number): { hit: SurfaceHit | null; ctx: PointerContext } {
    this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.viewCam());
    const { origin, direction } = this.raycaster.ray;
    const modelHit = this.raycaster.intersectObjects(this.pickTargets(), false).find((h) => !this.clipped(h.point));
    const n = modelHit && this.worldNormal(modelHit);
    const extras = [...this.pointsGroup.children, ...this.runsGroup.children].filter((o) => o.visible);
    const extraHit = this.raycaster.intersectObjects(extras, false).find((h) => !this.clipped(h.point));
    const extraInFront = extraHit && (!modelHit || extraHit.distance <= modelHit.distance + 0.05);
    return {
      hit: modelHit && n ? { point: [modelHit.point.x, modelHit.point.y, modelHit.point.z], normal: [n.x, n.y, n.z] } : null,
      ctx: {
        ray: { origin: [origin.x, origin.y, origin.z], direction: [direction.x, direction.y, direction.z] },
        shift: this.shiftDown,
        objectId: extraInFront ? (extraHit.object.userData.expressID as number) : null,
        objectPoint: extraInFront ? [extraHit.point.x, extraHit.point.y, extraHit.point.z] : null,
        pxSize: this.pxSizeAt(),
      },
    };
  }

  /** Tamanho de um pixel (m) na distância do alvo da câmera. */
  private pxSizeAt(): number {
    const h = this.renderer.domElement.clientHeight || 1;
    const dist = Math.max(0.01, this.camera.position.distanceTo(this.controls.target));
    return (2 * dist * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
  }

  private updateHover() {
    if (!this.placement) return;
    if (!this.hoverPos) {
      this.showPreview([]);
      return;
    }
    const { hit, ctx } = this.probe(this.hoverPos.x, this.hoverPos.y);
    this.showPreview(this.placement.hover(hit, ctx));
  }

  private refreshMaterials() {
    for (const [id, e] of this.entries) {
      let mat: THREE.Material = this.colorMode === "ifc" ? e.ifcMaterial : e.disciplineMaterial;
      // Com destaque ativo (ex.: interferência), todo o resto fica translúcido,
      // inclusive a seleção, para não esconder o par em conflito.
      if (this.highlighted.has(id)) mat = this.highlightMaterial;
      else if (this.ghosted) mat = this.ghostMaterial;
      else if (this.selected.has(id)) mat = this.selectionMaterial;
      const see = !this.highlighted.has(id) && !this.ghosted && !this.selected.has(id) && this.transparent.has(id);
      if (see) {
        const c = (e.disciplineMaterial as THREE.MeshLambertMaterial).color;
        const base = mat instanceof THREE.MeshLambertMaterial && !mat.vertexColors ? mat.color : c;
        mat = this.material(base.r, base.g, base.b, TRANSPARENT_OPACITY);
      }
      e.mesh.material = mat;
      e.mesh.renderOrder = mat === this.ghostMaterial || see ? 1 : 0;
      if (e.layer === "model" && this.batches.has(id)) {
        // Em destaque (ou transparente nesta vista): some do bloco e o Mesh do elemento é desenhado com o próprio material.
        const special = this.highlighted.has(id) || (!this.ghosted && this.selected.has(id)) || see;
        const shown = e.mesh.visible;
        this.batches.setShown(id, shown && !special);
        if (shown && special) {
          if (!e.mesh.geometry.getAttribute("normal")) e.mesh.geometry.computeVertexNormals();
          e.mesh.layers.enable(0);
        } else e.mesh.layers.disable(0);
      }
    }
    this.batches.setGhost(this.ghosted);
    this.batches.flush();
    this.requestRender();
  }

  private material(r: number, g: number, b: number, a: number): THREE.Material {
    const key = [r, g, b, a].map((v) => v.toFixed(3)).join(",");
    let m = this.materialCache.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({
        color: new THREE.Color(r, g, b),
        transparent: a < 1,
        opacity: a,
        side: THREE.DoubleSide,
        depthWrite: a >= 1,
      });
      this.materialCache.set(key, m);
    }
    return m;
  }

  /** Todos os elementos sob o cursor, do mais próximo ao mais distante (Tab alterna entre eles). */
  pickAll(clientX: number, clientY: number): number[] {
    this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.viewCam());
    const targets = [...this.pointsGroup.children, ...this.runsGroup.children, ...this.modelGroup.children].filter(
      (o) => o.visible && (o as THREE.Mesh).material !== this.ghostMaterial,
    );
    const out: number[] = [];
    for (const h of this.raycaster.intersectObjects(targets, false)) {
      if (this.clipped(h.point)) continue;
      const id = h.object.userData.expressID as number;
      if (id != null && !out.includes(id)) out.push(id);
    }
    return out;
  }

  pick(clientX: number, clientY: number): number | null {
    this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.viewCam());
    const targets = [...this.pointsGroup.children, ...this.runsGroup.children, ...this.modelGroup.children].filter(
      (o) => o.visible && (o as THREE.Mesh).material !== this.ghostMaterial,
    );
    const hit = this.raycaster.intersectObjects(targets, false).find((h) => !this.clipped(h.point));
    return hit ? (hit.object.userData.expressID as number) : null;
  }

  /** Fundo da vista: claro (branco) ou escuro (preto). */
  setTheme(dark: boolean) {
    this.renderer.setClearColor(dark ? 0x0b0d10 : 0xffffff);
    const old = this.scene.getObjectByName("grid") as THREE.GridHelper | undefined;
    const grid = dark ? new THREE.GridHelper(100, 100, 0x3a4250, 0x22272f) : new THREE.GridHelper(100, 100, 0xb6c2d1, 0xe2e8f0);
    grid.name = "grid";
    // Malha do chão escondida: atrapalhava as vistas 3D (fica fora do modelo e aparece nas folhas).
    grid.visible = false;
    if (old) {
      grid.position.copy(old.position);
      this.scene.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
    this.scene.add(grid);
    this.ghostMaterial.color.set(dark ? 0x9aa4b2 : 0x64748b);
    this.ghostMaterial.opacity = dark ? 0.08 : 0.1;
    this.requestRender();
  }

  private placeGrid() {
    const box = new THREE.Box3().setFromObject(this.modelGroup);
    const grid = this.scene.getObjectByName("grid");
    if (grid && !box.isEmpty()) grid.position.set((box.min.x + box.max.x) / 2, box.min.y - 0.01, (box.min.z + box.max.z) / 2);
  }

  private moving = false;
  private movingTimer = 0;
  private setMoving(on: boolean) {
    clearTimeout(this.movingTimer);
    if (!on) {
      // Espera o fim da inércia (amortecimento) antes de voltar ao detalhe completo.
      this.movingTimer = window.setTimeout(() => this.applyMoving(false), 250);
      return;
    }
    this.applyMoving(true);
  }
  private applyMoving(on: boolean) {
    const heavy = this.batches.triangles > 1_500_000;
    const want = on && heavy;
    if (want === this.moving) return;
    this.moving = want;
    this.batches.setSmallHidden(want);
    this.renderer.setPixelRatio(want ? 1 : Math.min(window.devicePixelRatio, 2));
    this.resize();
    this.requestRender();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private requestRender() {
    this.needsRender = true;
  }

  /** Vista 3D fora da tela (planta, folha, fluxograma): não desenha; volta a desenhar ao reaparecer. */
  private paused = false;
  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!paused) {
      this.resize();
      this.requestRender();
    }
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    if (this.paused) return;
    if (this.hoverDirty) {
      this.hoverDirty = false;
      this.updateHover();
    }
    if (this.fly) this.stepFly();
    const changed = this.controls.update();
    if (this.needsRender || changed) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.viewCam());
      this.placeMeasureLabels();
      for (const cb of this.cameraListeners) cb();
    }
  };

  // ---- Cubo de orientação e zoom ---------------------------------------------------------

  private cameraListeners = new Set<() => void>();
  /** Avisado a cada quadro desenhado (o cubo de orientação acompanha a câmera). */
  onCameraChange(cb: () => void): () => void {
    this.cameraListeners.add(cb);
    cb();
    return () => this.cameraListeners.delete(cb);
  }
  /** Rotação da câmera (matriz inversa do mundo, só a parte de rotação). */
  getCameraInverse(): number[] {
    this.camera.updateMatrixWorld();
    return [...this.camera.matrixWorldInverse.elements];
  }
  /** Olha o modelo de uma direção (ex.: [0, 1, 0] = de cima) e enquadra o que está visível. */
  viewFrom(dir: Vec3) {
    // Exatamente na vertical a órbita perde a referência: um leve desvio para o norte.
    const d: Vec3 = Math.abs(dir[0]) < 1e-6 && Math.abs(dir[2]) < 1e-6 ? [0, Math.sign(dir[1]) || 1, 1e-4] : dir;
    this.fitTo(undefined, d);
  }
  /** Enquadra tudo o que está visível, mantendo a direção atual da câmera. */
  zoomExtents() {
    const d = this.camera.position.clone().sub(this.controls.target).normalize();
    this.fitTo(undefined, [d.x, d.y, d.z]);
  }
  private zoomWin: { p0: { x: number; y: number } | null; onEnd: () => void } | null = null;
  /** Zoom janela: dois cliques definem a janela; o modelo é ampliado para preenchê-la. */
  startZoomWindow(onEnd: () => void) {
    this.zoomWin = { p0: null, onEnd };
    this.renderer.domElement.style.cursor = "crosshair";
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      window.removeEventListener("keydown", esc, true);
      this.cancelZoomWindow();
    };
    window.addEventListener("keydown", esc, true);
  }
  cancelZoomWindow() {
    if (!this.zoomWin) return;
    const end = this.zoomWin.onEnd;
    this.zoomWin = null;
    this.boxEl.hidden = true;
    this.renderer.domElement.style.cursor = "";
    end();
  }
  private zoomWindowClick(e: PointerEvent): boolean {
    const z = this.zoomWin;
    if (!z || e.button !== 0) return false;
    if (!z.p0) {
      z.p0 = { x: e.clientX, y: e.clientY };
      return true;
    }
    const a = z.p0;
    const r = this.renderer.domElement.getBoundingClientRect();
    const w = Math.abs(e.clientX - a.x);
    const h = Math.abs(e.clientY - a.y);
    this.cancelZoomWindow();
    if (w < 4 || h < 4) return true;
    const cx = (a.x + e.clientX) / 2;
    const cy = (a.y + e.clientY) / 2;
    // Novo centro: o modelo sob o centro da janela (ou o plano do alvo atual).
    this.raycaster.setFromCamera(this.ndc(cx, cy), this.viewCam());
    const hit = this.raycaster.intersectObjects(this.pickTargets(), false).find((x) => !this.clipped(x.point));
    const forward = this.controls.target.clone().sub(this.camera.position).normalize();
    let center: THREE.Vector3;
    if (hit) center = hit.point.clone();
    else {
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(forward, this.controls.target);
      center = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ?? this.controls.target.clone();
    }
    const scale = Math.max(w / r.width, h / r.height);
    const dist = Math.max(this.camera.position.distanceTo(center) * scale, 0.3);
    this.camera.position.copy(center).addScaledVector(forward, -dist);
    this.controls.target.copy(center);
    this.camera.near = Math.max(dist / 1000, 0.01);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
    return true;
  }

  // ---- Medição no 3D ---------------------------------------------------------------------

  /** Liga (ou desliga, com null) a medição: cliques no modelo viram pontos, com encaixe. */
  setMeasureMode(handler: { onClick: (p: Vec3) => void; onFinish: () => void } | null) {
    this.measureMode = handler;
    this.measureHover = null;
    this.applyMouseButtons();
    this.renderer.domElement.style.cursor = handler ? "crosshair" : this.placement ? "crosshair" : "";
    this.rebuildMeasure();
  }

  /** Medições feitas e a em andamento (desenhadas por cima do modelo, com o valor). */
  setMeasures(done: Measure3[], pending: Measure3 | null) {
    this.measureDone = done;
    this.measurePending = pending;
    this.rebuildMeasure();
  }

  /** Ponto do modelo sob o cursor; encaixa em vértices e meios de arestas do triângulo atingido (até 14 px). */
  private measureSnap(clientX: number, clientY: number): { p: Vec3; snapped: boolean } | null {
    this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.viewCam());
    const targets = [...this.modelGroup.children, ...this.pointsGroup.children, ...this.runsGroup.children].filter((o) => o.visible && (o as THREE.Mesh).material !== this.ghostMaterial);
    const hit = this.raycaster.intersectObjects(targets, false).find((h) => !this.clipped(h.point));
    if (!hit) return null;
    let best: { p: THREE.Vector3; d: number } | null = null;
    const geo = (hit.object as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    const pos = geo?.getAttribute("position");
    if (hit.face && pos) {
      const v = [hit.face.a, hit.face.b, hit.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(hit.object.matrixWorld));
      const cands = [...v, v[0].clone().lerp(v[1], 0.5), v[1].clone().lerp(v[2], 0.5), v[2].clone().lerp(v[0], 0.5)];
      for (const c of cands) {
        if (this.clipped(c)) continue;
        const sp = this.toScreen([c.x, c.y, c.z]);
        const d = Math.hypot(sp.x - clientX, sp.y - clientY);
        if (d < 14 && (!best || d < best.d)) best = { p: c, d };
      }
    }
    const p = best?.p ?? hit.point;
    return { p: [p.x, p.y, p.z], snapped: !!best };
  }

  private rebuildMeasure() {
    for (const c of [...this.measureGroup.children]) {
      this.measureGroup.remove(c);
      if (c instanceof THREE.Line) c.geometry.dispose();
    }
    this.measureLabelsEl.replaceChildren();
    this.measureLabels = [];
    if (this.measureMode || this.measureDone.length) {
      const live = this.measurePending
        ? { ...this.measurePending, pts: this.measureHover && this.measureMode ? [...this.measurePending.pts, this.measureHover.p] : this.measurePending.pts }
        : null;
      // Tamanho dos marcadores proporcional à distância da câmera (aparência constante).
      const scaleAt = (p: Vec3) => Math.max(0.01, this.camera.position.distanceTo(new THREE.Vector3(...p)) * 0.006);
      for (const m of [...this.measureDone, ...(live ? [live] : [])]) {
        if (m.pts.length >= 2) {
          const g = new THREE.BufferGeometry().setFromPoints(m.pts.map((q) => new THREE.Vector3(...q)));
          const line = m.kind === "area" && m.pts.length >= 3 ? new THREE.LineLoop(g, this.measureLineMat) : new THREE.Line(g, this.measureLineMat);
          line.renderOrder = 999;
          this.measureGroup.add(line);
        }
        for (const q of m.pts) {
          const dot = new THREE.Mesh(this.measureDot, this.measureDotMat);
          dot.position.set(...q);
          dot.scale.setScalar(scaleAt(q));
          dot.renderOrder = 1000;
          this.measureGroup.add(dot);
        }
        const text = measure3Text(m);
        if (text) {
          const el = document.createElement("div");
          el.className = "measure-label";
          el.textContent = text;
          this.measureLabelsEl.appendChild(el);
          this.measureLabels.push({ el, p: new THREE.Vector3(...label3Point(m)) });
        }
      }
      if (this.measureMode && this.measureHover) {
        const dot = new THREE.Mesh(this.measureDot, this.measureHover.snapped ? this.measureSnapMat : this.measureDotMat);
        dot.position.set(...this.measureHover.p);
        dot.scale.setScalar(scaleAt(this.measureHover.p) * (this.measureHover.snapped ? 1.6 : 1));
        dot.renderOrder = 1001;
        this.measureGroup.add(dot);
      }
    }
    this.requestRender();
  }

  private placeMeasureLabels() {
    if (!this.measureLabels.length) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    for (const { el, p } of this.measureLabels) {
      const v = p.clone().project(this.viewCam());
      const visible = v.z < 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2;
      el.style.display = visible ? "" : "none";
      el.style.left = `${((v.x + 1) / 2) * r.width}px`;
      el.style.top = `${((1 - v.y) / 2) * r.height}px`;
    }
  }
}
