import type { Grid, VaeWeights } from "./types.ts";
import { boxBlur, resample, sobel, mse } from "./grid.ts";
import { HEIGHTFIELD_SIZE } from "./types.ts";

/**
 * modified_vae_1 (artifact formal): the specification of the image→heightfield model.
 * It is shown (and editable) in the Train tab and is given verbatim to the model during training.
 * The decoder below is the parametric head whose weights (vae_weights) training fits;
 * code uses it to score the fit of proposed weights on the training pairs.
 */
export const DEFAULT_MODIFIED_VAE = `# Modified VAE: texture image -> tactile heightfield
# Encoder: texture image -> luminance L (24x24) + mean colour
# Latent: tactile structure of the texture (what a fingertip would feel)
# Decoder head (parametric, trained):
#   B     = box_blur(L, blur_radius)
#   E     = sobel_magnitude(L)            # edges, normalised 0..1
#   raw   = w_lum*(L-0.5) + w_edge*E + w_local*(L-B)
#   H     = clamp(0.5 + bias + contrast*raw, 0, 1) ^ gamma
# Output: 32x32 tileable heightfield, 0 = low (recessed), 1 = high (raised)
# Weight ranges:
#   w_lum [-2,2]  w_edge [-2,2]  w_local [-3,3]
#   blur_radius [0,4]  contrast [0.2,4]  bias [-0.5,0.5]  gamma [0.3,3]
`;

export const WEIGHT_RANGES: Record<string, [number, number]> = {
  w_lum: [-2, 2],
  w_edge: [-2, 2],
  w_local: [-3, 3],
  blur_radius: [0, 4],
  contrast: [0.2, 4],
  bias: [-0.5, 0.5],
  gamma: [0.3, 3],
};

export type DecoderParams = Pick<VaeWeights, "w_lum" | "w_edge" | "w_local" | "blur_radius" | "contrast" | "bias" | "gamma">;

export function clampWeights(w: Record<string, unknown>): DecoderParams {
  const out: Record<string, number> = {};
  for (const [k, [lo, hi]] of Object.entries(WEIGHT_RANGES)) {
    const v = Number(w[k]);
    if (!Number.isFinite(v)) throw new Error(`weight ${k} is not a number`);
    out[k] = Math.min(hi, Math.max(lo, v));
  }
  return out as unknown as DecoderParams;
}

export function decode(lum: Grid, p: DecoderParams): Grid {
  const L = resample(lum, HEIGHTFIELD_SIZE);
  const B = boxBlur(L, p.blur_radius);
  const E = sobel(L);
  const data = L.data.map((l, i) => {
    const raw = p.w_lum * (l - 0.5) + p.w_edge * E.data[i] + p.w_local * (l - B.data[i]);
    const h = Math.min(1, Math.max(0, 0.5 + p.bias + p.contrast * raw));
    return Math.pow(h, p.gamma);
  });
  return { size: HEIGHTFIELD_SIZE, data };
}

export function decoderLoss(pairs: { texture: Grid; height: Grid }[], p: DecoderParams): number {
  if (!pairs.length) return NaN;
  return pairs.reduce((s, pr) => s + mse(decode(pr.texture, p), pr.height), 0) / pairs.length;
}
