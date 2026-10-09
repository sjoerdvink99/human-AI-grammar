// Mesh (preset_models, generated_mesh …) → three.js object.
import * as THREE from "three";
import type { Mesh, Part } from "../../shared/types";

function geometry(p: Part): THREE.BufferGeometry {
  const s = p.size;
  switch (p.shape) {
    case "box": return new THREE.BoxGeometry(s[0], s[1] ?? s[0], s[2] ?? s[0]);
    case "sphere": return new THREE.SphereGeometry(s[0], 20, 14);
    case "cylinder": return new THREE.CylinderGeometry(s[0], s[1] ?? s[0], s[2] ?? s[0], 20);
    case "cone": return new THREE.ConeGeometry(s[0], s[1] ?? s[0], 20);
    case "torus": return new THREE.TorusGeometry(s[0], s[1] ?? 0.1, 12, 28);
    case "capsule": return new THREE.CapsuleGeometry(s[0], s[1] ?? s[0], 6, 14);
  }
}

export function buildMesh(mesh: Mesh, opts: { ghost?: boolean; tint?: string } = {}): THREE.Group {
  const g = new THREE.Group();
  for (const p of mesh.parts) {
    const m = new THREE.MeshStandardMaterial({
      color: opts.tint ?? p.color,
      roughness: 0.7,
      transparent: !!opts.ghost,
      opacity: opts.ghost ? 0.45 : 1,
      depthWrite: !opts.ghost,
    });
    const o = new THREE.Mesh(geometry(p), m);
    o.position.set(...p.position);
    o.rotation.set(...(p.rotation.map((d) => (d * Math.PI) / 180) as [number, number, number]));
    o.castShadow = !opts.ghost;
    g.add(o);
  }
  return g;
}

export function disposeObject(o: THREE.Object3D) {
  o.traverse((c) => {
    if (c instanceof THREE.Mesh || c instanceof THREE.Points || c instanceof THREE.LineSegments) {
      c.geometry.dispose();
      const m = c.material as THREE.Material | THREE.Material[];
      (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
    }
    if (c instanceof THREE.Sprite) c.material.dispose();
  });
}
