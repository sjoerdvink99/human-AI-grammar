import * as THREE from 'three';
import type { ObjectEvent, SceneObjectInfo } from '../types';

/** Layer used for things only the operator sees (camera gizmos, track lines, highlights, name tags). */
export const OPERATOR_LAYER = 1;
/** Layer for the static environment (hidden in mixed-reality renders). */
export const ENVIRONMENT_TAG = 'environment';

export interface SceneObject {
  info: SceneObjectInfo;
  object: THREE.Object3D;
  /** local offset of the point cameras should aim at */
  aimOffset: THREE.Vector3;
  radius: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function makeLabel(text: string, color = '#ffffff'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(15,18,25,0.75)';
  g.beginPath();
  g.roundRect(4, 8, 248, 48, 12);
  g.fill();
  g.fillStyle = color;
  g.font = '600 28px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(0.8, 0.2, 1);
  s.layers.set(OPERATOR_LAYER);
  s.renderOrder = 10;
  return s;
}

function std(color: string | number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05, ...extra });
}

interface Participant {
  id: string;
  head: THREE.Mesh;
  ring: THREE.Mesh;
}

interface Player {
  id: string;
  group: THREE.Group;
  velocity: THREE.Vector3;
  waypoint: THREE.Vector3;
  speed: number;
  lastCollision: number;
}

/**
 * scene_1 — the virtual 3D environment and its objects, plus the simulation that makes
 * the meeting (process 6) and the sports game (process 7) happen live.
 */
export class World {
  readonly scene = new THREE.Scene();
  readonly objects = new Map<string, SceneObject>();
  readonly environment = new THREE.Group();
  /** object_events produced since the last drain */
  private events: ObjectEvent[] = [];
  /** true while process 11 replays traces (live simulation is frozen) */
  paused = false;
  time = 0;

  // meeting
  readonly participants: Participant[] = [];
  readonly participantIds = ['alice', 'bob', 'chen', 'dana'];
  /** simulated microphone level per participant (0..1); process 6 may override one with a real mic */
  simulatedLevels: number[] = [0, 0, 0, 0];
  private turn = { speaker: 0, until: 4, silentUntil: 0 };

  // sports
  readonly players: Player[] = [];
  readonly fieldCenter = new THREE.Vector3(9, 0, -1);
  private ball!: THREE.Mesh;
  private ballState: { holder: number; holdUntil: number; flight: null | { from: THREE.Vector3; to: number; t0: number; dur: number } } = {
    holder: 0,
    holdUntil: 2,
    flight: null,
  };
  private nextMoveEventAt = 0;
  private lastPositions = new Map<string, THREE.Vector3>();

  // robot
  private robot!: THREE.Group;

  constructor() {
    this.scene.background = new THREE.Color('#9fb7cf');
    this.scene.fog = new THREE.Fog('#9fb7cf', 30, 70);
    this.environment.userData.tag = ENVIRONMENT_TAG;
    this.scene.add(this.environment);
    this.buildEnvironment();
    this.buildProps();
    this.buildMeeting();
    this.buildSports();
    this.buildRobot();
  }

  register(info: SceneObjectInfo, object: THREE.Object3D, aimOffset = new THREE.Vector3(), radius = 0.5) {
    object.userData.objectId = info.id;
    object.traverse((o) => (o.userData.objectId = info.id));
    this.objects.set(info.id, { info, object, aimOffset, radius });
    if (!object.parent) this.scene.add(object);
  }

  unregister(id: string) {
    const o = this.objects.get(id);
    if (!o) return;
    o.object.removeFromParent();
    this.objects.delete(id);
  }

  /** World-space point a camera should aim at for an object. */
  aimPoint(id: string, out = new THREE.Vector3()): THREE.Vector3 | null {
    const o = this.objects.get(id);
    if (!o) return null;
    o.object.updateWorldMatrix(true, false);
    return out.copy(o.aimOffset).applyMatrix4(o.object.matrixWorld);
  }

  /** Find which registered object a hit mesh belongs to. */
  objectIdOf(o: THREE.Object3D | null): string | null {
    while (o) {
      if (o.userData.objectId && this.objects.has(o.userData.objectId)) return o.userData.objectId;
      o = o.parent;
    }
    return null;
  }

  /** Meshes that can be hit by gaze / pointer rays (excluding operator-only helpers). */
  pickables(): THREE.Object3D[] {
    return [...this.objects.values()].filter((o) => o.info.kind !== 'camera-gizmo').map((o) => o.object);
  }

  drainEvents(): ObjectEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  emit(e: Omit<ObjectEvent, 'time'>) {
    this.events.push({ ...e, time: this.time });
  }

