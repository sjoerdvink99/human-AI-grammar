// tool_3 execute — deterministic flood simulation for one job (r6 → r8).
import type { MemberParams, Region } from './types.ts';

export interface SimInput {
  N: number;
  heights: ArrayLike<number>; // 0..1
  regions: Region[];
  params: MemberParams;
}

export interface SimOutput {
  area: number[];
  volume: number[];
  maxDepth: number[];
  frames: Float32Array; // frameCount × N*N
  frameCount: number;
}

/** Called after every step; return false to abort. */
export type StepHook = (step: number, total: number) => boolean | void;

export function simulate(input: SimInput, hook?: StepHook): SimOutput | null {
  const { N, heights, regions, params } = input;
  const size = N * N;
  const H = new Float32Array(size);
  for (let i = 0; i < size; i++) H[i] = heights[i] * params.relief;
  const sourceCells: number[] = [];
  for (const r of regions) {
    for (let y = Math.max(0, r.y0); y < Math.min(N, r.y1); y++)
      for (let x = Math.max(0, r.x0); x < Math.min(N, r.x1); x++) {
        const i = y * N + x;
        if (r.kind === 'barrier') H[i] += params.barrierHeight;
        else sourceCells.push(i);
      }
  }
  const W = new Float32Array(size);
  const delta = new Float32Array(size);
  const frameCount = Math.floor(params.steps / params.saveEvery);
  const frames = new Float32Array(frameCount * size);
  const area: number[] = [];
  const volume: number[] = [];
  const maxDepth: number[] = [];
  const k = Math.min(0.25, Math.max(0, params.flowRate));
  const nb = [-1, 1, -N, N];

  for (let t = 0; t < params.steps; t++) {
    for (const i of sourceCells) W[i] += params.inflowRate;
    if (params.rainRate > 0) for (let i = 0; i < size; i++) W[i] += params.rainRate;

    delta.fill(0);
    for (let i = 0; i < size; i++) {
      const w = W[i];
      if (w <= 0) continue;
      const x = i % N;
      const y = (i / N) | 0;
      const s = H[i] + w;
      const out = [0, 0, 0, 0];
      let edgeOut = 0;
      let total = 0;
      for (let d = 0; d < 4; d++) {
        const inside = d === 0 ? x > 0 : d === 1 ? x < N - 1 : d === 2 ? y > 0 : y < N - 1;
        if (!inside) {
          // open boundary: water leaves as if the neighbour were dry ground at the same height
          edgeOut += k * w;
          continue;
        }
        const j = i + nb[d];
        const diff = s - (H[j] + W[j]);
        if (diff > 0) {
          out[d] = k * diff;
          total += out[d];
        }
      }
      total += edgeOut;
      if (total <= 0) continue;
      const scale = total > w ? w / total : 1;
      for (let d = 0; d < 4; d++) {
        if (out[d] > 0) {
          const f = out[d] * scale;
          delta[i] -= f;
          delta[i + nb[d]] += f;
        }
      }
      delta[i] -= edgeOut * scale;
    }
    let vol = 0;
    let flooded = 0;
    let mx = 0;
    for (let i = 0; i < size; i++) {
      let w = W[i] + delta[i] - params.infiltration;
      if (w < 0) w = 0;
      W[i] = w;
      vol += w;
      if (w > params.floodThreshold) flooded++;
      if (w > mx) mx = w;
    }
    area.push(flooded / size);
    volume.push(vol);
    maxDepth.push(mx);
    if ((t + 1) % params.saveEvery === 0) {
      const f = (t + 1) / params.saveEvery - 1;
      if (f < frameCount) frames.set(W, f * size);
    }
    if (hook && hook(t + 1, params.steps) === false) return null;
  }
  return { area, volume, maxDepth, frames, frameCount };
}

/** Deterministic RNG (mulberry32) used to sample member parameters. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(r: () => number): number {
  const u = Math.max(1e-9, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
