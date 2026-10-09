import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Model3D, Scene, SceneObject } from '../../shared/types';
import { addLights, buildModel, disposeObject } from '../lib/three';

const ROOM = 10;
const DEG = Math.PI / 180;

interface Props {
  scene: Scene; // r4 / r9 / r14
  selectedId: string | null;
  mode: 'translate' | 'rotate';
  onSelect: (id: string | null) => void;
  /** [human modify] r9_1 -> r9_2 / r14_1 -> r14_2 */
  onModify: (id: string, patch: Partial<Pick<SceneObject, 'position' | 'rotationY'>>) => void;
}

/** The main view: the 3D scene, edited directly with drag handles. */
export function SceneView({ scene, selectedId, mode, onSelect, onModify }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    three: THREE.Scene;
    groups: Map<string, { group: THREE.Group; model: Model3D }>;
    tc: TransformControls;
    dragging: boolean;
  } | null>(null);
  const cb = useRef({ onSelect, onModify });
  cb.current = { onSelect, onModify };

  // ---- one-time setup
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);

    const three = new THREE.Scene();
    three.background = new THREE.Color('#e9e6df');
    addLights(three);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM, ROOM), new THREE.MeshStandardMaterial({ color: '#d8cfc0', roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    three.add(floor);
    const grid = new THREE.GridHelper(ROOM, 20, '#b9ad99', '#c9bfae');
    grid.position.y = 0.002;
    three.add(grid);
    const wallMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 1 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(ROOM, 2.6, 0.1), wallMat);
    back.position.set(0, 1.3, -ROOM / 2 - 0.05);
    back.receiveShadow = true;
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, ROOM), wallMat);
    left.position.set(-ROOM / 2 - 0.05, 1.3, 0);
    left.receiveShadow = true;
    three.add(back, left);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
    camera.position.set(7, 6, 9);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.target.set(0, 0.6, 0);
    orbit.maxPolarAngle = Math.PI / 2 - 0.05;
    orbit.update();

    const tc = new TransformControls(camera, renderer.domElement);
    tc.showY = false;
    tc.setTranslationSnap(0.05);
    tc.setRotationSnap(15 * DEG);
    three.add(tc.getHelper());

    const state = { three, groups: new Map(), tc, dragging: false };
    ctx.current = state;

    tc.addEventListener('dragging-changed', (e) => {
      const dragging = Boolean((e as unknown as { value: boolean }).value);
      orbit.enabled = !dragging;
      state.dragging = dragging;
      const obj = tc.object;
      if (!dragging && obj) {
        const id = obj.userData.id as string;
        const half = ROOM / 2;
        const x = THREE.MathUtils.clamp(obj.position.x, -half, half);
        const z = THREE.MathUtils.clamp(obj.position.z, -half, half);
        obj.position.set(x, 0, z);
        cb.current.onModify(id, {
          position: [round(x), 0, round(z)],
          rotationY: round(((obj.rotation.y / DEG) % 360 + 360) % 360),
        });
      }
    });

    // click to select (ignore drags)
    let down: { x: number; y: number } | null = null;
    const ray = new THREE.Raycaster();
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || state.dragging) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const targets = [...state.groups.values()].map((g) => g.group);
      const hit = ray.intersectObjects(targets, true)[0];
      let o: THREE.Object3D | null = hit?.object ?? null;
      while (o && !o.userData.id) o = o.parent;
      cb.current.onSelect(o ? (o.userData.id as string) : null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      renderer.render(three, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      tc.dispose();
      orbit.dispose();
      state.groups.forEach((g) => disposeObject(g.group));
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  // ---- reconcile scene state into three.js
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    const ids = new Set(scene.objects.map((o) => o.id));
    for (const [id, g] of c.groups) {
      if (!ids.has(id)) {
        if (c.tc.object === g.group) c.tc.detach();
        c.three.remove(g.group);
        disposeObject(g.group);
        c.groups.delete(id);
      }
    }
    for (const o of scene.objects) {
      let entry = c.groups.get(o.id);
      if (!entry || entry.model !== o.model) {
        if (entry) {
          c.three.remove(entry.group);
          disposeObject(entry.group);
        }
        const group = buildModel(o.model);
        group.userData.id = o.id;
        c.three.add(group);
        entry = { group, model: o.model };
        c.groups.set(o.id, entry);
      }
      entry.group.position.set(...o.position);
      entry.group.rotation.set(0, o.rotationY * DEG, 0);
      entry.group.scale.setScalar(o.scale);
    }
  }, [scene]);

  // ---- selection + gizmo mode
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    const g = selectedId ? c.groups.get(selectedId)?.group : undefined;
    if (g) c.tc.attach(g);
    else c.tc.detach();
    c.tc.setMode(mode);
    c.tc.showX = true;
    c.tc.showZ = true;
    c.tc.showY = mode === 'rotate';
    if (mode === 'rotate') {
      c.tc.showX = false;
      c.tc.showZ = false;
    }
  }, [selectedId, mode, scene]);

  return <div className="viewport" ref={host} />;
}

const round = (v: number) => Math.round(v * 100) / 100;
