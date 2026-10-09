// ar_scene: the rendered AR view. Real world = synthetic site (passthrough); virtual content
// from the scene graph is anchored in map coordinates through the localisation transform.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Mesh, PointCloud, Pose, SceneGraph, Vec3 } from "../../shared/types";
import { buildWorld, EYE_HEIGHT } from "./world";
import { buildMesh, disposeObject } from "./meshRender";
import { renderRgb } from "./capture";
import { LOC_H, LOC_W, applyYawT, invertYawT, yawTMatrix, type YawTransform } from "./tool7_localize";

export interface Ghost {
  key: string;
  mesh: Mesh;
  position: Vec3;
  yawDeg: number;
  scale: number;
  label: string;
  active: boolean;
}

export type CloudColoring = "off" | "rgb" | "label" | "instance";

function textSprite(text: string, bg = "rgba(20,24,32,0.85)", fg = "#fff"): THREE.Sprite {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = "bold 28px system-ui, sans-serif";
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w;
  c.height = 44;
  ctx.font = "bold 28px system-ui, sans-serif";
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 44, 10);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.fillText(text, 12, 31);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set((w / 44) * 0.32, 0.32, 1);
  s.renderOrder = 10;
  return s;
}

const PALETTE = ["#e6194b", "#3cb44b", "#ffe119", "#4363d8", "#f58231", "#911eb4", "#46f0f0", "#f032e6", "#bcf60c", "#fabebe", "#008080", "#e6beff", "#9a6324", "#800000", "#aaffc3", "#808000"];

