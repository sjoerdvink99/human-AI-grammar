// Three.js viewer shared by the Reconstruct, Locate and Map views. World frame: metres, z up.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export class Viewer {
  constructor(el) {
    this.el = el;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdfe4ea);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(0, -150, 150);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    el.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: 'absolute', top: '0', left: '0', pointerEvents: 'none' });
    el.appendChild(this.labels.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(100, -60, 200); this.scene.add(sun);
    this.groups = {};
    this.boxObjects = [];
    this.anim = null;
    this.onPick = null;
    new ResizeObserver(() => this.resize()).observe(el);
    this.renderer.domElement.addEventListener('click', (e) => this._pick(e));
    const loop = () => { requestAnimationFrame(loop); this._tick(); };
    loop();
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h); this.labels.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  _tick() {
    if (this.anim) {
      const a = this.anim, t = Math.min(1, (performance.now() - a.t0) / a.dur), e = t * t * (3 - 2 * t);
      this.camera.position.lerpVectors(a.p0, a.p1, e);
      this.controls.target.lerpVectors(a.q0, a.q1, e);
      if (t >= 1) this.anim = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  group(name) {
    if (!this.groups[name]) { this.groups[name] = new THREE.Group(); this.scene.add(this.groups[name]); }
    return this.groups[name];
  }

  clear(name) {
    const g = this.groups[name];
    if (!g) return;
    g.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); o.geometry?.dispose?.(); });
    g.clear();
  }

  show(name, visible) { if (this.groups[name]) this.groups[name].visible = visible; }

  /** mesh_1: heightfield grid with the orthophoto texture. */
  setMesh(mesh, heights, textureUrl) {
    this.clear('mesh');
    const { nx, ny, cell, origin } = mesh;
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
    const tx = nx * 2, ty = ny * 2;
    for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      const k = iy * nx + ix, h = heights[iy][ix];
      pos[3 * k] = origin[0] + ix * cell; pos[3 * k + 1] = origin[1] + iy * cell; pos[3 * k + 2] = h ?? 0;
      uv[2 * k] = (2 * ix + 1) / tx; uv[2 * k + 1] = (2 * iy + 1) / ty;
    }
    const idx = [];
    for (let iy = 0; iy < ny - 1; iy++) for (let ix = 0; ix < nx - 1; ix++) {
      const a = iy * nx + ix, b = a + 1, c = a + nx, d = c + 1;
      if (heights[iy][ix] == null || heights[iy][ix + 1] == null || heights[iy + 1][ix] == null || heights[iy + 1][ix + 1] == null) continue;
      idx.push(a, b, d, a, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const tex = new THREE.TextureLoader().load(textureUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.meshMaterial = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, transparent: true });
    this.group('mesh').add(new THREE.Mesh(geo, this.meshMaterial));
    geo.computeBoundingBox();
    this.bounds = geo.boundingBox;
  }

  setMeshDim(dim) { if (this.meshMaterial) { this.meshMaterial.opacity = dim ? 0.55 : 1; } }

  setPoints(name, xyz, color, size = 1.2, rgb = null) {
    this.clear(name);
    if (!xyz.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(xyz), 3));
    let mat;
    if (rgb) {
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rgb.map((v) => v / 255)), 3));
      mat = new THREE.PointsMaterial({ size, vertexColors: true, sizeAttenuation: true });
    } else {
      mat = new THREE.PointsMaterial({ size, color, sizeAttenuation: true });
    }
    this.group(name).add(new THREE.Points(geo, mat));
  }

  addPoints(name, xyz, color, size = 1.2) {
    if (!xyz.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(xyz), 3));
    this.group(name).add(new THREE.Points(geo, new THREE.PointsMaterial({ size, color, sizeAttenuation: true })));
  }

  /** camera_poses_1 as small frusta. */
  setCameras(poses, scale = 4) {
    this.clear('cams');
    const g = this.group('cams');
    for (const p of poses) {
      if (!p.registered) continue;
      const R = p.R, C = p.center, K = p.K;
      const corners = [[0, 0], [p.width, 0], [p.width, p.height], [0, p.height]].map(([u, v]) => {
        const d = [(u - K[0][2]) / K[0][0], (v - K[1][2]) / K[1][1], 1];
        // world = C + R^T d * scale
        return new THREE.Vector3(
          C[0] + scale * (R[0][0] * d[0] + R[1][0] * d[1] + R[2][0] * d[2]),
          C[1] + scale * (R[0][1] * d[0] + R[1][1] * d[1] + R[2][1] * d[2]),
          C[2] + scale * (R[0][2] * d[0] + R[1][2] * d[1] + R[2][2] * d[2]));
      });
      const c = new THREE.Vector3(...C);
      const pts = [c, corners[0], c, corners[1], c, corners[2], c, corners[3], corners[0], corners[1], corners[1], corners[2], corners[2], corners[3], corners[3], corners[0]];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x1d232b })));
      if (this.bounds) this.bounds.expandByPoint(c);
    }
  }

  /** bounding_boxes_1 as oriented wireframe + translucent boxes with labels. */
  setBoxes(boxes, colorOf, { labels = true } = {}) {
    this.clear('boxes');
    this.boxObjects = [];
    const g = this.group('boxes');
    for (const b of boxes) {
      const col = new THREE.Color(colorOf(b.type));
      const geo = new THREE.BoxGeometry(b.size[0], b.size[1], b.size[2]);
      const solid = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, depthWrite: false }));
      const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: col }));
      const holder = new THREE.Group();
      holder.add(solid, wire);
      holder.position.set(...b.center);
      holder.rotation.z = b.yaw;
      holder.userData = { box: b, solid, wire };
      solid.userData = { box: b };
      if (labels) {
        const el = document.createElement('div'); el.className = 'label3d'; el.textContent = `${b.id} ${b.type}`;
        const lab = new CSS2DObject(el); lab.position.set(0, 0, b.size[2] / 2 + 2); holder.add(lab);
        holder.userData.label = el;
      }
      g.add(holder);
      this.boxObjects.push(holder);
    }
  }

  highlight(id) {
    for (const h of this.boxObjects) {
      const on = !id || h.userData.box.id === id;
      h.userData.solid.material.opacity = id ? (on ? 0.45 : 0.06) : 0.25;
      h.userData.wire.material.opacity = on ? 1 : 0.2; h.userData.wire.material.transparent = !on;
      if (h.userData.label) h.userData.label.classList.toggle('dim', !on);
    }
  }

  _pick(e) {
    if (!this.onPick || !this.boxObjects.length) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const m = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(m, this.camera);
    const hits = rc.intersectObjects(this.boxObjects.map((h) => h.userData.solid));
    if (hits.length) this.onPick(hits[0].object.userData.box);
  }

  /** Frame everything (overview) or one box (focus). */
  frameAll(animate = false) {
    const b = this.bounds || new THREE.Box3(new THREE.Vector3(-50, -50, 0), new THREE.Vector3(50, 50, 10));
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const r = Math.max(s.x, s.y, s.z) * 1.15;
    this.flyTo(new THREE.Vector3(c.x, c.y - r * 0.55, c.z + r), c, animate);
  }

  focusBox(b) {
    const c = new THREE.Vector3(...b.center);
    const r = Math.max(b.size[0], b.size[1], b.size[2] * 2, 12) * 3.2;
    this.flyTo(new THREE.Vector3(c.x - r * 0.5, c.y - r * 0.6, c.z + r * 0.8), c, true);
  }

  flyTo(pos, target, animate) {
    if (!animate) { this.camera.position.copy(pos); this.controls.target.copy(target); return; }
    this.anim = { t0: performance.now(), dur: 900, p0: this.camera.position.clone(), p1: pos, q0: this.controls.target.clone(), q1: target };
  }
}

const meshCache = new Map();
export async function loadMesh(url) {
  if (!meshCache.has(url)) meshCache.set(url, fetch(url).then((r) => r.json()));
  return meshCache.get(url);
}
