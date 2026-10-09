// r22: rendered view of the scene graph r10 (three.js). Also the surface for human select steps
// on spatial representations (r19 → r20 in P7, r56/r58 in P15/P16) and for specifying r21 targets.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Asset3D, ObjectNode, SceneGraph, UserPose, Vec3 } from '../../server/types';

export interface Ghost {
  index: number;
  position: [number, number];
  elevation: number;
  yawDeg: number;
  scale: number;
  size: Vec3;
  asset?: Asset3D;
}

interface Props {
  graph?: SceneGraph;
  userPose?: UserPose;
  candidates?: string[]; // r19
  selectedId?: string; // r20 / r56 / r58
  mode: 'select' | 'target';
  target?: { position: [number, number]; yawDeg: number }; // r21
  ghosts?: Ghost[];
  showPoints: boolean;
  viewRequest?: number; // bump to jump to the user's viewpoint
  onPickObject?: (id: string, point: Vec3) => void;
  onPickFloor?: (p: [number, number]) => void;
}

const deg = (d: number) => (d * Math.PI) / 180;

export function buildAsset(asset: Asset3D, tint?: string, opacity = 1): THREE.Group {
  const g = new THREE.Group();
  for (const part of asset.parts) {
    let geo: THREE.BufferGeometry;
    const [a, b, c] = part.size;
    if (part.shape === 'box') geo = new THREE.BoxGeometry(a, b, c);
    else if (part.shape === 'cylinder') geo = new THREE.CylinderGeometry(a, a, b, 20);
    else if (part.shape === 'cone') geo = new THREE.ConeGeometry(a, b, 20);
    else geo = new THREE.SphereGeometry(a, 20, 14);
    const color = new THREE.Color(part.color);
    if (tint) color.lerp(new THREE.Color(tint), 0.7);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7, transparent: opacity < 1, opacity }));
    m.position.set(...part.offset);
    m.rotation.set(deg(part.rotationDeg[0]), deg(part.rotationDeg[1]), deg(part.rotationDeg[2]));
    g.add(m);
  }
  return g;
}

function label(text: string, cls = 'label3d') {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  return new CSS2DObject(el);
}

function buildObject(o: ObjectNode, opts: { selected: boolean; candidate: boolean; showPoints: boolean }) {
  const g = new THREE.Group();
  g.position.set(...o.position);
  g.rotation.y = deg(o.yawDeg);
  g.scale.setScalar(o.scale);
  const [w, h, d] = o.size;
  const boxGeo = new THREE.BoxGeometry(w, h, d);
  const edgeColor = opts.selected ? '#ff3366' : opts.candidate ? '#00b894' : o.color;
  const hit = new THREE.Mesh(
    boxGeo,
    new THREE.MeshStandardMaterial({ color: o.color, transparent: true, opacity: o.source === 'scan' ? (opts.showPoints ? 0.12 : 0.75) : 0.0, depthWrite: false }),
  );
  hit.position.y = h / 2;
  hit.userData.objectId = o.id;
  g.add(hit);
  if (o.source === 'scan' || opts.selected || opts.candidate) {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), new THREE.LineBasicMaterial({ color: edgeColor, linewidth: 2 }));
    edges.position.y = h / 2;
    g.add(edges);
  }
  if (o.asset) {
    const a = buildAsset(o.asset, o.color !== o.asset.parts[0]?.color ? o.color : undefined);
    a.traverse((c) => (c.userData.objectId = o.id));
    g.add(a);
  }
  if (o.points && opts.showPoints) {
    const pos = new Float32Array(o.points.length * 3);
    const col = new Float32Array(o.points.length * 3);
    const tint = new THREE.Color(o.color);
    o.points.forEach((p, i) => {
      pos.set(p.p, i * 3);
      const c = new THREE.Color(p.c[0] / 255, p.c[1] / 255, p.c[2] / 255).lerp(tint, 0.35);
      col.set([c.r, c.g, c.b], i * 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.06, vertexColors: true })));
  }
  const l = label(o.id, opts.selected ? 'label3d sel' : opts.candidate ? 'label3d cand' : 'label3d');
  l.position.y = h + 0.12;
  g.add(l);
  return g;
}

