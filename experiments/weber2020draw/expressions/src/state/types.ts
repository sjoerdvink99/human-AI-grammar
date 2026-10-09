// Representations of the design, named after their identifiers (without version).

/** (damaged_image: artifact visual) — the input photo at working resolution, plus the full-resolution original for export. */
export interface DamagedImage {
  working: ImageData;
  original: HTMLCanvasElement | null;
  name: string;
}

/** (mask: selection spatial) — 1 marks a pixel the generator must synthesize (damaged / to re-synthesize). */
export interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
}

/** (restoration: artifact visual) — the generator output. */
export type Restoration = ImageData;

/** (paint_layer: artifact visual) — human colour strokes; alpha > 0 where painted. */
export type PaintLayer = ImageData;

/** (painted_image: artifact visual) — restoration with paint composited, plus per-pixel loss weights for training. */
export interface PaintedImage {
  image: ImageData;
  weights: Float32Array;
}

/** (export_choice: instruction categorical) */
export type ExportChoice = 'png-full' | 'png-working' | 'jpeg-full';

/** Summary of (generator: artifact numeric) shown in the UI. */
export interface GeneratorInfo {
  version: number;
  parameters: number;
  iterations: number;
  lossHistory: number[];
}

/** One round of the loop: the state the process returns to. */
export interface Round {
  id: number;
  origin: 'process 1: initial restoration' | 'process 2: paint guidance' | 'process 3: mask edit';
  restoration: Restoration;
  mask: Mask;
  generatorVersion: number;
  iterationsThisRound: number;
  finalLoss: number;
}

export function emptyMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) };
}

export function cloneMask(m: Mask): Mask {
  return { width: m.width, height: m.height, data: new Uint8Array(m.data) };
}

export function maskCoverage(m: Mask): number {
  let n = 0;
  for (let i = 0; i < m.data.length; i++) n += m.data[i];
  return n / m.data.length;
}
