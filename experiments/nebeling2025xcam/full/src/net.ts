import * as THREE from 'three';
import type { World } from './scene/world';

interface PoseMsg {
  from: string;
  p: [number, number, number];
  q: [number, number, number, number];
}

/**
 * Networked objects: every open tab of the app broadcasts its operator's head pose,
 * and shows the other operators as avatars in scene_1 (BroadcastChannel, same browser).
 * Process 11 records these networked objects with the rest of the scene.
 */
export class NetworkedOperators {
  private ch: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('system-x-network') : null;
  readonly id = Math.random().toString(36).slice(2, 7);
  private remotes = new Map<string, { last: number; obj: THREE.Object3D; target: THREE.Vector3; q: THREE.Quaternion }>();
  private lastSent = 0;

  constructor(private world: World) {
    this.ch?.addEventListener('message', (e: MessageEvent<PoseMsg>) => this.receive(e.data));
  }

  private receive(m: PoseMsg) {
    let r = this.remotes.get(m.from);
    if (!r) {
      const g = new THREE.Group();
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 12), new THREE.MeshStandardMaterial({ color: '#fdcb6e' }));
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.06), new THREE.MeshStandardMaterial({ color: '#2d3436' }));
      visor.position.set(0, 0.02, -0.15);
      g.add(head, visor);
      const id = `remote_${m.from}`;
      this.world.register({ id, name: `remote operator ${m.from}`, aliases: ['remote operator', 'other operator', 'operator'], kind: 'remote-operator', dynamic: true, networked: true }, g, new THREE.Vector3(), 0.3);
      r = { last: 0, obj: g, target: new THREE.Vector3(), q: new THREE.Quaternion() };
      this.remotes.set(m.from, r);
    }
    r.last = performance.now();
    r.target.set(...m.p);
    r.q.set(...m.q);
  }

  update(eye: THREE.Object3D) {
    const now = performance.now();
    if (this.ch && now - this.lastSent > 100) {
      this.lastSent = now;
      const p = new THREE.Vector3(), q = new THREE.Quaternion();
      eye.matrixWorld.decompose(p, q, new THREE.Vector3());
      this.ch.postMessage({ from: this.id, p: p.toArray(), q: q.toArray() } as PoseMsg);
    }
    for (const [k, r] of this.remotes) {
      if (now - r.last > 3000) {
        this.world.unregister(`remote_${k}`);
        this.remotes.delete(k);
        continue;
      }
      if (this.world.paused) continue;
      r.obj.position.lerp(r.target, 0.2);
      r.obj.quaternion.slerp(r.q, 0.2);
    }
  }

  get count() {
    return this.remotes.size;
  }
}
