// object_3d: interactive 3D viewer with GLB / OBJ / JSON download.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import type { Object3D as Obj, Primitive } from '../../shared/types';
import { download } from '../api';

function meshFor(p: Primitive): THREE.Mesh {
  const [a, b, c] = p.scale;
  let geo: THREE.BufferGeometry;
  let scale: [number, number, number] = [1, 1, 1];
  switch (p.kind) {
    case 'box':
      geo = new THREE.BoxGeometry(1, 1, 1);
      scale = [a, b, c];
      break;
    case 'sphere':
      geo = new THREE.SphereGeometry(1, 40, 24);
      scale = [a, b, c];
      break;
    case 'cylinder':
      geo = new THREE.CylinderGeometry(1, 1, 1, 40);
      scale = [a, b, c];
      break;
    case 'cone':
      geo = new THREE.ConeGeometry(1, 1, 40);
      scale = [a, b, c];
      break;
    case 'capsule':
      geo = new THREE.CapsuleGeometry(a, Math.max(0, b - 2 * a), 8, 24);
      break;
    case 'torus':
      geo = new THREE.TorusGeometry(a, Math.max(0.001, b), 20, 48);
      break;
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: p.roughness, metalness: p.metalness }));
  mesh.name = p.name;
  mesh.position.set(...p.position);
  mesh.rotation.set(...(p.rotation.map((d) => (d * Math.PI) / 180) as [number, number, number]), 'XYZ');
  mesh.scale.set(...scale);
  return mesh;
}

export function buildGroup(obj: Obj): THREE.Group {
  const g = new THREE.Group();
  g.name = obj.name;
  obj.primitives.forEach((p) => g.add(meshFor(p)));
  return g;
}

export function Viewer3D({ object3d }: { object3d: Obj }) {
  const host = useRef<HTMLDivElement>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f3f4f7');
    const camera = new THREE.PerspectiveCamera(40, el.clientWidth / el.clientHeight, 0.01, 100);
    camera.position.set(2.2, 1.6, 3.2);
    scene.add(new THREE.HemisphereLight('#ffffff', '#8890a0', 1.6));
    const key = new THREE.DirectionalLight('#ffffff', 2.2);
    key.position.set(3, 5, 4);
    scene.add(key);
    const grid = new THREE.GridHelper(4, 16, '#c5c9d3', '#dde0e6');
    grid.position.y = -1;
    scene.add(grid);
    const group = buildGroup(object3d);
    groupRef.current = group;
    scene.add(group);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.2;
    controls.addEventListener('start', () => (controls.autoRotate = false));
    let raf = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();
    const ro = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [object3d]);

  const exportGlb = () =>
    new GLTFExporter().parse(
      groupRef.current!,
      (res) => download(`${object3d.name || 'object'}.glb`, new Blob([res as ArrayBuffer], { type: 'model/gltf-binary' })),
      (err) => alert(String(err)),
      { binary: true },
    );
  const exportObj = () => download(`${object3d.name || 'object'}.obj`, new Blob([new OBJExporter().parse(groupRef.current!)], { type: 'text/plain' }));
  const exportJson = () => download(`${object3d.name || 'object'}.json`, new Blob([JSON.stringify(object3d, null, 2)], { type: 'application/json' }));

  return (
    <div className="viewer">
      <div className="viewer-canvas" ref={host} />
      <div className="viewer-bar">
        <span className="muted">
          {object3d.name} · {object3d.primitives.length} parts · drag to orbit, scroll to zoom
        </span>
        <span className="spacer" />
        <button onClick={exportGlb}>Download .glb</button>
        <button className="ghost" onClick={exportObj}>
          .obj
        </button>
        <button className="ghost" onClick={exportJson}>
          .json
        </button>
      </div>
    </div>
  );
}
