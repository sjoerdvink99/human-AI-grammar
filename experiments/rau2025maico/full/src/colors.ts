import * as d3 from 'd3';

export const CATEGORICAL = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#ff9da7', '#9c755f', '#bab0ac', '#2f4b7c', '#a05195'];
export const VOICE_COLORS = ['#2f6db5', '#d9622b', '#3c9a4e', '#a54ba0'];

export type ColorScale = {
  kind: 'categorical' | 'sequential';
  color: (v: string | number) => string;
  domain: (string | number)[];
  label: string;
};

export function categoricalScale(values: (string | number)[], label: string): ColorScale {
  const domain = [...new Set(values)].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))));
  const idx = new Map(domain.map((d, i) => [d, i]));
  return {
    kind: 'categorical',
    domain,
    label,
    color: (v) => CATEGORICAL[(idx.get(v) ?? 0) % CATEGORICAL.length],
  };
}

export function sequentialScale(values: number[], label: string): ColorScale {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const s = d3.scaleSequential(d3.interpolateViridis).domain([lo, hi === lo ? lo + 1 : hi]);
  return { kind: 'sequential', domain: [lo, hi], label, color: (v) => s(Number(v)) };
}
