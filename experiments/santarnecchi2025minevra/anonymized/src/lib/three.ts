import * as THREE from 'three';
import type { Model3D, Part } from '../../shared/types';

const DEG = Math.PI / 180;

function partMesh(p: Part): THREE.Mesh {
  let geo: THREE.BufferGeometry;
  switch (p.shape) {
    case 'box':
      geo = new THREE.BoxGeometry(1, 1, 1);
      break;
    case 'sphere':
      geo = new THREE.SphereGeometry(0.5, 24, 16);
      break;
    case 'cylinder':
      geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
      break;
    case 'cone':
      geo = new THREE.ConeGeometry(0.5, 1, 24);
      break;
    case 'torus': {
      // size: [outer diameter, tube thickness, outer diameter]
      const outer = Math.max(p.size[0], p.size[2]) / 2;
      const tube = Math.max(0.005, Math.min(p.size[1] / 2, outer * 0.9));
      geo = new THREE.TorusGeometry(outer - tube, tube, 12, 32);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.7 }));
      m.position.set(...p.position);
      m.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG);
      m.castShadow = true;
      return m;
    }
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.7 }));
  mesh.scale.set(p.size[0], p.size[1], p.size[2]);
  mesh.position.set(...p.position);
  mesh.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Build a three.js group for a Model3D (r8 / r13). */
export function buildModel(model: Model3D): THREE.Group {
  const g = new THREE.Group();
  for (const p of model.parts) g.add(partMesh(p));
  return g;
}

export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}

export function addLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#8d8d8d', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(4, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const c = sun.shadow.camera as THREE.OrthographicCamera;
  c.left = c.bottom = -7;
  c.right = c.top = 7;
  scene.add(sun);
}

// ---------------------------------------------------------------- thumbnails

let thumbRenderer: THREE.WebGLRenderer | null = null;

/** Render a Model3D to a PNG data URL (the visual of a library hit, r11 item). */
export function renderThumbnail(model: Model3D, size = 192): string {
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    thumbRenderer.setSize(size, size);
  }
  const scene = new THREE.Scene();
  addLights(scene);
  const g = buildModel(model);
  scene.add(g);
  const box = new THREE.Box3().setFromObject(g);
  const centre = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2 || 1;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  const dir = new THREE.Vector3(1, 0.7, 1.4).normalize();
  cam.position.copy(centre).addScaledVector(dir, radius / Math.sin((17.5 * Math.PI) / 180));
  cam.lookAt(centre);
  thumbRenderer.setClearColor('#f3f1ec', 1);
  thumbRenderer.render(scene, cam);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  disposeObject(g);
  return url;
}
