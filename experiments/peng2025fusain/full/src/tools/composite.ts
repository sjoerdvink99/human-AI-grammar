/** Rasterising model output and enforcing the local-generation constraint. */
import { CANVAS_SIZE } from '../types';
import { loadImage, makeCanvas } from '../canvas/images';

/** Render the model's SVG to a 512×512 PNG data URL. */
export async function svgToPng(svg: string): Promise<string> {
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = await loadImage(url);
  const [c, ctx] = makeCanvas(CANVAS_SIZE, CANVAS_SIZE);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  ctx.drawImage(img, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
  return c.toDataURL('image/png');
}

/**
 * Process 8: "generates new content only within the selected areas while preserving the rest".
 * Enforced deterministically: generated pixels are kept only where the mask is white
 * (slightly feathered), the original canvas everywhere else.
 */
export async function compositeInMask(originalPng: string, generatedPng: string, maskPng: string): Promise<string> {
  const [orig, gen, mask] = await Promise.all([loadImage(originalPng), loadImage(generatedPng), loadImage(maskPng)]);
  const [mc, mctx] = makeCanvas(CANVAS_SIZE, CANVAS_SIZE);
  mctx.filter = 'blur(3px)';
  mctx.drawImage(mask, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
  mctx.filter = 'none';
  const md = mctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  for (let i = 0; i < md.data.length; i += 4) {
    md.data[i + 3] = md.data[i]; // luminance -> alpha
  }
  mctx.putImageData(md, 0, 0);
  mctx.globalCompositeOperation = 'source-in';
  mctx.drawImage(gen, 0, 0, CANVAS_SIZE, CANVAS_SIZE);

  const [out, octx] = makeCanvas(CANVAS_SIZE, CANVAS_SIZE);
  octx.drawImage(orig, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
  octx.drawImage(mc, 0, 0);
  return out.toDataURL('image/png');
}
