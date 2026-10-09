// tool_3 extract (part 1): recover colour masks from the captured image.
// Pure function over RGBA pixels so it works for board captures and uploaded photos alike.
import { BACKGROUND_RGB, CATEGORIES, CATEGORY_COLORS, CATEGORY_LETTER } from "../domain/materials";
import type { Category, ColorMask } from "../domain/types";
import { MASK_COLS, MASK_ROWS } from "../domain/types";

type RGB = [number, number, number];

const PALETTE: { key: Category | "bg"; rgb: RGB }[] = [
  ...CATEGORIES.map((c) => ({ key: c as Category | "bg", rgb: CATEGORY_COLORS[c] })),
  { key: "bg", rgb: BACKGROUND_RGB },
];

/** Max distance (RGB euclidean) for a pixel to count as a palette colour. */
const MAX_DIST = 95;
/** Fraction of a mask cell that must be one category for the cell to belong to it. */
const CELL_THRESHOLD = 0.4;

export function classifyPixel(r: number, g: number, b: number): Category | "bg" {
  let best: Category | "bg" = "bg";
  let bestD = Infinity;
  for (const p of PALETTE) {
    const d = (r - p.rgb[0]) ** 2 + (g - p.rgb[1]) ** 2 + (b - p.rgb[2]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p.key;
    }
  }
  return Math.sqrt(bestD) <= MAX_DIST ? best : "bg";
}

export interface MaskExtraction {
  colorMasks: ColorMask[];
  /** Text encoding of the captured image: MASK_ROWS lines of category letters ('.' = empty). */
  layoutMap: string[];
}

export function extractColorMasks(
  data: Uint8ClampedArray | number[],
  width: number,
  height: number,
): MaskExtraction {
  const counts: Record<string, number>[] = Array.from({ length: MASK_COLS * MASK_ROWS }, () => ({}));
  const totals = new Array<number>(MASK_COLS * MASK_ROWS).fill(0);
  const step = Math.max(1, Math.floor(Math.min(width / MASK_COLS, height / MASK_ROWS) / 6));
  for (let y = 0; y < height; y += step) {
    const row = Math.min(MASK_ROWS - 1, Math.floor((y / height) * MASK_ROWS));
    for (let x = 0; x < width; x += step) {
      const col = Math.min(MASK_COLS - 1, Math.floor((x / width) * MASK_COLS));
      const i = (y * width + x) * 4;
      const k = classifyPixel(data[i], data[i + 1], data[i + 2]);
      const cell = row * MASK_COLS + col;
      counts[cell][k] = (counts[cell][k] ?? 0) + 1;
      totals[cell]++;
    }
  }

  const cellCategory: (Category | null)[] = counts.map((c, i) => {
    let best: Category | null = null;
    let bestN = 0;
    for (const cat of CATEGORIES) {
      const n = c[cat] ?? 0;
      if (n > bestN) {
        bestN = n;
        best = cat;
      }
    }
    return best && totals[i] > 0 && bestN / totals[i] >= CELL_THRESHOLD ? best : null;
  });

  const cellW = width / MASK_COLS;
  const cellH = height / MASK_ROWS;
  const colorMasks: ColorMask[] = [];
  for (const cat of CATEGORIES) {
    let area = 0;
    let minC = Infinity, minR = Infinity, maxC = -1, maxR = -1;
    const grid: string[] = [];
    for (let r = 0; r < MASK_ROWS; r++) {
      let line = "";
      for (let c = 0; c < MASK_COLS; c++) {
        const on = cellCategory[r * MASK_COLS + c] === cat;
        line += on ? "1" : "0";
        if (on) {
          area++;
          minC = Math.min(minC, c); maxC = Math.max(maxC, c);
          minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        }
      }
      grid.push(line);
    }
    if (area === 0) continue;
    colorMasks.push({
      category: cat,
      grid,
      areaFraction: area / (MASK_COLS * MASK_ROWS),
      bbox: {
        x: Math.round(minC * cellW),
        y: Math.round(minR * cellH),
        w: Math.round((maxC - minC + 1) * cellW),
        h: Math.round((maxR - minR + 1) * cellH),
      },
    });
  }

  const layoutMap: string[] = [];
  for (let r = 0; r < MASK_ROWS; r++) {
    let line = "";
    for (let c = 0; c < MASK_COLS; c++) {
      const cat = cellCategory[r * MASK_COLS + c];
      line += cat ? CATEGORY_LETTER[cat] : ".";
    }
    layoutMap.push(line);
  }
  return { colorMasks, layoutMap };
}
