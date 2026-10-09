import * as THREE from 'three';
import type { Asset } from '../shared/types';

const geoCache = new Map<string, THREE.BufferGeometry>();
function geometry(shape: string): THREE.BufferGeometry {
  if (!geoCache.has(shape)) {
    geoCache.set(shape,
      shape === 'box' ? new THREE.BoxGeometry(1, 1, 1)
        : shape === 'cylinder' ? new THREE.CylinderGeometry(1, 1, 1, 24)
        : shape === 'cone' ? new THREE.ConeGeometry(1, 1, 24)
        : new THREE.SphereGeometry(1, 24, 16));
  }
  return geoCache.get(shape)!;
}

/** Build a three.js group for an asset. A tint overrides all part colours (recolor op). */
export function buildAssetGroup(asset: Asset, tint?: string): THREE.Group {
  const g = new THREE.Group();
  for (const p of asset.parts) {
    const mat = new THREE.MeshStandardMaterial({ color: tint ? blend(p.color, tint) : p.color, roughness: 0.7 });
    const m = new THREE.Mesh(geometry(p.shape), mat);
    m.position.set(...p.pos);
    if (p.shape === 'box') m.scale.set(...p.size);
    else if (p.shape === 'sphere') m.scale.setScalar(p.size[0]);
    else m.scale.set(p.size[0], p.size[1], p.size[2]);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

function blend(base: string, tint: string): THREE.Color {
  return new THREE.Color(base).lerp(new THREE.Color(tint), 0.75);
}
