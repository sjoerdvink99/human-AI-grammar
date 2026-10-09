import type { Asset, AssetPart, Category } from "./types";

// r1 / r19: the furniture asset library. Geometry only; names and descriptive
// labels (r3) are produced by model_1 in process 1 from the rendered thumbnails (r2).

const R = (x: number, y: number, w: number, d: number, z: number, h: number, color: string, radius = 2): AssetPart => ({
  shape: "rect", x, y, w, d, z, h, color, radius,
});
const E = (x: number, y: number, w: number, d: number, z: number, h: number, color: string): AssetPart => ({
  shape: "ellipse", x, y, w, d, z, h, color,
});

function sofa(w: number, d: number, body: string, cushion: string, legs = "#3b2f2a", seats = 3): AssetPart[] {
  const arm = 18;
  const back = 20;
  const parts: AssetPart[] = [
    R(0, 0, w, d, 12, 30, body, 6),
    R(0, -d / 2 + back / 2, w, back, 12, 70, body, 6),
    R(-w / 2 + arm / 2, 0, arm, d, 12, 52, body, 6),
    R(w / 2 - arm / 2, 0, arm, d, 12, 52, body, 6),
  ];
  const inner = w - 2 * arm;
  const cw = inner / seats;
  for (let i = 0; i < seats; i++) {
    parts.push(R(-inner / 2 + cw * (i + 0.5), back / 2, cw - 4, d - back - 4, 42, 10, cushion, 5));
  }
  parts.push(R(-w / 2 + 6, -d / 2 + 6, 6, 6, 0, 12, legs), R(w / 2 - 6, d / 2 - 6, 6, 6, 0, 12, legs));
  return parts;
}

function chair(w: number, d: number, seat: string, frame: string, backH = 85): AssetPart[] {
  return [
    R(-w / 2 + 3, -d / 2 + 3, 4, 4, 0, 45, frame, 1),
    R(w / 2 - 3, -d / 2 + 3, 4, 4, 0, 45, frame, 1),
    R(-w / 2 + 3, d / 2 - 3, 4, 4, 0, 45, frame, 1),
    R(w / 2 - 3, d / 2 - 3, 4, 4, 0, 45, frame, 1),
    R(0, 0, w, d, 42, 6, seat, 4),
    R(0, -d / 2 + 3, w, 5, 48, backH - 48, frame, 2),
  ];
}

function armchair(w: number, d: number, body: string, cushion: string): AssetPart[] {
  return sofa(w, d, body, cushion, "#2b2420", 1);
}

function table(w: number, d: number, top: string, leg: string, h: number, round = false): AssetPart[] {
  const parts: AssetPart[] = round
    ? [E(0, 0, 12, 12, 0, h - 4, leg), E(0, 0, w * 0.5, d * 0.5, 0, 3, leg), E(0, 0, w, d, h - 4, 4, top)]
    : [
        R(-w / 2 + 5, -d / 2 + 5, 5, 5, 0, h - 4, leg, 1),
        R(w / 2 - 5, -d / 2 + 5, 5, 5, 0, h - 4, leg, 1),
        R(-w / 2 + 5, d / 2 - 5, 5, 5, 0, h - 4, leg, 1),
        R(w / 2 - 5, d / 2 - 5, 5, 5, 0, h - 4, leg, 1),
        R(0, 0, w, d, h - 4, 4, top, 3),
      ];
  return parts;
}

function shelf(w: number, d: number, h: number, wood: string, books: string[]): AssetPart[] {
  const parts: AssetPart[] = [R(0, 0, w, d, 0, h, wood, 1)];
  const rows = Math.max(2, Math.round(h / 40));
  for (let r = 0; r < rows; r++) {
    const z = 4 + (r * (h - 8)) / rows;
    let x = -w / 2 + 4;
    let i = 0;
    while (x < w / 2 - 10) {
      const bw = 4 + ((r * 7 + i * 3) % 5);
      parts.push(R(x + bw / 2, 0, bw, d - 6, z, 22 + ((i * 5) % 9), books[(r + i) % books.length], 0));
      x += bw + 1;
      i++;
    }
  }
  return parts;
}

