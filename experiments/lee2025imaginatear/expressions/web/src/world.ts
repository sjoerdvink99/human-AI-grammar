// The "real world": a synthetic outdoor plaza that stands in for the physical place an AR
// device would see. Only the simulated device sensors (capture.ts) and the AR passthrough
// render it; the system itself never reads its geometry.
import * as THREE from "three";

function mat(color: string, rough = 0.9) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough });
}
function add(g: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}

function bench(x: number, z: number, ry: number) {
  const g = new THREE.Group();
  const wood = mat("#9c6b3c");
  const iron = mat("#2d2d2d", 0.5);
  add(g, new THREE.BoxGeometry(1.8, 0.07, 0.5), wood, 0, 0.46, 0);
  add(g, new THREE.BoxGeometry(1.8, 0.45, 0.06), wood, 0, 0.75, -0.24);
  add(g, new THREE.BoxGeometry(0.08, 0.46, 0.5), iron, -0.8, 0.23, 0);
  add(g, new THREE.BoxGeometry(0.08, 0.46, 0.5), iron, 0.8, 0.23, 0);
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  return g;
}
function tree(x: number, z: number, s = 1) {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(0.15 * s, 0.22 * s, 2.2 * s), mat("#5b3a1e"), 0, 1.1 * s, 0);
  add(g, new THREE.SphereGeometry(1.2 * s, 20, 14), mat("#2f7d32"), 0, 2.9 * s, 0);
  add(g, new THREE.SphereGeometry(0.8 * s, 16, 12), mat("#3d9440"), 0.6 * s, 2.5 * s, 0.4 * s);
  g.position.set(x, 0, z);
  return g;
}

export function buildWorld(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#a9d3f5");
  const site = new THREE.Group();
  site.name = "site";
  scene.add(site);

  const grass = add(site, new THREE.PlaneGeometry(60, 60), mat("#6fa85a"), 0, 0, 0);
  grass.rotation.x = -Math.PI / 2;
  grass.castShadow = false;
  const plaza = add(site, new THREE.CircleGeometry(6, 48), mat("#c9c2b6"), 0, 0.01, 0);
  plaza.rotation.x = -Math.PI / 2;
  plaza.castShadow = false;

  // fountain
  const stone = mat("#9a9a96");
  add(site, new THREE.CylinderGeometry(1.3, 1.4, 0.55, 40), stone, 0, 0.275, 0);
  const water = add(site, new THREE.CylinderGeometry(1.15, 1.15, 0.05, 40), mat("#3d8fd1", 0.2), 0, 0.53, 0);
  water.castShadow = false;
  add(site, new THREE.CylinderGeometry(0.18, 0.25, 1.4, 16), stone, 0, 0.9, 0);
  add(site, new THREE.SphereGeometry(0.3, 16, 12), stone, 0, 1.7, 0);

  site.add(bench(3.2, -2.2, -0.6));
  site.add(bench(-3.4, -1.8, 0.7));
  site.add(tree(4.6, 3.2));
  site.add(tree(-4.8, 2.8, 0.9));
  // lamp post
  add(site, new THREE.CylinderGeometry(0.06, 0.09, 3.4, 12), mat("#202020", 0.4), 1.8, 1.7, -4.2);
  add(site, new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshStandardMaterial({ color: "#fff4c0", emissive: "#ffe9a0", emissiveIntensity: 0.6 }), 1.8, 3.5, -4.2);
  // trash can
  add(site, new THREE.CylinderGeometry(0.3, 0.27, 0.9, 20), mat("#2e6b45", 0.6), -1.6, 0.45, -3.8);
  // picnic table
  const table = new THREE.Group();
  add(table, new THREE.BoxGeometry(1.8, 0.07, 0.8), mat("#b07a45"), 0, 0.75, 0);
  add(table, new THREE.BoxGeometry(1.8, 0.05, 0.3), mat("#b07a45"), 0, 0.45, 0.6);
  add(table, new THREE.BoxGeometry(1.8, 0.05, 0.3), mat("#b07a45"), 0, 0.45, -0.6);
  add(table, new THREE.BoxGeometry(0.08, 0.75, 1.4), mat("#7a5230"), -0.7, 0.37, 0);
  add(table, new THREE.BoxGeometry(0.08, 0.75, 1.4), mat("#7a5230"), 0.7, 0.37, 0);
  table.position.set(-2.6, 0, 4.3);
  table.rotation.y = 0.3;
  site.add(table);
  // rock
  const rock = add(site, new THREE.DodecahedronGeometry(0.7, 0), mat("#7d7468"), 5.3, 0.45, -0.6, 0.4);
  rock.scale.set(1.3, 0.7, 1);
  // building facade with door and windows
  add(site, new THREE.BoxGeometry(16, 4.5, 0.6), mat("#b5523b"), 0, 2.25, -8.5);
  add(site, new THREE.BoxGeometry(1.4, 2.4, 0.1), mat("#3b2a20"), 0, 1.2, -8.15);
  for (const wx of [-5, -2.5, 2.5, 5]) add(site, new THREE.BoxGeometry(1.2, 1.1, 0.1), mat("#d7e8f2", 0.2), wx, 2.8, -8.15);
  // hedge row
  add(site, new THREE.BoxGeometry(5, 0.9, 0.8), mat("#2c6b2e"), 7.5, 0.45, 4, -1.1);

  const hemi = new THREE.HemisphereLight("#dff1ff", "#5a6b45", 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff6e0", 2.0);
  sun.position.set(8, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15 });
  scene.add(sun);
  return scene;
}

export const EYE_HEIGHT = 1.5;
