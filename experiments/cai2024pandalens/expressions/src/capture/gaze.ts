// gaze: the pointer over the viewfinder stands in for eye tracking.
import type { Gaze } from '../../shared/types.ts';

export const DWELL_RADIUS = 0.08;

export class GazeTracker {
  private pos: { x: number; y: number } | null = null;
  private anchor: { x: number; y: number; t: number } | null = null;

  update(x: number, y: number, t = performance.now()) {
    this.pos = { x, y };
    if (!this.anchor || Math.hypot(x - this.anchor.x, y - this.anchor.y) > DWELL_RADIUS) this.anchor = { x, y, t };
  }

  clear() {
    this.pos = null;
    this.anchor = null;
  }

  current(t = performance.now()): Gaze | null {
    if (!this.pos || !this.anchor) return null;
    return { x: this.pos.x, y: this.pos.y, dwellMs: Math.round(t - this.anchor.t) };
  }
}
