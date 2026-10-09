/**
 * Headset simulator: stands in for the AR device. It plays a performer carrying out
 * the task and emits sensor_stream samples (camera frame, depth, gaze, head pose, IMU).
 * Ground truth (`truth`) is attached for display only and is never sent to the models.
 */
import type { DepthSample, HeadPose, SensorSample, TaskDescription, Vec3 } from "../../../shared/types.ts";
import { add, ease, lerp3, norm, pixelRay, rayBox, rng, scale, sub, type Box } from "../../../shared/geometry.ts";
import { renderFrame, type RenderState } from "./render.ts";
import { POUR_OVER_TASK } from "./task.ts";

export const TABLE_Y = 0.9;
export const OBJECT_SIZES: Record<string, Vec3> = {
  mug: [0.09, 0.1, 0.09],
  dripper: [0.13, 0.09, 0.13],
  "paper filter": [0.11, 0.07, 0.11],
  "coffee bag": [0.12, 0.2, 0.07],
  spoon: [0.18, 0.02, 0.03],
  kettle: [0.26, 0.2, 0.15],
  plate: [0.22, 0.02, 0.22],
};
export const OBJECT_COLORS: Record<string, string> = {
  mug: "#3f7cc4",
  dripper: "#d2553a",
  "paper filter": "#f4efe2",
  "coffee bag": "#7a4b2a",
  spoon: "#b9bec6",
  kettle: "#2b2b2b",
  plate: "#e3e3e3",
};

const STATIC_BOXES: Box[] = [
  { name: "floor", min: [-3, -0.1, -3], max: [3, 0, 3], color: "#8d8577" },
  { name: "back wall", min: [-3, 0, -2.1], max: [3, 3, -2], color: "#d9d2c3" },
  { name: "left wall", min: [-2.1, 0, -3], max: [-2, 3, 3], color: "#cfc7b6" },
  { name: "right wall", min: [2.4, 0, -3], max: [2.5, 3, 3], color: "#cfc7b6" },
  { name: "table", min: [-0.8, 0, -1.15], max: [0.8, TABLE_Y, -0.3], color: "#a8784c" },
  { name: "counter", min: [1.0, 0, -1.1], max: [1.8, TABLE_Y, 0.2], color: "#6f7f8c" },
];

const HOME: Record<string, Vec3> = {
  mug: [0, TABLE_Y, -0.62],
  dripper: [-0.35, TABLE_Y, -0.78],
  "paper filter": [-0.62, TABLE_Y, -0.52],
  "coffee bag": [0.42, TABLE_Y, -0.88],
  spoon: [0.26, TABLE_Y, -0.48],
  kettle: [1.3, TABLE_Y, -0.45],
  plate: [-0.5, TABLE_Y, -0.98],
};

type Target = string | Vec3;
interface Beat {
  dur: number; // seconds
  step: number;
  action: string;
  look: Target;
  move?: { obj: string; to: Target; offset?: Vec3 };
  attach?: { child: string; parent: string; offset: Vec3 };
  detach?: string;
  effect?: "pour" | "stir" | "scoop" | "grounds";
  headX?: number;
}

export type ErrorKind = "none" | "skip_filter" | "skip_coffee" | "order_stir";

