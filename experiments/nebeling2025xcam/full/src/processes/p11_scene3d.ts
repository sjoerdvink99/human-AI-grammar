import * as THREE from 'three';
import type { App } from '../app';
import type { TraceFrame } from '../types';

/** Linear/slerp interpolation of a trace at time t (pure). */
export function sampleTrace(frames: TraceFrame[], t: number): TraceFrame['objects'] {
  if (!frames.length) return {};
  if (t <= frames[0].t) return frames[0].objects;
  if (t >= frames[frames.length - 1].t) return frames[frames.length - 1].objects;
  let lo = 0, hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = frames[lo], b = frames[hi];
  const k = (t - a.t) / (b.t - a.t || 1);
  const out: TraceFrame['objects'] = {};
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  for (const id of Object.keys(a.objects)) {
    const pa = a.objects[id], pb = b.objects[id] ?? pa;
    qa.set(pa[3], pa[4], pa[5], pa[6]);
    qb.set(pb[3], pb[4], pb[5], pb[6]);
    qa.slerp(qb, k);
    out[id] = [pa[0] + (pb[0] - pa[0]) * k, pa[1] + (pb[1] - pa[1]) * k, pa[2] + (pb[2] - pa[2]) * k, qa.x, qa.y, qa.z, qa.w];
  }
  return out;
}

/**
 * Process 11 — 3D scene capture and replay.
 *   scene_1 → [tool_1 extract] → object_traces_1 → [tool_1 translate] → replay_view_1
 * Traces include networked objects (remote operators from other tabs).
 */
export class SceneCapture {
  /** object_traces */
  traces: TraceFrame[] = [];
  recording = false;
  replaying = false;
  playing = false;
  replayTime = 0;
  speed = 1;
  sampleRate = 30;
  private t0 = 0;
  private lastSample = -1;
  private ghostTrails = new THREE.Group();
  onUpdate: () => void = () => {};

  constructor(private app: App) {
    this.ghostTrails.layers.set(1);
    app.world.scene.add(this.ghostTrails);
  }

  get duration() {
    return this.traces.length ? this.traces[this.traces.length - 1].t : 0;
  }

  startRecording() {
    if (this.replaying) this.stopReplay();
    this.traces = [];
    this.recording = true;
    this.t0 = performance.now() / 1000;
    this.lastSample = -1;
    this.app.log(11, '3D recording started');
    this.onUpdate();
  }

  stopRecording() {
    this.recording = false;
    this.app.log(11, 'tool_1 extract → object_traces', `${this.traces.length} frames, ${this.duration.toFixed(1)}s, ${Object.keys(this.traces[0]?.objects ?? {}).length} objects`);
    this.drawTrails();
    this.onUpdate();
  }

  /** [tool_1 extract] → object_traces: sample the transforms of dynamic and networked objects. */
  private sample(t: number) {
    const objects: TraceFrame['objects'] = {};
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (const o of this.app.world.objects.values()) {
      if (!o.info.dynamic && !o.info.networked) continue;
      o.object.updateWorldMatrix(true, false);
      o.object.matrixWorld.decompose(p, q, s);
      objects[o.info.id] = [p.x, p.y, p.z, q.x, q.y, q.z, q.w];
    }
    this.traces.push({ t, objects });
  }

  startReplay() {
    if (!this.traces.length) return;
    if (this.recording) this.stopRecording();
    this.replaying = true;
    this.playing = true;
    this.replayTime = 0;
    this.app.world.paused = true;
    this.app.log(11, 'tool_1 translate → replay_view', 'replay started');
    this.onUpdate();
  }

  stopReplay() {
    this.replaying = false;
    this.playing = false;
    this.app.world.paused = false;
    this.onUpdate();
  }

  seek(t: number) {
    this.replayTime = Math.max(0, Math.min(this.duration, t));
    this.apply();
  }

  /** [tool_1 translate] → replay_view: drive the scene objects from the traces. */
  private apply() {
    const pose = sampleTrace(this.traces, this.replayTime);
    for (const [id, v] of Object.entries(pose)) {
      const o = this.app.world.objects.get(id);
      if (!o) continue;
      const parent = o.object.parent;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(v[0], v[1], v[2]), new THREE.Quaternion(v[3], v[4], v[5], v[6]), new THREE.Vector3(1, 1, 1));
      if (parent) m.premultiply(parent.matrixWorld.clone().invert());
      m.decompose(o.object.position, o.object.quaternion, new THREE.Vector3());
    }
  }

  update(dt: number) {
    if (this.recording) {
      const t = performance.now() / 1000 - this.t0;
      if (t - this.lastSample >= 1 / this.sampleRate) {
        this.lastSample = t;
        this.sample(t);
      }
    }
    if (this.replaying) {
      if (this.playing) {
        this.replayTime += dt * this.speed;
        if (this.replayTime >= this.duration) this.replayTime = 0;
      }
      this.apply();
    }
  }

  private drawTrails() {
    this.ghostTrails.clear();
    if (this.traces.length < 2) return;
    for (const id of Object.keys(this.traces[0].objects)) {
      const pts = this.traces.filter((f) => f.objects[id]).map((f) => new THREE.Vector3(f.objects[id][0], f.objects[id][1] + 0.02, f.objects[id][2]));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ff66cc', transparent: true, opacity: 0.6 }));
      line.layers.set(1);
      this.ghostTrails.add(line);
    }
  }

  showTrails(v: boolean) {
    this.ghostTrails.visible = v;
  }

  exportJSON(): string {
    return JSON.stringify({ format: 'object_traces/v1', sampleRate: this.sampleRate, frames: this.traces });
  }

  importJSON(text: string) {
    const data = JSON.parse(text);
    if (!Array.isArray(data.frames)) throw new Error('not an object_traces file');
    this.traces = data.frames;
    this.drawTrails();
    this.onUpdate();
  }
}
