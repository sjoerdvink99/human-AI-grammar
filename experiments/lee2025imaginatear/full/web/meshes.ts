// Builds three.js objects from primitive-composition assets and renders library thumbnails.
import * as THREE from 'three';
import type { Asset, MeshPart } from '../shared/types';

const geoCache = new Map<string, THREE.BufferGeometry>();
function geometry(p: MeshPart): THREE.BufferGeometry {
  if (p.shape === 'torus') {
    const r = p.size[1] / 2, R = Math.max(r * 1.05, p.size[0] / 2 - r);
    return new THREE.TorusGeometry(R, r, 12, 32);
  }
  let g = geoCache.get(p.shape);
  if (!g) {
    g = p.shape === 'box' ? new THREE.BoxGeometry(1, 1, 1)
      : p.shape === 'sphere' ? new THREE.SphereGeometry(0.5, 24, 16)
      : p.shape === 'cylinder' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24)
      : new THREE.ConeGeometry(0.5, 1, 24);
    geoCache.set(p.shape, g);
  }
  return g;
}

export function buildAsset(a: Asset, opts: { opacity?: number; tint?: string } = {}): THREE.Group {
  const group = new THREE.Group();
  for (const p of a.parts) {
    const mat = new THREE.MeshStandardMaterial({
      color: opts.tint ? new THREE.Color(p.color).lerp(new THREE.Color(opts.tint), 0.55) : p.color,
      roughness: 0.75, metalness: 0.05,
      transparent: opts.opacity !== undefined, opacity: opts.opacity ?? 1, depthWrite: opts.opacity === undefined,
    });
    const m = new THREE.Mesh(geometry(p), mat);
    if (p.shape !== 'torus') m.scale.set(p.size[0], p.size[1], p.size[2]);
    m.position.set(...p.position);
    if (p.rotation) m.rotation.set(p.rotation[0], p.rotation[1], p.rotation[2]);
    m.castShadow = true;
    group.add(m);
  }
  return group;
}

let thumbRenderer: THREE.WebGLRenderer | null = null;
const thumbs = new Map<string, string>();
export function thumbnail(a: Asset): string {
  const hit = thumbs.get(a.id);
  if (hit) return hit;
  thumbRenderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  thumbRenderer.setSize(160, 160);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
  const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(3, 5, 4); scene.add(d);
  const obj = buildAsset(a);
  scene.add(obj);
  const size = Math.max(...a.size, 0.1);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  cam.position.set(size * 1.6, size * 1.2 + a.size[1] * 0.3, size * 2.0);
  cam.lookAt(0, a.size[1] / 2, 0);
  thumbRenderer.render(scene, cam);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  thumbs.set(a.id, url);
  return url;
}
