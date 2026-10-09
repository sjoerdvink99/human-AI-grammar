// Deterministic image tools: [tool decompose] and the [tool translate] crops (r13, r15, r17).
import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs/promises';
import { BBox, Tile } from '../../shared/types.ts';
import { regionBBox } from '../../shared/tools.ts';

export const MODEL_TILE_PX = 320;

/** [tool decompose]: r1 -> r1 + r2* (grid tiles written to disk; small copies for the models). */
export async function decomposeImage(imagePath: string, dir: string, urlBase: string, grid: number): Promise<Tile[]> {
  const meta = await sharp(imagePath).metadata();
  const width = meta.width!;
  const height = meta.height!;
  await fs.mkdir(path.join(dir, 'tiles'), { recursive: true });
  const tiles: Tile[] = [];
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const bbox = regionBBox({ row, col, span: 1 }, grid, width, height);
      const id = `t_${row}_${col}`;
      const file = path.join(dir, 'tiles', `${id}.png`);
      await sharp(imagePath)
        .extract({ left: bbox.x, top: bbox.y, width: bbox.w, height: bbox.h })
        .resize(MODEL_TILE_PX, MODEL_TILE_PX, { fit: 'inside' })
        .png()
        .toFile(file);
      tiles.push({ id, row, col, bbox, url: `${urlBase}/tiles/${id}.png` });
    }
  }
  return tiles;
}

/** [tool translate]: r1 + picked region -> zoomed crop (r13 / r15 / r17). */
export async function cropRegion(imagePath: string, box: BBox, maxPx: number): Promise<Buffer> {
  return sharp(imagePath)
    .extract({ left: box.x, top: box.y, width: box.w, height: box.h })
    .resize(maxPx, maxPx, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
}

/** Simple pixel statistics, used only by the mock model provider. */
export async function tileStats(file: string) {
  const { data, info } = await sharp(file).removeAlpha().resize(64, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  let sum = 0, sum2 = 0, edges = 0, sat = 0;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    lum[i] = l;
    sum += l;
    sum2 += l * l;
    sat += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  }
  for (let y = 0; y < info.height; y++)
    for (let x = 1; x < info.width; x++) edges += Math.abs(lum[y * info.width + x] - lum[y * info.width + x - 1]);
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  return { mean, std, edges: edges / n, saturation: sat / n };
}

/** A synthetic sample image so the app can be tried without an upload. */
export async function writeSampleImage(file: string) {
  const W = 1600, H = 1200;
  let rnd = 7;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const shapes: string[] = [];
  for (let i = 0; i < 260; i++) {
    const x = rand() * W, y = rand() * H, r = 6 + rand() * 18;
    shapes.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(0)}" fill="hsl(${(320 + rand() * 40).toFixed(0)},45%,${(70 + rand() * 15).toFixed(0)}%)" opacity="0.8"/>`);
  }
  // a dense irregular cluster (something worth finding)
  for (let i = 0; i < 140; i++) {
    const x = 1150 + (rand() - 0.5) * 300, y = 330 + (rand() - 0.5) * 260, r = 4 + rand() * 14;
    shapes.push(`<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${r.toFixed(0)}" ry="${(r * (0.4 + rand())).toFixed(0)}" fill="hsl(${(250 + rand() * 30).toFixed(0)},60%,${(25 + rand() * 20).toFixed(0)}%)"/>`);
  }
  // a second, smaller anomaly
  for (let i = 0; i < 50; i++) {
    const x = 380 + (rand() - 0.5) * 160, y = 900 + (rand() - 0.5) * 140, r = 3 + rand() * 9;
    shapes.push(`<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${r.toFixed(0)}" height="${(r * 2).toFixed(0)}" fill="hsl(${(10 + rand() * 30).toFixed(0)},70%,40%)" transform="rotate(${(rand() * 90).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#f6eef3"/>${shapes.join('')}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}
