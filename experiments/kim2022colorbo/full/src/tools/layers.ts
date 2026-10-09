// Process 4 — tool_2 decompose: a completed mandala -> layers_1* (five concentric rings); tool_2 select -> selected_layer_1
import { createImage, type RGBAImage } from '../image';
import type { CompletedMandala } from './colorize';
import type { Extraction } from './extract';

export const LAYER_COUNT = 5;

export interface Layer { index: number; r0: number; r1: number; image: RGBAImage; mask: Uint8Array; }

export function mandalaRadius(ex: Extraction): number {
  let R = 1;
  for (let p = 0; p < ex.labels.length; p++)
    if (ex.labels[p]) R = Math.max(R, Math.hypot((p % ex.width) - ex.center[0], ((p / ex.width) | 0) - ex.center[1]));
  return R + 2;
}

export function decomposeLayers(c: CompletedMandala, ex: Extraction, count = LAYER_COUNT): Layer[] {
  const R = mandalaRadius(ex);
  const { width: W, height: H, data } = c.image;
  const layers: Layer[] = Array.from({ length: count }, (_, i) => ({
    index: i, r0: (R * i) / count, r1: (R * (i + 1)) / count, image: createImage(W, H), mask: new Uint8Array(W * H),
  }));
  for (let p = 0; p < W * H; p++) {
    const r = Math.hypot((p % W) - ex.center[0], ((p / W) | 0) - ex.center[1]);
    const k = Math.floor((r / R) * count);
    if (k >= count) continue;
    const L = layers[k], o = p * 4;
    L.image.data[o] = data[o]; L.image.data[o + 1] = data[o + 1]; L.image.data[o + 2] = data[o + 2]; L.image.data[o + 3] = 255;
    L.mask[p] = 1;
  }
  return layers;
}

export function selectLayer(layers: Layer[], index: number): Layer {
  return layers[Math.max(0, Math.min(layers.length - 1, index))];
}
