import type { Box } from '../../shared/types.js';

export const clamp01 = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
};

/** Accepts {x,y,w,h} or [x,y,w,h]; values in [0,1]; returns null when the box is degenerate. */
export function toBox(raw: unknown): Box | null {
  let x: unknown, y: unknown, w: unknown, h: unknown;
  if (Array.isArray(raw)) [x, y, w, h] = raw;
  else if (raw && typeof raw === 'object') ({ x, y, w, h } = raw as Record<string, unknown>);
  else return null;
  const nums = [x, y, w, h].map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  // Tolerate percentages.
  const scaled = nums.some((n) => n > 1.5) ? nums.map((n) => n / 100) : nums;
  const bx = clamp01(scaled[0]);
  const by = clamp01(scaled[1]);
  const bw = Math.min(clamp01(scaled[2]), 1 - bx);
  const bh = Math.min(clamp01(scaled[3]), 1 - by);
  if (bw < 0.01 || bh < 0.01) return null;
  return { x: bx, y: by, w: bw, h: bh };
}

/** Map a free-text label onto the closest vocabulary entry, or null when none matches. */
export function matchVocabulary(label: unknown, vocabulary: string[]): string | null {
  if (typeof label !== 'string') return null;
  const l = label.trim().toLowerCase();
  const exact = vocabulary.find((v) => v.toLowerCase() === l);
  if (exact) return exact;
  const partial = vocabulary.find((v) => l.includes(v.toLowerCase()) || v.toLowerCase().includes(l));
  return partial ?? null;
}
