/** Renders the simulated headset camera frame as SVG and rasterises it to PNG. */
import { Resvg } from "@resvg/resvg-js";
import type { HeadPose, Vec3 } from "../../../shared/types.ts";
import { CAMERA, FX, projectCam, toCamera } from "../../../shared/geometry.ts";

export interface RenderState {
  head: HeadPose;
  objects: { name: string; pos: Vec3; size: Vec3 }[];
  pouring: boolean;
  groundsInFilter: number;
  coffeeLevel: number;
  stirPhase: number | null;
  hands: Vec3[];
}

const STATIC: { min: Vec3; max: Vec3; color: string; dark: string }[] = [
  { min: [-3, -0.1, -3], max: [3, 0, 3], color: "#8d8577", dark: "#7a7366" },
  { min: [-3, 0, -2.1], max: [3, 3, -2], color: "#d9d2c3", dark: "#c9c1b0" },
  { min: [-2.1, 0, -3], max: [-2, 3, 3], color: "#cfc7b6", dark: "#bdb4a2" },
  { min: [2.4, 0, -3], max: [2.5, 3, 3], color: "#cfc7b6", dark: "#bdb4a2" },
  { min: [-0.8, 0.86, -1.15], max: [0.8, 0.9, -0.3], color: "#b9875a", dark: "#8f6640" },
  { min: [-0.75, 0, -1.1], max: [-0.7, 0.86, -1.05], color: "#7d5a3a", dark: "#6b4c30" },
  { min: [0.7, 0, -1.1], max: [0.75, 0.86, -1.05], color: "#7d5a3a", dark: "#6b4c30" },
  { min: [-0.75, 0, -0.4], max: [-0.7, 0.86, -0.35], color: "#7d5a3a", dark: "#6b4c30" },
  { min: [0.7, 0, -0.4], max: [0.75, 0.86, -0.35], color: "#7d5a3a", dark: "#6b4c30" },
  { min: [1.0, 0, -1.1], max: [1.8, 0.9, 0.2], color: "#7d8d99", dark: "#5f6d78" },
];

const NEAR = 0.05;

function clipNear(poly: Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ain = a[2] >= NEAR;
    const bin = b[2] >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  }
  return out;
}

function boxFaces(min: Vec3, max: Vec3): { pts: Vec3[]; normal: Vec3 }[] {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  return [
    { pts: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], normal: [0, 1, 0] },
    { pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], normal: [0, 0, 1] },
    { pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], normal: [0, 0, -1] },
    { pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], normal: [-1, 0, 0] },
    { pts: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], normal: [1, 0, 0] },
    { pts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], normal: [0, -1, 0] },
  ];
}

const f = (n: number) => n.toFixed(1);

