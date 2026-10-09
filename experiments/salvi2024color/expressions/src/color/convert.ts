// Colour-space conversions: sRGB <-> linear RGB <-> XYZ (D65) <-> CIELAB <-> LCh,
// CIEDE2000 colour difference, and gamut mapping by chroma reduction.

export type RGB = [number, number, number]; // sRGB components in [0, 1]
export type Lab = [number, number, number]; // L in [0, 100], a/b roughly [-128, 128]
export type LCh = [number, number, number]; // h in degrees

const WHITE: [number, number, number] = [0.95047, 1.0, 1.08883];

export const srgbToLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
export const linearToSrgb = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

export function linearRgbToXyz([r, g, b]: RGB): [number, number, number] {
  return [
    0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    0.0193339 * r + 0.119192 * g + 0.9503041 * b,
  ];
}

export function xyzToLinearRgb([x, y, z]: [number, number, number]): RGB {
  return [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
}

const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

export function xyzToLab([x, y, z]: [number, number, number]): Lab {
  const f = (t: number) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
  const fx = f(x / WHITE[0]);
  const fy = f(y / WHITE[1]);
  const fz = f(z / WHITE[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToXyz([L, a, b]: Lab): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (f: number) => (f ** 3 > EPS ? f ** 3 : (116 * f - 16) / KAPPA);
  const yr = L > KAPPA * EPS ? fy ** 3 : L / KAPPA;
  return [inv(fx) * WHITE[0], yr * WHITE[1], inv(fz) * WHITE[2]];
}

/** Lab -> unclamped sRGB (components may fall outside [0,1] when out of gamut). */
export function labToRgbRaw(lab: Lab): RGB {
  const lin = xyzToLinearRgb(labToXyz(lab));
  return lin.map((c) => (c < 0 ? -linearToSrgb(-c) : linearToSrgb(c))) as RGB;
}

export function rgbToLab(rgb: RGB): Lab {
  return xyzToLab(linearRgbToXyz(rgb.map(srgbToLinear) as RGB));
}

export const labToLch = ([L, a, b]: Lab): LCh => {
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return [L, Math.hypot(a, b), h];
};
export const lchToLab = ([L, C, h]: LCh): Lab => {
  const r = (h * Math.PI) / 180;
  return [L, C * Math.cos(r), C * Math.sin(r)];
};

const GAMUT_TOL = 1e-4;
export const inGamut = (lab: Lab) =>
  labToRgbRaw(lab).every((c) => c >= -GAMUT_TOL && c <= 1 + GAMUT_TOL);

/** Map a Lab colour into sRGB by reducing chroma at constant L and hue. */
export function gamutMap(lab: Lab): Lab {
  const L = Math.min(100, Math.max(0, lab[0]));
  const clampedL: Lab = [L, lab[1], lab[2]];
  if (inGamut(clampedL)) return clampedL;
  const [, C, h] = labToLch(clampedL);
  let lo = 0;
  let hi = C;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(lchToLab([L, mid, h]))) lo = mid;
    else hi = mid;
  }
  return lchToLab([L, lo, h]);
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Lab -> displayable sRGB (gamut-mapped). */
export function labToRgb(lab: Lab): RGB {
  return labToRgbRaw(gamutMap(lab)).map(clamp01) as RGB;
}

export function rgbToHex(rgb: RGB): string {
  return (
    '#' +
    rgb
      .map((c) => Math.round(clamp01(c) * 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as RGB;
}

export const labToHex = (lab: Lab) => rgbToHex(labToRgb(lab));
export const hexToLab = (hex: string) => rgbToLab(hexToRgb(hex));

/** CIEDE2000 colour difference. */
export function deltaE2000(lab1: Lab, lab2: Lab): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (b: number, ap: number) => {
    if (b === 0 && ap === 0) return 0;
    const h = Math.atan2(b, ap) / rad;
    return h < 0 ? h + 360 : h;
  };
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * rad) / 2);
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360;
    hbp /= 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hbp - 30) * rad) +
    0.24 * Math.cos(2 * hbp * rad) +
    0.32 * Math.cos((3 * hbp + 6) * rad) -
    0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh),
  );
}