function buildScript(r: () => number, error: ErrorKind): { beats: Beat[]; errorAt: number | null; errorMsg: string | null } {
  const j = (base: number) => base * (0.8 + r() * 0.5);
  const beats: Beat[] = [];
  let errorAt: number | null = null;
  let errorMsg: string | null = null;
  // step 0
  beats.push({ dur: j(1.6), step: -1, action: "look at the work area", look: "mug" });
  beats.push({ dur: j(1.2), step: 0, action: "reach for dripper", look: "dripper" });
  beats.push({ dur: j(1.8), step: 0, action: "place dripper on mug", look: "mug", move: { obj: "dripper", to: "mug", offset: [0, 0.1, 0] } });
  if (error !== "skip_filter") {
    beats.push({ dur: j(1.2), step: 0, action: "pick up paper filter", look: "paper filter" });
    beats.push({ dur: j(1.8), step: 0, action: "put filter into dripper", look: "dripper", move: { obj: "paper filter", to: "dripper", offset: [0, 0.03, 0] } });
    beats.push({ dur: 0.2, step: 0, action: "put filter into dripper", look: "dripper", attach: { child: "paper filter", parent: "dripper", offset: [0, 0.03, 0] } });
  } else {
    errorMsg = "Paper filter was never placed in the dripper";
  }
  // step 1
  if (error !== "skip_coffee") {
    beats.push({ dur: j(1.2), step: 1, action: "pick up spoon", look: "spoon" });
    for (let k = 0; k < 2; k++) {
      beats.push({ dur: j(1.4), step: 1, action: "scoop coffee from bag", look: "coffee bag", move: { obj: "spoon", to: "coffee bag", offset: [0, 0.22, 0] } });
      beats.push({ dur: j(1.4), step: 1, action: "add coffee to filter", look: "dripper", move: { obj: "spoon", to: "dripper", offset: [0, 0.14, 0] }, effect: "grounds" });
    }
    beats.push({ dur: j(1.2), step: 1, action: "put spoon down", look: "spoon", move: { obj: "spoon", to: HOME.spoon } });
  } else {
    errorMsg = "Coffee grounds were never added before pouring water";
  }
  // step 2
  beats.push({ dur: j(1.6), step: 2, action: "turn to kettle", look: "kettle", headX: 0.45 });
  beats.push({ dur: j(1.8), step: 2, action: "pick up kettle", look: "dripper", move: { obj: "kettle", to: "dripper", offset: [0.18, 0.2, 0] }, headX: 0.2 });
  if (errorAt === null && errorMsg) errorAt = beats.length;
  beats.push({ dur: j(4.5), step: 2, action: "pour water over grounds", look: "dripper", effect: "pour" });
  beats.push({ dur: j(1.8), step: 2, action: "put kettle back", look: "kettle", move: { obj: "kettle", to: HOME.kettle }, headX: 0.45 });
  // step 3 (or out-of-order stir)
  const stir = (): Beat[] => [
    { dur: j(1.2), step: 5, action: "pick up spoon", look: "spoon", headX: 0 },
    { dur: j(1.2), step: 5, action: "move spoon to mug", look: "mug", move: { obj: "spoon", to: "mug", offset: [0, 0.12, 0] } },
    { dur: j(3), step: 5, action: "stir coffee", look: "mug", effect: "stir" },
    { dur: j(1.2), step: 5, action: "put spoon down", look: "spoon", move: { obj: "spoon", to: HOME.spoon } },
  ];
  beats.push({ dur: j(2.5), step: 3, action: "wait for dripping", look: "mug", headX: 0 });
  beats.push({ dur: j(1.5), step: 3, action: "look around", look: "coffee bag" });
  beats.push({ dur: j(2.5), step: 3, action: "wait for dripping", look: "dripper" });
  if (error === "order_stir") {
    errorAt = beats.length;
    errorMsg = "Stirred before removing the dripper (step order violated)";
    beats.push(...stir().map((b) => ({ ...b, look: b.look === "mug" ? "dripper" : b.look, move: b.move && b.move.to === "mug" ? { ...b.move, to: "dripper", offset: [0, 0.16, 0] as Vec3 } : b.move })));
  }
  // step 4
  beats.push({ dur: j(1.2), step: 4, action: "grasp dripper", look: "dripper" });
  beats.push({ dur: j(1.8), step: 4, action: "move dripper to plate", look: "plate", move: { obj: "dripper", to: "plate", offset: [0, 0.02, 0] } });
  // step 5
  if (error !== "order_stir") beats.push(...stir());
  beats.push({ dur: j(2), step: 5, action: "task finished, idle", look: "mug" });
  if (errorAt === null && errorMsg && error === "skip_filter") errorAt = 3;
  return { beats, errorAt, errorMsg };
}

export class HeadsetSimulator {
  readonly task: TaskDescription = POUR_OVER_TASK;
  private r: () => number;
  private beats: Beat[] = [];
  private beatIdx = 0;
  private beatStart = 0;
  private beatFrom: Record<string, Vec3> = {};
  private pos: Record<string, Vec3> = {};
  private parents: Record<string, { parent: string; offset: Vec3 }> = {};
  private head: HeadPose = { position: [0, 1.62, 0.05], yaw: 0, pitch: -0.5 };
  private gazeTarget: Vec3 = [0, TABLE_Y, -0.6];
  private saccade: Vec3 = [0, 0, 0];
  private t = 0;
  private runStart = 0;
  private render: Omit<RenderState, "head" | "objects"> = { pouring: false, groundsInFilter: 0, coffeeLevel: 0, stirPhase: null, hands: [] };
  private errorAt: number | null = null;
  private errorMsg: string | null = null;
  private seed: number;
  error: ErrorKind = "none";
  /** increments every time the performer starts the task again */
  run = 0;

  constructor(seed = Date.now() % 100000, error?: ErrorKind) {
    this.seed = seed;
    this.r = rng(seed);
    this.reset(error);
  }

