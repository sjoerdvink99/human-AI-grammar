// A procedural demo room rendered with three.js. It stands in for a real capture device:
// it produces the inputs of process 1 (photos r1_1, camera poses r2_1, sparse depth r3_1)
// and query photos r11 for process 2.
import * as THREE from 'three';

const W = 640, H = 480, FOV = 60;

function box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, rotY = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  m.position.set(x, y + h / 2, z);
  m.rotation.y = rotY;
  return m;
}
function cyl(r: number, h: number, color: string, x: number, y: number, z: number, rTop = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, h, 24), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
  m.position.set(x, y + h / 2, z);
  return m;
}
function sphere(r: number, color: string, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.position.set(x, y, z);
  return m;
}

export function buildDemoRoom(): THREE.Scene {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#dfe6ee');
  const RX = 3, RZ = 2.5, RH = 2.6;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * RX, 2 * RZ), new THREE.MeshStandardMaterial({ color: '#b08860' }));
  floor.rotation.x = -Math.PI / 2;
  s.add(floor);
  const ceil = floor.clone();
  ceil.material = new THREE.MeshStandardMaterial({ color: '#f4f4f0' });
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = RH;
  s.add(ceil);
  const wall = (w: number, color: string, x: number, z: number, rotY: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, RH), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, RH / 2, z);
    m.rotation.y = rotY;
    s.add(m);
  };
  wall(2 * RX, '#e9e2cf', 0, -RZ, 0); // back
  wall(2 * RX, '#cfdde9', 0, RZ, Math.PI); // front
  wall(2 * RZ, '#d9e8d2', -RX, 0, Math.PI / 2); // left
  wall(2 * RZ, '#ead3d3', RX, 0, -Math.PI / 2); // right
  // window and painting
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.0), new THREE.MeshBasicMaterial({ color: '#9fd3ff' }));
  win.position.set(RX - 0.01, 1.5, -0.6);
  win.rotation.y = -Math.PI / 2;
  s.add(win);
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.7), new THREE.MeshBasicMaterial({ color: '#c0392b' }));
  art.position.set(0, 1.65, -RZ + 0.01);
  s.add(art);

  // sofa (back wall)
  const sofa = new THREE.Group();
  sofa.add(box(2.0, 0.42, 0.9, '#4a6fa5', 0, 0, 0));
  sofa.add(box(2.0, 0.45, 0.2, '#3f5f8f', 0, 0.42, -0.35));
  sofa.add(box(0.2, 0.25, 0.9, '#3f5f8f', -0.9, 0.42, 0));
  sofa.add(box(0.2, 0.25, 0.9, '#3f5f8f', 0.9, 0.42, 0));
  sofa.position.set(0, 0, -RZ + 0.55);
  s.add(sofa);
  // coffee table
  s.add(box(1.1, 0.42, 0.6, '#7b4b2a', 0, 0, -0.6));
  // armchair (right)
  const arm = new THREE.Group();
  arm.add(box(0.85, 0.42, 0.85, '#d4a017', 0, 0, 0));
  arm.add(box(0.85, 0.45, 0.18, '#b8890f', 0, 0.42, -0.33));
  arm.position.set(1.9, 0, -0.9);
  arm.rotation.y = -Math.PI / 2.5;
  s.add(arm);
  // floor lamp (left of sofa)
  s.add(cyl(0.18, 0.04, '#222222', -1.5, 0, -RZ + 0.45));
  s.add(cyl(0.025, 1.5, '#222222', -1.5, 0.04, -RZ + 0.45));
  s.add(cyl(0.22, 0.3, '#fff2c4', -1.5, 1.5, -RZ + 0.45, 0.14));
  // bookshelf (left wall)
  s.add(box(0.4, 1.9, 1.2, '#5a3b22', -RX + 0.22, 0, 0.6));
  for (let i = 0; i < 4; i++) s.add(box(0.3, 0.3, 1.0, ['#2e86de', '#e67e22', '#16a085', '#8e44ad'][i], -RX + 0.25, 0.15 + i * 0.45, 0.6));
  // plant (front-right corner)
  s.add(cyl(0.22, 0.4, '#c0603a', 2.4, 0, 1.9, 0.26));
  s.add(sphere(0.42, '#2e8b57', 2.4, 0.85, 1.9));
  // TV stand + TV (front wall)
  s.add(box(1.6, 0.5, 0.45, '#333a40', 0, 0, RZ - 0.3));
  s.add(box(1.3, 0.75, 0.06, '#111111', 0, 0.55, RZ - 0.3));
  // dining table + chair (front-left)
  s.add(box(1.0, 0.75, 1.0, '#e8e8e8', -1.8, 0, 1.5));
  s.add(box(0.45, 0.45, 0.45, '#c0392b', -1.8, 0, 0.7));
  s.add(box(0.45, 0.5, 0.06, '#a93226', -1.8, 0.45, 0.5));

  s.add(new THREE.HemisphereLight('#ffffff', '#8a7a6a', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4);
  sun.position.set(2, 4, 1);
  s.add(sun);
  return s;
}

