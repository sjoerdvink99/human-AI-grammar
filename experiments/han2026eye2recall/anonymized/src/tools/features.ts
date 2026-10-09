// tool_1 extract — patch features from pixels (r1+r2 -> r3*, r5 -> r6*)
import type { Annotation, PatchFeature } from "../types.ts";

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const PATCH = 8;
export const WORK_WIDTH = 256;

export const FEATURE_NAMES = [
  "mean_r",
  "mean_g",
  "mean_b",
  "luma_std",
  "saturation",
  "hue_cos",
  "hue_sin",
  "edge",
  "greenness",
];

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

/** Compute one feature vector per PATCH×PATCH cell of the image. */
export function patchFeatures(px: Pixels, imageId: string): PatchFeature[] {
  const { data, width, height } = px;
  const cols = Math.floor(width / PATCH);
  const rows = Math.floor(height / PATCH);
  const luma = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    luma[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
  }
  const out: PatchFeature[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let sr = 0, sg = 0, sb = 0, sl = 0, sl2 = 0, ss = 0, hc = 0, hs = 0, edge = 0;
      const n = PATCH * PATCH;
      for (let dy = 0; dy < PATCH; dy++) {
        for (let dx = 0; dx < PATCH; dx++) {
          const x = col * PATCH + dx;
          const y = row * PATCH + dy;
          const i = y * width + x;
          const r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, b = data[i * 4 + 2] / 255;
          sr += r; sg += g; sb += b;
          const l = luma[i];
          sl += l; sl2 += l * l;
          const [h, s] = rgbToHsv(r, g, b);
          ss += s;
          const rad = (h * Math.PI) / 180;
          hc += Math.cos(rad) * s;
          hs += Math.sin(rad) * s;
          if (x + 1 < width && y + 1 < height) {
            edge += Math.abs(luma[i + 1] - l) + Math.abs(luma[i + width] - l);
          }
        }
      }
      const mr = sr / n, mg = sg / n, mb = sb / n;
      const ml = sl / n;
      out.push({
        imageId,
        col,
        row,
        x: (col * PATCH) / width,
        y: (row * PATCH) / height,
        w: PATCH / width,
        h: PATCH / height,
        f: [
          mr, mg, mb,
          Math.sqrt(Math.max(0, sl2 / n - ml * ml)),
          ss / n,
          hc / n,
          hs / n,
          edge / n,
          mg - (mr + mb) / 2,
        ],
      });
    }
  }
  return out;
}

function overlap(p: PatchFeature, a: Annotation): number {
  const ix = Math.max(0, Math.min(p.x + p.w, a.x + a.w) - Math.max(p.x, a.x));
  const iy = Math.max(0, Math.min(p.y + p.h, a.y + a.h) - Math.max(p.y, a.y));
  return (ix * iy) / (p.w * p.h);
}

/** tool_1 extract (r1* + r2 -> r3*): features of annotated images, labelled by annotation overlap. */
export function labelPatches(patches: PatchFeature[], annotations: Annotation[]): PatchFeature[] {
  const mine = annotations.filter((a) => a.imageId === patches[0]?.imageId);
  return patches.map((p) => ({
    ...p,
    label: mine.some((a) => overlap(p, a) >= 0.5) ? 1 : 0,
  }));
}
