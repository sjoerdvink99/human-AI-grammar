// domain_map: a procedural, deterministic terrain over a fictional region.
// elevation(lon, lat) is continuous so any domain grid can sample it.

export const WORLD = { lon0: -10, lon1: 30, lat0: 35, lat1: 60 };

function hash(ix, iy, seed = 1337) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x, y, seed, octaves = 5) {
  let v = 0, amp = 0.5, f = 1;
  for (let o = 0; o < octaves; o++) { v += amp * valueNoise(x * f, y * f, seed + o); amp *= 0.5; f *= 2; }
  return v;
}

/** Elevation in metres; negative values are sea. */
export function elevation(lon, lat) {
  const x = (lon - WORLD.lon0) / 6, y = (lat - WORLD.lat0) / 6;
  let h = fbm(x, y, 7) - 0.47;
  // open sea towards the south-west, land mass towards the north-east
  h += 0.18 * ((lon - WORLD.lon0) / (WORLD.lon1 - WORLD.lon0) - 0.35) + 0.12 * ((lat - WORLD.lat0) / (WORLD.lat1 - WORLD.lat0) - 0.4);
  // a mountain ridge
  const ridge = Math.exp(-(((lat - 46) - 0.25 * (lon - 10)) ** 2) / 2.5) * Math.exp(-((lon - 10) ** 2) / 120);
  h += 0.35 * ridge * fbm(x * 2, y * 2, 21, 3);
  return h < 0 ? h * 3000 : h * 5200;
}

/** Sample elevation on a regular grid over a bbox. Row 0 = southern edge. */
export function elevationGrid(bbox, nx, ny) {
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const lat = bbox.lat0 + (j + 0.5) * (bbox.lat1 - bbox.lat0) / ny;
    for (let i = 0; i < nx; i++) {
      const lon = bbox.lon0 + (i + 0.5) * (bbox.lon1 - bbox.lon0) / nx;
      out[j * nx + i] = elevation(lon, lat);
    }
  }
  return out;
}

export function basemap(nx = 240, ny = 150) {
  return { bbox: WORLD, nx, ny, elevation: Array.from(elevationGrid(WORLD, nx, ny), (v) => Math.round(v)) };
}
