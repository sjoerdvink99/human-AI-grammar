// Builds Three.js meshes from procedural part lists and renders thumbnails (the visual medium of
// proxy_library / poly_assets / proxy_recommendations).
import * as THREE from 'three';

const geoCache = new Map();
function geometry(part) {
  const key = `${part.s}:${part.d.join(',')}`;
  if (geoCache.has(key)) return geoCache.get(key);
  let g;
  switch (part.s) {
    case 'box': g = new THREE.BoxGeometry(...part.d); break;
    case 'cyl': g = new THREE.CylinderGeometry(part.d[0], part.d[1], part.d[2], 16); break;
    case 'sphere': g = new THREE.SphereGeometry(part.d[0], 16, 12); break;
    case 'cone': g = new THREE.ConeGeometry(part.d[0], part.d[1], 16); break;
    default: g = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  }
  geoCache.set(key, g);
  return g;
}

export function buildModel(parts, { opacity = 1, emissive } = {}) {
  const group = new THREE.Group();
  for (const part of parts || []) {
    const mat = new THREE.MeshStandardMaterial({
      color: part.c, roughness: 0.75, metalness: 0.05,
      transparent: opacity < 1, opacity,
      ...(emissive ? { emissive, emissiveIntensity: 0.35 } : {}),
    });
    const mesh = new THREE.Mesh(geometry(part), mat);
    mesh.position.set(...part.p);
    if (part.r) mesh.rotation.set(...part.r);
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

let thumbRenderer, thumbScene, thumbCamera;
const thumbCache = new Map();

/** Render a part list to a PNG data URL (cached by key). */
export function thumbnail(key, parts, size = 112) {
  if (thumbCache.has(key)) return thumbCache.get(key);
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbRenderer.setSize(size, size);
    thumbScene = new THREE.Scene();
    thumbScene.add(new THREE.HemisphereLight('#ffffff', '#667', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(2, 3, 2);
    thumbScene.add(sun);
    thumbCamera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  }
  const model = buildModel(parts);
  thumbScene.add(model);
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(0.05, box.getSize(new THREE.Vector3()).length() / 2);
  const dist = radius / Math.sin((35 * Math.PI) / 360) * 1.05;
  thumbCamera.position.copy(center).add(new THREE.Vector3(0.7, 0.55, 1).normalize().multiplyScalar(dist));
  thumbCamera.lookAt(center);
  thumbRenderer.render(thumbScene, thumbCamera);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  thumbScene.remove(model);
  thumbCache.set(key, url);
  return url;
}
