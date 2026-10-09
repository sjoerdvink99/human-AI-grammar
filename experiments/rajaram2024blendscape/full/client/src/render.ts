// tool_1 compose: draws blended_scene = environment + live participants + foreground objects.
import { participantRect } from '../../shared/geometry';
import type { ForegroundObject, VideoBackground, VideoLayout } from '../../shared/types';
import { STAGE_H, STAGE_W } from '../../shared/types';
import { makeCanvas } from './imaging';
import { store } from './store';

const imgCache = new Map<string, HTMLImageElement>();

/** Returns a decoded image for a data URL, or null while it loads. */
export function cachedImage(src: string | undefined): HTMLImageElement | null {
  if (!src) return null;
  let img = imgCache.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    imgCache.set(src, img);
    if (imgCache.size > 80) imgCache.delete(imgCache.keys().next().value!);
  }
  return img.complete && img.naturalWidth ? img : null;
}

export function preloadImage(src: string): Promise<HTMLImageElement> {
  const img = cachedImage(src);
  if (img) return Promise.resolve(img);
  return new Promise((res, rej) => { const i = imgCache.get(src)!; i.onload = () => res(i); i.onerror = rej; });
}

export interface SceneInput {
  environment: string | null;
  layout: VideoLayout;
  foreground: ForegroundObject[];
  backgrounds?: Record<string, VideoBackground>;
  /** When no environment exists yet, show each participant's own (prepared) background in their slot. */
  showBackgroundsWhenEmpty?: boolean;
}

export function drawScene(ctx: CanvasRenderingContext2D, s: SceneInput, W = STAGE_W, H = STAGE_H) {
  ctx.save();
  ctx.scale(W / STAGE_W, H / STAGE_H);
  const env = cachedImage(s.environment ?? undefined);
  if (env) ctx.drawImage(env, 0, 0, STAGE_W, STAGE_H);
  else {
    const g = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    g.addColorStop(0, '#2a2f3a');
    g.addColorStop(1, '#14171d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    if (s.showBackgroundsWhenEmpty && s.backgrounds) {
      for (const [id, p] of Object.entries(s.layout)) {
        const bg = cachedImage(s.backgrounds[id]?.png);
        if (!bg) continue;
        const r = participantRect(p);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(bg, r.x * STAGE_W, r.y * STAGE_H, r.w * STAGE_W, r.h * STAGE_H);
        ctx.globalAlpha = 1;
      }
    }
  }
  // Participants back-to-front (higher on screen = further away).
  const ids = Object.keys(s.layout).sort((a, b) => s.layout[a].y - s.layout[b].y);
  for (const id of ids) {
    const layer = store.layers.get(id);
    if (!layer) continue;
    const r = participantRect(s.layout[id]);
    ctx.drawImage(layer, r.x * STAGE_W, r.y * STAGE_H, r.w * STAGE_W, r.h * STAGE_H);
  }
  for (const f of s.foreground) {
    const img = cachedImage(f.png);
    if (img) ctx.drawImage(img, 0, 0, STAGE_W, STAGE_H);
  }
  ctx.restore();
}

/** Small snapshot of a composed scene for scene_history. */
export async function sceneThumbnail(environment: string, layout: VideoLayout, foreground: ForegroundObject[]): Promise<string> {
  await Promise.all([environment, ...foreground.map((f) => f.png)].map(preloadImage));
  const [c, ctx] = makeCanvas(320, 180);
  drawScene(ctx, { environment, layout, foreground }, 320, 180);
  return c.toDataURL('image/jpeg', 0.8);
}
