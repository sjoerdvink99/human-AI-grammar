// tool_3 execute: a view (completed version or one layer) -> projected_view onto the paper.
import { createImage, toCanvas, type RGBAImage } from '../image';

/** projected_view: the light the projector throws onto the sheet. */
export interface ProjectedView { image: RGBAImage; label: string; }

/**
 * Builds the projector frame: colour only where the view adds colour to blank paper (`addMask`),
 * restricted to `regionMask` (one layer) when given. Everything else stays dark (no light).
 */
export function buildProjection(view: RGBAImage, addMask: Uint8Array, regionMask: Uint8Array | null, label: string): ProjectedView {
  const out = createImage(view.width, view.height);
  for (let p = 0; p < view.width * view.height; p++) {
    if ((regionMask && !regionMask[p]) || !addMask[p]) continue;
    const o = p * 4;
    out.data[o] = view.data[o]; out.data[o + 1] = view.data[o + 1]; out.data[o + 2] = view.data[o + 2]; out.data[o + 3] = 255;
  }
  return { image: out, label };
}

/** Throws the frame onto the paper's projection surface and mirrors it on the projector monitor (black = no light). */
export function project(view: ProjectedView | null, surface: HTMLCanvasElement, monitor?: HTMLCanvasElement) {
  const ctx = surface.getContext('2d')!;
  ctx.clearRect(0, 0, surface.width, surface.height);
  const frame = view ? toCanvas(view.image) : null;
  if (frame) ctx.drawImage(frame, 0, 0, surface.width, surface.height);
  if (monitor) {
    const m = monitor.getContext('2d')!;
    m.fillStyle = '#000';
    m.fillRect(0, 0, monitor.width, monitor.height);
    if (frame) m.drawImage(frame, 0, 0, monitor.width, monitor.height);
  }
}
