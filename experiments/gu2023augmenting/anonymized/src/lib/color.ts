// Sequential single-hue ramp (pale yellow -> deep orange-red) for priority values in [0,1].
const STOPS: [number, number, number][] = [
  [255, 245, 214],
  [253, 190, 110],
  [240, 110, 40],
  [190, 40, 20],
];

export function heatColor(v: number, alpha = 1) {
  const t = Math.min(1, Math.max(0, v)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(t));
  const f = t - i;
  const c = STOPS[i].map((a, k) => Math.round(a + (STOPS[i + 1][k] - a) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}
