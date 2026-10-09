// Builds three.js objects from the procedural asset definitions (`assets`).
import * as THREE from 'three';
import type { AssetDef, Part } from '../shared/assets';
import type { MaterialKind } from '../shared/types';

export function makeMaterial(kind: MaterialKind, color: string): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  switch (kind) {
    case 'glossy':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.15, metalness: 0.05 });
    case 'metal':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.9 });
    case 'wood':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, metalness: 0 });
    case 'fabric':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0 });
    case 'glass':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.45 });
    case 'matte':
    default:
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0 });
  }
}

function geometry(p: Part): THREE.BufferGeometry {
  const s = p.size;
  switch (p.shape) {
    case 'box':
      return new THREE.BoxGeometry(s[0], s[1], s[2]);
    case 'cylinder':
      return new THREE.CylinderGeometry(s[0], s[1], s[2], 24);
    case 'sphere':
      return new THREE.SphereGeometry(s[0], 24, 16);
    case 'cone':
      return new THREE.ConeGeometry(s[0], s[1], 24);
    case 'torus':
      return new THREE.TorusGeometry(s[0], s[1], 8, 32);
  }
}

const D2R = Math.PI / 180;

/** Build the meshes of an asset. Parts without a fixed colour take `color` and `material`. */
export function buildAsset(def: AssetDef, color: string, material: MaterialKind): THREE.Group {
  const g = new THREE.Group();
  const tint = makeMaterial(material, color);
  for (const p of def.parts) {
    let mat: THREE.Material = tint;
    if (p.color) {
      mat = new THREE.MeshStandardMaterial({
        color: p.color,
        roughness: 0.7,
        emissive: p.emissive ? new THREE.Color(p.color) : new THREE.Color(0x000000),
        emissiveIntensity: p.emissive ? 0.8 : 0,
        transparent: p.opacity !== undefined,
        opacity: p.opacity ?? 1,
      });
    } else if (p.opacity !== undefined) {
      mat = tint.clone();
      (mat as THREE.MeshStandardMaterial).transparent = true;
      (mat as THREE.MeshStandardMaterial).opacity = p.opacity;
    }
    const m = new THREE.Mesh(geometry(p), mat);
    m.position.set(...p.pos);
    if (p.rot) m.rotation.set(p.rot[0] * D2R, p.rot[1] * D2R, p.rot[2] * D2R);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

export function disposeObject(o: THREE.Object3D) {
  o.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.geometry.dispose();
      (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
    }
  });
}
