// (object_3d: artifact spatial) — orbitable three.js view of the reconstructed primitives.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { Object3D } from '../shared/types.ts';

function geometry(type: string): THREE.BufferGeometry {
  switch (type) {
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 32, 16);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 32);
    case 'torus':
      return new THREE.TorusGeometry(0.5, 0.15, 16, 48);
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export function Viewer3D({ object }: { object: Object3D }) {
  const host = useRef<HTMLDivElement>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const el = host.current!;
    const w = el.clientWidth;
    const h = 420;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(window.devicePixelRatio);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f4f3ef');
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.01, 100);
    camera.position.set(2.2, 1.8, 3);
    scene.add(new THREE.HemisphereLight('#ffffff', '#888877', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.5);
    sun.position.set(3, 5, 4);
    scene.add(sun);
    scene.add(new THREE.GridHelper(4, 16, '#bbbbbb', '#dddddd'));
    const group = new THREE.Group();
    group.name = 'object_3d';
    for (const p of object.primitives) {
      const mesh = new THREE.Mesh(geometry(p.type), new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6 }));
      mesh.name = p.name ?? p.type;
      mesh.position.set(...p.position);
      mesh.rotation.set(...p.rotation);
      mesh.scale.set(...p.scale);
      group.add(mesh);
    }
    scene.add(group);
    groupRef.current = group;
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    controls.update();
    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [object]);

  const exportGlb = () => {
    if (!groupRef.current) return;
    new GLTFExporter().parse(
      groupRef.current,
      (result) => {
        const blob = new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'object_3d.glb';
        a.click();
      },
      (err) => alert(String(err)),
      { binary: true },
    );
  };
  const exportJson = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(object, null, 2)], { type: 'application/json' }));
    a.download = 'object_3d.json';
    a.click();
  };

  return (
    <div>
      <div ref={host} className="viewer3d" />
      <div className="row">
        <span className="muted">{object.primitives.length} primitives · drag to orbit, scroll to zoom</span>
        <button className="small" onClick={exportGlb}>Download .glb</button>
        <button className="small" onClick={exportJson}>Download .json</button>
      </div>
    </div>
  );
}
