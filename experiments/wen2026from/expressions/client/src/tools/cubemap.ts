// [tool_1 translate] skybox_hdr_1 → skybox_cubemap_1 (deterministic resampling).
import { FACES, faceDirection, directionToEquirect, type Face } from './cubemapMath.ts';

export interface SkyboxCubemap {
  size: number;
  faces: Record<Face, HTMLCanvasElement>;
}

/** Rasterise model_5's SVG panorama to an equirectangular canvas (completes skybox_hdr). */
export async function svgToEquirectCanvas(svg: string, width = 2048, height = 1024): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('the generated panorama SVG could not be rendered'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function equirectToCubemap(equirect: HTMLCanvasElement, size = 512): SkyboxCubemap {
  const W = equirect.width;
  const H = equirect.height;
  const src = equirect.getContext('2d')!.getImageData(0, 0, W, H).data;
  const faces = {} as Record<Face, HTMLCanvasElement>;
  for (const face of FACES) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const out = ctx.createImageData(size, size);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const a = ((i + 0.5) / size) * 2 - 1;
        const b = ((j + 0.5) / size) * 2 - 1;
        const [x, y, z] = faceDirection(face, a, b);
        const [u, v] = directionToEquirect(x, y, z);
        // bilinear sample with horizontal wrap
        const fx = u * W - 0.5;
        const fy = Math.min(Math.max(v * H - 0.5, 0), H - 1);
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = fx - x0;
        const ty = fy - y0;
        const xa = ((x0 % W) + W) % W;
        const xb = (xa + 1) % W;
        const ya = y0;
        const yb = Math.min(y0 + 1, H - 1);
        const o = (j * size + i) * 4;
        for (let c = 0; c < 3; c++) {
          const p00 = src[(ya * W + xa) * 4 + c];
          const p10 = src[(ya * W + xb) * 4 + c];
          const p01 = src[(yb * W + xa) * 4 + c];
          const p11 = src[(yb * W + xb) * 4 + c];
          out.data[o + c] = (p00 * (1 - tx) + p10 * tx) * (1 - ty) + (p01 * (1 - tx) + p11 * tx) * ty;
        }
        out.data[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    faces[face] = canvas;
  }
  return { size, faces };
}
