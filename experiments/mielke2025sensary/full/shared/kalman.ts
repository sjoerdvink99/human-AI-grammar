// tool_2 modify: Kalman filter that removes measurement noise from force_1 → force_2.
// Constant-force (random walk) model.

export interface KalmanParams {
  /** process noise variance per step (N²) */
  q: number;
  /** measurement noise variance (N²) */
  r: number;
}

export class Kalman1D {
  x: number | null = null;
  p = 1;
  constructor(public params: KalmanParams = { q: 0.02, r: 0.5 }) {}

  update(z: number): number {
    if (this.x === null) {
      this.x = z;
      this.p = this.params.r;
      return z;
    }
    this.p += this.params.q;
    const k = this.p / (this.p + this.params.r);
    this.x += k * (z - this.x);
    this.p *= 1 - k;
    return this.x;
  }

  reset() { this.x = null; this.p = 1; }
}
