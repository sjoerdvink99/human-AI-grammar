// Simulated site the robot (tool_3) operates in: walls/obstacles and a hidden gas-concentration field.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Source {
  x: number;
  y: number;
  strength: number; // ppm at centre
  spread: number; // metres (gaussian sigma)
}

export interface World {
  width: number;
  height: number;
  obstacles: Rect[];
  sources: Source[];
  /** true sensor model: raw = ppm / trueGain + trueOffset + noise */
  trueGain: number;
  trueOffset: number;
  noiseCounts: number;
  spikeProbability: number;
}

export function createWorld(): World {
  return {
    width: 60,
    height: 40,
    obstacles: [
      // outer walls are implicit (bounds); interior walls and equipment
      { x: 18, y: 0, w: 1, h: 15 },
      { x: 18, y: 22, w: 1, h: 18 },
      { x: 38, y: 10, w: 1, h: 30 },
      { x: 26, y: 6, w: 6, h: 4 },
      { x: 46, y: 4, w: 8, h: 3 },
      { x: 6, y: 28, w: 6, h: 5 },
      { x: 44, y: 24, w: 4, h: 8 },
    ],
    sources: [
      { x: 30, y: 30, strength: 120, spread: 5 },
      { x: 52, y: 14, strength: 70, spread: 4 },
      { x: 9, y: 10, strength: 25, spread: 7 },
    ],
    trueGain: 0.5,
    trueOffset: 100,
    noiseCounts: 4,
    spikeProbability: 0.03,
  };
}

/** Ground-truth concentration (ppm) at a point — hidden from the UI, used only by the simulated sensor. */
export function trueConcentration(world: World, x: number, y: number): number {
  let c = 2; // background
  for (const s of world.sources) {
    const d2 = (x - s.x) ** 2 + (y - s.y) ** 2;
    c += s.strength * Math.exp(-d2 / (2 * s.spread * s.spread));
  }
  return c;
}

export function isBlocked(world: World, x: number, y: number, radius = 0): boolean {
  if (x < radius || y < radius || x > world.width - radius || y > world.height - radius) return true;
  for (const o of world.obstacles) {
    if (x > o.x - radius && x < o.x + o.w + radius && y > o.y - radius && y < o.y + o.h + radius) return true;
  }
  return false;
}

/** Deterministic PRNG so tests and runs are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
