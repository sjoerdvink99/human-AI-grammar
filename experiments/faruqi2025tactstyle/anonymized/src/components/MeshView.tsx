/** Interactive 3D view of a mesh (r14 / r22) with its render (r13 / r21) draped as texture. */
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Mesh } from '../lib/mesh';

export function MeshView({ mesh, texture, height = 360 }: { mesh: Mesh; texture?: string; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const w = el.clientWidth || 480;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(w, height);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#1b1f24');
    const camera = new THREE.PerspectiveCamera(40, w / height, 1, 1000);
    camera.position.set(90, 90, 110);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, mesh.maxHeight / 3, 0);
    controls.update();

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: texture ? 0xffffff : 0xb9a888, roughness: 0.9, side: THREE.DoubleSide });
    let tex: THREE.Texture | null = null;
    if (texture) {
      tex = new THREE.TextureLoader().load(texture, () => renderer.render(scene, camera));
      tex.colorSpace = THREE.SRGBColorSpace;
      mat.map = tex;
    }
    scene.add(new THREE.Mesh(geo, mat));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 1.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(-60, 100, -40);
    scene.add(sun);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      controls.dispose();
      geo.dispose();
      mat.dispose();
      tex?.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [mesh, texture, height]);
  return <div ref={ref} className="meshview" style={{ height }} />;
}
