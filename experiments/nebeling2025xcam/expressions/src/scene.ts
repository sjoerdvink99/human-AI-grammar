// scene_1: artifact spatial — the shared 3D scene with simulated people, props, speech and events.
import * as THREE from 'three';
import { Vec3 } from './state';
import { Subject } from './camera';

export const HELPER_LAYER = 1; // overlays shown only in the director's scene view

export interface SceneObject {
  id: string;
  name: string;
  kind: 'person' | 'prop' | 'marker';
  aliases: string[];
  color: number;
  root: THREE.Object3D;
  radius: number;
  height: number;
  heading: number; // radians
  /** person only */
  mic?: number; // microphone level 0..1
  speaking?: boolean;
}

/** object_events: artifact record */
export interface ObjectEvent {
  objectId: string;
  type: 'bounce' | 'kick' | 'wave' | 'walk' | 'speech' | 'enter' | 'custom';
  weight: number;
  t: number; // seconds of scene time
}

export interface TraceSample {
  t: number;
  pos: Record<string, [number, number]>;
}

const MARKERS: { id: string; color: number; xz: [number, number] }[] = [
  { id: 'A', color: 0xff3b3b, xz: [-4, -4] },
  { id: 'B', color: 0x3bd16f, xz: [4, -4] },
  { id: 'C', color: 0x3b7bff, xz: [4, 4] },
  { id: 'D', color: 0xffd23b, xz: [-4, 4] },
];
export const CALIBRATION_MARKERS = MARKERS;

function makePerson(color: number) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.8, 6, 12), bodyMat);
  body.position.y = 0.75;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), new THREE.MeshStandardMaterial({ color: 0xf1c9a5, roughness: 0.7 }));
  head.position.y = 1.5;
  head.castShadow = true;
  head.name = 'head';
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0xe0a882 }));
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.5, 0.21);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.02), new THREE.MeshStandardMaterial({ color: 0x5a1f1f }));
  mouth.position.set(0, 1.42, 0.19);
  mouth.name = 'mouth';
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.5, 4, 8), bodyMat);
  arm.geometry.translate(0, -0.3, 0);
  arm.position.set(0.36, 1.2, 0);
  arm.name = 'arm';
  arm.castShadow = true;
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 1.85;
  halo.name = 'halo';
  halo.visible = false;
  halo.layers.set(HELPER_LAYER);
  g.add(body, head, nose, mouth, arm, halo);
  return g;
}

export class SceneSim {
  scene = new THREE.Scene();
  objects: SceneObject[] = [];
  events: ObjectEvent[] = [];
  traces: TraceSample[] = [];
  time = 0;
  /** if set, this person's mic level comes from the real microphone */
  realMicPerson: string | null = null;
  realMicLevel = 0;
  forcedSpeaker: string | null = null;
  private forcedUntil = 0;
  private currentSpeaker: string | null = 'alice';
  private nextTurn = 4;
  private walkers: Record<string, { goal: THREE.Vector2; wait: number; moving: boolean }> = {};
  private wave: Record<string, number> = {};
  private ballVel = new THREE.Vector2(2.2, 1.4);
  private lastTrace = -1;
  private rand: () => number;

  constructor(seed = 7) {
    let s = seed;
    this.rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    this.build();
  }

  get persons() {
    return this.objects.filter((o) => o.kind === 'person');
  }
  get(id: string) {
    return this.objects.find((o) => o.id === id);
  }

