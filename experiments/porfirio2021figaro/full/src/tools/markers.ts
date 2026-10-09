// Physical appearance of the figurines on the tabletop: a coloured body disc and a heading dot.
// These colours are reserved: the projected layout never uses them, so tool_2 can find the figurines.
import type { Figurine } from "../../shared/types.ts";

export type RGB = [number, number, number];

export const MARKERS: Record<Figurine, { body: RGB; heading: RGB; letter: string }> = {
  human: { body: [0, 110, 255], heading: [0, 255, 255], letter: "H" },
  robot: { body: [255, 100, 0], heading: [255, 0, 200], letter: "R" },
};

export const FIGURINE_RADIUS = 18;
export const HEADING_RADIUS = 6;
export const HEADING_OFFSET = 10;
export const NEAR_DISTANCE = 110;

export const rgb = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;

export interface Pose {
  x: number;
  y: number;
  theta: number;
}

/** Draws a figurine exactly the way the camera expects to see it. */
export function drawFigurine(ctx: CanvasRenderingContext2D, who: Figurine, p: Pose, highlight = false) {
  const m = MARKERS[who];
  ctx.save();
  ctx.beginPath();
  ctx.arc(p.x, p.y, FIGURINE_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = rgb(m.body);
  ctx.fill();
  if (highlight) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(p.x + Math.cos(p.theta) * HEADING_OFFSET, p.y + Math.sin(p.theta) * HEADING_OFFSET, HEADING_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = rgb(m.heading);
  ctx.fill();
  ctx.restore();
}
