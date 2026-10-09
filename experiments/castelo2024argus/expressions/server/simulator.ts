// sensor_stream: a simulated head-worn sensor. No hardware is available, so a
// scripted kitchen scene (a person making tea) is rendered from the wearer's
// head pose and emitted at a fixed rate as RGB frame + pose + gaze ray + depth.
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { FRAME_HEIGHT as H, FRAME_WIDTH as W, type Pose, type SensorFrame, type Vec3 } from "../shared/types.ts";
import { TABLE_Y as Y, add, lerp, lerp3, normalize, pixelRay, project, sub } from "../shared/geometry.ts";

export const DEFAULT_TASK = `Make a cup of tea.
1. Switch on the kettle.
2. Put a teabag in the mug.
3. Pour hot water from the kettle into the mug.
4. Remove the teabag and place it on the saucer.
5. Add a spoonful of sugar to the mug.
6. Stir the tea.`;

const D = 24; // seconds per step
const IDLE = 8;
export const CYCLE = IDLE + 6 * D;

const HOME = {
  kettle: [-0.42, Y, 0.68] as Vec3,
  mug: [0.02, Y, 0.56] as Vec3,
  teabox: [0.34, Y, 0.76] as Vec3,
  saucer: [0.2, Y, 0.47] as Vec3,
  sugar: [0.5, Y, 0.6] as Vec3,
  spoon: [0.14, Y, 0.42] as Vec3,
  rest: [0.3, Y + 0.12, 0.32] as Vec3,
};

type Obj = "kettle" | "mug" | "teabox" | "saucer" | "sugar" | "spoon" | "teabag";
interface SceneState {
  pos: Record<Obj, Vec3>;
  visible: Record<Obj, boolean>;
  kettleOn: boolean;
  kettleTilt: number;
  mugFilled: boolean;
  spoonInMug: boolean;
  steam: boolean;
  hand: Vec3;
  focus: Vec3;
}

const up = (p: Vec3, h: number): Vec3 => [p[0], p[1] + h, p[2]];
/** piecewise path through keyframes [time, position] */
function path3(s: number, keys: [number, Vec3][]): Vec3 {
  if (s <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, p1] = keys[i];
    const [t0, p0] = keys[i - 1];
    if (s <= t1) {
      const x = (s - t0) / (t1 - t0);
      return lerp3(p0, p1, x * x * (3 - 2 * x));
    }
  }
  return keys[keys.length - 1][1];
}

