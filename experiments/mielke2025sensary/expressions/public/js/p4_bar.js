// @ts-check
/**
 * Process 4 — force bar.
 *  (force_2 + force_deviation_1 + visual_anchor_1)
 *  -> [tool_1 translate] translateBar
 *  -> (bar_1 + visual_anchor_1)
 */
import { COLORS, deviationColor } from './feedback_style.js';

/**
 * Draw bar_1 at visual_anchor_1 into the headset overlay.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} force force_2, N
 * @param {number} deviation force_deviation_1, N
 * @param {import('./state.js').VisualAnchor} anchor
 * @param {{target:number, max:number, tol:number}} scaleInfo display range and target band
 */
export function translateBar(ctx, force, deviation, anchor, scaleInfo) {
  const s = Math.max(0.4, Math.min(2, anchor.scale));
  const h = 170 * s, w = 24 * s;
  const x = anchor.x - w / 2, y = anchor.y - h / 2;
  const toY = (/** @type {number} */ f) => y + h - (Math.max(0, Math.min(scaleInfo.max, f)) / scaleInfo.max) * h;
  ctx.save();
  ctx.globalAlpha = anchor.tracked ? 1 : 0.55;
  ctx.fillStyle = COLORS.track;
  ctx.fillRect(x - 4 * s, y - 4 * s, w + 8 * s, h + 8 * s);
  // tolerance band around the target
  ctx.fillStyle = 'rgba(63,185,80,0.28)';
  const bandTop = toY(scaleInfo.target + scaleInfo.tol), bandBot = toY(scaleInfo.target - scaleInfo.tol);
  ctx.fillRect(x, bandTop, w, bandBot - bandTop);
  // fill up to the current force
  const color = deviationColor(deviation, scaleInfo.tol);
  ctx.fillStyle = color;
  const fy = toY(force);
  ctx.fillRect(x + 4 * s, fy, w - 8 * s, y + h - fy);
  // target line
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2 * s;
  const ty = toY(scaleInfo.target);
  ctx.beginPath();
  ctx.moveTo(x - 6 * s, ty);
  ctx.lineTo(x + w + 6 * s, ty);
  ctx.stroke();
  // readout
  ctx.font = `${Math.round(13 * s)}px ui-monospace, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(`${force.toFixed(1)} N`, anchor.x, y + h + 20 * s);
  ctx.restore();
}
