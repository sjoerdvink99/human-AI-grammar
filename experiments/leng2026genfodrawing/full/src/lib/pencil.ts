// model_5 translate: reference_image → pencil_sketch.
// Stand-in for a U-Net image-to-image style-transfer model (none is available locally):
// grayscale → inverted blur → colour dodge (classic pencil effect), combined with Sobel edge
// strokes and paper grain. Swap pencilSketch() for a real model without touching callers.
import { makeCanvas, rasterizeSvg } from './canvas.ts';

export interface PencilOptions {
  blur: number; // px, controls shading softness
  edgeStrength: number; // 0..2
  grain: number; // 0..1
}

export const DEFAULT_PENCIL: PencilOptions = { blur: 8, edgeStrength: 1, grain: 0.35 };

/** Pure pixel pipeline on RGBA data (exported for tests). */
export function pencilPixels(
  src: Uint8ClampedArray,
  blurredInv: Uint8ClampedArray,
  W: number,
  H: number,
  o: PencilOptions,
  rand: () => number = Math.random,
): Uint8ClampedArray {
  const gray = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = 0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2];
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // Colour dodge of gray with blurred inverted gray.
      const bi = blurredInv[i * 4];
      const dodge = bi >= 255 ? 255 : Math.min(255, (gray[i] * 255) / (255 - bi));
      // Sobel edges.
      let gx = 0, gy = 0;
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1) {
        const g = (dx: number, dy: number) => gray[(y + dy) * W + (x + dx)];
        gx = -g(-1, -1) - 2 * g(-1, 0) - g(-1, 1) + g(1, -1) + 2 * g(1, 0) + g(1, 1);
        gy = -g(-1, -1) - 2 * g(0, -1) - g(1, -1) + g(-1, 1) + 2 * g(0, 1) + g(1, 1);
      }
      const edge = Math.min(255, Math.hypot(gx, gy) * 0.5 * o.edgeStrength);
      // Light tonal shading from the original luminance so flat fills read as hatching tone.
      const tone = 255 - (255 - gray[i]) * 0.25;
      let v = Math.min(dodge, tone) - edge;
      if (v < 250) v += (rand() - 0.5) * 40 * o.grain;
      v = Math.max(0, Math.min(255, v));
      out[i * 4] = v;
      out[i * 4 + 1] = v;
      out[i * 4 + 2] = v;
      out[i * 4 + 3] = 255;
    }
  return out;
}

export async function pencilSketch(reference_image_svg: string, o: PencilOptions = DEFAULT_PENCIL): Promise<string> {
  const base = await rasterizeSvg(reference_image_svg);
  const W = base.width, H = base.height;
  const src = base.getContext('2d')!.getImageData(0, 0, W, H).data;
  // Inverted grayscale, blurred via canvas filter.
  const [inv, ictx] = makeCanvas(W, H);
  ictx.filter = 'grayscale(1) invert(1)';
  ictx.drawImage(base, 0, 0);
  const [blur, bctx] = makeCanvas(W, H);
  bctx.filter = `blur(${o.blur}px)`;
  bctx.drawImage(inv, 0, 0);
  const blurredInv = bctx.getImageData(0, 0, W, H).data;
  const px = pencilPixels(src, blurredInv, W, H, o);
  const [out, octx] = makeCanvas(W, H);
  octx.putImageData(new ImageData(new Uint8ClampedArray(px), W, H), 0, 0);
  return out.toDataURL('image/png');
}