export function sceneAt(tAbs: number): SceneState {
  const t = ((tAbs % CYCLE) + CYCLE) % CYCLE;
  const k = t < IDLE ? 0 : Math.floor((t - IDLE) / D) + 1; // 0 idle, 1..6 steps
  const s = t < IDLE ? t : (t - IDLE) % D;
  const pos: Record<Obj, Vec3> = {
    kettle: HOME.kettle, mug: HOME.mug, teabox: HOME.teabox, saucer: HOME.saucer,
    sugar: HOME.sugar, spoon: HOME.spoon, teabag: HOME.teabox,
  };
  const visible: Record<Obj, boolean> = { kettle: true, mug: true, teabox: true, saucer: true, sugar: true, spoon: true, teabag: false };
  let hand = HOME.rest;
  let focus: Vec3 = HOME.mug;
  let kettleTilt = 0;
  const kettleOn = k > 1 || (k === 1 && s > 8);
  const mugFilled = k > 3 || (k === 3 && s > 13);
  let spoonInMug = k === 6;
  const mugTop = up(HOME.mug, 0.11);

  // teabag location
  if (k === 3 || (k === 2 && s >= 14) || (k === 4 && s < 6)) { pos.teabag = up(HOME.mug, 0.1); visible.teabag = true; }
  if (k > 4 || (k === 4 && s >= 14)) { pos.teabag = up(HOME.saucer, 0.01); visible.teabag = true; }
  if (k === 6) pos.spoon = up(HOME.mug, 0.06);

  switch (k) {
    case 0: {
      // look around the workspace before starting
      const sweep = [HOME.kettle, HOME.mug, HOME.teabox, HOME.sugar, HOME.saucer];
      focus = sweep[Math.min(sweep.length - 1, Math.floor((s / IDLE) * sweep.length))];
      break;
    }
    case 1:
      hand = path3(s, [[0, HOME.rest], [5, up(HOME.kettle, 0.2)], [8, up(HOME.kettle, 0.16)], [10, up(HOME.kettle, 0.2)], [15, HOME.rest]]);
      focus = s < 12 ? HOME.kettle : s < 20 ? HOME.mug : HOME.teabox;
      break;
    case 2:
      hand = path3(s, [[0, HOME.rest], [5, up(HOME.teabox, 0.14)], [7, up(HOME.teabox, 0.1)], [13, up(HOME.mug, 0.16)], [15, up(HOME.mug, 0.14)], [20, HOME.rest]]);
      if (s >= 6 && s < 14) { pos.teabag = add(hand, [0, -0.06, 0]); visible.teabag = true; }
      focus = s < 7 ? HOME.teabox : s < 18 ? HOME.mug : HOME.kettle;
      break;
    case 3: {
      const pour: Vec3 = add(HOME.mug, [-0.14, 0.12, 0.02]);
      hand = path3(s, [[0, HOME.rest], [5, up(HOME.kettle, 0.22)], [11, up(pour, 0.2)], [18, up(pour, 0.2)], [22, up(HOME.kettle, 0.22)], [24, HOME.rest]]);
      if (s >= 5 && s < 22) pos.kettle = add(hand, [0, -0.22, 0]);
      kettleTilt = s < 9 ? 0 : s < 11 ? lerp(0, 0.7, (s - 9) / 2) : s < 17 ? 0.7 : s < 19 ? lerp(0.7, 0, (s - 17) / 2) : 0;
      focus = s < 6 ? HOME.kettle : s < 21 ? mugTop : HOME.kettle;
      break;
    }
    case 4:
      hand = path3(s, [[0, HOME.rest], [5, up(HOME.mug, 0.18)], [7, up(HOME.mug, 0.14)], [13, up(HOME.saucer, 0.12)], [15, up(HOME.saucer, 0.08)], [20, HOME.rest]]);
      if (s >= 6 && s < 14) { pos.teabag = add(hand, [0, -0.06, 0]); visible.teabag = true; }
      focus = s < 7 ? HOME.mug : s < 18 ? HOME.saucer : HOME.sugar;
      break;
    case 5:
      hand = path3(s, [[0, HOME.rest], [4, up(HOME.spoon, 0.06)], [9, up(HOME.sugar, 0.16)], [11, up(HOME.sugar, 0.14)], [15, up(HOME.mug, 0.16)], [20, HOME.rest]]);
      if (s >= 4 && s < 16) pos.spoon = add(hand, [0, -0.05, 0]);
      if (s >= 16) { pos.spoon = up(HOME.mug, 0.06); spoonInMug = true; }
      focus = s < 4 ? HOME.spoon : s < 11 ? HOME.sugar : HOME.mug;
      break;
    case 6: {
      const a = s * 5;
      const stir = add(HOME.mug, [Math.cos(a) * 0.02, 0.0, Math.sin(a) * 0.015]);
      hand = s < 3 ? path3(s, [[0, HOME.rest], [3, up(stir, 0.16)]]) : s < 18 ? up(stir, 0.16) : path3(s, [[18, up(stir, 0.16)], [22, HOME.rest]]);
      pos.spoon = s < 18 ? up(stir, 0.06) : up(HOME.mug, 0.06);
      focus = mugTop;
      break;
    }
  }
  return { pos, visible, kettleOn, kettleTilt, mugFilled, spoonInMug, steam: kettleOn && !mugFilled, hand, focus };
}

/** Head pose follows recent gaze focus (smoothed over ~1.5 s). */
export function poseAt(t: number): Pose {
  let yawSum = 0;
  const samples = [0, 0.4, 0.8, 1.2, 1.6];
  for (const dt of samples) {
    const f = sceneAt(t - dt).focus;
    yawSum += Math.atan2(f[0], f[2]) * 0.8;
  }
  return { position: [0.02 * Math.sin(t * 0.7), 1.58 + 0.01 * Math.sin(t * 1.9), 0], yaw: yawSum / samples.length, pitch: 0.56 + 0.03 * Math.sin(t * 0.5) };
}