function icon(name: string, s: RenderState, attached: boolean): string {
  // Local coordinates: 100 units = object width, origin at bottom centre, y up is negative.
  switch (name) {
    case "mug": {
      const lvl = s.coffeeLevel;
      return `<path d="M-50,-110 L-44,-6 Q-42,0 -34,0 L34,0 Q42,0 44,-6 L50,-110 Z" fill="#3f7cc4" stroke="#24507f" stroke-width="4"/>
<path d="M48,-90 Q95,-85 88,-50 Q82,-25 46,-30" fill="none" stroke="#3f7cc4" stroke-width="13"/>
<ellipse cx="0" cy="-110" rx="50" ry="12" fill="${lvl > 0.05 ? "#3b2314" : "#e9edf2"}" stroke="#24507f" stroke-width="4"/>
${s.stirPhase !== null ? `<path d="M-25,-110 q25,-8 50,0" stroke="#c9a77a" stroke-width="3" fill="none"/>` : ""}`;
    }
    case "dripper": {
      const grounds = s.groundsInFilter > 0;
      return `<path d="M-50,-70 L-20,-6 L20,-6 L50,-70 Z" fill="#d2553a" stroke="#8c3220" stroke-width="4"/>
<rect x="-30" y="-8" width="60" height="8" fill="#8c3220"/>
<line x1="-28" y1="-50" x2="28" y2="-50" stroke="#8c3220" stroke-width="3"/>
<line x1="-36" y1="-60" x2="36" y2="-60" stroke="#8c3220" stroke-width="3"/>
<ellipse cx="0" cy="-70" rx="50" ry="11" fill="${attached ? "#f4efe2" : "#5a2416"}" stroke="#8c3220" stroke-width="4"/>
${attached ? `<path d="M-46,-74 L-40,-86 L-30,-76 L-18,-88 L-6,-76 L6,-88 L18,-76 L30,-88 L40,-76 L46,-86 L50,-72" fill="#f4efe2" stroke="#cfc6b0" stroke-width="2"/>` : ""}
${grounds ? `<ellipse cx="0" cy="-71" rx="${30 + 8 * Math.min(2, s.groundsInFilter)}" ry="7" fill="${s.coffeeLevel > 0.05 ? "#2a160b" : "#5b3a1f"}"/>` : ""}`;
    }
    case "paper filter":
      return `<path d="M-50,-64 L-18,0 L18,0 L50,-64 Z" fill="#f4efe2" stroke="#bfb59c" stroke-width="3"/>
<path d="M-40,-60 L-14,-4 M-20,-62 L-6,-4 M0,-63 L0,-4 M20,-62 L6,-4 M40,-60 L14,-4" stroke="#d8cfb7" stroke-width="2"/>
<path d="M-50,-64 L50,-64" stroke="#bfb59c" stroke-width="3"/>`;
    case "coffee bag":
      return `<path d="M-50,0 L-50,-150 L-42,-168 L42,-168 L50,-150 L50,0 Z" fill="#7a4b2a" stroke="#4c2d16" stroke-width="4"/>
<rect x="-50" y="-176" width="100" height="10" fill="#4c2d16"/>
<circle cx="0" cy="-80" r="28" fill="#efe3cf"/>
<ellipse cx="0" cy="-80" rx="11" ry="16" fill="#4c2d16" transform="rotate(25 0 -80)"/>
<path d="M-4,-94 Q6,-80 -4,-66" stroke="#efe3cf" stroke-width="3" fill="none" transform="rotate(25 0 -80)"/>`;
    case "kettle":
      return `<path d="M-30,0 L-34,-55 Q-32,-80 0,-82 Q32,-80 34,-55 L30,0 Z" fill="#2b2b2b" stroke="#111" stroke-width="3"/>
<rect x="-6" y="-92" width="12" height="10" rx="3" fill="#111"/>
<path d="M-30,-15 Q-60,-20 -62,-60 Q-64,-85 -88,-82" fill="none" stroke="#2b2b2b" stroke-width="7"/>
<path d="M30,-70 Q62,-68 58,-35 Q55,-15 30,-18" fill="none" stroke="#111" stroke-width="9"/>
<rect x="-34" y="-6" width="68" height="6" fill="#555"/>`;
    default:
      return "";
  }
}

