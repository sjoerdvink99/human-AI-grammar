// tool_3 output r2: artifact visual — the robot's forward camera view, rendered by ray casting the simulated site.
import type { R1Pose } from '../state';
import { isBlocked, type World } from './world';

export const CAMERA_FOV = (75 * Math.PI) / 180;
const MAX_RANGE = 25;

/** Distance to the first obstacle along each of `columns` rays across the field of view. */
export function castRays(world: World, pose: R1Pose, columns: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < columns; i++) {
    const a = pose.heading + CAMERA_FOV / 2 - (i / (columns - 1)) * CAMERA_FOV;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    let d = 0.05;
    while (d < MAX_RANGE && !isBlocked(world, pose.x + cos * d, pose.y + sin * d)) d += 0.05;
    // correct fish-eye
    out.push(d * Math.cos(a - pose.heading));
  }
  return out;
}

/** Render r2 onto a canvas. */
export function renderCamera(ctx: CanvasRenderingContext2D, world: World, pose: R1Pose): void {
  const { width: w, height: h } = ctx.canvas;
  const sky = ctx.createLinearGradient(0, 0, 0, h / 2);
  sky.addColorStop(0, '#2b3442');
  sky.addColorStop(1, '#4a5566');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h / 2);
  const floor = ctx.createLinearGradient(0, h / 2, 0, h);
  floor.addColorStop(0, '#3b3a36');
  floor.addColorStop(1, '#6b675e');
  ctx.fillStyle = floor;
  ctx.fillRect(0, h / 2, w, h / 2);

  const columns = Math.floor(w / 2);
  const dists = castRays(world, pose, columns);
  const colW = w / columns;
  dists.forEach((d, i) => {
    if (d >= MAX_RANGE) return;
    const wallH = Math.min(h, (h * 1.4) / Math.max(d, 0.2));
    const shade = Math.max(40, 220 - d * 9);
    ctx.fillStyle = `rgb(${shade},${shade * 0.95},${shade * 0.85})`;
    ctx.fillRect(i * colW, (h - wallH) / 2, colW + 0.5, wallH);
  });
  // crosshair + range readout of the centre ray
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, h / 2);
  ctx.lineTo(w / 2 + 8, h / 2);
  ctx.moveTo(w / 2, h / 2 - 8);
  ctx.lineTo(w / 2, h / 2 + 8);
  ctx.stroke();
  const centre = dists[Math.floor(columns / 2)];
  ctx.fillStyle = '#fff';
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText(centre >= MAX_RANGE ? 'range: >25 m' : `range: ${centre.toFixed(1)} m`, 6, h - 6);
}
