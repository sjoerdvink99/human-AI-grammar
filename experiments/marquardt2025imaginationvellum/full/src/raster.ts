// Image-processing tool steps: render canvas content to SVG/PNG for model input, thumbnails and crops.
import type { CanvasItem, ImageItem, Point, Rect } from './types.ts';
import { intersects } from './pipeline.ts';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function svgDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function strokePath(points: Point[], dx = 0, dy = 0, sx = 1, sy = 1): string {
  if (!points.length) return '';
  const p = points.map((q) => `${(dx + q.x * sx).toFixed(1)} ${(dy + q.y * sy).toFixed(1)}`);
  return p.length === 1 ? `M${p[0]} l0.1 0` : `M${p[0]} L${p.slice(1).join(' L')}`;
}

/** The display source of an image item including its current version. */
export function currentSvg(item: ImageItem): string | undefined {
  if (item.versions?.length) return item.versions[item.versionIndex ?? item.versions.length - 1].svg;
  return item.svg;
}
export function currentOverlay(item: ImageItem): Point[][] {
  if (item.versions?.length) return item.versions[item.versionIndex ?? item.versions.length - 1].overlay;
  return [];
}

export interface RenderOptions {
  includeTags?: boolean;
  background?: string;
  overlayColor?: string;
}

/** Render items within rect to a standalone SVG (world units). */
export function itemsToSvg(items: CanvasItem[], rect: Rect, opts: RenderOptions = {}): string {
  const parts: string[] = [];
  if (opts.background) parts.push(`<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" fill="${opts.background}"/>`);
  for (const it of items) {
    if (!intersects(it, rect)) continue;
    if (it.kind === 'stroke') {
      parts.push(
        `<path d="${strokePath(it.points, it.x, it.y)}" fill="none" stroke="${esc(it.color)}" stroke-width="${it.width}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    } else if (it.kind === 'image') {
      if (it.status !== 'ready') continue;
      const svg = currentSvg(it);
      const href = svg ? svgDataUrl(svg) : it.src;
      parts.push(`<image href="${esc(href)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="none"/>`);
      for (const s of currentOverlay(it)) {
        parts.push(
          `<path d="${strokePath(s, it.x, it.y, it.w, it.h)}" fill="none" stroke="${opts.overlayColor ?? '#d6336c'}" stroke-width="3" stroke-linecap="round"/>`,
        );
      }
    } else if (it.kind === 'text') {
      it.text.split('\n').forEach((line, i) =>
        parts.push(
          `<text x="${it.x + 4}" y="${it.y + it.fontSize * (i + 1)}" font-family="sans-serif" font-size="${it.fontSize}" fill="#222">${esc(line)}</text>`,
        ),
      );
    } else if (it.kind === 'tag' && opts.includeTags) {
      parts.push(
        `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="10" fill="#fff3bf" stroke="#f08c00"/>` +
          `<text x="${it.x + 8}" y="${it.y + it.h / 2 + 5}" font-family="sans-serif" font-size="14" fill="#7a4a00">${esc(it.text)}</text>`,
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${rect.x} ${rect.y} ${rect.w} ${rect.h}" width="${rect.w}" height="${rect.h}">${parts.join('')}</svg>`;
}

/** Rasterize an SVG string to a PNG data URL, longest side `maxSize`. */
export function svgToPng(svg: string, w: number, h: number, maxSize = 512): Promise<string> {
  const scale = maxSize / Math.max(w, h, 1);
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('could not rasterize content'));
    img.src = svgDataUrl(svg);
  });
}

export async function renderRegionPng(items: CanvasItem[], rect: Rect, maxSize = 512, opts: RenderOptions = {}) {
  return svgToPng(itemsToSvg(items, rect, { background: '#fff', ...opts }), rect.w, rect.h, maxSize);
}

/** Read a user-imported image file as a data URL along with its natural size. */
export function readImageFile(file: File): Promise<{ src: string; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const src = fr.result as string;
      const img = new Image();
      img.onload = () => resolve({ src, w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = reject;
      img.src = src;
    };
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}

/** Downscale large imports so the canvas stays light. */
export async function downscaleDataUrl(src: string, w: number, h: number, maxSize = 1024): Promise<string> {
  if (Math.max(w, h) <= maxSize) return src;
  const scale = maxSize / Math.max(w, h);
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}
