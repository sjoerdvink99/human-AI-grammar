// Sequential colour scale (perceptually ordered, light-yellow → orange → deep red/purple) for concentration.
const STOPS: [number, number, number][] = [
  [255, 247, 188],
  [254, 196, 79],
  [236, 112, 20],
  [204, 40, 50],
  [110, 20, 90],
];

export function colorFor(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x));
  const f = x - i;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function cssColor(t: number, alpha = 1): string {
  const [r, g, b] = colorFor(t);
  return `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;
}

export function legendGradient(ctx: CanvasRenderingContext2D, x0: number, x1: number): CanvasGradient {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, cssColor(i / 10));
  return g;
}
