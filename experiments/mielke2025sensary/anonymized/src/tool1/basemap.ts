// r11: artifact visual — the site base-map image (a floor plan), plus its r12 registration.
// The default base map is drawn from the site description; the operator may load their own image instead,
// which is registered to the same world extent (r12).
import type { R12Registration } from '../state';
import type { World } from '../tool3/world';

export interface R11BaseMap {
  image: CanvasImageSource;
  widthPx: number;
  heightPx: number;
  pxPerMetre: number;
}

export function defaultRegistration(world: World): R12Registration {
  return { minX: 0, minY: 0, maxX: world.width, maxY: world.height };
}

export function renderFloorPlan(world: World, pxPerMetre = 12): R11BaseMap {
  const w = Math.round(world.width * pxPerMetre);
  const h = Math.round(world.height * pxPerMetre);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, w, h);
  // 1 m grid, 5 m major
  for (let m = 0; m <= Math.max(world.width, world.height); m++) {
    ctx.strokeStyle = m % 5 === 0 ? '#d9d3c4' : '#ebe6db';
    ctx.lineWidth = 1;
    const p = m * pxPerMetre + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, h);
    ctx.moveTo(0, p);
    ctx.lineTo(w, p);
    ctx.stroke();
  }
  ctx.fillStyle = '#5b574f';
  for (const o of world.obstacles) {
    // image row 0 is the top of the site (world y = height)
    ctx.fillRect(o.x * pxPerMetre, (world.height - o.y - o.h) * pxPerMetre, o.w * pxPerMetre, o.h * pxPerMetre);
  }
  ctx.strokeStyle = '#3a3731';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  return { image: canvas, widthPx: w, heightPx: h, pxPerMetre };
}

export async function loadBaseMapFromFile(file: File, r12: R12Registration): Promise<R11BaseMap> {
  const bitmap = await createImageBitmap(file);
  return {
    image: bitmap,
    widthPx: bitmap.width,
    heightPx: bitmap.height,
    pxPerMetre: bitmap.width / (r12.maxX - r12.minX),
  };
}

/** Draw r11 in world coordinates (call after applyViewport). */
export function drawBaseMap(ctx: CanvasRenderingContext2D, r11: R11BaseMap, r12: R12Registration): void {
  ctx.save();
  ctx.translate(r12.minX, r12.maxY);
  ctx.scale((r12.maxX - r12.minX) / r11.widthPx, -(r12.maxY - r12.minY) / r11.heightPx);
  ctx.drawImage(r11.image, 0, 0);
  ctx.restore();
}