function noise(seed: number) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}

// ----------------------------------------------------------------- rendering
const SIZE: Record<Obj, [number, number]> = {
  kettle: [0.2, 0.22], mug: [0.085, 0.1], teabox: [0.15, 0.1], saucer: [0.14, 0.015],
  sugar: [0.1, 0.13], spoon: [0.13, 0.02], teabag: [0.045, 0.05],
};

function sprite(o: Obj, w: number, h: number, st: SceneState): string {
  switch (o) {
    case "kettle": {
      const light = st.kettleOn ? "#ff3b2f" : "#5b3330";
      const steam = st.steam
        ? `<path d="M${w * 0.25},${-h * 1.05} q${w * 0.08},${-h * 0.2} 0,${-h * 0.4} q${-w * 0.08},${-h * 0.2} 0,${-h * 0.4}" stroke="#ffffff" stroke-opacity="0.8" stroke-width="${w * 0.05}" fill="none"/>`
        : "";
      return `<g transform="rotate(${(st.kettleTilt * 180) / Math.PI},0,${-h / 2})">
        <path d="M${-w * 0.4},0 L${-w * 0.33},${-h * 0.85} Q0,${-h * 0.98} ${w * 0.33},${-h * 0.85} L${w * 0.4},0 Z" fill="#a9b3bc" stroke="#5f6b75" stroke-width="2"/>
        <path d="M${w * 0.36},${-h * 0.35} L${w * 0.62},${-h * 0.8} L${w * 0.66},${-h * 0.74} L${w * 0.4},${-h * 0.18} Z" fill="#8e99a3" stroke="#5f6b75" stroke-width="1.5"/>
        <path d="M${-w * 0.25},${-h * 0.92} Q0,${-h * 1.35} ${w * 0.25},${-h * 0.92}" fill="none" stroke="#2a2f35" stroke-width="${Math.max(3, w * 0.07)}"/>
        <rect x="${-w * 0.42}" y="${-h * 0.08}" width="${w * 0.84}" height="${h * 0.08}" fill="#2a2f35"/>
        <circle cx="${-w * 0.2}" cy="${-h * 0.15}" r="${Math.max(2.5, w * 0.035)}" fill="${light}"/>
      </g>${steam}`;
    }
    case "mug": {
      const fill = st.mugFilled ? `<ellipse cx="0" cy="${-h * 0.92}" rx="${w * 0.44}" ry="${h * 0.1}" fill="#7a4a24"/>` : `<ellipse cx="0" cy="${-h * 0.95}" rx="${w * 0.44}" ry="${h * 0.1}" fill="#d9d2c4"/>`;
      return `<path d="M${w * 0.45},${-h * 0.75} q${w * 0.45},${h * 0.05} 0,${h * 0.45}" fill="none" stroke="#c94c3a" stroke-width="${Math.max(3, w * 0.12)}"/>
        <path d="M${-w * 0.5},${-h} L${-w * 0.46},${-h * 0.05} Q0,${h * 0.08} ${w * 0.46},${-h * 0.05} L${w * 0.5},${-h} Z" fill="#d9573f" stroke="#8f2f22" stroke-width="1.5"/>
        <ellipse cx="0" cy="${-h}" rx="${w * 0.5}" ry="${h * 0.12}" fill="#f1ebe0" stroke="#8f2f22" stroke-width="1.5"/>${fill}`;
    }
    case "teabox":
      return `<path d="M${-w / 2},0 L${-w / 2},${-h} L${-w * 0.3},${-h * 1.35} L${w * 0.7},${-h * 1.35} L${w / 2},${-h} L${w / 2},0 Z" fill="#256b45" stroke="#16432b" stroke-width="1.5"/>
        <path d="M${-w / 2},${-h} L${w / 2},${-h} L${w * 0.7},${-h * 1.35}" fill="none" stroke="#16432b" stroke-width="1.5"/>
        <path d="M${w / 2},0 L${w * 0.7},${-h * 0.35} L${w * 0.7},${-h * 1.35}" fill="#1c5536" stroke="#16432b" stroke-width="1.5"/>
        <text x="0" y="${-h * 0.4}" font-size="${h * 0.42}" font-family="Helvetica, Arial" font-weight="700" fill="#f3e6b3" text-anchor="middle">TEA</text>`;
    case "saucer":
      return `<ellipse cx="0" cy="${-h}" rx="${w / 2}" ry="${w * 0.16}" fill="#cfe3ef" stroke="#7d9db0" stroke-width="1.5"/><ellipse cx="0" cy="${-h}" rx="${w * 0.25}" ry="${w * 0.07}" fill="none" stroke="#7d9db0" stroke-width="1"/>`;
    case "sugar": {
      let dots = "";
      for (let i = 0; i < 18; i++) dots += `<circle cx="${(noise(i) * 0.8) * w}" cy="${-h * (0.1 + (noise(i + 50) + 0.5) * 0.5)}" r="${Math.max(1, w * 0.03)}" fill="#ffffff"/>`;
      return `<rect x="${-w / 2}" y="${-h * 0.82}" width="${w}" height="${h * 0.82}" rx="${w * 0.12}" fill="#dfe9ee" fill-opacity="0.85" stroke="#93a8b3" stroke-width="1.5"/>
        <rect x="${-w * 0.45}" y="${-h * 0.62}" width="${w * 0.9}" height="${h * 0.6}" fill="#f8f8f4"/>${dots}
        <rect x="${-w * 0.52}" y="${-h}" width="${w * 1.04}" height="${h * 0.2}" rx="3" fill="#3c6fb0"/>`;
    }
    case "spoon":
      if (st.spoonInMug)
        return `<line x1="0" y1="${-h * 2}" x2="${w * 0.25}" y2="${-h * 6}" stroke="#c7cdd2" stroke-width="${Math.max(2, w * 0.06)}" stroke-linecap="round"/>`;
      return `<line x1="${-w / 2}" y1="${-h / 2}" x2="${w * 0.2}" y2="${-h / 2}" stroke="#c7cdd2" stroke-width="${Math.max(2, w * 0.05)}" stroke-linecap="round"/><ellipse cx="${w * 0.33}" cy="${-h / 2}" rx="${w * 0.17}" ry="${w * 0.08}" fill="#d7dde2" stroke="#8c959c"/>`;
    case "teabag":
      return `<line x1="0" y1="${-h}" x2="${w * 0.3}" y2="${-h * 2.2}" stroke="#f4f1e8" stroke-width="1.2"/>
        <rect x="${w * 0.15}" y="${-h * 2.6}" width="${w * 0.35}" height="${h * 0.4}" fill="#e2a33b"/>
        <rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="3" fill="#d6bd8a" stroke="#9c7d45" stroke-width="1"/>`;
  }
}

