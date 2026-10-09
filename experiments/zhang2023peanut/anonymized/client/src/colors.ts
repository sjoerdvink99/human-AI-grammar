const PALETTE = ['#2f7ed8', '#e4572e', '#29a36a', '#a259d9', '#f2a541', '#17a2b8', '#d6336c', '#6c757d', '#8c6d1f', '#3d5a80'];

export function colorFor(label: string): string {
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export const fmtTime = (t: number) => {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};
