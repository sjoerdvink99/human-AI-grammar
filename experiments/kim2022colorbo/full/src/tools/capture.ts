// tool_1 translate: sketch_1 (paper) -> capture_1 (camera photo of the paper on the desk).
import { fromImageData, toCanvas, type RGBAImage } from '../image';

export const CAPTURE_SIZE = 720;

/** Simulates the overhead camera: the sheet lies slightly rotated on a desk, with uneven light and sensor noise. */
export function capturePaper(paper: RGBAImage, seed = Date.now()): RGBAImage {
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const c = document.createElement('canvas');
  c.width = c.height = CAPTURE_SIZE;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.fillStyle = '#5b4636';
  x.fillRect(0, 0, CAPTURE_SIZE, CAPTURE_SIZE);
  x.save();
  x.translate(CAPTURE_SIZE / 2 + (rand() - 0.5) * 24, CAPTURE_SIZE / 2 + (rand() - 0.5) * 24);
  x.rotate((rand() - 0.5) * 0.12);
  const scale = 0.95 + rand() * 0.05;
  x.scale(scale, scale);
  x.drawImage(toCanvas(paper), -paper.width / 2, -paper.height / 2);
  x.restore();
  // lighting falloff from a lamp on one side
  const g = x.createRadialGradient(CAPTURE_SIZE * rand(), CAPTURE_SIZE * rand(), 50, CAPTURE_SIZE / 2, CAPTURE_SIZE / 2, CAPTURE_SIZE);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(0,0,30,0.22)');
  x.fillStyle = g;
  x.fillRect(0, 0, CAPTURE_SIZE, CAPTURE_SIZE);
  const img = fromImageData(x.getImageData(0, 0, CAPTURE_SIZE, CAPTURE_SIZE));
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 14;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  return img;
}

/** tool_1 for a real photo: the uploaded file becomes the capture. */
export async function captureFromFile(file: File): Promise<RGBAImage> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return fromImageData(x.getImageData(0, 0, c.width, c.height));
}