export class ARViewport {
  readonly renderer: THREE.WebGLRenderer;
  readonly world: THREE.Scene;
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.05, 300);
  private mapCam = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  private orbit: OrbitControls;
  private site: THREE.Object3D;
  /** map-frame content; matrix = D · E⁻¹ */
  private anchor = new THREE.Group();
  private virtualGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private highlightGroup = new THREE.Group();
  private userMarker = new THREE.Group();
  private placeMarker: THREE.Mesh;
  private yaw = 0;
  private pitch = -0.12;
  private keys = new Set<string>();
  private raf = 0;
  private dragging: { x: number; y: number; moved: boolean } | null = null;
  view: "ar" | "map" = "ar";
  /** D: true device-tracking offset (world-from-device), unknown to the system */
  readonly deviceOffset: YawTransform;
  /** E: estimated map-from-device transform from tool_7 (null until localised) */
  estimate: YawTransform | null = null;
  onClickVirtual: (id: string) => void = () => {};
  onClickSurface: (mapPoint: Vec3) => void = () => {};
  onMove: () => void = () => {};
  placing = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(this.renderer.domElement);
    this.world = buildWorld();
    this.site = this.world.getObjectByName("site")!;
    this.anchor.matrixAutoUpdate = false;
    this.anchor.add(this.virtualGroup, this.ghostGroup, this.overlayGroup, this.highlightGroup, this.userMarker);
    this.world.add(this.anchor);
    this.placeMarker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 32), new THREE.MeshBasicMaterial({ color: "#ffcc00", side: THREE.DoubleSide, depthTest: false }));
    this.placeMarker.rotation.x = -Math.PI / 2;
    this.placeMarker.visible = false;
    this.anchor.add(this.placeMarker);
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 16), new THREE.MeshBasicMaterial({ color: "#ff3d7f" }));
    marker.rotation.x = -Math.PI / 2;
    this.userMarker.add(marker);
    this.userMarker.visible = false;

    // random device tracking frame (simulates ARKit/ARCore session origin)
    this.deviceOffset = { yawDeg: 20 + Math.random() * 300, t: [(Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10] };
    this.setEstimate(null);

    // start where the scan started
    this.camera.position.set(0, EYE_HEIGHT, 6.5);
    this.camera.rotation.order = "YXZ";
    this.mapCam.position.set(10, 16, 14);
    this.orbit = new OrbitControls(this.mapCam, this.renderer.domElement);
    this.orbit.target.set(0, 0, 0);
    this.orbit.enabled = false;

    const el = this.renderer.domElement;
    el.tabIndex = 0;
    el.addEventListener("pointerdown", (e) => { this.dragging = { x: e.clientX, y: e.clientY, moved: false }; el.focus(); });
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("keydown", (e) => { this.keys.add(e.key.toLowerCase()); if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase())) e.preventDefault(); });
    el.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    el.addEventListener("blur", () => this.keys.clear());
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    let last = performance.now();
    const loop = (t: number) => {
      this.tick((t - last) / 1000);
      last = t;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointermove", this.onPointerMove);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.renderer.setSize(w, h);
    for (const c of [this.camera, this.mapCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  }

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging || this.view !== "ar") return;
    const dx = e.clientX - this.dragging.x, dy = e.clientY - this.dragging.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) this.dragging.moved = true;
    if (!this.dragging.moved) return;
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-1.2, Math.min(1.0, this.pitch - dy * 0.004));
    this.dragging.x = e.clientX;
    this.dragging.y = e.clientY;
  };
  private onUp = (e: PointerEvent) => {
    const d = this.dragging;
    this.dragging = null;
    if (!d || d.moved || e.target !== this.renderer.domElement) return;
    this.handleClick(e);
  };

  private handleClick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.view === "ar" ? this.camera : this.mapCam);
    if (!this.placing) {
      const hit = ray.intersectObjects(this.virtualGroup.children, true)[0];
      if (hit) {
        let o: THREE.Object3D | null = hit.object;
        while (o && !o.userData.nodeId) o = o.parent;
        if (o) this.onClickVirtual(o.userData.nodeId);
        return;
      }
    }
    const hit = ray.intersectObject(this.site, true)[0];
    if (hit && this.placing) {
      // world → map: p_map = E · D⁻¹ · p_world
      const inv = new THREE.Matrix4().copy(this.anchor.matrix).invert();
      const p = hit.point.clone().applyMatrix4(inv);
      this.onClickSurface([+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]);
    }
  }

  private tick(dt: number) {
    if (this.view === "ar") {
      const speed = (this.keys.has("shift") ? 4 : 2) * dt;
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const before = this.camera.position.clone();
      if (this.keys.has("w") || this.keys.has("arrowup")) this.camera.position.addScaledVector(fwd, speed);
      if (this.keys.has("s") || this.keys.has("arrowdown")) this.camera.position.addScaledVector(fwd, -speed);
      if (this.keys.has("a")) this.camera.position.addScaledVector(right, -speed);
      if (this.keys.has("d")) this.camera.position.addScaledVector(right, speed);
      if (this.keys.has("arrowleft") || this.keys.has("q")) this.yaw += 1.5 * dt;
      if (this.keys.has("arrowright") || this.keys.has("e")) this.yaw -= 1.5 * dt;
      this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
      if (!before.equals(this.camera.position) || this.keys.size) this.onMove();
    } else this.orbit.update();
    this.ghostGroup.children.forEach((g) => { if (g.userData.active) g.rotation.y += 0; });
    this.renderer.render(this.world, this.view === "ar" ? this.camera : this.mapCam);
  }

  setView(v: "ar" | "map") {
    this.view = v;
    this.orbit.enabled = v === "map";
    this.site.visible = true;
  }

  /** device pose as reported by the (simulated) tracking system, in device coordinates */
  devicePose(): Pose & { pitchDeg: number } {
    const dInv = invertYawT(this.deviceOffset);
    const p = this.camera.position.toArray() as Vec3;
    const r = applyYawT(dInv, p, (this.yaw * 180) / Math.PI);
    return { position: r.p, yawDeg: r.yawDeg, pitchDeg: (this.pitch * 180) / Math.PI };
  }
  /** ground truth (simulation only, for reporting localisation error) */
  truePose(): Pose {
    return { position: this.camera.position.toArray() as Vec3, yawDeg: (this.yaw * 180) / Math.PI };
  }
  /** camera_frames_1: live passthrough frame at localisation resolution */
  cameraFrame(): Uint8ClampedArray {
    const cam = this.camera.clone();
    cam.aspect = LOC_W / LOC_H;
    cam.fov = 60;
    cam.updateProjectionMatrix();
    const wasVisible = this.anchor.visible;
    this.anchor.visible = false; // camera sees only the real world
    const out = renderRgb(this.world, cam, LOC_W, LOC_H, true);
    this.anchor.visible = wasVisible;
    return out;
  }

  setEstimate(E: YawTransform | null) {
    this.estimate = E;
    const D = yawTMatrix(this.deviceOffset);
    const Einv = E ? yawTMatrix(invertYawT(E)) : new THREE.Matrix4();
    this.anchor.matrix.copy(D.multiply(Einv));
    this.anchor.matrixWorldNeedsUpdate = true;
    this.anchor.visible = !!E;
  }

  setUserPose(p: Pose | null) {
    this.userMarker.visible = !!p && this.view === "map";
    if (p) {
      this.userMarker.position.set(p.position[0], p.position[1], p.position[2]);
      this.userMarker.rotation.y = (p.yawDeg * Math.PI) / 180;
    }
  }

  setVirtual(graph: SceneGraph | null, meshes: Map<string, Mesh>) {
    this.virtualGroup.children.slice().forEach((c) => { this.virtualGroup.remove(c); disposeObject(c); });
    if (!graph) return;
    for (const n of graph.nodes) {
      if (n.kind !== "virtual" || n.hidden || !n.meshId) continue;
      const m = meshes.get(n.meshId);
      if (!m) continue;
      const o = buildMesh(m);
      o.position.set(...(n.position ?? n.centroid));
      o.rotation.y = ((n.yawDeg ?? 0) * Math.PI) / 180;
      o.scale.setScalar(n.scale ?? 1);
      o.userData.nodeId = n.id;
      this.virtualGroup.add(o);
    }
  }

  setGhosts(ghosts: Ghost[]) {
    this.ghostGroup.children.slice().forEach((c) => { this.ghostGroup.remove(c); disposeObject(c); });
    for (const g of ghosts) {
      const o = buildMesh(g.mesh, { ghost: true, tint: g.active ? undefined : "#7fb2ff" });
      o.position.set(...g.position);
      o.rotation.y = (g.yawDeg * Math.PI) / 180;
      o.scale.setScalar(g.scale);
      const s = textSprite(g.label, g.active ? "rgba(255,180,0,0.95)" : "rgba(40,90,200,0.85)");
      s.position.set(0, (g.mesh.max[1] - g.mesh.min[1]) + 0.35 / g.scale, 0);
      s.scale.multiplyScalar(1 / g.scale);
      o.add(s);
      this.ghostGroup.add(o);
    }
  }

  setPlaceMarker(p: Vec3 | null) {
    this.placeMarker.visible = !!p;
    if (p) this.placeMarker.position.set(p[0], p[1] + 0.02, p[2]);
  }

  setHighlights(graph: SceneGraph | null, ids: { id: string; color: string }[]) {
    this.highlightGroup.children.slice().forEach((c) => { this.highlightGroup.remove(c); disposeObject(c); });
    if (!graph) return;
    for (const { id, color } of ids) {
      const n = graph.nodes.find((x) => x.id === id);
      if (!n) continue;
      const size = new THREE.Vector3(n.max[0] - n.min[0], n.max[1] - n.min[1], n.max[2] - n.min[2]).addScalar(0.08);
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)), new THREE.LineBasicMaterial({ color, depthTest: false }));
      box.position.set((n.min[0] + n.max[0]) / 2, (n.min[1] + n.max[1]) / 2, (n.min[2] + n.max[2]) / 2);
      box.renderOrder = 9;
      this.highlightGroup.add(box);
    }
  }

  setOverlay(cloud: PointCloud | null, graph: SceneGraph | null, coloring: CloudColoring, showLabels: boolean) {
    this.overlayGroup.children.slice().forEach((c) => { this.overlayGroup.remove(c); disposeObject(c); });
    if (cloud && coloring !== "off") this.overlayGroup.add(cloudPoints(cloud, coloring, 0.06));
    if (graph && showLabels)
      for (const n of graph.nodes) {
        if (n.kind !== "physical") continue;
        const s = textSprite(n.id.replace(/_/g, " "), "rgba(30,120,90,0.85)");
        s.position.set(n.centroid[0], n.max[1] + 0.3, n.centroid[2]);
        this.overlayGroup.add(s);
      }
  }
}

export function cloudPoints(cloud: PointCloud, coloring: Exclude<CloudColoring, "off">, size: number): THREE.Points {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(cloud.positions, 3));
  let colors = cloud.colors;
  if (coloring !== "rgb") {
    const ids = coloring === "label" ? cloud.labels : cloud.instances;
    colors = [];
    const c = new THREE.Color();
    for (let i = 0; i < cloud.positions.length / 3; i++) {
      const id = ids?.[i] ?? -1;
      if (id < 0) colors.push(0.55, 0.55, 0.55);
      else { c.set(PALETTE[id % PALETTE.length]); colors.push(c.r, c.g, c.b); }
    }
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ size, vertexColors: true }));
}
export { PALETTE };
