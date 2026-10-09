/** Offline sample data for r1: synthetic scenes of coloured, patterned shapes rendered locally. */
import path from "node:path";
import sharp from "sharp";
import { rng } from "./ml.ts";
import { SCENE_DIR, state, save } from "./store.ts";

const COLORS: Record<string, string> = {
  red: "#d62828", orange: "#f77f00", yellow: "#fcbf49", green: "#2a9d8f", blue: "#1d4ed8", purple: "#7b2cbf", pink: "#f472b6", black: "#222",
};
const BACKGROUNDS = ["#f5f5f4", "#e0f2fe", "#fef9c3", "#ecfccb", "#fae8ff"];
const SHAPES = ["circle", "square", "triangle", "star", "bar"] as const;
const PATTERNS = ["solid", "stripes", "dots"] as const;

function shapeSvg(kind: (typeof SHAPES)[number], cx: number, cy: number, r: number, fill: string) {
  switch (kind) {
    case "circle":
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#111" stroke-width="2"/>`;
    case "square":
      return `<rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" fill="${fill}" stroke="#111" stroke-width="2"/>`;
    case "bar":
      return `<rect x="${cx - r * 1.4}" y="${cy - r * 0.4}" width="${2.8 * r}" height="${0.8 * r}" rx="6" fill="${fill}" stroke="#111" stroke-width="2"/>`;
    case "triangle":
      return `<polygon points="${cx},${cy - r} ${cx + r},${cy + r * 0.85} ${cx - r},${cy + r * 0.85}" fill="${fill}" stroke="#111" stroke-width="2"/>`;
    case "star": {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const rr = i % 2 ? r * 0.45 : r;
        return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
      }).join(" ");
      return `<polygon points="${pts}" fill="${fill}" stroke="#111" stroke-width="2"/>`;
    }
  }
}

export async function generateSampleScenes(n = 20, seed = Date.now() % 100000) {
  const rand = rng(seed);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const W = 480, H = 360;
  for (let s = 0; s < n; s++) {
    const id = `s${seed}_${s}`;
    const defs: string[] = [];
    const items: string[] = [];
    const count = 2 + Math.floor(rand() * 3);
    const cells = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]].sort(() => rand() - 0.5).slice(0, count);
    cells.forEach(([gx, gy], i) => {
      const colorName = pick(Object.keys(COLORS));
      const color = COLORS[colorName];
      const pattern = pick(PATTERNS);
      let fill = color;
      if (pattern !== "solid") {
        const pid = `p${i}`;
        defs.push(
          pattern === "stripes"
            ? `<pattern id="${pid}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="12" fill="#fff"/><rect width="6" height="12" fill="${color}"/></pattern>`
            : `<pattern id="${pid}" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="${color}"/><circle cx="7" cy="7" r="3" fill="#fff"/></pattern>`,
        );
        fill = `url(#${pid})`;
      }
      const r = 34 + rand() * 18;
      const cx = 80 + gx * 160 + (rand() - 0.5) * 30;
      const cy = 90 + gy * 180 + (rand() - 0.5) * 30;
      items.push(shapeSvg(pick(SHAPES), cx, cy, r, fill));
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${defs.join("")}</defs><rect width="100%" height="100%" fill="${pick(BACKGROUNDS)}"/>${items.join("")}</svg>`;
    const file = `${id}.png`;
    await sharp(Buffer.from(svg)).png().toFile(path.join(SCENE_DIR, file));
    state.scenes.push({ id, file, width: W, height: H, extracted: false });
  }
  save();
}