  reset(error?: ErrorKind) {
    const kinds: ErrorKind[] = ["none", "none", "skip_coffee", "skip_filter", "order_stir"];
    this.run++;
    this.error = error ?? kinds[Math.floor(this.r() * kinds.length)];
    const s = buildScript(this.r, this.error);
    this.beats = s.beats;
    this.errorAt = s.errorAt;
    this.errorMsg = s.errorMsg;
    this.pos = Object.fromEntries(Object.entries(HOME).map(([k, v]) => [k, [...v] as Vec3]));
    this.parents = {};
    this.beatIdx = 0;
    this.beatStart = this.t;
    this.runStart = this.t;
    this.render = { pouring: false, groundsInFilter: 0, coffeeLevel: 0, stirPhase: null, hands: [] };
    this.snapshotBeat();
  }

  get totalDurationSec() {
    return this.beats.reduce((s, b) => s + b.dur, 0);
  }

  private resolve(t: Target, offset: Vec3 = [0, 0, 0]): Vec3 {
    return add(typeof t === "string" ? this.pos[t] : t, offset);
  }

  private snapshotBeat() {
    this.beatFrom = Object.fromEntries(Object.entries(this.pos).map(([k, v]) => [k, [...v] as Vec3]));
  }

  /** Advance the simulation by dt milliseconds and return a sensor sample + rendered camera PNG. */
  tick(dtMs: number): { sample: SensorSample; png: Buffer } {
    this.t += dtMs;
    let beat = this.beats[this.beatIdx];
    while ((this.t - this.beatStart) / 1000 > beat.dur) {
      this.finishBeat(beat);
      this.beatStart += beat.dur * 1000;
      this.beatIdx++;
      if (this.beatIdx >= this.beats.length) {
        this.reset();
        this.beatStart = this.t;
      }
      this.snapshotBeat();
      beat = this.beats[this.beatIdx];
    }
    const p = Math.min(1, (this.t - this.beatStart) / 1000 / beat.dur);

    // object motion
    let carried: string | null = null;
    if (beat.move) {
      const from = this.beatFrom[beat.move.obj];
      const to = this.resolve(beat.move.to, beat.move.offset);
      const e = ease(p);
      const arc = Math.sin(Math.PI * e) * 0.12;
      this.pos[beat.move.obj] = add(lerp3(from, to, e), [0, arc, 0]);
      carried = beat.move.obj;
    }
    for (const [child, { parent, offset }] of Object.entries(this.parents)) this.pos[child] = add(this.pos[parent], offset);

    // effects
    this.render.pouring = beat.effect === "pour";
    if (beat.effect === "pour") this.render.coffeeLevel = Math.min(1, this.render.coffeeLevel + dtMs / 9000);
    if (beat.action === "wait for dripping") this.render.coffeeLevel = Math.min(1, this.render.coffeeLevel + dtMs / 12000);
    this.render.stirPhase = beat.effect === "stir" ? (this.t / 1000) * 6 : null;
    if (beat.effect === "stir") {
      const ph = this.render.stirPhase!;
      this.pos.spoon = add(this.pos.mug, [Math.cos(ph) * 0.02, 0.12, Math.sin(ph) * 0.02]);
      carried = "spoon";
    }
    if (beat.effect === "pour") {
      this.pos.kettle = add(this.pos.dripper, [0.18, 0.2 + Math.sin(this.t / 300) * 0.01, 0]);
      carried = "kettle";
    }
    const restR: Vec3 = [0.22, TABLE_Y + 0.05, -0.32];
    const restL: Vec3 = [-0.22, TABLE_Y + 0.05, -0.32];
    const lookPos = this.resolve(beat.look);
    const reachTarget = beat.action.startsWith("reach") || beat.action.startsWith("pick") || beat.action.startsWith("grasp") ? lookPos : null;
    const handR = carried ? add(this.pos[carried], [0.03, 0.06, 0.03]) : reachTarget ? lerp3(restR, add(reachTarget, [0, 0.06, 0.04]), ease(p)) : restR;
    const handL = beat.effect === "stir" || beat.effect === "pour" ? add(this.pos.mug, [-0.09, 0.05, 0.03]) : restL;
    this.render.hands = [handR, handL];

    // head + gaze
    if (this.r() < 0.06) {
      const names = Object.keys(this.pos);
      const other = this.pos[names[Math.floor(this.r() * names.length)]];
      this.saccade = sub(other, lookPos).map((v) => v * 0.8) as Vec3;
    } else this.saccade = scale(this.saccade, 0.7);
    const jitter: Vec3 = [(this.r() - 0.5) * 0.03, (this.r() - 0.5) * 0.03, (this.r() - 0.5) * 0.03];
    this.gazeTarget = add(add(lerp3(this.gazeTarget, lookPos, 0.35), jitter), scale(this.saccade, 0.3));
    const hx = beat.headX ?? this.head.position[0];
    const sway = Math.sin(this.t / 1700) * 0.015;
    const prevYaw = this.head.yaw;
    const prevPitch = this.head.pitch;
    const position: Vec3 = [this.head.position[0] + (hx + sway - this.head.position[0]) * 0.08, 1.62 + Math.sin(this.t / 900) * 0.008, 0.05];
    const toT = sub(this.gazeTarget, position);
    const wantYaw = Math.atan2(toT[0], -toT[2]);
    const wantPitch = Math.atan2(toT[1], Math.hypot(toT[0], toT[2]));
    const yaw = prevYaw + (wantYaw - prevYaw) * 0.2;
    const pitch = prevPitch + (wantPitch - prevPitch) * 0.2;
    this.head = { position, yaw, pitch };
    const gazeDir = norm(sub(this.gazeTarget, position));
    const gazeHit = this.raycast(position, gazeDir);

    const depth = this.sampleDepth();
    const objects = Object.entries(this.pos).map(([name, p]) => ({ name, pos: p, size: OBJECT_SIZES[name] }));
    const png = renderFrame({ head: this.head, objects, ...this.render });
    const dt = dtMs / 1000;
    const runBeatIdx = this.beatIdx;
    const sample: SensorSample = {
      t: this.t,
      frameId: "",
      head: this.head,
      gaze: { origin: position, direction: gazeDir, hit: gazeHit ? gazeHit.point : null },
      depth,
      imu: {
        accel: [+(this.r() * 0.05).toFixed(3), +(9.81 + (this.r() - 0.5) * 0.05).toFixed(3), +(this.r() * 0.05).toFixed(3)],
        gyro: [+((pitch - prevPitch) / dt).toFixed(3), +((yaw - prevYaw) / dt).toFixed(3), 0],
      },
      truth: {
        step: beat.step,
        action: beat.action,
        error: this.errorAt !== null && runBeatIdx >= this.errorAt ? this.errorMsg : null,
      },
    };
    return { sample, png };
  }