export function renderSvg(s: RenderState): string {
  const { width: W, height: H } = CAMERA;
  const parts: string[] = [];
  parts.push(`<rect width="${W}" height="${H}" fill="#cbbfa9"/>`);

  // static geometry (painter's algorithm on faces)
  const faces: { d: number; svg: string }[] = [];
  for (const b of STATIC) {
    for (const face of boxFaces(b.min, b.max)) {
      const centre = face.pts.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4] as Vec3, [0, 0, 0] as Vec3);
      const toEye = [s.head.position[0] - centre[0], s.head.position[1] - centre[1], s.head.position[2] - centre[2]];
      if (toEye[0] * face.normal[0] + toEye[1] * face.normal[1] + toEye[2] * face.normal[2] <= 0) continue;
      const cam = clipNear(face.pts.map((p) => toCamera(s.head, p)));
      if (cam.length < 3) continue;
      const pts = cam.map((c) => projectCam(c).map(f).join(",")).join(" ");
      const d = toCamera(s.head, centre)[2];
      const fill = face.normal[1] === 1 ? b.color : b.dark;
      faces.push({ d, svg: `<polygon points="${pts}" fill="${fill}" stroke="${b.dark}" stroke-width="1"/>` });
    }
  }
  faces.sort((a, b) => b.d - a.d);
  parts.push(...faces.map((x) => x.svg));

  // dynamic objects
  const drawables: { d: number; svg: string }[] = [];
  const dripper = s.objects.find((o) => o.name === "dripper");
  for (const o of s.objects) {
    const c = toCamera(s.head, o.pos);
    if (c[2] < 0.15) continue;
    const [px, py] = projectCam(c);
    const pxPerM = FX / c[2];
    if (o.name === "paper filter" && dripper && Math.hypot(o.pos[0] - dripper.pos[0], o.pos[2] - dripper.pos[2]) < 0.02 && o.pos[1] > dripper.pos[1]) continue;
    if (o.name === "plate") {
      const pts: string[] = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const w = toCamera(s.head, [o.pos[0] + Math.cos(a) * 0.11, o.pos[1] + 0.01, o.pos[2] + Math.sin(a) * 0.11]);
        if (w[2] < NEAR) continue;
        pts.push(projectCam(w).map(f).join(","));
      }
      drawables.push({ d: c[2] + 0.2, svg: `<polygon points="${pts.join(" ")}" fill="#ececec" stroke="#b8b8b8" stroke-width="2"/>` });
      continue;
    }
    if (o.name === "spoon") {
      const a = toCamera(s.head, [o.pos[0] - 0.09, o.pos[1] + 0.01, o.pos[2] + 0.02]);
      const b = toCamera(s.head, [o.pos[0] + 0.07, o.pos[1] + 0.01, o.pos[2] - 0.01]);
      if (a[2] < NEAR || b[2] < NEAR) continue;
      const [ax, ay] = projectCam(a);
      const [bx, by] = projectCam(b);
      const r = 0.018 * pxPerM;
      drawables.push({
        d: c[2] - 0.05,
        svg: `<line x1="${f(ax)}" y1="${f(ay)}" x2="${f(bx)}" y2="${f(by)}" stroke="#9aa0a8" stroke-width="${f(Math.max(1.5, 0.008 * pxPerM))}" stroke-linecap="round"/><ellipse cx="${f(bx)}" cy="${f(by)}" rx="${f(r * 1.3)}" ry="${f(r)}" fill="#c9ced6" stroke="#8a9098"/>`,
      });
      continue;
    }
    const scale = (o.size[0] * pxPerM) / 100;
    const attached = o.name === "dripper" && s.objects.some((x) => x.name === "paper filter" && Math.hypot(x.pos[0] - o.pos[0], x.pos[2] - o.pos[2]) < 0.02 && x.pos[1] > o.pos[1]);
    drawables.push({ d: c[2], svg: `<g transform="translate(${f(px)},${f(py)}) scale(${scale.toFixed(4)})">${icon(o.name, s, attached)}</g>` });
  }
  drawables.sort((a, b) => b.d - a.d);
  parts.push(...drawables.map((x) => x.svg));

  if (s.pouring && dripper) {
    const top = toCamera(s.head, [dripper.pos[0] + 0.02, dripper.pos[1] + 0.2, dripper.pos[2]]);
    const bot = toCamera(s.head, [dripper.pos[0], dripper.pos[1] + 0.09, dripper.pos[2]]);
    if (top[2] > NEAR && bot[2] > NEAR) {
      const [x1, y1] = projectCam(top);
      const [x2, y2] = projectCam(bot);
      parts.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#a9d3f5" stroke-width="3" opacity="0.9"/>`);
    }
  }
  for (const h of s.hands) {
    const c = toCamera(s.head, h);
    if (c[2] < 0.1) continue;
    const [x, y] = projectCam(c);
    const r = (0.045 * FX) / c[2];
    parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r)}" ry="${f(r * 0.8)}" fill="#e0ac88" stroke="#b9805d" stroke-width="2"/>`);
    for (let k = -1.5; k <= 1.5; k++) parts.push(`<ellipse cx="${f(x + k * r * 0.38)}" cy="${f(y - r * 0.85)}" rx="${f(r * 0.17)}" ry="${f(r * 0.35)}" fill="#e0ac88" stroke="#b9805d" stroke-width="1.5"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

export function renderFrame(s: RenderState): Buffer {
  const svg = renderSvg(s);
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } }).render().asPng());
}
