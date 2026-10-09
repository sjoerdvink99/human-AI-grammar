// environment: the fixed set of virtual environments; builds the backdrop for each.
import * as THREE from 'three';
import type { EnvironmentId } from '../shared/types.ts';

interface EnvLook {
  sky: number;
  fog: [number, number];
  floor: number;
  walls?: number;
  ambient: number;
  sun: number;
  decorate?: (g: THREE.Group) => void;
}

const std = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });

function tree(x: number, z: number, h: number): THREE.Object3D {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * h / 4, 0.18 * h / 4, h * 0.4, 8), std(0x6b4a2b));
  trunk.position.y = h * 0.2;
  const crown = new THREE.Mesh(new THREE.ConeGeometry(h * 0.25, h * 0.7, 10), std(0x2f6b34));
  crown.position.y = h * 0.62;
  g.add(trunk, crown);
  g.position.set(x, 0, z);
  return g;
}

function ring<T>(n: number, rMin: number, rMax: number, f: (x: number, z: number, i: number) => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.3;
    const r = rMin + ((Math.sin(i * 78.233) + 1) / 2) * (rMax - rMin);
    out.push(f(Math.cos(a) * r, Math.sin(a) * r, i));
  }
  return out;
}

const LOOKS: Record<EnvironmentId, EnvLook> = {
  living_room: {
    sky: 0xf3ece2, fog: [12, 30], floor: 0xa0764b, walls: 0xe9dcc8, ambient: 0.8, sun: 1.6,
    decorate: (g) => {
      const rug = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), std(0x8c3b3b));
      rug.rotation.x = -Math.PI / 2; rug.position.y = 0.005; g.add(rug);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4), std(0xcfe8ff, { emissive: 0x9cc8ff, emissiveIntensity: 0.6 }));
      win.position.set(0, 1.7, -5.98); g.add(win);
    },
  },
  office: {
    sky: 0xeef1f4, fog: [12, 30], floor: 0x6d7378, walls: 0xf6f7f8, ambient: 0.9, sun: 1.4,
    decorate: (g) => {
      for (let i = -2; i <= 2; i++) {
        const light = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.3), std(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1 }));
        light.position.set(i * 2.2, 3.18, -1); g.add(light);
      }
    },
  },
  forest: {
    sky: 0xa9cfe8, fog: [8, 40], floor: 0x4e7a3a, ambient: 0.6, sun: 2.2,
    decorate: (g) => ring(40, 7, 22, (x, z, i) => g.add(tree(x, z, 4 + (i % 5)))),
  },
  beach: {
    sky: 0x8fd3ff, fog: [20, 80], floor: 0xe8d39b, ambient: 0.8, sun: 2.6,
    decorate: (g) => {
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(200, 80), std(0x2b8cc4, { roughness: 0.2, metalness: 0.1 }));
      sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0.02, -50); g.add(sea);
    },
  },
  space_station: {
    sky: 0x05060c, fog: [15, 60], floor: 0x3a4250, walls: 0x58606e, ambient: 0.5, sun: 1.2,
    decorate: (g) => {
      const grid = new THREE.GridHelper(12, 24, 0x38e1ff, 0x1d5a70); grid.position.y = 0.01; g.add(grid);
      const stars = new THREE.BufferGeometry();
      const pts: number[] = [];
      for (let i = 0; i < 1500; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(80); pts.push(v.x, Math.abs(v.y), v.z);
      }
      stars.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xffffff, size: 0.2 })));
    },
  },
  medieval_castle: {
    sky: 0x2a2420, fog: [10, 30], floor: 0x6c6760, walls: 0x7d776d, ambient: 0.45, sun: 0.7,
    decorate: (g) => {
      for (const [x, z] of [[-5.8, -3], [5.8, -3], [-5.8, 3], [5.8, 3]]) {
        const torch = new THREE.PointLight(0xff9a3c, 6, 8); torch.position.set(x * 0.95, 2.2, z); g.add(torch);
        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.08), std(0xffb347, { emissive: 0xff8a00, emissiveIntensity: 2 }));
        flame.position.copy(torch.position); g.add(flame);
      }
    },
  },
};

/** Builds the environment group (floor, walls/sky, lights, decorations) and applies sky + fog. */
export function buildEnvironment(id: EnvironmentId, scene: THREE.Scene): THREE.Group {
  const look = LOOKS[id];
  const g = new THREE.Group();
  g.name = `environment:${id}`;
  scene.background = new THREE.Color(look.sky);
  scene.fog = new THREE.Fog(look.sky, look.fog[0], look.fog[1]);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(look.walls ? 12 : 200, look.walls ? 12 : 200), std(look.floor));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  g.add(floor);

  if (look.walls) {
    const wallMat = std(look.walls, { side: THREE.BackSide });
    const room = new THREE.Mesh(new THREE.BoxGeometry(12, 3.2, 12), wallMat);
    room.position.y = 1.6;
    room.receiveShadow = true;
    g.add(room);
  }

  g.add(new THREE.HemisphereLight(0xffffff, look.floor, look.ambient));
  const sun = new THREE.DirectionalLight(0xffffff, look.sun);
  sun.position.set(4, 8, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
  g.add(sun);
  look.decorate?.(g);
  return g;
}
