import type { GeneratorInfo } from '../state/types';
import { tfjsGeneratorProvider } from './dip';

/** Opaque handle on (generator: artifact numeric). */
export interface GeneratorHandle {
  readonly width: number;
  readonly height: number;
  info(): GeneratorInfo;
}

export interface TrainProgress {
  iteration: number;
  total: number;
  loss: number;
  /** Intermediate translate() output, emitted every few iterations for live preview. */
  preview?: ImageData;
}

export interface TrainRequest {
  /** Image whose trusted pixels the generator must reproduce. */
  target: ImageData;
  /** Per-pixel loss weight in [0, 1]; 0 = pixel to synthesize. */
  weights: Float32Array;
  iterations: number;
  onProgress?: (p: TrainProgress) => void;
  signal?: AbortSignal;
}

/**
 * The single seam between the application and the model.
 * Every [model train] and [model translate] in the design goes through this interface,
 * so the provider can be swapped (e.g. for a server-side PyTorch implementation).
 */
export interface GeneratorProvider {
  name: string;
  /** Creates generator_0 (random weights) for an image size. */
  create(width: number, height: number): Promise<GeneratorHandle>;
  /** [model train] — updates the generator in place: generator_n → generator_n+1. */
  train(g: GeneratorHandle, req: TrainRequest): Promise<GeneratorInfo>;
  /** [model translate] — generator → restoration (deterministic forward pass). */
  translate(g: GeneratorHandle): Promise<ImageData>;
  /** Weight snapshots, so earlier rounds can be reverted to. */
  snapshot(g: GeneratorHandle): unknown;
  restore(g: GeneratorHandle, snap: unknown, info: GeneratorInfo): void;
  disposeSnapshot(snap: unknown): void;
}

export function getProvider(): GeneratorProvider {
  return tfjsGeneratorProvider;
}
