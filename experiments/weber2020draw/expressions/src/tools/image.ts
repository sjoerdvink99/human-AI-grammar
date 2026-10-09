import type { DamagedImage, Mask } from '../state/types';
import { emptyMask } from '../state/types';

/** Longest side of the working resolution the generator is trained at. */
export const WORKING_MAX_SIDE = 256;
/** Generator downsamples 4 times, so dimensions must be multiples of 16. */
const MULTIPLE = 16;

export function workingSize(w: number, h: number): { width: number; height: number } {
  const s = Math.min(1, WORKING_MAX_SIDE / Math.max(w, h));
  const round = (v: number) => Math.max(MULTIPLE, Math.round((v * s) / MULTIPLE) * MULTIPLE);
  return { width: round(w), height: round(h) };
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toWorking(source: CanvasImageSource, w: number, h: number): ImageData {
  const { width, height } = workingSize(w, h);
  const c = canvas(width, height);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/** Loads an uploaded file as the damaged image. */
export async function loadDamagedImage(file: File): Promise<DamagedImage> {
  const bmp = await createImageBitmap(file);
  const original = canvas(bmp.width, bmp.height);
  original.getContext('2d')!.drawImage(bmp, 0, 0);
  return { working: toWorking(bmp, bmp.width, bmp.height), original, name: file.name.replace(/\.[^.]+$/, '') };
}

/**
 * A synthetic damaged photo for trying the app without an upload: a simple
 * landscape with scratches and a blot, and the mask that covers the damage.
 */
export function sampleDamagedImage(): { image: DamagedImage; mask: Mask } {
  const W = 512, H = 384;
  const clean = canvas(W, H);
  const ctx = clean.getContext('2d')!;
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.6);
  sky.addColorStop(0, '#5d8fc9');
  sky.addColorStop(1, '#f2c48d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(370, 150, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4c5d73';
  ctx.beginPath();
  ctx.moveTo(0, 250);
  ctx.lineTo(120, 150);
  ctx.lineTo(210, 230);
  ctx.lineTo(300, 140);
  ctx.lineTo(430, 250);
  ctx.lineTo(512, 200);
  ctx.lineTo(512, 384);
  ctx.lineTo(0, 384);
  ctx.fill();
  const field = ctx.createLinearGradient(0, 250, 0, H);
  field.addColorStop(0, '#6f9a4b');
  field.addColorStop(1, '#3d5f2a');
  ctx.fillStyle = field;
  ctx.fillRect(0, 260, W, H - 260);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(30,60,20,${0.2 + Math.random() * 0.3})`;
    ctx.fillRect(Math.random() * W, 262 + Math.random() * (H - 262), 2, 5);
  }

  // Damage: scratches and a blot, drawn identically into the image and the mask.
  const strokes: [number, number, number, number, number][] = [
    [40, 60, 220, 330, 7],
    [300, 30, 480, 300, 6],
    [80, 300, 460, 340, 5],
  ];
  const mc = canvas(W, H);
  const mctx = mc.getContext('2d')!;
  for (const target of [ctx, mctx]) {
    target.strokeStyle = target === ctx ? '#f4f1ea' : '#fff';
    target.fillStyle = target === ctx ? '#f4f1ea' : '#fff';
    target.lineCap = 'round';
    for (const [x0, y0, x1, y1, w] of strokes) {
      target.lineWidth = w + (target === mctx ? 6 : 0);
      target.beginPath();
      target.moveTo(x0, y0);
      target.quadraticCurveTo((x0 + x1) / 2 + 30, (y0 + y1) / 2 - 20, x1, y1);
      target.stroke();
    }
    target.beginPath();
    target.ellipse(360, 160, target === mctx ? 34 : 28, target === mctx ? 26 : 20, 0.3, 0, Math.PI * 2);
    target.fill();
  }

  const working = toWorking(clean, W, H);
  const mw = toWorking(mc, W, H);
  const mask = emptyMask(working.width, working.height);
  for (let p = 0; p < mask.data.length; p++) mask.data[p] = mw.data[p * 4] > 40 ? 1 : 0;
  return { image: { working, original: clean, name: 'sample' }, mask };
}

/** Renders a mask as a canvas whose alpha is 1 inside the mask (optionally dilated). */
export function maskToCanvas(mask: Mask, dilate = 0): HTMLCanvasElement {
  const c = canvas(mask.width, mask.height);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(mask.width, mask.height);
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      let on = 0;
      for (let dy = -dilate; dy <= dilate && !on; dy++) {
        for (let dx = -dilate; dx <= dilate && !on; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < mask.width && yy < mask.height && mask.data[yy * mask.width + xx]) on = 1;
        }
      }
      const i = (y * mask.width + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = on ? 255 : 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function imageDataToCanvas(img: ImageData): HTMLCanvasElement {
  const c = canvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

export { canvas as createCanvas };
