// tool_3 compose: (virtual_motion, ar_placement, joint_highlights) → augmented_scene.
// The augmented scene is a deterministic layer spec drawn over patient_video at its current time.
import { poseAt, type Animation } from '../../shared/animations';
import type { ArPlacement, JointHighlight, Keyframe, Point } from '../../shared/types';
import { drawFigure } from './figure';

export interface AugmentedScene {
  virtualMotion: Animation;
  placement: ArPlacement;
  highlights: JointHighlight[];
  keyframes: Keyframe[];
  /** draws the scene for video time `videoTime` and wall-clock `clock` (seconds) */
  draw(ctx: CanvasRenderingContext2D, videoTime: number, clock: number, layers: { motion: boolean; joints: boolean }): void;
}

function jointPositionAt(h: JointHighlight, keyframes: Keyframe[], time: number): Point | null {
  const pts = h.positions
    .map((p) => ({ t: keyframes[p.frame]?.time ?? 0, p: p.point }))
    .sort((a, b) => a.t - b.t);
  if (pts.length === 0) return null;
  if (time <= pts[0].t) return pts[0].p;
  for (let i = 0; i < pts.length - 1; i++) {
    if (time >= pts[i].t && time <= pts[i + 1].t) {
      const f = (time - pts[i].t) / (pts[i + 1].t - pts[i].t || 1);
      return [pts[i].p[0] + (pts[i + 1].p[0] - pts[i].p[0]) * f, pts[i].p[1] + (pts[i + 1].p[1] - pts[i].p[1]) * f];
    }
  }
  return pts[pts.length - 1].p;
}

export function composeAugmentedScene(
  virtualMotion: Animation,
  placement: ArPlacement,
  highlights: JointHighlight[],
  keyframes: Keyframe[],
): AugmentedScene {
  return {
    virtualMotion, placement, highlights, keyframes,
    draw(ctx, videoTime, clock, layers) {
      const { width: w, height: h } = ctx.canvas;
      ctx.clearRect(0, 0, w, h);

      if (layers.motion) {
        const u = (clock / virtualMotion.duration) % 1;
        const ax = placement.anchor[0] * w, ay = placement.anchor[1] * h;
        const scale = placement.height * h;
        ctx.save();
        ctx.fillStyle = 'rgba(15,118,110,0.18)';
        ctx.beginPath();
        ctx.ellipse(ax, ay, scale * 0.45, scale * 0.06, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawFigure(ctx, virtualMotion, poseAt(virtualMotion, u), { x: ax, y: ay, scale, facing: placement.facing }, { color: '#14b8a6', alpha: 0.9 });
      }

      if (layers.joints) {
        const pulse = 0.75 + 0.25 * Math.sin(clock * 4);
        for (const hl of highlights) {
          const p = jointPositionAt(hl, keyframes, videoTime);
          if (!p) continue;
          const x = p[0] * w, y = p[1] * h;
          const r = (8 + 14 * hl.weight) * (w / 640) * pulse;
          ctx.save();
          const grad = ctx.createRadialGradient(x, y, 0, x, y, r * 1.8);
          grad.addColorStop(0, `rgba(249,115,22,${0.55 * hl.weight + 0.2})`);
          grad.addColorStop(1, 'rgba(249,115,22,0)');
          ctx.fillStyle = grad;
          ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#f97316';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.stroke();
          ctx.font = `${Math.max(10, 11 * (w / 640))}px system-ui, sans-serif`;
          ctx.fillStyle = '#fff';
          ctx.strokeStyle = 'rgba(0,0,0,0.6)';
          ctx.lineWidth = 3;
          const label = hl.joint.replace('_', ' ');
          ctx.strokeText(label, x + r, y - r * 0.6);
          ctx.fillText(label, x + r, y - r * 0.6);
          ctx.restore();
        }
      }
    },
  };
}