export function renderSvg(t: number, pose: Pose, st: SceneState): string {
  const corners: Vec3[] = [[-0.9, Y, 0.3], [0.9, Y, 0.3], [0.9, Y, 1.05], [-0.9, Y, 1.05]];
  const tableEdge = (a: Vec3, b: Vec3) => {
    const pts: string[] = [];
    for (let i = 0; i <= 10; i++) {
      const pr = project(pose, lerp3(a, b, i / 10));
      if (pr) pts.push(`${pr.u.toFixed(1)},${pr.v.toFixed(1)}`);
    }
    return pts;
  };
  const poly = [...tableEdge(corners[0], corners[1]), ...tableEdge(corners[1], corners[2]), ...tableEdge(corners[2], corners[3]), ...tableEdge(corners[3], corners[0])].join(" ");
  const wallLine = tableEdge([-1.5, Y, 1.05], [1.5, Y, 1.05]);
  // tiles on the wall give the panorama texture to align against
  let tiles = "";
  for (let x = -1.5; x <= 1.5; x += 0.15) {
    const a = project(pose, [x, Y, 1.06]);
    const b = project(pose, [x, Y + 0.9, 1.06]);
    if (a && b) tiles += `<line x1="${a.u}" y1="${a.v}" x2="${b.u}" y2="${b.v}" stroke="#d7ccbd" stroke-width="1"/>`;
  }
  for (let y = Y; y <= Y + 0.9; y += 0.15) {
    const a = project(pose, [-1.5, y, 1.06]);
    const b = project(pose, [1.5, y, 1.06]);
    if (a && b) tiles += `<line x1="${a.u}" y1="${a.v}" x2="${b.u}" y2="${b.v}" stroke="#d7ccbd" stroke-width="1"/>`;
  }
  const window = (() => {
    const a = project(pose, [-1.1, Y + 0.45, 1.06]);
    const b = project(pose, [-0.7, Y + 0.85, 1.06]);
    return a && b ? `<rect x="${a.u}" y="${b.v}" width="${b.u - a.u}" height="${a.v - b.v}" fill="#bfe0f5" stroke="#8a7a66" stroke-width="4"/>` : "";
  })();

  const items = (Object.keys(st.pos) as Obj[])
    .filter((o) => st.visible[o])
    .map((o) => ({ o, pr: project(pose, st.pos[o]) }))
    .filter((x) => x.pr)
    .sort((a, b) => b.pr!.z - a.pr!.z);
  let objs = "";
  for (const { o, pr } of items) {
    const ppm = 480 / pr!.z; // pixels per metre at this depth
    const [w, h] = SIZE[o];
    objs += `<g transform="translate(${pr!.u.toFixed(1)},${pr!.v.toFixed(1)})">${sprite(o, w * ppm, h * ppm, st)}</g>`;
  }
  // pouring water
  let water = "";
  if (st.kettleTilt > 0.6) {
    const a = project(pose, add(st.pos.kettle, [0.13, 0.17, 0]));
    const b = project(pose, up(HOME.mug, 0.1));
    if (a && b) water = `<path d="M${a.u},${a.v} Q${a.u + 8},${(a.v + b.v) / 2} ${b.u},${b.v}" stroke="#9fd3ef" stroke-width="5" fill="none" stroke-opacity="0.85"/>`;
  }
  // arm + hand
  let arm = "";
  const hp = project(pose, st.hand);
  if (hp) {
    const ppm = 480 / hp.z;
    const r = 0.045 * ppm;
    arm = `<line x1="${W * 0.82}" y1="${H + 60}" x2="${hp.u + r * 0.6}" y2="${hp.v + r * 0.4}" stroke="#d39c7d" stroke-width="${r * 1.3}" stroke-linecap="round"/>
      <ellipse cx="${hp.u}" cy="${hp.v}" rx="${r}" ry="${r * 0.8}" fill="#e3b08f" stroke="#b07a5b" stroke-width="1.5"/>
      ${[0, 1, 2, 3].map((i) => `<line x1="${hp.u - r * 0.6 + i * r * 0.4}" y1="${hp.v + r * 0.5}" x2="${hp.u - r * 0.75 + i * r * 0.45}" y2="${hp.v + r * 1.35}" stroke="#e3b08f" stroke-width="${r * 0.3}" stroke-linecap="round"/>`).join("")}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#efe6d8"/>${tiles}${window}
    ${wallLine.length ? `<polyline points="${wallLine.join(" ")}" stroke="#8a7a66" stroke-width="2" fill="none"/>` : ""}
    <polygon points="${poly}" fill="#b88a5c" stroke="#7a5634" stroke-width="2"/>
    ${objs}${water}${arm}
  </svg>`;
}

// ------------------------------------------------------------- depth samples
function scenePoints(st: SceneState): { p: Vec3; c: [number, number, number] }[] {
  const pts: { p: Vec3; c: [number, number, number] }[] = [];
  for (let x = -0.9; x <= 0.9; x += 0.06) for (let z = 0.3; z <= 1.05; z += 0.06) pts.push({ p: [x, Y, z], c: [184, 138, 92] });
  for (let x = -1.5; x <= 1.5; x += 0.1) for (let y = Y; y <= Y + 0.9; y += 0.1) pts.push({ p: [x, y, 1.06], c: [239, 230, 216] });
  const colors: Record<Obj, [number, number, number]> = {
    kettle: [169, 179, 188], mug: [217, 87, 63], teabox: [37, 107, 69], saucer: [207, 227, 239],
    sugar: [223, 233, 238], spoon: [199, 205, 210], teabag: [214, 189, 138],
  };
  for (const o of Object.keys(st.pos) as Obj[]) {
    if (!st.visible[o]) continue;
    const [w, h] = SIZE[o];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const yy = (i % 4) / 3;
      pts.push({ p: add(st.pos[o], [Math.cos(a) * w * 0.45, yy * h, Math.sin(a) * w * 0.3]), c: colors[o] });
    }
  }
  return pts;
}

