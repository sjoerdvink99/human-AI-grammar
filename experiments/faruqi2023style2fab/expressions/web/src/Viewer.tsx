import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { MeshData } from '../../shared/types';
import { addLights, buildGeometry, makeMaterial, sideBySideOffsets } from './three-utils';

export interface ViewerMesh {
  key: string; // changes when geometry or colours change
  data: MeshData;
  faceColor?: (face: number) => THREE.Color;
  caption?: string;
}

interface Props {
  meshes: ViewerMesh[];
  onPick?: (meshIndex: number, face: number) => void;
  onHover?: (meshIndex: number, face: number | null) => void;
}

/** three.js view of one or more meshes side by side; supports picking faces (segment selection). */
export function Viewer({ meshes, onPick, onHover }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; group: THREE.Group } | null>(null);
  const cb = useRef({ onPick, onHover });
  cb.current = { onPick, onHover };
  const layoutKey = meshes.length;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(0xf4f5f7);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    addLights(scene);
    const grid = new THREE.GridHelper(2, 20, 0xc9ccd2, 0xdde0e5);
    scene.add(grid);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    camera.position.set(1.2, 1.0, 1.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.3, 0);
    controls.enableDamping = true;
    const group = new THREE.Group();
    scene.add(group);
    ctx.current = { renderer, scene, camera, controls, group };

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const ray = new THREE.Raycaster();
    const pick = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(group.children, false)[0];
      if (!hit || hit.faceIndex == null) return null;
      return { mesh: hit.object.userData.index as number, face: hit.faceIndex };
    };
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return; // was a drag
      const p = pick(e);
      if (p) cb.current.onPick?.(p.mesh, p.face);
    };
    let last = 0;
    const onMove = (e: PointerEvent) => {
      if (!cb.current.onHover || e.buttons) return;
      const now = performance.now();
      if (now - last < 50) return;
      last = now;
      const p = pick(e);
      cb.current.onHover(p?.mesh ?? 0, p ? p.face : null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);

    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  // Rebuild meshes when their key changes.
  const keys = meshes.map((m) => m.key).join('|');
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    for (const child of [...c.group.children]) {
      c.group.remove(child);
      (child as THREE.Mesh).geometry.dispose();
    }
    const offsets = sideBySideOffsets(meshes.length);
    meshes.forEach((m, i) => {
      const mesh = new THREE.Mesh(buildGeometry(m.data, m.faceColor), makeMaterial());
      mesh.position.x = offsets[i];
      mesh.userData.index = i;
      c.group.add(mesh);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  // Reframe when the number of meshes changes.
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    const d = layoutKey > 1 ? 2.6 : 1.7;
    c.camera.position.set(0.55 * d, 0.55 * d, 0.85 * d);
    c.controls.target.set(0, 0.3, 0);
  }, [layoutKey]);

  return (
    <div className="viewer" ref={host}>
      {meshes.length > 1 && (
        <div className="captions">
          {meshes.map((m) => (
            <span key={m.key}>{m.caption}</span>
          ))}
        </div>
      )}
    </div>
  );
}