  // ---------------------------------------------------------------- build
  private buildEnvironment() {
    const hemi = new THREE.HemisphereLight('#dfefff', '#4a5a3a', 1.6);
    const sun = new THREE.DirectionalLight('#fff4dd', 2.2);
    sun.position.set(8, 14, 6);
    this.scene.add(hemi, sun);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), std('#6f8a5b'));
    ground.rotation.x = -Math.PI / 2;
    ground.name = 'ground';
    this.environment.add(ground);

    // meeting room floor
    const rug = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), std('#8a6f5a'));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-8, 0.005, -1);
    this.environment.add(rug);

    // sports court
    const court = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), std('#c58a4c'));
    court.rotation.x = -Math.PI / 2;
    court.position.set(this.fieldCenter.x, 0.006, this.fieldCenter.z);
    this.environment.add(court);
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(11.6, 7.6)),
      new THREE.LineBasicMaterial({ color: '#ffffff' }),
    );
    lines.rotation.x = -Math.PI / 2;
    lines.position.set(this.fieldCenter.x, 0.01, this.fieldCenter.z);
    this.environment.add(lines);
    const mid = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 7.6), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    mid.rotation.x = -Math.PI / 2;
    mid.position.set(this.fieldCenter.x, 0.011, this.fieldCenter.z);
    this.environment.add(mid);

    // back wall with panels
    for (let i = -3; i <= 3; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3 + (i % 2) * 0.8, 0.3), std(i % 2 ? '#d7d2c8' : '#c4bfb4'));
      p.position.set(i * 6, 1.5, -12);
      this.environment.add(p);
    }
  }

  private buildProps() {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), std('#c0392b'));
    crate.position.set(2, 0.5, -6);
    this.register({ id: 'red_crate', name: 'red crate', aliases: ['crate', 'box', 'red box'], kind: 'prop', dynamic: false }, crate, new THREE.Vector3(), 0.8);

    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 16), std('#2e6fd8', { metalness: 0.3, roughness: 0.3 }));
    sphere.position.set(-2, 0.6, -6);
    this.register({ id: 'blue_sphere', name: 'blue sphere', aliases: ['sphere', 'globe', 'orb'], kind: 'prop', dynamic: false }, sphere, new THREE.Vector3(), 0.6);

    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.6), std('#6b4a2b'));
    trunk.position.y = 0.8;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(1, 2.4, 16), std('#2f7d3a'));
    crown.position.y = 2.6;
    tree.add(trunk, crown);
    tree.position.set(4, 0, 6);
    this.register({ id: 'tree', name: 'tree', aliases: ['pine', 'plant'], kind: 'prop', dynamic: false }, tree, new THREE.Vector3(0, 1.8, 0), 1.6);

    const lamp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3), std('#333'));
    pole.position.y = 1.5;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22), std('#fff2a8', { emissive: '#fff2a8', emissiveIntensity: 0.8 }));
    bulb.position.y = 3.1;
    lamp.add(pole, bulb);
    lamp.position.set(-4, 0, 6);
    this.register({ id: 'lamp', name: 'lamp', aliases: ['lamp post', 'light', 'street light'], kind: 'prop', dynamic: false }, lamp, new THREE.Vector3(0, 2, 0), 1.6);

    const statue = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 1.2), std('#9a9a9a'));
    base.position.y = 0.3;
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.45, 0.14, 96, 12), std('#d4a017', { metalness: 0.8, roughness: 0.25 }));
    knot.position.y = 1.4;
    statue.add(base, knot);
    statue.position.set(0, 0, -9);
    this.register({ id: 'statue', name: 'golden statue', aliases: ['statue', 'sculpture', 'knot', 'gold statue'], kind: 'prop', dynamic: false }, statue, new THREE.Vector3(0, 1.2, 0), 1.2);
  }

  private buildMeeting() {
    const center = new THREE.Vector3(-8, 0, -1);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.06, 40), std('#e8e1d4'));
    table.position.set(center.x, 0.75, center.z);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.25, 0.75), std('#555'));
    leg.position.set(center.x, 0.375, center.z);
    this.register({ id: 'meeting_table', name: 'meeting table', aliases: ['table', 'meeting'], kind: 'prop', dynamic: false }, table, new THREE.Vector3(0, 0.3, 0), 1.6);
    this.environment.add(leg);

    const names = ['Alice', 'Bob', 'Chen', 'Dana'];
    const colors = ['#e67e22', '#16a085', '#8e44ad', '#2980b9'];
    names.forEach((name, i) => {
      const a = (i / names.length) * Math.PI * 2 + Math.PI / 4;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.5, 4, 12), std(colors[i]));
      body.position.y = 0.75;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 12), std('#f1c9a5'));
      head.position.y = 1.28;
      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.5), std('#3d3d3d'));
      chair.position.y = 0.22;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 8, 32), new THREE.MeshBasicMaterial({ color: '#00ff88' }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.62;
      ring.layers.set(OPERATOR_LAYER);
      ring.visible = false;
      const label = makeLabel(name, colors[i]);
      label.position.y = 1.85;
      g.add(body, head, chair, ring, label);
      g.position.set(center.x + Math.cos(a) * 1.55, 0, center.z + Math.sin(a) * 1.55);
      g.lookAt(center.x, 0, center.z);
      const id = this.participantIds[i];
      this.register({ id, name, aliases: [name.toLowerCase(), `participant ${i + 1}`], kind: 'participant', dynamic: true }, g, new THREE.Vector3(0, 1.25, 0), 0.5);
      this.participants.push({ id, head, ring });
    });
  }

  private buildSports() {
    const names = ['Red one', 'Red two', 'Blue one', 'Blue two'];
    const aliases = [['red one', 'red 1', 'player one'], ['red two', 'red 2', 'player two'], ['blue one', 'blue 1', 'player three'], ['blue two', 'blue 2', 'player four']];
    names.forEach((name, i) => {
      const team = i < 2 ? '#d63031' : '#0984e3';
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.8, 4, 12), std(team));
      body.position.y = 0.65;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 10), std('#e0b08a'));
      head.position.y = 1.4;
      const label = makeLabel(name, team);
      label.position.y = 1.85;
      g.add(body, head, label);
      const side = i < 2 ? -1 : 1;
      g.position.set(this.fieldCenter.x + side * rand(1.5, 4.5), 0, this.fieldCenter.z + rand(-3, 3));
      const id = `player_${i + 1}`;
      this.register({ id, name, aliases: aliases[i], kind: 'player', dynamic: true }, g, new THREE.Vector3(0, 1.0, 0), 0.7);
      this.players.push({ id, group: g, velocity: new THREE.Vector3(), waypoint: this.randomWaypoint(side), speed: rand(1, 2.5), lastCollision: -10 });
    });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 10), std('#f5f5f5', { emissive: '#ffaa00', emissiveIntensity: 0.25 }));
    this.register({ id: 'ball', name: 'ball', aliases: ['the ball', 'football', 'basketball'], kind: 'ball', dynamic: true }, this.ball, new THREE.Vector3(), 0.3);
  }

  private buildRobot() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.5), std('#bdc3c7', { metalness: 0.6, roughness: 0.3 }));
    body.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.35), std('#7f8c8d', { metalness: 0.6 }));
    head.position.y = 1.15;
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: '#00e5ff' }));
    eye.position.set(0, 1.17, 0.18);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.55, 16), std('#222'));
    wheel.rotation.z = Math.PI / 2;
    wheel.position.y = 0.2;
    g.add(body, head, eye, wheel);
    this.robot = g;
    this.register({ id: 'robot', name: 'robot', aliases: ['droid', 'bot', 'machine'], kind: 'robot', dynamic: true }, g, new THREE.Vector3(0, 0.9, 0), 0.7);
  }

  private randomWaypoint(side: number) {
    return new THREE.Vector3(this.fieldCenter.x + side * rand(0.8, 5.3), 0, this.fieldCenter.z + rand(-3.5, 3.5));
  }

  // ---------------------------------------------------------------- simulate
  step(dt: number) {
    if (this.paused) return;
    this.time += dt;
    this.stepMeeting();
    this.stepSports(dt);
    this.stepRobot();
    this.emitMovement();
  }

  /** Conversational turn taking with natural level fluctuations. */
  private stepMeeting() {
    const t = this.time;
    if (t > this.turn.until) {
      const silence = Math.random() < 0.25;
      let next = Math.floor(Math.random() * 4);
      if (next === this.turn.speaker) next = (next + 1) % 4;
      this.turn = { speaker: next, until: t + rand(3, 8), silentUntil: silence ? t + rand(0.8, 2) : t };
    }
    this.simulatedLevels = this.participantIds.map((_, i) => {
      const noise = 0.03 + 0.05 * Math.random();
      if (i !== this.turn.speaker || t < this.turn.silentUntil) {
        // occasional brief interjections
        return Math.random() < 0.004 ? 0.45 : noise;
      }
      const syll = 0.5 + 0.5 * Math.sin(t * 13 + i) * Math.sin(t * 3.1 + i * 2);
      return Math.min(1, 0.35 + 0.45 * Math.abs(syll) + 0.1 * Math.random());
    });
  }

  /** Called by process 6 with the levels actually in use, to animate speakers. */
  showSpeaking(levels: number[], activeId: string | null) {
    this.participants.forEach((p, i) => {
      const l = levels[i] ?? 0;
      p.head.scale.setScalar(1 + Math.min(0.12, l * 0.12));
      p.ring.visible = p.id === activeId;
    });
  }

  private stepSports(dt: number) {
    const t = this.time;
    for (const [i, p] of this.players.entries()) {
      const side = i < 2 ? -1 : 1;
      const to = p.waypoint.clone().sub(p.group.position);
      to.y = 0;
      if (to.length() < 0.3) {
        p.waypoint = this.randomWaypoint(side);
        p.speed = rand(0.8, 3);
      }
      const holding = this.ballState.holder === i && !this.ballState.flight;
      const desired = to.normalize().multiplyScalar(holding ? 0.3 : p.speed);
      p.velocity.lerp(desired, Math.min(1, dt * 3));
      p.group.position.addScaledVector(p.velocity, dt);
      if (p.velocity.lengthSq() > 0.01) p.group.rotation.y = Math.atan2(p.velocity.x, p.velocity.z);
    }
    // collisions between players
    for (let a = 0; a < this.players.length; a++) {
      for (let b = a + 1; b < this.players.length; b++) {
        const pa = this.players[a], pb = this.players[b];
        const d = pa.group.position.distanceTo(pb.group.position);
        if (d < 0.6) {
          const push = pa.group.position.clone().sub(pb.group.position).setY(0).normalize().multiplyScalar((0.6 - d) / 2);
          pa.group.position.add(push);
          pb.group.position.sub(push);
          if (t - pa.lastCollision > 1.5 && t - pb.lastCollision > 1.5) {
            pa.lastCollision = pb.lastCollision = t;
            const mag = pa.velocity.clone().sub(pb.velocity).length() * 2 + 3;
            this.emit({ objectId: pa.id, type: 'collision', magnitude: mag });
            this.emit({ objectId: pb.id, type: 'collision', magnitude: mag });
            this.emit({ objectId: pa.id, type: 'sound', magnitude: 2 });
          }
        }
      }
    }
    // ball
    const bs = this.ballState;
    if (bs.flight) {
      const f = bs.flight;
      const k = Math.min(1, (t - f.t0) / f.dur);
      const target = this.players[f.to].group.position.clone().setY(1.1);
      const p = f.from.clone().lerp(target, k);
      p.y += Math.sin(Math.PI * k) * (1.2 + f.dur);
      this.ball.position.copy(p);
      if (k >= 1) {
        bs.holder = f.to;
        bs.flight = null;
        bs.holdUntil = t + rand(0.8, 3.5);
        this.emit({ objectId: this.players[f.to].id, type: 'catch', magnitude: 4 });
        this.emit({ objectId: 'ball', type: 'catch', magnitude: 3 });
        this.emit({ objectId: this.players[f.to].id, type: 'sound', magnitude: 3 });
      }
    } else {
      const holder = this.players[bs.holder];
      this.ball.position.copy(holder.group.position).add(new THREE.Vector3(0, 1.1, 0)).addScaledVector(holder.group.getWorldDirection(new THREE.Vector3()), 0.3);
      if (t > bs.holdUntil) {
        let to = Math.floor(Math.random() * this.players.length);
        if (to === bs.holder) to = (to + 1) % this.players.length;
        const dist = holder.group.position.distanceTo(this.players[to].group.position);
        bs.flight = { from: this.ball.position.clone(), to, t0: t, dur: 0.5 + dist * 0.12 };
        this.emit({ objectId: holder.id, type: 'throw', magnitude: 6 + dist });
        this.emit({ objectId: 'ball', type: 'throw', magnitude: 6 + dist });
        this.emit({ objectId: holder.id, type: 'sound', magnitude: 2 });
      }
    }
  }

  private stepRobot() {
    const a = this.time * 0.25;
    this.robot.position.set(Math.cos(a) * 3, 0, 3 + Math.sin(a) * 3);
    this.robot.rotation.y = -a;
  }

  /** Movement events at 5 Hz for every dynamic object (magnitude = speed in m/s). */
  private emitMovement() {
    if (this.time < this.nextMoveEventAt) return;
    const dt = 0.2;
    this.nextMoveEventAt = this.time + dt;
    for (const o of this.objects.values()) {
      if (!o.info.dynamic) continue;
      const p = o.object.getWorldPosition(new THREE.Vector3());
      const last = this.lastPositions.get(o.info.id);
      if (last) {
        const speed = p.distanceTo(last) / dt;
        if (speed > 0.05) this.emit({ objectId: o.info.id, type: 'move', magnitude: speed });
        last.copy(p);
      } else this.lastPositions.set(o.info.id, p);
    }
  }
}