function cabinet(w: number, d: number, h: number, body: string, handle: string, doors = 2): AssetPart[] {
  const parts: AssetPart[] = [R(0, 0, w, d, 8, h - 8, body, 2), R(0, 0, w - 6, d - 6, 0, 8, "#2a2a2a", 1)];
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + (w / doors) * (i + 0.5);
    parts.push(R(x, d / 2 - 1, 8, 2, h * 0.6, 2, handle, 1));
  }
  return parts;
}

function bed(w: number, d: number, frame: string, sheet: string, pillow: string, throwC: string): AssetPart[] {
  const pillows = w > 120 ? 2 : 1;
  const parts: AssetPart[] = [
    R(0, 0, w, d, 0, 30, frame, 4),
    R(0, -d / 2 + 5, w, 10, 0, 100, frame, 3),
    R(0, 5, w - 6, d - 16, 30, 22, sheet, 6),
    R(0, d / 4, w - 4, d / 2 - 10, 50, 4, throwC, 4),
  ];
  for (let i = 0; i < pillows; i++) {
    const pw = (w - 20) / pillows;
    parts.push(R(-w / 2 + 10 + pw * (i + 0.5), -d / 2 + 28, pw - 6, 28, 52, 12, pillow, 8));
  }
  return parts;
}

function lamp(base: string, shade: string, h: number, shadeD: number): AssetPart[] {
  return [E(0, 0, shadeD * 0.6, shadeD * 0.6, 0, 3, base), E(0, 0, 4, 4, 3, h - 30, base), E(0, 0, shadeD, shadeD, h - 30, 30, shade)];
}

function rug(w: number, d: number, field: string, border: string, round = false): AssetPart[] {
  if (round) return [E(0, 0, w, d, 0, 1, border), E(0, 0, w - 16, d - 16, 0.5, 1, field)];
  return [R(0, 0, w, d, 0, 1, border, 0), R(0, 0, w - 16, d - 16, 0.5, 1, field, 0)];
}

function plant(pot: string, leaf: string, h: number, spread: number): AssetPart[] {
  return [
    E(0, 0, spread * 0.45, spread * 0.45, 0, h * 0.3, pot),
    E(-spread * 0.15, -spread * 0.1, spread * 0.6, spread * 0.6, h * 0.3, h * 0.5, leaf),
    E(spread * 0.18, spread * 0.12, spread * 0.55, spread * 0.55, h * 0.45, h * 0.55, leaf),
    E(0, 0, spread * 0.4, spread * 0.4, h * 0.6, h * 0.4, leaf),
  ];
}

function a(id: string, category: Category, w: number, d: number, parts: AssetPart[]): Asset {
  const h = Math.round(Math.max(...parts.map((p) => p.z + p.h)));
  return { id, category, w, d, h, parts };
}

