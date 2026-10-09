// Builds a three.js object from generated_model (PrimitiveModel), rescaled to its real-world height.
import * as THREE from 'three';
import type { PrimitiveModel, PrimitivePart } from '../shared/types.ts';

function geometryFor(p: PrimitivePart): { geo: THREE.BufferGeometry; scale: THREE.Vector3 } {
  const [sx, sy, sz] = p.size;
  switch (p.shape) {
    case 'box':
      return { geo: new THREE.BoxGeometry(1, 1, 1), scale: new THREE.Vector3(sx, sy, sz) };
    case 'sphere':
      return { geo: new THREE.SphereGeometry(0.5, 24, 16), scale: new THREE.Vector3(sx, sy, sz) };
    case 'cylinder':
      return { geo: new THREE.CylinderGeometry(0.5, 0.5, 1, 24), scale: new THREE.Vector3(sx, sy, sz) };
    case 'cone':
      return { geo: new THREE.ConeGeometry(0.5, 1, 24), scale: new THREE.Vector3(sx, sy, sz) };
    case 'capsule': {
      const r = 0.5;
      const len = Math.max(0.001, sy / Math.max(sx, 1e-6) - 1); // in units of diameter
      return { geo: new THREE.CapsuleGeometry(r, len, 8, 16), scale: new THREE.Vector3(sx, sx, sz) };
    }
    case 'torus': {
      const tube = Math.min(sy / 2, sx / 2 - 1e-3);
      const radius = Math.max(1e-3, sx / 2 - tube);
      return { geo: new THREE.TorusGeometry(radius, Math.max(tube, 1e-3), 12, 32), scale: new THREE.Vector3(1, 1, 1) };
    }
  }
}

export function buildPrimitiveModel(model: PrimitiveModel): THREE.Group {
  const inner = new THREE.Group();
  for (const p of model.parts) {
    const { geo, scale } = geometryFor(p);
    const mat = new THREE.MeshStandardMaterial({ color: p.color, metalness: p.metalness, roughness: p.roughness });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...p.position);
    mesh.rotation.set(...(p.rotation.map((d) => THREE.MathUtils.degToRad(d)) as [number, number, number]));
    mesh.scale.copy(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    inner.add(mesh);
  }
  // Normalise: base on y=0, centered in x/z, height = heightMeters.
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const s = size.y > 0 ? model.heightMeters / size.y : 1;
  inner.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  inner.scale.setScalar(s);
  const outer = new THREE.Group();
  outer.add(inner);
  outer.name = model.name;
  return outer;
}