  private finishBeat(beat: Beat) {
    if (beat.move) this.pos[beat.move.obj] = this.resolve(beat.move.to, beat.move.offset);
    if (beat.attach) this.parents[beat.attach.child] = { parent: beat.attach.parent, offset: beat.attach.offset };
    if (beat.effect === "grounds") this.render.groundsInFilter += 1;
  }

  private boxes(): Box[] {
    const dyn: Box[] = Object.entries(this.pos).map(([name, p]) => {
      const s = OBJECT_SIZES[name];
      return { name, color: OBJECT_COLORS[name], min: [p[0] - s[0] / 2, p[1], p[2] - s[2] / 2], max: [p[0] + s[0] / 2, p[1] + s[1], p[2] + s[2] / 2] };
    });
    return [...dyn, ...STATIC_BOXES];
  }

  raycast(o: Vec3, d: Vec3): { point: Vec3; box: Box; dist: number } | null {
    let best: { point: Vec3; box: Box; dist: number } | null = null;
    for (const b of this.boxes()) {
      const t = rayBox(o, d, b);
      if (t > 0 && (!best || t < best.dist)) best = { dist: t, box: b, point: add(o, scale(d, t)) };
    }
    return best;
  }

  /** Coarse depth image: 24x14 rays through the camera. */
  private sampleDepth(): DepthSample[] {
    const out: DepthSample[] = [];
    const W = 24;
    const H = 14;
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const u = (i + 0.5 + (this.r() - 0.5) * 0.6) / W;
        const v = (j + 0.5 + (this.r() - 0.5) * 0.6) / H;
        const d = pixelRay(this.head, u, v);
        const hit = this.raycast(this.head.position, d);
        if (!hit || hit.dist > 4) continue;
        const noisy = hit.dist * (1 + (this.r() - 0.5) * 0.01);
        out.push({ u: +u.toFixed(4), v: +v.toFixed(4), depth: +noisy.toFixed(3), world: add(this.head.position, scale(d, noisy)).map((x) => +x.toFixed(3)) as Vec3, color: hit.box.color });
      }
    return out;
  }

  get seedValue() {
    return this.seed;
  }
  get elapsedInRun() {
    return this.t - this.runStart;
  }
}
