// @ts-check
/** Patient phantom: skin surface, tissue stiffness, and internal structures. */

export const TISSUE_STIFFNESS = 800; // N/m
export const BODY = { xMin: -0.24, xMax: 0.24 };

/** Skin height above the table at x (m). @param {number} x */
export function surfaceZ(x) {
  const xc = Math.max(BODY.xMin, Math.min(BODY.xMax, x));
  return 0.05 + 0.03 * Math.exp(-((xc / 0.13) ** 2)) + 0.004 * Math.sin(xc * 40);
}

/** Outward unit normal of the skin at x. @param {number} x */
export function surfaceNormal(x) {
  const h = 1e-4;
  const slope = (surfaceZ(x + h) - surfaceZ(x - h)) / (2 * h);
  const n = Math.hypot(slope, 1);
  return { x: -slope / n, z: 1 / n };
}

/**
 * Internal structures (ellipses) in world coordinates.
 * echo: brightness of the interior; rim: brightness of the boundary; shadow: acoustic shadow below.
 * @type {{cx:number, cz:number, rx:number, rz:number, echo:number, rim:number, shadow?:boolean, name:string}[]}
 */
export const STRUCTURES = [
  { name: 'liver', cx: -0.06, cz: 0.035, rx: 0.09, rz: 0.03, echo: 0.55, rim: 0.8 },
  { name: 'vessel', cx: -0.03, cz: 0.045, rx: 0.007, rz: 0.006, echo: 0.02, rim: 0.9 },
  { name: 'vessel', cx: 0.02, cz: 0.03, rx: 0.009, rz: 0.008, echo: 0.02, rim: 0.9 },
  { name: 'kidney', cx: 0.08, cz: 0.032, rx: 0.035, rz: 0.017, echo: 0.3, rim: 0.95 },
  { name: 'cyst', cx: 0.075, cz: 0.034, rx: 0.008, rz: 0.006, echo: 0.0, rim: 0.7 },
  { name: 'rib', cx: -0.13, cz: 0.055, rx: 0.012, rz: 0.004, echo: 1.0, rim: 1.0, shadow: true },
  { name: 'rib', cx: 0.15, cz: 0.05, rx: 0.012, rz: 0.004, echo: 1.0, rim: 1.0, shadow: true },
];

/**
 * Echogenicity at a world point (without speckle).
 * @param {number} x @param {number} z
 * @returns {{echo:number, shadow:boolean, inside:boolean}}
 */
export function echoAt(x, z) {
  const sz = surfaceZ(x);
  if (z > sz || x < BODY.xMin || x > BODY.xMax || z < 0) return { echo: 0, shadow: false, inside: false };
  let echo = 0.32;
  if (sz - z < 0.004) echo = 0.75; // skin / fat interface
  else if (sz - z < 0.012) echo = 0.22; // subcutaneous fat
  let shadow = false;
  for (const s of STRUCTURES) {
    const r = ((x - s.cx) / s.rx) ** 2 + ((z - s.cz) / s.rz) ** 2;
    if (r <= 1) {
      echo = r > 0.8 ? s.rim : s.echo;
      if (s.shadow) shadow = true;
    }
  }
  return { echo, shadow, inside: true };
}
