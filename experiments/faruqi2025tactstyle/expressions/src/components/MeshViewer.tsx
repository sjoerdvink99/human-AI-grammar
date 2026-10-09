import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface ViewItem {
  geometry: THREE.BufferGeometry;
  label: string;
  /** use the geometry's vertex colours */
  vertexColors?: boolean;
  wireframe?: boolean;
}

/**
 * Renders one or more meshes side by side with a single shared camera (split viewports),
 * so comparisons stay aligned. With one item, clicking reports the picked face index.
 */
export function MeshViewer({ items, onPickFace, height = 520 }: { items: ViewItem[]; onPickFace?: (face: number) => void; height?: number | string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{ renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; controls: OrbitControls; scenes: THREE.Scene[]; meshes: THREE.Mesh[] } | null>(null);
  const pickRef = useRef(onPickFace);
  pickRef.current = onPickFace;
  const fittedRef = useRef<string>("");

  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setScissorTest(true);
    host.appendChild(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 5000);
    camera.position.set(140, 110, 180);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    stateRef.current = { renderer, camera, controls, scenes: [], meshes: [] };
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const st = stateRef.current!;
      const w = host.clientWidth, h = host.clientHeight;
      const canvas = renderer.domElement;
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) renderer.setSize(w, h, false);
      controls.update();
      const n = Math.max(1, st.scenes.length);
      const vw = w / n;
      camera.aspect = vw / h;
      camera.updateProjectionMatrix();
      st.scenes.forEach((scene, i) => {
        renderer.setViewport(i * vw, 0, vw, h);
        renderer.setScissor(i * vw, 0, vw, h);
        renderer.render(scene, camera);
      });
    };
    loop();
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      const st = stateRef.current!;
      if (!pickRef.current || st.meshes.length !== 1 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(st.meshes[0])[0];
      if (hit && hit.faceIndex != null) pickRef.current(hit.faceIndex);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    return () => {
      cancelAnimationFrame(raf);
      controls.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    const st = stateRef.current!;
    st.scenes = items.map((it) => {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xf3f1ec);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8070, 1.6));
      const dl = new THREE.DirectionalLight(0xffffff, 2.2);
      dl.position.set(1, 2, 1.5);
      scene.add(dl);
      const dl2 = new THREE.DirectionalLight(0xffffff, 0.6);
      dl2.position.set(-1.5, -0.5, -1);
      scene.add(dl2);
      const mat = new THREE.MeshStandardMaterial({ color: it.vertexColors ? 0xffffff : 0xc9c4ba, vertexColors: !!it.vertexColors, roughness: 0.75, metalness: 0, side: THREE.DoubleSide, wireframe: !!it.wireframe });
      const mesh = new THREE.Mesh(it.geometry, mat);
      scene.add(mesh);
      return scene;
    });
    st.meshes = st.scenes.map((s) => s.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh);
    // refit the camera only when the subject changes size substantially
    const g = items[0]?.geometry;
    if (g) {
      g.computeBoundingSphere();
      const r = g.boundingSphere!.radius;
      const key = r.toFixed(0);
      if (fittedRef.current !== key) {
        fittedRef.current = key;
        st.controls.target.copy(g.boundingSphere!.center);
        const dir = new THREE.Vector3(0.55, 0.45, 0.7).normalize();
        st.camera.position.copy(g.boundingSphere!.center).addScaledVector(dir, r * 3.2);
      }
    }
  }, [items]);

  return (
    <div className="viewer" style={{ height }}>
      <div ref={hostRef} className="viewer-canvas" />
      <div className="viewer-labels">
        {items.map((it, i) => (
          <span key={i} style={{ width: `${100 / items.length}%` }}>{it.label}</span>
        ))}
      </div>
    </div>
  );
}