export function SceneView(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer; css: CSS2DRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
    controls: OrbitControls; content: THREE.Group; floor: THREE.Mesh;
  }>(null);
  const props = useRef(p);
  props.current = p;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    el.appendChild(renderer.domElement);
    const css = new CSS2DRenderer();
    css.domElement.style.position = 'absolute';
    css.domElement.style.top = '0';
    css.domElement.style.pointerEvents = 'none';
    el.appendChild(css.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f3f4f7');
    scene.add(new THREE.HemisphereLight('#ffffff', '#888888', 1.8));
    const sun = new THREE.DirectionalLight('#ffffff', 1.2);
    sun.position.set(3, 6, 2);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 100);
    camera.position.set(0, 7, 6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.5, 0);
    const content = new THREE.Group();
    scene.add(content);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#e3ddd3' }));
    floor.rotation.x = -Math.PI / 2;
    floor.userData.floor = true;
    scene.add(floor);
    ctx.current = { renderer, css, scene, camera, controls, content, floor };

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h);
      css.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const cur = props.current;
      if (cur.mode === 'select') {
        const hit = ray.intersectObjects(content.children, true).find((h) => h.object.userData.objectId);
        if (hit) cur.onPickObject?.(hit.object.userData.objectId, hit.point.toArray() as Vec3);
      } else {
        const hit = ray.intersectObject(floor)[0];
        if (hit) cur.onPickFloor?.([hit.point.x, hit.point.z]);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      css.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      el.innerHTML = '';
    };
  }, []);

  // rebuild content whenever the graph or overlays change
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.content.traverse((o) => o instanceof CSS2DObject && o.element.remove());
    c.content.clear();
    const g = p.graph;
    if (!g) return;
    const { min, max } = g.room;
    c.floor.scale.set(max[0] - min[0], max[2] - min[2], 1);
    c.floor.position.set((min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2);
    const roomBox = new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
    c.content.add(new THREE.Box3Helper(roomBox, new THREE.Color('#b0b4bc')));
    if (p.showPoints && g.structure.length) {
      const pos = new Float32Array(g.structure.length * 3);
      const col = new Float32Array(g.structure.length * 3);
      g.structure.forEach((s, i) => {
        pos.set(s.p, i * 3);
        col.set([s.c[0] / 255, s.c[1] / 255, s.c[2] / 255], i * 3);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      c.content.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, opacity: 0.55 })));
    }
    for (const o of g.objects) {
      if (o.hidden) continue;
      c.content.add(buildObject(o, { selected: o.id === p.selectedId, candidate: !!p.candidates?.includes(o.id), showPoints: p.showPoints }));
    }
    for (const gh of p.ghosts ?? []) {
      const grp = new THREE.Group();
      grp.position.set(gh.position[0], gh.elevation, gh.position[1]);
      grp.rotation.y = deg(gh.yawDeg);
      grp.scale.setScalar(gh.scale);
      if (gh.asset) grp.add(buildAsset(gh.asset, undefined, 0.55));
      const bg = new THREE.BoxGeometry(...gh.size);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(bg), new THREE.LineDashedMaterial({ color: '#6c5ce7', dashSize: 0.08, gapSize: 0.05 }));
      e.computeLineDistances();
      e.position.y = gh.size[1] / 2;
      grp.add(e);
      const l = label(`option ${gh.index + 1}`, 'label3d ghost');
      l.position.y = gh.size[1] + 0.2;
      grp.add(l);
      c.content.add(grp);
    }
    if (p.target) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 16), new THREE.MeshStandardMaterial({ color: '#ff3366' }));
      m.rotation.x = Math.PI / 2;
      const grp = new THREE.Group();
      grp.add(m);
      grp.position.set(p.target.position[0], 0.2, p.target.position[1]);
      grp.rotation.y = deg(p.target.yawDeg);
      m.position.z = 0.2;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.22, 32), new THREE.MeshBasicMaterial({ color: '#ff3366', side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.19;
      grp.add(ring);
      c.content.add(grp);
    }
    if (p.userPose) {
      const u = p.userPose;
      const grp = new THREE.Group();
      grp.position.set(...u.position);
      grp.rotation.y = deg(u.yawDeg);
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ color: '#0984e3' }));
      grp.add(body);
      const half = Math.tan(deg(u.fovY / 2)) * 1.2;
      const pts = [[0, 0, 0], [-half * 1.33, half, -1.2], [0, 0, 0], [half * 1.33, half, -1.2], [0, 0, 0], [-half * 1.33, -half, -1.2], [0, 0, 0], [half * 1.33, -half, -1.2]].map((v) => new THREE.Vector3(...v));
      grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#0984e3' })));
      const l = label('you', 'label3d you');
      l.position.y = 0.3;
      grp.add(l);
      c.content.add(grp);
    }
  }, [p.graph, p.userPose, p.candidates, p.selectedId, p.ghosts, p.target, p.showPoints]);

  useEffect(() => {
    const c = ctx.current;
    if (!c || !p.viewRequest) return;
    if (p.userPose) {
      const u = p.userPose;
      c.camera.position.set(...u.position);
      const f = new THREE.Vector3(-Math.sin(deg(u.yawDeg)), -0.35, -Math.cos(deg(u.yawDeg)));
      c.controls.target.copy(c.camera.position.clone().add(f.multiplyScalar(2)));
    } else {
      c.camera.position.set(0, 7, 6);
      c.controls.target.set(0, 0.5, 0);
    }
  }, [p.viewRequest]);

  return <div ref={host} className="scene-view" />;
}
