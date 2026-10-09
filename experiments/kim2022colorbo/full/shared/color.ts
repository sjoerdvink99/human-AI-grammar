// Colour utilities shared by server and browser.
export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function hslToRgb(h: number, s: number, l: number): RGB {
  // h in [0,360), s,l in [0,1]
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

export function rgbToLab([r, g, b]: RGB): [number, number, number] {
  const lin = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: RGB, b: RGB): number {
  const A = rgbToLab(a), B = rgbToLab(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

export function luma([r, g, b]: RGB): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function chroma([r, g, b]: RGB): number {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

/** Fixed 64-colour vocabulary the colour embedding is learned over: 12 hues × 5 tones + 4 neutrals. */
export interface VocabColor { id: string; hex: string; }

export const HUE_NAMES = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'magenta'];
export const TONES: { name: string; s: number; l: number }[] = [
  { name: 'pastel', s: 0.6, l: 0.86 },
  { name: 'light', s: 0.7, l: 0.7 },
  { name: 'vivid', s: 0.85, l: 0.52 },
  { name: 'deep', s: 0.7, l: 0.36 },
  { name: 'dark', s: 0.5, l: 0.2 },
];

export function buildVocabulary(): VocabColor[] {
  const out: VocabColor[] = [];
  HUE_NAMES.forEach((hue, i) => {
    for (const t of TONES) out.push({ id: `${t.name}-${hue}`, hex: rgbToHex(hslToRgb(i * 30, t.s, t.l)) });
  });
  out.push({ id: 'cream', hex: '#f3ecdc' }, { id: 'silver', hex: '#bcbcbc' }, { id: 'gray', hex: '#6e6e6e' }, { id: 'charcoal', hex: '#262626' });
  return out;
}

export function nearestVocab(rgb: RGB, vocab: VocabColor[]): number {
  let best = 0, bd = Infinity;
  vocab.forEach((v, i) => {
    const d = deltaE(rgb, hexToRgb(v.hex));
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}