export function depthAt(t: number, pose: Pose, st: SceneState, max = 260) {
  const vis = scenePoints(st).filter((q) => {
    const pr = project(pose, q.p);
    return pr && pr.u >= 0 && pr.u < W && pr.v >= 0 && pr.v < H && pr.z < 3;
  });
  const step = Math.max(1, vis.length / max);
  const out: SensorFrame["depthPoints"] = [];
  for (let i = 0; i < vis.length; i += step) {
    const q = vis[Math.floor(i)];
    const n = noise(t * 100 + i) * 0.006;
    out.push({ p: [round3(q.p[0] + n), round3(q.p[1] + n), round3(q.p[2] - n)], c: q.c });
  }
  return out;
}
const round3 = (x: number) => Math.round(x * 1000) / 1000;

export async function renderFrame(t: number): Promise<{ meta: Omit<SensorFrame, "seq">; png: Buffer }> {
  const pose = poseAt(t);
  const st = sceneAt(t);
  const svg = renderSvg(t, pose, st);
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toBuffer();
  const target = add(st.focus, [noise(t) * 0.03, 0.04 + noise(t + 7) * 0.02, noise(t + 3) * 0.03]);
  const pr = project(pose, target);
  const pixel: [number, number] = pr ? [Math.round(pr.u), Math.round(pr.v)] : [W / 2, H / 2];
  const origin: Vec3 = [pose.position[0], pose.position[1] - 0.05, pose.position[2] + 0.05];
  const direction = pr ? normalize(sub(target, origin)) : pixelRay(pose, W / 2, H / 2);
  return { meta: { t, pose, gaze: { pixel, origin, direction }, depthPoints: depthAt(t, pose, st) }, png };
}

