// P3 tool_1 translate: r1 (pose) + r11 (base map) + r12 (registration) + r13 (orientation) → r14 (viewport).
import type { R1Pose, R12Registration, R13Orientation, R14Viewport } from '../state';
import type { R11BaseMap } from './basemap';

export function computeViewport(
  r1: R1Pose,
  r11: R11BaseMap,
  r12: R12Registration,
  r13: R13Orientation,
  width: number,
  height: number,
  padding = 16,
): R14Viewport {
  const spanX = r12.maxX - r12.minX;
  const spanY = r12.maxY - r12.minY;
  // Fit the registered extent; never zoom past the base map's native resolution ×3 (keeps the image crisp).
  const fit = Math.min((width - 2 * padding) / spanX, (height - 2 * padding) / spanY);
  const scale = Math.min(fit, r11.pxPerMetre * 3);
  if (r13 === 'north-up') {
    return { scale, rotation: 0, centerX: (r12.minX + r12.maxX) / 2, centerY: (r12.minY + r12.maxY) / 2, width, height };
  }
  // heading-up: centre on the robot, rotate so its heading points to the top of the screen; zoom in ×1.6.
  return { scale: scale * 1.6, rotation: Math.PI / 2 - r1.heading, centerX: r1.x, centerY: r1.y, width, height };
}

/** Apply r14 to a 2D context so subsequent drawing is in world metres (y up). */
export function applyViewport(ctx: CanvasRenderingContext2D, v: R14Viewport): void {
  const dpr = ctx.canvas.width / v.width;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(v.width / 2, v.height / 2);
  ctx.scale(v.scale, -v.scale);
  ctx.rotate(v.rotation);
  ctx.translate(-v.centerX, -v.centerY);
}

export function worldToScreen(v: R14Viewport, x: number, y: number): { x: number; y: number } {
  const dx = x - v.centerX;
  const dy = y - v.centerY;
  const c = Math.cos(v.rotation);
  const s = Math.sin(v.rotation);
  const rx = c * dx - s * dy;
  const ry = s * dx + c * dy;
  return { x: v.width / 2 + rx * v.scale, y: v.height / 2 - ry * v.scale };
}

export function screenToWorld(v: R14Viewport, sx: number, sy: number): { x: number; y: number } {
  const rx = (sx - v.width / 2) / v.scale;
  const ry = -(sy - v.height / 2) / v.scale;
  const c = Math.cos(-v.rotation);
  const s = Math.sin(-v.rotation);
  return { x: c * rx - s * ry + v.centerX, y: s * rx + c * ry + v.centerY };
}
