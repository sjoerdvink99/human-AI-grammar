import { Box, Mask, Raster } from '../shared/types';

export function rasterFromCanvas(c: HTMLCanvasElement): Raster {
  const img = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  return { width: img.width, height: img.height, data: img.data };
}

export function drawRaster(c: HTMLCanvasElement, r: Raster) {
  c.width = r.width;
  c.height = r.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
}

export function drawMask(c: HTMLCanvasElement, m: Mask, ink = [30, 30, 30], paper = [255, 255, 255]) {
  c.width = m.width;
  c.height = m.height;
  const img = new ImageData(m.width, m.height);
  for (let p = 0; p < m.data.length; p++) {
    const col = m.data[p] ? ink : paper;
    img.data.set([col[0], col[1], col[2], 255], p * 4);
  }
  c.getContext('2d')!.putImageData(img, 0, 0);
}

export function strokeBoxes(c: HTMLCanvasElement, boxes: Box[], color: string, labels?: string[]) {
  const ctx = c.getContext('2d')!;
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.font = '11px system-ui';
  boxes.forEach((b, i) => {
    ctx.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
    if (labels?.[i]) ctx.fillText(labels[i], b.x, Math.max(10, b.y - 5));
  });
}

/** Load an image file into a WIDTH x HEIGHT raster, fitted (contain) on white. */
export async function loadImageFile(file: File, width: number, height: number): Promise<Raster> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    const s = Math.min(width / img.width, height / img.height);
    const w = img.width * s;
    const h = img.height * s;
    ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
    return rasterFromCanvas(c);
  } finally {
    URL.revokeObjectURL(url);
  }
}