export const ASSETS: Asset[] = [
  a("A01", "seating", 220, 90, sofa(220, 90, "#7a8b99", "#93a4b3")),
  a("A02", "seating", 190, 85, sofa(190, 85, "#c9b79c", "#ddd0b8", "#6b4f35", 2)),
  a("A03", "seating", 240, 95, sofa(240, 95, "#2f4f3a", "#3e6a4d", "#c9a227")),
  a("A04", "seating", 85, 85, armchair(85, 85, "#b5562f", "#c96a42")),
  a("A05", "seating", 80, 80, armchair(80, 80, "#d8d4cc", "#ebe8e1")),
  a("A06", "seating", 45, 50, chair(45, 50, "#8a5a3b", "#6b4428")),
  a("A07", "seating", 48, 52, chair(48, 52, "#e5e5e5", "#1f1f1f", 80)),
  a("A08", "seating", 42, 42, [E(0, 0, 42, 42, 0, 45, "#d9a441")]),
  a("A09", "tables", 120, 60, table(120, 60, "#8a5a3b", "#5c3b25", 42)),
  a("A10", "tables", 90, 90, table(90, 90, "#f2f2f0", "#c0c0c0", 40, true)),
  a("A11", "tables", 180, 90, table(180, 90, "#a0714f", "#4a3020", 75)),
  a("A12", "tables", 110, 110, table(110, 110, "#ffffff", "#222222", 75, true)),
  a("A13", "tables", 50, 50, table(50, 50, "#3a3a3a", "#c9a227", 55, true)),
  a("A14", "tables", 140, 70, [...table(140, 70, "#d7c2a3", "#333333", 75), R(-40, -15, 50, 30, 75, 2, "#444444", 1)]),
  a("A15", "storage", 100, 35, shelf(100, 35, 200, "#9b6b43", ["#c0392b", "#2c3e50", "#e6c35c", "#7f8c8d", "#27ae60"])),
  a("A16", "storage", 80, 30, shelf(80, 30, 120, "#f4f1ea", ["#5d6d7e", "#a3b18a", "#e8a87c"])),
  a("A17", "storage", 180, 45, cabinet(180, 45, 55, "#5b4636", "#c9a227", 3)),
  a("A18", "storage", 160, 40, cabinet(160, 40, 50, "#ececec", "#333333", 4)),
  a("A19", "storage", 100, 60, cabinet(100, 60, 200, "#cdb79e", "#555555", 2)),
  a("A20", "storage", 45, 40, cabinet(45, 40, 55, "#7a5c45", "#d4af37", 1)),
  a("A21", "beds", 160, 205, bed(160, 205, "#7a5c45", "#f5f3ee", "#ffffff", "#5b7f95")),
  a("A22", "beds", 90, 200, bed(90, 200, "#e8e2d6", "#ffffff", "#f0f0f0", "#d98c5f")),
  a("A23", "beds", 180, 210, bed(180, 210, "#3b3b3b", "#dcdcdc", "#eeeeee", "#8e6c8a")),
  a("A24", "lighting", 40, 40, lamp("#2b2b2b", "#f3e6c4", 160, 40)),
  a("A25", "lighting", 30, 30, lamp("#c9a227", "#ffffff", 55, 30)),
  a("A26", "lighting", 50, 50, lamp("#7f8c8d", "#e67e22", 175, 50)),
  a("A27", "rugs", 200, 140, rug(200, 140, "#c9b28f", "#7d5a3c")),
  a("A28", "rugs", 160, 160, rug(160, 160, "#5b7f95", "#e8e2d6", true)),
  a("A29", "rugs", 240, 170, rug(240, 170, "#e9e4da", "#2f4f3a")),
  a("A30", "plants", 50, 50, plant("#b5562f", "#3d7a3d", 150, 60)),
  a("A31", "plants", 30, 30, plant("#e8e2d6", "#6aa84f", 45, 32)),
  a("A32", "plants", 70, 70, plant("#2b2b2b", "#2e6b4f", 190, 80)),
  a("A33", "decor", 100, 8, [R(0, 0, 100, 8, 60, 70, "#c9a227", 1), R(0, 0, 92, 4, 64, 62, "#d6e4ea", 0)]),
  a("A34", "decor", 60, 30, [R(0, 0, 60, 30, 0, 90, "#4a3020", 2), E(0, 0, 18, 18, 90, 30, "#2c3e50")]),
  a("A35", "decor", 140, 12, [R(0, 0, 140, 12, 40, 80, "#111111", 1), R(0, 4, 140, 4, 42, 76, "#1d2733", 0)]),
];

export const ASSET_BY_ID: Record<string, Asset> = Object.fromEntries(ASSETS.map((x) => [x.id, x]));
