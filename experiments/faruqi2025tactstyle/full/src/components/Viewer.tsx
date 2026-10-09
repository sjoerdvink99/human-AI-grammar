// tool_1 rendering: a three.js viewport. With two items it renders a synchronised
// side-by-side comparison (one camera, two scissor viewports).

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Mesh } from '../lib/mesh';
import { meshToGeometry } from '../lib/io';

export interface ViewItem {
  mesh: Mesh;
  colors?: Float32Array | null; // overrides mesh.colors for display only
  label?: string;
}

interface Props {
  items: ViewItem[];
  onPick?: (vertex: number) => void;
  wireframe?: boolean;
}

export function Viewer({ items, onPick, wireframe }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    scenes: THREE.Scene[];
    objects: THREE.Mesh[];
    render: () => void;
  } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  // one-time setup
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setScissorTest(true);
    el.appendChild(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    camera.position.set(1.4, 0.9, 1.8);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const c = { renderer, camera, controls, scenes: [] as THREE.Scene[], objects: [] as THREE.Mesh[], render: () => {} };
    c.render = () => {
      const w = el.clientWidth, h = el.clientHeight;
      const n = Math.max(1, c.scenes.length);
      const vw = Math.floor(w / n);
      camera.aspect = vw / h;
      camera.updateProjectionMatrix();
      c.scenes.forEach((s, i) => {
        renderer.setViewport(i * vw, 0, vw, h);
        renderer.setScissor(i * vw, 0, vw, h);
        renderer.render(s, camera);
      });
      if (!c.scenes.length) {
        renderer.setScissor(0, 0, w, h);
        renderer.setClearColor(0x1d2026);
        renderer.clear();
      }
    };
    const resize = () => renderer.setSize(el.clientWidth, el.clientHeight);
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    let raf = 0;
    const loop = () => {
      controls.update();
      c.render();
      raf = requestAnimationFrame(loop);
    };
    loop();

    // picking (click without drag)
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => (down = [e.clientX, e.clientY]);
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || !pickRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const n = Math.max(1, c.objects.length);
      const vw = rect.width / n;
      const i = Math.min(n - 1, Math.floor((e.clientX - rect.left) / vw));
      const obj = c.objects[i];
      if (!obj) return;
      const ndc = new THREE.Vector2(((e.clientX - rect.left - i * vw) / vw) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(obj)[0];
      if (!hit?.face) return;
      const pos = (obj.geometry.getAttribute('position') as THREE.BufferAttribute);
      const cands = [hit.face.a, hit.face.b, hit.face.c];
      const v = new THREE.Vector3();
      let best = cands[0], bd = Infinity;
      for (const k of cands) {
        v.fromBufferAttribute(pos, k);
        const d = v.distanceToSquared(hit.point);
        if (d < bd) { bd = d; best = k; }
      }
      pickRef.current(best);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    ctx.current = c;
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  // rebuild scenes when items change
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.objects.forEach((o) => { o.geometry.dispose(); (o.material as THREE.Material).dispose(); });
    c.scenes = items.map(() => {
      const s = new THREE.Scene();
      s.background = new THREE.Color(0x1d2026);
      s.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.6));
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(2, 3, 2);
      s.add(key);
      const rim = new THREE.DirectionalLight(0x9fb4ff, 0.8);
      rim.position.set(-2, 1, -2);
      s.add(rim);
      return s;
    });
    c.objects = items.map((it, i) => {
      const colors = it.colors ?? it.mesh.colors;
      const geo = meshToGeometry(it.mesh, colors);
      const mat = new THREE.MeshStandardMaterial({
        color: colors ? 0xffffff : 0xc8c8c4,
        vertexColors: !!colors,
        roughness: 0.75,
        metalness: 0.0,
        wireframe: !!wireframe,
      });
      const o = new THREE.Mesh(geo, mat);
      c.scenes[i].add(o);
      return o;
    });
  }, [items, wireframe]);

  return (
    <div className="viewer" ref={host}>
      {items.length > 1 && (
        <div className="viewer-labels">
          {items.map((it, i) => <span key={i}>{it.label}</span>)}
        </div>
      )}
      {items.length === 1 && items[0].label && <div className="viewer-labels single"><span>{items[0].label}</span></div>}
      {!items.length && <div className="viewer-empty">Load a 3D model to begin</div>}
    </div>
  );
}
