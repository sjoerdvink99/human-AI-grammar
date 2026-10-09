const PALETTE = ["#2a6fdb", "#e0782b", "#2e9e5b", "#c23b6b", "#7a5bd6", "#a3842a", "#1b9aaa", "#6b6b6b"];

export function classColor(cls: string, classes: string[]): string {
  const i = classes.indexOf(cls);
  if (i >= 0) return PALETTE[i % PALETTE.length];
  let h = 0;
  for (const ch of cls) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