  private build() {
    const sc = this.scene;
    sc.background = new THREE.Color(0x1d2330);
    sc.fog = new THREE.Fog(0x1d2330, 25, 60);
    sc.add(new THREE.HemisphereLight(0xdde6ff, 0x3a3328, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(6, 12, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
    sc.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x8b8f99, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    floor.userData.room = true;
    sc.add(floor);
    const grid = new THREE.GridHelper(20, 20, 0x666a74, 0x777b85);
    (grid.material as THREE.Material).opacity = 0.35;
    (grid.material as THREE.Material).transparent = true;
    grid.position.y = 0.002;
    grid.userData.room = true;
    sc.add(grid);
    // walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xb7aa98, roughness: 1 });
    for (const [x, z, ry] of [
      [0, -10, 0],
      [-10, 0, Math.PI / 2],
      [10, 0, -Math.PI / 2],
    ] as const) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(20, 4), wallMat);
      w.position.set(x, 2, z);
      w.rotation.y = ry;
      w.receiveShadow = true;
      w.userData.room = true;
      sc.add(w);
    }

    // calibration floor markers (used by mixed reality process 12)
    for (const m of MARKERS) {
      const mk = new THREE.Mesh(new THREE.CircleGeometry(0.35, 32), new THREE.MeshBasicMaterial({ color: m.color }));
      mk.rotation.x = -Math.PI / 2;
      mk.position.set(m.xz[0], 0.01, m.xz[1]);
      sc.add(mk);
      this.objects.push({ id: `marker_${m.id}`, name: `Marker ${m.id}`, kind: 'marker', aliases: [], color: m.color, root: mk, radius: 0.35, height: 0, heading: 0 });
    }

    // props
    const table = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.08, 32), new THREE.MeshStandardMaterial({ color: 0x7a4f2c }));
    top.position.y = 0.75;
    top.castShadow = true;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.25, 0.75, 12), new THREE.MeshStandardMaterial({ color: 0x4d3019 }));
    leg.position.y = 0.37;
    table.add(top, leg);
    this.addObject({ id: 'table', name: 'Table', kind: 'prop', aliases: ['table', 'desk'], color: 0x7a4f2c, root: table, radius: 1.2, height: 0.8, heading: 0 }, [0, 0, 0]);

    const plant = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.5, 16), new THREE.MeshStandardMaterial({ color: 0xa0522d }));
    pot.position.y = 0.25;
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshStandardMaterial({ color: 0x2f8f46, flatShading: true }));
    leaves.position.y = 1.0;
    plant.add(pot, leaves);
    plant.traverse((o) => (o.castShadow = true));
    this.addObject({ id: 'plant', name: 'Plant', kind: 'prop', aliases: ['plant', 'tree', 'flower'], color: 0x2f8f46, root: plant, radius: 0.7, height: 1.5, heading: 0 }, [-7, 0, -7]);

    const lamp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 8), new THREE.MeshStandardMaterial({ color: 0x333333 }));
    pole.position.y = 0.9;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.4, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xf5e6b0, emissive: 0x665522, side: THREE.DoubleSide }));
    shade.position.y = 1.9;
    lamp.add(pole, shade);
    this.addObject({ id: 'lamp', name: 'Lamp', kind: 'prop', aliases: ['lamp', 'light'], color: 0xf5e6b0, root: lamp, radius: 0.5, height: 2.1, heading: 0 }, [7, 0, -7]);

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 16), new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.4 }));
    ball.castShadow = true;
    const bg = new THREE.Group();
    ball.position.y = 0.25;
    bg.add(ball);
    this.addObject({ id: 'ball', name: 'Ball', kind: 'prop', aliases: ['ball'], color: 0xff7a1a, root: bg, radius: 0.3, height: 0.5, heading: 0 }, [3, 0, 5]);

    const people: [string, string, number, Vec3][] = [
      ['alice', 'Alice', 0xd6455d, [-1.8, 0, 1.2]],
      ['bob', 'Bob', 0x3f7fd9, [1.9, 0, 1.0]],
      ['carol', 'Carol', 0x47b36b, [0.1, 0, -2.0]],
    ];
    for (const [id, name, color, p] of people) {
      this.addObject({ id, name, kind: 'person', aliases: [id, name.toLowerCase()], color, root: makePerson(color), radius: 0.45, height: 1.75, heading: 0, mic: 0, speaking: false }, p);
      this.walkers[id] = { goal: new THREE.Vector2(p[0], p[2]), wait: 2 + this.rand() * 4, moving: false };
    }
    this.persons.forEach((o) => this.faceToward(o, 0, 0));
  }

  private addObject(o: SceneObject, p: Vec3) {
    o.root.position.set(...p);
    o.root.userData.objectId = o.id;
    o.root.traverse((c) => (c.userData.objectId = o.id));
    this.scene.add(o.root);
    this.objects.push(o);
  }

  private faceToward(o: SceneObject, x: number, z: number) {
    const p = o.root.position;
    o.heading = Math.atan2(x - p.x, z - p.z);
    o.root.rotation.y = o.heading;
  }

  /** Subject description of an object for camera framing. */
  subject(id: string): Subject | null {
    const o = this.get(id);
    if (!o) return null;
    const p = o.root.position;
    if (o.kind === 'person') return { center: [p.x, 0, p.z], radius: o.radius, heading: o.heading, height: o.height };
    return { center: [p.x, Math.max(o.height / 2, 0.3), p.z], radius: Math.max(o.radius, o.height / 2), heading: o.heading };
  }

  /** Bounding sphere of an object (world). */
  bounds(id: string) {
    const o = this.get(id)!;
    const box = new THREE.Box3().setFromObject(o.root);
    const s = box.getBoundingSphere(new THREE.Sphere());
    return s;
  }

  pushEvent(objectId: string, type: ObjectEvent['type'], weight: number) {
    this.events.push({ objectId, type, weight, t: this.time });
    if (this.events.length > 500) this.events.splice(0, this.events.length - 500);
  }

  kickBall() {
    const a = this.rand() * Math.PI * 2;
    this.ballVel.set(Math.cos(a) * 5, Math.sin(a) * 5);
    this.pushEvent('ball', 'kick', 3);
  }
  makeWave(id: string) {
    this.wave[id] = 1.5;
    this.pushEvent(id, 'wave', 2);
  }
  forceSpeaker(id: string | null, seconds = 5) {
    this.forcedSpeaker = id;
    this.forcedUntil = this.time + seconds;
  }

  update(dt: number) {
    this.time += dt;
    const t = this.time;
    // --- people walking around the table
    for (const o of this.persons) {
      const w = this.walkers[o.id];
      const p = o.root.position;
      if (!w.moving) {
        w.wait -= dt;
        if (w.wait <= 0 && this.rand() < 0.02) {
          const a = this.rand() * Math.PI * 2;
          const r = 1.9 + this.rand() * 3;
          w.goal.set(Math.cos(a) * r, Math.sin(a) * r);
          w.moving = true;
          this.pushEvent(o.id, 'walk', 1);
        }
      } else {
        const d = new THREE.Vector2(w.goal.x - p.x, w.goal.y - p.z);
        const dist = d.length();
        if (dist < 0.05) {
          w.moving = false;
          w.wait = 4 + this.rand() * 8;
          this.faceToward(o, 0, 0);
        } else {
          d.normalize().multiplyScalar(Math.min(dist, 1.1 * dt));
          p.x += d.x;
          p.z += d.y;
          // avoid the table
          const r = Math.hypot(p.x, p.z);
          if (r < 1.6) {
            p.x *= 1.6 / r;
            p.z *= 1.6 / r;
          }
          o.heading = Math.atan2(d.x, d.y);
          o.root.rotation.y = o.heading;
          o.root.position.y = Math.abs(Math.sin(t * 9)) * 0.04;
        }
      }
      // wave animation
      const arm = o.root.getObjectByName('arm')!;
      if (this.wave[o.id] > 0) {
        this.wave[o.id] -= dt;
        arm.rotation.z = 2.6 + Math.sin(t * 12) * 0.4;
      } else arm.rotation.z = 0.1;
      if (!w.moving && this.rand() < 0.0008) this.makeWave(o.id);
    }

    // --- turn taking => microphone levels
    if (this.forcedSpeaker && t > this.forcedUntil) this.forcedSpeaker = null;
    if (t > this.nextTurn) {
      const ids = this.persons.map((p) => p.id);
      const r = this.rand();
      this.currentSpeaker = r < 0.15 ? null : ids[Math.floor(this.rand() * ids.length)];
      this.nextTurn = t + 3 + this.rand() * 6;
    }
    const speaker = this.forcedSpeaker ?? this.currentSpeaker;
    for (const o of this.persons) {
      let level: number;
      if (o.id === this.realMicPerson) level = this.realMicLevel;
      else if (o.id === speaker) level = 0.45 + 0.35 * Math.abs(Math.sin(t * 7.3 + o.color)) * (0.6 + 0.4 * Math.sin(t * 2.1)) + this.rand() * 0.1;
      else level = this.rand() * 0.08;
      o.mic = THREE.MathUtils.clamp(level, 0, 1);
      const wasSpeaking = o.speaking;
      o.speaking = o.mic > 0.3;
      if (o.speaking && !wasSpeaking) this.pushEvent(o.id, 'speech', 1.5);
      const mouth = o.root.getObjectByName('mouth')!;
      mouth.scale.y = 1 + (o.speaking ? o.mic * 5 : 0);
    }

    // --- ball physics
    const ball = this.get('ball')!.root;
    ball.position.x += this.ballVel.x * dt;
    ball.position.z += this.ballVel.y * dt;
    this.ballVel.multiplyScalar(Math.exp(-0.25 * dt));
    for (const axis of ['x', 'z'] as const) {
      const lim = 9.6;
      if (Math.abs(ball.position[axis]) > lim) {
        ball.position[axis] = Math.sign(ball.position[axis]) * lim;
        if (axis === 'x') this.ballVel.x *= -1;
        else this.ballVel.y *= -1;
        if (this.ballVel.length() > 0.6) this.pushEvent('ball', 'bounce', 1 + this.ballVel.length() * 0.3);
      }
    }
    const rb = Math.hypot(ball.position.x, ball.position.z);
    if (rb < 1.4) {
      const n = new THREE.Vector2(ball.position.x, ball.position.z).normalize();
      ball.position.x = n.x * 1.4;
      ball.position.z = n.y * 1.4;
      const dot = this.ballVel.dot(n);
      if (dot < 0) {
        this.ballVel.addScaledVector(n, -2 * dot);
        this.pushEvent('ball', 'bounce', 1);
      }
    }
    ball.children[0].rotation.x += this.ballVel.y * dt * 4;
    ball.children[0].rotation.z -= this.ballVel.x * dt * 4;
    if (this.ballVel.length() < 0.15 && this.rand() < 0.003) this.kickBall();

    // --- trace log (10 Hz), keep 5 minutes
    if (t - this.lastTrace >= 0.1) {
      this.lastTrace = t;
      const pos: Record<string, [number, number]> = {};
      for (const o of this.objects) if (o.kind !== 'marker') pos[o.id] = [o.root.position.x, o.root.position.z];
      this.traces.push({ t, pos });
      if (this.traces.length > 3000) this.traces.shift();
    }
  }

  /** Hide/show the virtual room (floor, grid, walls, background) — used for mixed reality overlays. */
  setRoomVisible(v: boolean) {
    this.scene.traverse((o) => {
      if (o.userData.room) o.visible = v;
    });
    this.scene.background = v ? new THREE.Color(0x1d2330) : null;
    this.scene.fog = v ? new THREE.Fog(0x1d2330, 25, 60) : null;
  }

  /** Show which person is speaking (helper-layer halo). */
  setHalo(id: string | null) {
    for (const p of this.persons) {
      const h = p.root.getObjectByName('halo')!;
      h.visible = p.id === id;
    }
  }
}