// ------------------------------------------------------------------- stream
export interface LiveFrame extends SensorFrame {
  png: Buffer;
  file: string;
}

export class SensorStream extends EventEmitter {
  fps = 2;
  running = false;
  private seq = 0;
  private simTime = 0;
  private timer: NodeJS.Timeout | null = null;
  private buffer: LiveFrame[] = [];
  constructor(private dir: string) {
    super();
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
  }
  start() {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      if (!this.running) return;
      const started = Date.now();
      const { meta, png } = await renderFrame(this.simTime);
      const seq = this.seq++;
      const file = path.join(this.dir, `${seq}.png`);
      fs.writeFileSync(file, png);
      const frame: LiveFrame = { ...meta, seq, png, file };
      this.buffer.push(frame);
      while (this.buffer.length > 240) {
        const old = this.buffer.shift()!;
        fs.rm(old.file, () => {});
      }
      this.simTime += 1 / this.fps;
      this.emit("frame", frame);
      this.timer = setTimeout(tick, Math.max(0, 1000 / this.fps - (Date.now() - started)));
    };
    tick();
  }
  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }
  latest(): LiveFrame | undefined {
    return this.buffer[this.buffer.length - 1];
  }
  get(seq: number): LiveFrame | undefined {
    return this.buffer.find((f) => f.seq === seq);
  }
  /** frame closest to `seconds` before the given frame */
  before(frame: LiveFrame, seconds: number): LiveFrame | undefined {
    return this.get(frame.seq - Math.round(seconds * this.fps));
  }
}
