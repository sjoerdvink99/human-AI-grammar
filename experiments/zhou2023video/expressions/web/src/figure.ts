// Canvas rendering of animation_library items (virtual motion stick figures).
import { FIG_BONES, poseAt, type Animation, type FigPose } from '../../shared/animations';

export interface FigureTransform {
  /** canvas pixel of the figure's ground anchor */
  x: number;
  y: number;
  /** pixels per body-height unit */
  scale: number;
  facing: 1 | -1;
}

/** horizontal centre of the animation in figure units, so the figure is centred on its anchor */
export function figureCentre(anim: Animation) {
  let min = Infinity, max = -Infinity;
  for (const k of anim.keys) for (const [x] of Object.values(k.pose)) { min = Math.min(min, x); max = Math.max(max, x); }
  return (min + max) / 2;
}

export function drawFigure(ctx: CanvasRenderingContext2D, anim: Animation, pose: FigPose, tf: FigureTransform, opts: { color: string; alpha?: number }) {
  const cx = figureCentre(anim);
  const toPx = ([x, y]: [number, number]): [number, number] => [tf.x + tf.facing * (x - cx) * tf.scale, tf.y - y * tf.scale];
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // props
  ctx.strokeStyle = '#94a3b8';
  ctx.fillStyle = 'rgba(148,163,184,0.35)';
  ctx.lineWidth = Math.max(1.5, tf.scale * 0.012);
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    const [ax, ay] = toPx([x0, y1]);
    const [bx, by] = toPx([x1, y0]);
    ctx.beginPath();
    ctx.rect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
    ctx.fill();
    ctx.stroke();
  };
  for (const p of anim.props) {
    if (p === 'mat') rect(-0.55, 0, 0.6, 0.02);
    if (p === 'chair') { rect(-0.16, 0.27, 0.06, 0.3); rect(-0.16, 0.3, -0.13, 0.62); }
    if (p === 'step') rect(0.08, 0, 0.36, 0.19);
    if (p === 'object') { const [ox, oy] = toPx([0.3, 0.03]); ctx.beginPath(); ctx.arc(ox, oy, tf.scale * 0.03, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    if (p === 'target') { const [ox, oy] = toPx([0.33, 0.47]); ctx.beginPath(); ctx.arc(ox, oy, tf.scale * 0.03, 0, Math.PI * 2); ctx.stroke(); }
  }
  // ground line
  const [g0x, g0y] = toPx([-0.6, 0]);
  const [g1x] = toPx([0.65, 0]);
  ctx.beginPath(); ctx.moveTo(g0x, g0y); ctx.lineTo(g1x, g0y); ctx.stroke();

  // body
  ctx.strokeStyle = opts.color;
  ctx.lineWidth = Math.max(2, tf.scale * 0.035);
  for (const [a, b] of FIG_BONES) {
    const [ax, ay] = toPx(pose[a]);
    const [bx, by] = toPx(pose[b]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  const [hx, hy] = toPx(pose.head);
  ctx.fillStyle = opts.color;
  ctx.beginPath(); ctx.arc(hx, hy, tf.scale * 0.055, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Draws an animation filling a canvas (used by the library browser). */
export function drawAnimationPreview(ctx: CanvasRenderingContext2D, anim: Animation, timeSec: number) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  const u = (timeSec / anim.duration) % 1;
  const scale = Math.min(h * 0.75, w * 0.75);
  drawFigure(ctx, anim, poseAt(anim, u), { x: w / 2, y: h * 0.9, scale, facing: 1 }, { color: '#0f766e' });
}