function renderer() {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H);
  r.setPixelRatio(1);
  return r;
}

function camAt(x: number, y: number, z: number, yawDeg: number, pitchDeg: number) {
  const c = new THREE.PerspectiveCamera(FOV, W / H, 0.05, 50);
  c.position.set(x, y, z);
  c.rotation.order = 'YXZ';
  c.rotation.y = (yawDeg * Math.PI) / 180;
  c.rotation.x = (pitchDeg * Math.PI) / 180;
  c.updateMatrixWorld(true);
  return c;
}

function sparseDepth(scene: THREE.Scene, cam: THREE.PerspectiveCamera, nx = 32, ny = 24) {
  const ray = new THREE.Raycaster();
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  const pts: { u: number; v: number; z: number }[] = [];
  const meshes: THREE.Object3D[] = [];
  scene.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o));
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const u = ((i + 0.5) / nx) * W, v = ((j + 0.5) / ny) * H;
      ray.setFromCamera(new THREE.Vector2((u / W) * 2 - 1, -((v / H) * 2 - 1)), cam);
      const hit = ray.intersectObjects(meshes, false)[0];
      if (hit) pts.push({ u, v, z: +hit.point.clone().sub(cam.position).dot(forward).toFixed(3) });
    }
  return pts;
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));

export const SCAN_VIEWS: [number, number, number, number][] = [
  // x, z, yaw, pitch — camera height 1.5 m
  [0, 2.1, 0, -18],
  [2.5, 2.0, 40, -18],
  [2.6, -2.0, 125, -18],
  [-2.6, -2.0, -125, -18],
  [-2.5, 2.0, -40, -18],
  [0, -0.2, 180, -22],
];

/** Process 1 input: r1_1 photos, r2_1 poses, r3_1 sparse depth. */
export async function captureDemoScan() {
  const scene = buildDemoRoom();
  const r = renderer();
  const images: Blob[] = [];
  const frames = [];
  for (const [x, z, yaw, pitch] of SCAN_VIEWS) {
    const cam = camAt(x, 1.5, z, yaw, pitch);
    r.render(scene, cam);
    images.push(await toBlob(r.domElement));
    frames.push({
      position: [cam.position.x, cam.position.y, cam.position.z],
      quaternion: [cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w],
      fovY: FOV,
      sparseDepth: sparseDepth(scene, cam),
    });
  }
  r.dispose();
  return { images, scan: { frames } };
}

/** Process 2 input: a photo r11 from a random spot in the demo room (true pose returned for comparison only). */
export async function captureDemoQueryPhoto() {
  const scene = buildDemoRoom();
  const r = renderer();
  const [x, z, yaw] = SCAN_VIEWS[Math.floor(Math.random() * 5)];
  const tx = Math.max(-2.6, Math.min(2.6, x * 0.8 + (Math.random() - 0.5) * 0.8));
  const tz = Math.max(-2.1, Math.min(2.1, z * 0.8 + (Math.random() - 0.5) * 0.8));
  const tyaw = yaw + (Math.random() - 0.5) * 40;
  const cam = camAt(tx, 1.5, tz, tyaw, -18);
  r.render(scene, cam);
  const blob = await toBlob(r.domElement);
  r.dispose();
  return { blob, truePose: { x: tx, z: tz, yawDeg: tyaw } };
}
