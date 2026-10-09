// Procedural low-poly companions, one per value of companion_choice (except "none").
import * as THREE from 'three';
import type { CompanionChoice } from '../../../shared/types.ts';

export interface CompanionRig {
  group: THREE.Group;
  /** t in seconds; speaking makes the head nod / bob. */
  animate(t: number, speaking: boolean): void;
}

const mat = (color: string, rough = 0.8) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });

function ellipsoid(rx: number, ry: number, rz: number, m: THREE.Material, seg = 14) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.max(8, seg - 4)), m);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

function eyes(head: THREE.Object3D, spread: number, y: number, z: number, r = 0.02) {
  const m = mat('#111', 0.3);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), m);
    e.position.set(s * spread, y, z);
    head.add(e);
  }
}

interface QuadrupedSpec {
  color: string;
  accent: string;
  body: [number, number, number];
  head: number;
  ear: 'pointed' | 'floppy' | 'long';
  tail: 'thin' | 'bushy' | 'puff' | 'wag';
  snout: number;
  leg: number;
}

function quadruped(spec: QuadrupedSpec): CompanionRig {
  const group = new THREE.Group();
  const body = mat(spec.color);
  const accent = mat(spec.accent);
  const [bx, by, bz] = spec.body;
  const legH = spec.leg;
  const torso = ellipsoid(bx, by, bz, body);
  torso.position.y = legH + by * 0.8;
  group.add(torso);

  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(bx * 0.22, bx * 0.18, legH + by * 0.4, 6), body);
      leg.position.set(sx * bx * 0.55, (legH + by * 0.4) / 2, sz * bz * 0.6);
      group.add(leg);
    }

  const headPivot = new THREE.Group();
  headPivot.position.set(0, torso.position.y + by * 0.7, bz * 0.85);
  group.add(headPivot);
  const head = ellipsoid(spec.head, spec.head * 0.95, spec.head, body);
  headPivot.add(head);
  if (spec.snout > 0) {
    const snout = ellipsoid(spec.head * 0.45, spec.head * 0.35, spec.snout, accent);
    snout.position.set(0, -spec.head * 0.25, spec.head * 0.85);
    headPivot.add(snout);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(spec.head * 0.12, 6, 4), mat('#222', 0.4));
    nose.position.set(0, -spec.head * 0.15, spec.head * 0.85 + spec.snout);
    headPivot.add(nose);
  }
  eyes(headPivot, spec.head * 0.38, spec.head * 0.2, spec.head * 0.85, spec.head * 0.11);

  const ears: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    let ear: THREE.Mesh;
    if (spec.ear === 'pointed') {
      ear = new THREE.Mesh(new THREE.ConeGeometry(spec.head * 0.32, spec.head * 0.7, 4), body);
      ear.position.set(s * spec.head * 0.5, spec.head * 0.85, 0);
      ear.rotation.z = -s * 0.25;
    } else if (spec.ear === 'long') {
      ear = ellipsoid(spec.head * 0.18, spec.head * 0.9, spec.head * 0.1, body);
      ear.position.set(s * spec.head * 0.35, spec.head * 1.5, -spec.head * 0.1);
      ear.rotation.z = -s * 0.15;
    } else {
      ear = ellipsoid(spec.head * 0.22, spec.head * 0.55, spec.head * 0.12, accent);
      ear.position.set(s * spec.head * 0.9, spec.head * 0.1, 0);
      ear.rotation.z = s * 0.3;
    }
    headPivot.add(ear);
    ears.push(ear);
  }

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, torso.position.y + by * 0.2, -bz * 0.95);
  group.add(tailPivot);
  let tail: THREE.Mesh;
  if (spec.tail === 'puff') {
    tail = ellipsoid(bx * 0.35, bx * 0.35, bx * 0.35, mat('#fafafa'));
  } else if (spec.tail === 'bushy') {
    tail = ellipsoid(bx * 0.35, bx * 0.35, bz * 0.9, body);
    tail.position.set(0, bx * 0.2, -bz * 0.7);
    tail.rotation.x = 0.5;
    const tip = ellipsoid(bx * 0.25, bx * 0.25, bz * 0.3, mat('#f5f0e8'));
    tip.position.set(0, bx * 0.6, -bz * 1.4);
    tailPivot.add(tip);
  } else {
    tail = new THREE.Mesh(new THREE.CylinderGeometry(bx * 0.08, bx * 0.12, bz * (spec.tail === 'thin' ? 1.6 : 1), 6), body);
    tail.position.set(0, bz * 0.5, -bz * 0.4);
    tail.rotation.x = -0.6;
  }
  tailPivot.add(tail);

  return {
    group,
    animate(t, speaking) {
      torso.scale.y = by * (1 + Math.sin(t * 1.4) * 0.025); // slow breathing
      headPivot.rotation.x = speaking ? Math.sin(t * 9) * 0.12 : Math.sin(t * 0.5) * 0.05;
      headPivot.rotation.y = Math.sin(t * 0.3) * 0.25;
      tailPivot.rotation.y = Math.sin(t * (spec.tail === 'wag' ? 6 : 1.2)) * 0.4;
      ears.forEach((e, i) => (e.rotation.x = Math.sin(t * 0.7 + i) * 0.05));
    },
  };
}

