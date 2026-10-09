// Bundled synthetic sample dataset (r1) with a few seed labels.
import type { Dataset } from "./types.ts";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

export function sampleDataset(): Dataset {
  const rand = rng(42);
  const gauss = () => {
    const u = Math.max(rand(), 1e-9), v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const features = ["temperature", "vibration", "pressure", "current", "noise_db"];
  const classes: Record<string, number[]> = {
    // means per feature
    normal: [60, 2.0, 100, 10, 55],
    bearing_fault: [66, 5.5, 98, 11, 68],
    overheating: [85, 2.6, 106, 14, 57],
  };
  const sd = [5, 0.8, 4, 1.2, 4];
  const rows: Dataset["rows"] = [];
  const counts: Record<string, number> = { normal: 90, bearing_fault: 45, overheating: 45 };
  let i = 0;
  for (const [c, n] of Object.entries(counts))
    for (let k = 0; k < n; k++) {
      const values: Record<string, number> = {};
      features.forEach((f, j) => (values[f] = Math.round((classes[c][j] + gauss() * sd[j]) * 100) / 100));
      rows.push({ id: `m${String(++i).padStart(3, "0")}`, values, label: k < 2 ? c : null });
    }
  // shuffle so ids don't reveal classes
  for (let k = rows.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1));
    [rows[k], rows[j]] = [rows[j], rows[k]];
  }
  rows.forEach((r, k) => (r.id = `m${String(k + 1).padStart(3, "0")}`));
  return { name: "machine-sensors (synthetic)", features, rows };
}
