/**
 * Process 5 [tool compose]: panoramic_mosaics_1* — for a timestamp, frames sampled in a
 * window around it are placed by their head-rotation difference to the centre frame,
 * widening the field of view; detection boxes of model cycles in the window are kept.
 */
import type { Session } from "../../../../shared/types.ts";
import { CAMERA, FX } from "../../../../shared/geometry.ts";
import { labelColor } from "../../common.tsx";
import { frameAt, frameUrl } from "../sessionUtils.ts";

export const MOSAIC = { width: CAMERA.width * 2.2, height: CAMERA.height * 1.7, windowMs: 2400, stepMs: 400 };

const images = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string) {
  if (!images.has(url))
    images.set(
      url,
      new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = url;
      }),
    );
  return images.get(url)!;
}

const mosaics = new Map<string, Promise<HTMLCanvasElement>>();

/** Returns (and caches) the mosaic for the sample nearest to t. */
export function composeMosaic(session: Session, t: number, threshold: number): Promise<HTMLCanvasElement> {
  const centre = frameAt(session, t);
  if (!centre) return Promise.reject(new Error("empty session"));
  const key = `${session.meta.id}:${centre.t}:${threshold}`;
  if (mosaics.has(key)) return mosaics.get(key)!;
  const p = (async () => {
    const W = MOSAIC.width;
    const H = MOSAIC.height;
    const ox = (W - CAMERA.width) / 2;
    const oy = (H - CAMERA.height) / 2;
    const window = session.samples.filter((s) => Math.abs(s.t - centre.t) <= MOSAIC.windowMs && Math.round((s.t - centre.t) / 200) % (MOSAIC.stepMs / 200) === 0);
    // farthest in time first so the centre frame ends on top
    window.sort((a, b) => Math.abs(b.t - centre.t) - Math.abs(a.t - centre.t));
    const placed = await Promise.all(
      window.map(async (s) => {
        let dyaw = s.head.yaw - centre.head.yaw;
        dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
        const dx = Math.tan(dyaw) * FX;
        const dy = -Math.tan(s.head.pitch - centre.head.pitch) * FX;
        return { s, dx, dy, img: await loadImage(frameUrl(session.meta.id, s.frameId)).catch(() => null) };
      }),
    );
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    g.fillStyle = "#1b1f24";
    g.fillRect(0, 0, W, H);
    for (const { s, dx, dy, img } of placed) {
      if (!img) continue;
      const age = Math.abs(s.t - centre.t) / MOSAIC.windowMs;
      g.globalAlpha = s === centre ? 1 : 0.85 - 0.3 * age;
      g.drawImage(img, ox + dx, oy + dy);
    }
    g.globalAlpha = 1;
    // overlays: detections of model cycles whose analysed frame is in the window
    for (const { s, dx, dy } of placed) {
      const r = session.inferences.find((i) => i.t === s.t);
      if (!r) continue;
      for (const o of r.objects.filter((o) => o.confidence >= threshold)) {
        const [x, y, w, h] = o.bbox;
        const col = labelColor(o.label, session.task.objects);
        g.strokeStyle = col;
        g.lineWidth = 2;
        g.strokeRect(ox + dx + x * CAMERA.width, oy + dy + y * CAMERA.height, w * CAMERA.width, h * CAMERA.height);
        g.fillStyle = col;
        g.font = "12px system-ui";
        g.fillText(`${o.label} ${o.confidence.toFixed(2)}`, ox + dx + x * CAMERA.width + 2, oy + dy + y * CAMERA.height - 3);
      }
    }
    // outline of the current camera view
    g.strokeStyle = "#ffffff";
    g.setLineDash([6, 4]);
    g.lineWidth = 1.5;
    g.strokeRect(ox, oy, CAMERA.width, CAMERA.height);
    return c;
  })();
  mosaics.set(key, p);
  if (mosaics.size > 300) mosaics.delete(mosaics.keys().next().value!);
  return p;
}