function bird(): CompanionRig {
  const group = new THREE.Group();
  const blue = mat('#5b8fd9');
  const belly = mat('#f2e3c6');
  const perch = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), mat('#8a8278'));
  perch.scale.y = 0.6;
  perch.position.y = 0.1;
  group.add(perch);
  const body = ellipsoid(0.08, 0.1, 0.12, blue);
  body.position.y = 0.3;
  group.add(body);
  const chest = ellipsoid(0.065, 0.08, 0.06, belly);
  chest.position.set(0, 0.28, 0.06);
  group.add(chest);
  const head = new THREE.Group();
  head.position.set(0, 0.42, 0.06);
  head.add(ellipsoid(0.065, 0.065, 0.065, blue));
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.06, 4), mat('#e8a33c'));
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, -0.01, 0.08);
  head.add(beak);
  eyes(head, 0.035, 0.015, 0.05, 0.01);
  group.add(head);
  const wings: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const w = ellipsoid(0.02, 0.07, 0.1, blue);
    w.position.set(s * 0.08, 0.31, -0.01);
    group.add(w);
    wings.push(w);
  }
  return {
    group,
    animate(t, speaking) {
      head.rotation.y = Math.sin(t * 0.8) * 0.5;
      head.rotation.x = speaking ? Math.sin(t * 14) * 0.15 : 0;
      wings.forEach((w, i) => (w.rotation.z = (i ? -1 : 1) * (speaking ? 0.3 + Math.sin(t * 20) * 0.2 : Math.sin(t) * 0.05)));
      body.scale.y = 0.1 * (1 + Math.sin(t * 2) * 0.03);
    },
  };
}

function turtle(): CompanionRig {
  const group = new THREE.Group();
  const skin = mat('#8fae6b');
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat('#4f6b3a'));
  shell.scale.y = 0.6;
  shell.position.y = 0.06;
  group.add(shell);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.04, 12), mat('#c9b77a'));
  rim.position.y = 0.06;
  group.add(rim);
  const head = new THREE.Group();
  head.position.set(0, 0.1, 0.28);
  head.add(ellipsoid(0.07, 0.06, 0.08, skin));
  eyes(head, 0.04, 0.02, 0.06, 0.012);
  group.add(head);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const f = ellipsoid(0.07, 0.025, 0.05, skin);
      f.position.set(sx * 0.2, 0.04, sz * 0.15);
      group.add(f);
    }
  return {
    group,
    animate(t, speaking) {
      head.position.z = 0.28 + Math.sin(t * 0.6) * 0.02;
      head.rotation.x = speaking ? Math.sin(t * 6) * 0.15 : 0;
      head.rotation.y = Math.sin(t * 0.25) * 0.3;
    },
  };
}

export function buildCompanion(kind: CompanionChoice): CompanionRig | null {
  switch (kind) {
    case 'cat':
      return quadruped({ color: '#d9a066', accent: '#f3dcc0', body: [0.12, 0.11, 0.22], head: 0.11, ear: 'pointed', tail: 'thin', snout: 0.04, leg: 0.12 });
    case 'dog':
      return quadruped({ color: '#b98552', accent: '#5a3d26', body: [0.16, 0.14, 0.3], head: 0.13, ear: 'floppy', tail: 'wag', snout: 0.1, leg: 0.18 });
    case 'rabbit':
      return quadruped({ color: '#d8d2c8', accent: '#efe9e0', body: [0.12, 0.12, 0.17], head: 0.1, ear: 'long', tail: 'puff', snout: 0.03, leg: 0.05 });
    case 'fox':
      return quadruped({ color: '#d2692e', accent: '#f5ece0', body: [0.12, 0.11, 0.26], head: 0.11, ear: 'pointed', tail: 'bushy', snout: 0.1, leg: 0.15 });
    case 'bird':
      return bird();
    case 'turtle':
      return turtle();
    case 'none':
      return null;
  }
}
