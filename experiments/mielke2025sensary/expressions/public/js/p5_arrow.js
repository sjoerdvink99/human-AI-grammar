// @ts-check
/**
 * Process 5 — force arrow.
 *  (force_2 + force_deviation_1 + visual_anchor_1)
 *  -> [tool_1 translate] translateArrow
 *  -> (arrow_1 + visual_anchor_1)
 * The arrow points along the probe axis ("press") when the force is too low and
 * against it ("ease off") when too high; its length grows with the deviation.
 */
import { COLORS, deviationColor } from './feedback_style.js';

/**
 * Pure geometry of arrow_1 (exported for tests).
 * @param {number} deviation force_deviation_1, N
 * @param {import('./state.js').VisualAnchor} anchor
 * @param {number} tol
 * @param {number} [offsetX] horizontal offset from the anchor (to sit beside the bar)
 */
export function arrowGeometry(deviation, anchor, tol, offsetX = 0) {
  const s = Math.max(0.4, Math.min(2, anchor.scale));
  const cx = anchor.x + offsetX * s, cy = anchor.y;
  if (Math.abs(deviation) <= tol) return { kind: /** @type {const} */ ('hold'), cx, cy, r: 14 * s, s };
  const len = (30 + 90 * Math.min(1, (Math.abs(deviation) - tol) / 10)) * s;
  const dir = deviation < 0 ? 1 : -1; // +1 = along the probe axis (press), −1 = against (ease off)
  const ux = anchor.axis.x * dir, uy = anchor.axis.y * dir;
  return {
    kind: deviation < 0 ? /** @type {const} */ ('press') : /** @type {const} */ ('ease'),
    from: { x: cx - (ux * len) / 2, y: cy - (uy * len) / 2 },
    to: { x: cx + (ux * len) / 2, y: cy + (uy * len) / 2 },
    u: { x: ux, y: uy },
    s,
  };
}

/**
 * Draw arrow_1 at visual_anchor_1.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} force force_2 (unused for geometry; shown as label)
 * @param {number} deviation force_deviation_1
 * @param {import('./state.js').VisualAnchor} anchor
 * @param {number} tol
 * @param {number} offsetX
 */
export function translateArrow(ctx, force, deviation, anchor, tol, offsetX) {
  void force;
  const g = arrowGeometry(deviation, anchor, tol, offsetX);
  const color = deviationColor(deviation, tol);
  ctx.save();
  ctx.globalAlpha = anchor.tracked ? 1 : 0.55;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  if (g.kind === 'hold') {
    ctx.lineWidth = 4 * g.s;
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, g.r, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    const head = 16 * g.s;
    const { from, to, u } = g;
    ctx.lineWidth = 9 * g.s;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x - u.x * head * 0.8, to.y - u.y * head * 0.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - u.x * head - u.y * head * 0.7, to.y - u.y * head + u.x * head * 0.7);
    ctx.lineTo(to.x - u.x * head + u.y * head * 0.7, to.y - u.y * head - u.x * head * 0.7);
    ctx.closePath();
    ctx.fill();
  }
  ctx.font = `${Math.round(12 * g.s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.line;
  const label = g.kind === 'hold' ? 'hold' : g.kind === 'press' ? 'press' : 'ease off';
  const ly = g.kind === 'hold' ? g.cy + g.r + 16 * g.s : Math.max(g.from.y, g.to.y) + 18 * g.s;
  const lx = g.kind === 'hold' ? g.cx : (g.from.x + g.to.x) / 2;
  ctx.fillText(label, lx, ly);
  ctx.restore();
}
