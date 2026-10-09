// tool_1 — eye tracker.
//
// Interface every tracker implements:
//   start(), stop(), onRaw(cb)  where cb receives {t, eye_x, eye_y} in raw sensor units.
// The gaze mapping (from calibration) turns raw samples into screen positions.
//
// No glasses-based tracker is available in this build, so the default is SimulatedTracker:
// it treats the mouse pointer as where the eye looks and emits it as *uncalibrated* raw
// eye coordinates (a fixed non-linear distortion + noise), exactly what calibration must undo.
// A real tracker (e.g. a WebSocket bridge to eye-tracking glasses) can replace it as long as
// it emits raw samples through onRaw.

export class SimulatedTracker {
  constructor({ hz = 60, noise = 0.006 } = {}) {
    this.hz = hz;
    this.noise = noise;
    this.sx = 0.5;
    this.sy = 0.5;
    this.listeners = [];
    this._move = (e) => {
      this.sx = e.clientX / window.innerWidth;
      this.sy = e.clientY / window.innerHeight;
    };
  }
  name() { return "Simulated tracker (mouse pointer as gaze)"; }
  onRaw(cb) { this.listeners.push(cb); return () => (this.listeners = this.listeners.filter((l) => l !== cb)); }
  start() {
    window.addEventListener("pointermove", this._move);
    this.timer = setInterval(() => {
      const u = this.sx - 0.5, v = this.sy - 0.5;
      const n = () => (Math.random() + Math.random() + Math.random() - 1.5) * this.noise * 2;
      // pupil-camera-like distortion (unknown to the app; calibration recovers it)
      const eye_x = 0.62 * u + 0.07 * v + 0.12 * u * u - 0.03 + n();
      const eye_y = -0.05 * u + 0.48 * v + 0.09 * v * v + 0.04 * u * v + 0.02 + n();
      const s = { t: performance.now(), eye_x, eye_y };
      this.listeners.forEach((l) => l(s));
    }, 1000 / this.hz);
  }
  stop() {
    clearInterval(this.timer);
    window.removeEventListener("pointermove", this._move);
  }
}

// Apply gaze_mapping (second-order polynomial fitted on the server) to a raw sample.
export function applyMapping(m, ex, ey) {
  const f = [1, ex, ey, ex * ey, ex * ex, ey * ey];
  const dot = (c) => c.reduce((a, ci, i) => a + ci * f[i], 0);
  return { x: dot(m.coef_x), y: dot(m.coef_y) }; // normalized screen coords
}

// [tool_1 extract] gaze_samples: record mapped gaze while the photo is on screen,
// normalized to the photo's on-screen box.
export function recordGaze(tracker, mapping, photoEl, onSample) {
  const samples = [];
  const t0 = performance.now();
  const off = tracker.onRaw((r) => {
    const p = applyMapping(mapping, r.eye_x, r.eye_y);
    const b = photoEl.getBoundingClientRect();
    const px = (p.x * window.innerWidth - b.left) / b.width;
    const py = (p.y * window.innerHeight - b.top) / b.height;
    const s = { t: Math.round(r.t - t0), x: +px.toFixed(4), y: +py.toFixed(4) };
    samples.push(s);
    onSample && onSample(s, p);
  });
  return { stop: () => (off(), samples), samples };
}
