// calibration_target (moving dot) + [tool_1 extract] calibration_samples.

const POINTS = [
  [0.5, 0.5], [0.1, 0.1], [0.5, 0.1], [0.9, 0.1], [0.9, 0.5],
  [0.9, 0.9], [0.5, 0.9], [0.1, 0.9], [0.1, 0.5], [0.5, 0.5],
];
const SEG_MS = 1100;   // travel between points
const DWELL_MS = 500;  // pause at each point
const LAG_MS = 150;    // pursuit lag: pair each eye sample with where the dot was slightly earlier

function targetAt(ms) {
  const per = SEG_MS + DWELL_MS;
  const i = Math.min(Math.floor(ms / per), POINTS.length - 2);
  const local = ms - i * per;
  const a = POINTS[i], b = POINTS[i + 1];
  if (local < DWELL_MS) return { x: a[0], y: a[1] };
  const k = Math.min(1, (local - DWELL_MS) / SEG_MS);
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in-out
  return { x: a[0] + (b[0] - a[0]) * e, y: a[1] + (b[1] - a[1]) * e };
}

export function runCalibration(tracker, dotEl) {
  const total = (POINTS.length - 1) * (SEG_MS + DWELL_MS) + DWELL_MS;
  return new Promise((resolve) => {
    const samples = [];
    const t0 = performance.now();
    const off = tracker.onRaw((r) => {
      const ms = r.t - t0;
      if (ms < 800) return; // let the eyes find the dot first
      const tg = targetAt(Math.max(0, ms - LAG_MS));
      samples.push({ t: Math.round(ms), eye_x: r.eye_x, eye_y: r.eye_y, target_x: tg.x, target_y: tg.y });
    });
    function frame() {
      const ms = performance.now() - t0;
      const tg = targetAt(ms);
      dotEl.style.left = `${tg.x * 100}%`;
      dotEl.style.top = `${tg.y * 100}%`;
      if (ms < total) requestAnimationFrame(frame);
      else { off(); resolve(samples); }
    }
    requestAnimationFrame(frame);
  });
}
